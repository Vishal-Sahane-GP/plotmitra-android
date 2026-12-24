import { AppState, Dimensions, Platform, type AppStateStatus } from 'react-native';
import * as Application from 'expo-application';
import { API_ROOT } from './config';
import { getValidAccessToken } from './api';
import type { Parcel } from './types';

// Same backend calls as the web app (plotmitrafront/src/services/analytics.js):
// a visit (session) on map open, events for layer / basemap / search / zoom, and a 30s heartbeat.
// All three endpoints need the login token, so nothing is sent while logged out.
const ANALYTICS_API = `${API_ROOT}/analytics`;
const HEARTBEAT_MS = 30_000;
// Back from the background after this long → counted as a new visit
const NEW_SESSION_AFTER_MS = 30 * 60_000;
// A visit that couldn't start (no internet, server busy) is tried again after these waits, then every 2 minutes;
// only while logged in and the app is open (user's choice, 2026-12-23)
const RETRY_MS = [15_000, 30_000, 60_000];
const RETRY_EVERY_MS = 120_000;
// A request with no answer by then is given up, so a visit that hangs is tried again
const REQUEST_TIMEOUT_MS = 15_000;

type Location = { lat: number; lng: number; zoom: number | null };

/** Mobile UA, so the backend's parser records device "Android" / OS version instead of "Desktop" */
function userAgent() {
  const version = Application.nativeApplicationVersion ?? '0';
  if (Platform.OS === 'android') {
    const model = (Platform.constants as { Model?: string }).Model ?? 'Android';
    return `Mozilla/5.0 (Linux; Android ${Platform.Version}; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Mobile PlotMitraApp/${version}`;
  }
  return `Mozilla/5.0 (iPhone; CPU iPhone OS ${String(Platform.Version).replace(/\./g, '_')} like Mac OS X) Mobile PlotMitraApp/${version}`;
}

/**
 * Fire-and-forget POST. No token-refresh retry on 401: the backend also answers 401 when a
 * token lacks user_id, and retrying every event would hammer /auth/refresh.
 */
async function post(path: string, body: object): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const token = await getValidAccessToken();
    if (!token) return null;
    const res = await fetch(`${ANALYTICS_API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return res.ok ? await res.json().catch(() => ({})) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

class AnalyticsService {
  private sessionId: string | null = null;
  private userId: number | null = null;
  // Foreground time only: time before the last pause + time since the last resume
  private activeMs = 0;
  private activeSince: number | null = null;
  private starting: Promise<void> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private backgroundAt: number | null = null;
  private appStateSub: { remove: () => void } | null = null;
  // Logged in: a visit should be running (startSession) until endSession
  private wanted = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;

  /** Start a visit. Called when a logged-in user opens the map, and after login. */
  startSession() {
    this.wanted = true;
    this.cancelRetry();
    // Watched from the start, so a visit that failed to start is tried again when the app comes back
    this.watchAppState();
    // Best effort: a failure here (device info, locale) never reaches the caller; it is tried again later
    this.starting ??= this.doStart().catch(() => false).then((ok) => {
      this.starting = null;
      if (ok) this.retries = 0;
      else this.scheduleRetry();
    });
    return this.starting;
  }

  /** Next try of a visit that didn't start: not in the background (tried again on return), not after logout */
  private scheduleRetry() {
    if (!this.wanted || this.sessionId || this.retryTimer || AppState.currentState === 'background') return;
    const wait = RETRY_MS[this.retries] ?? RETRY_EVERY_MS;
    this.retries++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.wanted && !this.sessionId) this.startSession();
    }, wait);
  }

  private cancelRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** True when the visit started */
  private async doStart(): Promise<boolean> {
    this.stopHeartbeat();
    this.sessionId = null;
    const { width, height } = Dimensions.get('screen');
    const locale = Intl.DateTimeFormat().resolvedOptions();
    const data = await post('/track/visit', {
      entry_url: 'plotmitra://map',
      user_agent: userAgent(),
      referrer: null,
      screen_width: Math.round(width),
      screen_height: Math.round(height),
      language: locale.locale,
      timezone: locale.timeZone,
    });
    // Logged out while it was starting: no visit for that login
    if (!this.wanted) return true;
    if (!data?.session_id) return false;
    this.sessionId = data.session_id;
    this.userId = data.user_id ?? this.userId;
    this.activeMs = 0;
    this.activeSince = Date.now();
    this.startHeartbeat();
    this.watchAppState();
    return true;
  }

  /** Logout / session ended */
  endSession() {
    this.wanted = false;
    this.cancelRetry();
    this.retries = 0;
    this.stopHeartbeat();
    this.appStateSub?.remove();
    this.appStateSub = null;
    this.sessionId = null;
    this.userId = null;
    this.backgroundAt = null;
  }

  trackEvent(eventType: string, eventCategory: string, eventName: string, eventData: object | null = null, location: Location | null = null) {
    if (!this.sessionId) return;
    post('/track/event', {
      session_id: this.sessionId,
      user_id: this.userId,
      event_type: eventType,
      event_category: eventCategory,
      event_name: eventName,
      event_data: eventData,
      ...(location ? { latitude: location.lat, longitude: location.lng, zoom_level: location.zoom } : {}),
    });
  }

  /**
   * A plot event, as the web app (analytics.js trackPlot): "Gut 260", { gut, village, taluka, district, ...extra }
   * with English names when the map has them, at the plot's point (when it has one) and the map's zoom (null: none).
   * plot_tap, gut_search, owner_view, rates_view, layouts_view, layout_pdf_open, report_download, file_download, locked_tap.
   */
  trackPlot(eventType: string, parcel: Partial<Parcel> | null, extra: object = {}, zoom: number | null = null) {
    const p = parcel ?? {};
    const c = p.coordinates;
    this.trackEvent(
      eventType, eventType === 'gut_search' ? 'navigation' : 'interaction', p.gut ? `Gut ${p.gut}` : 'Gut',
      {
        gut: p.gut ?? null,
        village: p.villageEn || p.village || null,
        taluka: p.talukaEn || p.taluka || null,
        district: p.districtEn || p.district || null,
        ...extra,
      },
      c && c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng, zoom } : null,
    );
  }

  /**
   * A map tool event, as the web app (analytics.js trackTool): category "tool", at `at` ([lng, lat])
   * and the map's zoom. measure_done, measure_check_land, elevation_profile, history_open, history_year, compare_open.
   */
  trackTool(eventType: string, eventName: string, eventData: object | null, at: [number, number], zoom: number | null) {
    this.trackEvent(eventType, 'tool', eventName, eventData, { lat: at[1], lng: at[0], zoom });
  }

  private sendHeartbeat() {
    if (!this.sessionId) return;
    post('/track/heartbeat', {
      session_id: this.sessionId,
      user_id: this.userId,
      duration: Math.floor((this.activeMs + (this.activeSince ? Date.now() - this.activeSince : 0)) / 1000),
    });
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => this.sendHeartbeat(), HEARTBEAT_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  /** Pause the heartbeat in the background, so time with the app closed isn't counted as use */
  private watchAppState() {
    if (this.appStateSub) return;
    this.appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (!this.wanted) return;
      if (state === 'active') {
        const away = this.backgroundAt ? Date.now() - this.backgroundAt : 0;
        this.backgroundAt = null;
        if (away > NEW_SESSION_AFTER_MS || !this.sessionId) this.startSession();
        else { this.activeSince = Date.now(); this.startHeartbeat(); }
      } else if (state === 'background' && this.backgroundAt == null) {
        this.cancelRetry();   // tried again when the app comes back
        this.sendHeartbeat();
        this.stopHeartbeat();
        if (this.activeSince) this.activeMs += Date.now() - this.activeSince;
        this.activeSince = null;
        this.backgroundAt = Date.now();
      }
    });
  }
}

export const analytics = new AnalyticsService();
