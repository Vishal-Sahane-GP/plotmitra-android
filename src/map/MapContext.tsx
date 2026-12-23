import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { CameraRef, MapRef } from '@maplibre/maplibre-react-native';
import { area as turfArea, featureCollection, polygon as turfPolygon, simplify as turfSimplify, union as turfUnion } from '@turf/turf';
import type { Parcel, PlaceSelection } from '@/lib/types';
import { analytics } from '@/lib/analytics';
import { getRestoredSession, isSessionFresh, updateSession } from '@/lib/session';
import { kv } from '@/lib/kv';
import { useAuth } from '@/auth/AuthContext';
import { BASEMAPS, DEFAULT_VISIBILITY, OVERLAY_KEYS, type Basemap, type LayerVisibility } from './layers';

/** Set once the saved Maharashtra Authorities "on" from before 2026-12-15 has been reset (see the restore) */
const AUTHORITIES_RESET_KEY = 'authorities_reset_v1';

export type Tool = 'none' | 'measure' | 'slope' | 'satellite' | 'download' | 'draw' | 'compare';

export type MapPress = { lngLat: [number, number]; point: [number, number] };

/** Lines/points/polygons a tool draws on the map (measure, slope, draw, KML) */
export type ToolOverlay = {
  color: string;
  points: [number, number][];
  line?: [number, number][] | null;
  dashed?: boolean;
  polygon?: [number, number][] | null;   // closed ring
  labels?: { coord: [number, number]; text: string }[];
  /** Direction marker (Slope tool chart scrub): white disc with an arrow rotated to `bearing` */
  arrow?: { coord: [number, number]; bearing: number } | null;
  /** Points drawn as lettered A, B, C… markers by PlotMap instead of plain circles: the first blue, the newest red (Elevation, Measure) */
  ab?: boolean;
  /** Points drawn as Measure corners by PlotMap: the first large and filled, the rest small white rings */
  vertices?: boolean;
  /** Text pills drawn as map markers: white with a `color` border, or `solid` (filled with `color`) */
  pills?: { coord: [number, number]; text: string; solid?: boolean }[];
  /** White outline under the line, so it stands out on satellite imagery */
  casing?: boolean;
};

/** Sanctioned layouts shown on the map (Land Insights "View on map"): green outline + name, as in the design */
export type LayoutShape = {
  name: string;
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] }
    // The server sends only the layout's point: a green dot with the name above it
    | { type: 'Point'; coordinates: number[] };
};

/** `pin`: a plain teardrop pin without the label card (Download panel's selected plot) */
export type SearchMarker = { coord: [number, number]; title: string; subtitle?: string; color: string; pin?: boolean };

/**
 * A plot drawn with a blue outline and a dot (Download panel's picked plot, PlotMitra Prototype v2).
 * The four names are the plot layer's own values (all_features), so the outline is drawn from the map's
 * plot tiles themselves: the whole plot, even across tiles, without a server call.
 */
export type HighlightPlot = { guts: unknown; villages: unknown; talukas: unknown; districts: unknown; coord: [number, number] };

/** Filter that matches one plot's pieces in the all_features layer (its four names) */
export const plotFilter = (p: HighlightPlot) => ['all',
  ['==', ['get', 'guts'], p.guts], ['==', ['get', 'villages'], p.villages],
  ['==', ['get', 'talukas'], p.talukas], ['==', ['get', 'districts'], p.districts]];

/**
 * The selected plot as drawn on the map: its four names (for the blue outline) and its area in m²,
 * measured from the outline in the map's plot tiles (pieces joined across tiles). Approximate: only the
 * part on screen is measured (user's choice, 2026-12-11). null while not found yet.
 */
/** ring: the plot's outer boundary corners (lng/lat, not closed, at most RING_MAX), for Measure's "Use this plot's boundary" */
export type SelectedShape = {
  key: Parcel; plot: HighlightPlot; areaM2: number | null; ring?: [number, number][] | null;
  /** The whole plot's outline (its pieces joined), e.g. for the zone of the whole plot; undefined while it is
   *  being worked out, null when it could not be */
  outline?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
};

const RING_MAX = 16;
/** Outer ring of the biggest polygon, simplified until it has at most RING_MAX corners (side labels stay readable) */
function outerRing(geom: GeoJSON.Polygon | GeoJSON.MultiPolygon): [number, number][] | null {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let best: GeoJSON.Position[] | null = null; let bestA = 0;
  for (const p of polys) {
    if (!p[0] || p[0].length < 4) continue;
    const a = turfArea(turfPolygon([p[0]]));
    if (a > bestA) { bestA = a; best = p[0]; }
  }
  if (!best) return null;
  let ring = best;
  for (let tol = 0.000005; ring.length - 1 > RING_MAX && tol < 0.01; tol *= 2) {
    ring = turfSimplify(turfPolygon([best]), { tolerance: tol, highQuality: true }).geometry.coordinates[0];
  }
  const pts = ring.slice(0, -1).map((c) => [c[0], c[1]] as [number, number]);
  return pts.length >= 3 ? pts : null;
}

type MapFeature = Awaited<ReturnType<MapRef['queryRenderedFeatures']>>[number];

type MapState = {
  cameraRef: React.RefObject<CameraRef | null>;

  /**
   * The native map can take project / unproject / queryRenderedFeatures calls. On Android those calls
   * crash the whole app (uncaught NullPointerException on the UI thread, MLRNMapView's mapLibreMap!!)
   * when they reach a native map that is not ready yet, e.g. after Android recreated it in the background.
   * So nothing calls the native map directly: only the functions below, which check this first.
   */
  mapReady: boolean;
  isMapReady: () => boolean;
  /** PlotMap (main): its native map is ready (style loaded, first frame after a resume, a tap or camera move) */
  markMapReady: (map: MapRef | null) => void;
  /** PlotMap (main) unmounting: forgets the map, only if it is still this one */
  releaseMap: (map: MapRef | null) => void;

  /** Called on every camera frame: updates refs only, so panning doesn't re-render the app */
  setCamera: (zoom: number, center: [number, number]) => void;
  getCenter: () => [number, number];
  /** zoom >= 15 (plot level); changes only when that line is crossed */
  atPlotZoom: boolean;
  /** zoom >= 14 (design): the DP layers take the opacity slider's value and the slider / Compare show;
   *  below it they are fully solid. Changes only when that line is crossed */
  atDpZoom: boolean;

  basemap: Basemap;
  setBasemap: (b: Basemap) => void;
  visibility: LayerVisibility;
  /** track = false: not reported to analytics (a switch the user didn't tap, e.g. the Pro startup layers) */
  setLayer: (key: keyof LayerVisibility, on: boolean, track?: boolean) => void;
  setOverlays: (on: boolean) => void;
  dpVisible: boolean;
  setDpVisible: (on: boolean) => void;
  opacity: number;
  setOpacity: (o: number) => void;

  tool: Tool;
  setTool: (t: Tool) => void;
  /** A tool claims map taps while it is active; returns a release fn */
  claimPress: (handler: (e: MapPress) => void) => () => void;
  pressHandler: React.RefObject<((e: MapPress) => void) | null>;
  /** Blocks parcel selection while a sheet covers the map */
  blockParcelTap: React.RefObject<boolean>;
  /** Sets blockParcelTap */
  setBlockParcelTap: (block: boolean) => void;
  /** Called on every camera frame (compare slider keeps its second map in step) */
  viewSync: React.RefObject<((v: { center: [number, number]; zoom: number; bearing: number }) => void) | null>;
  /** Sets (or with null removes) the viewSync handler */
  setViewSync: (fn: ((v: { center: [number, number]; zoom: number; bearing: number }) => void) | null) => void;

  selectedParcel: Parcel | null;
  setSelectedParcel: (p: Parcel | null) => void;
  /** Outline names and area of selectedParcel, once found on the map (see SelectedShape) */
  selectedShape: SelectedShape | null;

  overlays: Record<string, ToolOverlay | null>;
  setOverlay: (key: string, o: ToolOverlay | null) => void;
  searchMarker: SearchMarker | null;
  setSearchMarker: (m: SearchMarker | null) => void;
  highlightPlot: HighlightPlot | null;
  setHighlightPlot: (p: HighlightPlot | null) => void;
  /** Sanctioned layouts drawn on the map; null = none */
  layoutShapes: LayoutShape[] | null;
  setLayoutShapes: (l: LayoutShape[] | null) => void;
  waybackRelease: string | null;
  setWaybackRelease: (r: string | null) => void;
  /** The release the map has finished drawing (all tiles in); differs from waybackRelease while loading */
  waybackDrawn: string | null;
  /** Main map: a frame was fully drawn (MapLibre onDidFinishRenderingFrameFully) */
  markFrameDrawn: () => void;

  flyTo: (center: [number, number], zoom?: number, duration?: number) => void;
  fitBounds: (sw: [number, number], ne: [number, number]) => void;
  getZoom: () => number;
  goToPlace: (p: PlaceSelection) => void;
  /** Parcel attributes under a screen point (all_features / villagesmh) */
  parcelAt: (point: [number, number], lngLat: [number, number]) => Promise<Parcel | null>;
  /** null when the map is not ready, or stopped being ready while the call ran */
  project: (c: [number, number]) => Promise<[number, number] | null>;
  unproject: (point: [number, number]) => Promise<[number, number] | null>;
  queryAt: (point: [number, number], layers: string[]) => Promise<MapFeature[] | null>;
};

const Ctx = createContext<MapState | null>(null);
// Live zoom, rounded to 0.1, in its own context so only the small zoom badge re-renders while the map moves
const ZoomCtx = createContext(10);
export const PLOT_ZOOM = 15;
export const DP_ZOOM = 14;

// Layer toggles reported to analytics, with the web app's event names (dp.jsx)
const TRACKED_LAYERS: Partial<Record<keyof LayerVisibility, { name: string; layer: string }>> = {
  rp: { name: 'Regional Plan', layer: 'rp' },
  allFeatures: { name: 'Admin Boundaries', layer: 'all_features' },
  // The other Map layers switches, with the sheet's names (user's choice, 2026-12-23)
  redlineBlueline: { name: 'Redline Blueline', layer: 'redlineBlueline' },
  congestedArea: { name: 'Congested Area', layer: 'congestedArea' },
  hillStation: { name: 'Hill Station', layer: 'hillStation' },
  todZones: { name: 'TOD Zones', layer: 'todZones' },
  riverMh: { name: 'River MH', layer: 'riverMh' },
  waterbody: { name: 'Water Body', layer: 'waterbody' },
  authorities: { name: 'Maharashtra Authorities', layer: 'authorities' },
  htLines: { name: 'Electric Lines (HT)', layer: 'htLines' },
  midc: { name: 'MIDC Industrial Area', layer: 'midc' },
  contour: { name: 'Contours', layer: 'contour' },
};
const trackLayer = (name: string, layer: string, enabled: boolean) =>
  analytics.trackEvent('layer_toggle', 'interaction', `${name} ${enabled ? 'Enabled' : 'Disabled'}`, { layer, enabled });

const str = (v: unknown) => (v == null ? null : String(v).trim() || null);
/** Plot found but not its village (village tiles still loading): tries again, this many times this far apart */
const VILLAGE_RETRIES = 4;
const VILLAGE_RETRY_MS = 250;

export function MapProvider({ children }: { children: ReactNode }) {
  const mapRef = useRef<MapRef | null>(null);
  const cameraRef = useRef<CameraRef | null>(null);
  const pressHandler = useRef<((e: MapPress) => void) | null>(null);
  const blockParcelTap = useRef(false);
  const viewSync = useRef<((v: { center: [number, number]; zoom: number; bearing: number }) => void) | null>(null);
  const setBlockParcelTap = useCallback((block: boolean) => { blockParcelTap.current = block; }, []);
  const setViewSync = useCallback((fn: ((v: { center: [number, number]; zoom: number; bearing: number }) => void) | null) => {
    viewSync.current = fn;
  }, []);
  const zoomRef = useRef(10);
  const centerRef = useRef<[number, number]>([73.8567, 18.5204]);

  const [liveZoom, setLiveZoom] = useState(10);
  const [atPlotZoom, setAtPlotZoom] = useState(false);
  const [atDpZoom, setAtDpZoom] = useState(false);
  const [basemap, setBasemap_] = useState<Basemap>('osm');
  const [visibility, setVisibility] = useState<LayerVisibility>(DEFAULT_VISIBILITY);
  // For the tap lookup: the electric zones are read only while that layer is on
  const htLinesOn = useRef(false);
  useEffect(() => { htLinesOn.current = visibility.htLines; }, [visibility.htLines]);
  const [dpVisible, setDpVisible_] = useState(true);
  const [opacity, setOpacity] = useState(0.7);
  const [tool, setTool] = useState<Tool>('none');
  const [selectedParcel, setSelectedParcel] = useState<Parcel | null>(null);
  const [overlays, setOverlays_] = useState<Record<string, ToolOverlay | null>>({});
  const [searchMarker, setSearchMarker] = useState<SearchMarker | null>(null);
  const [highlightPlot, setHighlightPlot] = useState<HighlightPlot | null>(null);
  const [layoutShapes, setLayoutShapes] = useState<LayoutShape[] | null>(null);
  const [waybackRelease, setWaybackReleaseState] = useState<string | null>(null);
  const [waybackDrawn, setWaybackDrawn] = useState<string | null>(null);
  // A fully drawn frame right after the change can still be the old imagery (the new source isn't
  // added natively yet), so frames in the first moment after a change don't count
  const waybackSince = useRef({ release: null as string | null, at: 0 });
  const setWaybackRelease = useCallback((r: string | null) => {
    waybackSince.current = { release: r, at: Date.now() };
    setWaybackReleaseState(r);
  }, []);
  const markFrameDrawn = useCallback(() => {
    const w = waybackSince.current;
    if (Date.now() - w.at > 300) setWaybackDrawn(w.release);
  }, []);

  // ── Native map readiness (see MapState.mapReady) ──
  // readyRef: checked by every native call. mapGen: goes up whenever the map stops being ready, so a call
  // that was waiting can tell the map changed under it. mapReady (state): lets PlotMap listen for the
  // first frame after a resume only while it is needed.
  const readyRef = useRef(false);
  const mapGen = useRef(0);
  const [mapReady, setMapReady] = useState(false);
  const markMapReady = useCallback((map: MapRef | null) => {
    if (!map) return;
    mapRef.current = map;
    if (!readyRef.current) { readyRef.current = true; setMapReady(true); }
  }, []);
  const notReady = useCallback(() => {
    readyRef.current = false;
    mapGen.current++;
    setMapReady(false);
  }, []);
  const releaseMap = useCallback((map: MapRef | null) => {
    // Another map screen may have registered its map meanwhile: leave that one alone
    if (!map || mapRef.current !== map) return;
    mapRef.current = null;
    notReady();
  }, [notReady]);
  const isMapReady = useCallback(() => readyRef.current && !!mapRef.current, []);
  // Android may destroy the native map while the app is in the background (and build a new one on return)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') notReady(); });
    return () => sub.remove();
  }, [notReady]);

  /** Runs one native map call only when the map is ready; null when it is not, or stopped being ready meanwhile */
  const nativeCall = useCallback(async function nativeCall<T>(fn: (map: MapRef) => Promise<T>): Promise<T | null> {
    const map = readyRef.current ? mapRef.current : null;
    if (!map) return null;
    const gen = mapGen.current;
    try {
      const result = await fn(map);
      return gen === mapGen.current && readyRef.current ? result : null;
    } catch {
      return null;
    }
  }, []);

  // Zoom event 500ms after the camera stops, only when the zoom actually changed (web: zoomend)
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trackedZoom = useRef(10);

  const setCamera = useCallback((z: number, c: [number, number]) => {
    zoomRef.current = z;
    centerRef.current = c;
    setLiveZoom(Math.round(z * 10) / 10);   // same value → no re-render
    setAtPlotZoom(z >= PLOT_ZOOM);
    setAtDpZoom(z >= DP_ZOOM);
    if (zoomTimer.current) clearTimeout(zoomTimer.current);
    zoomTimer.current = setTimeout(() => {
      const zoom = zoomRef.current;
      if (Math.abs(zoom - trackedZoom.current) < 0.01) return;
      trackedZoom.current = zoom;
      const [lng, lat] = centerRef.current;
      analytics.trackEvent('zoom', 'navigation', `Zoom Level ${Math.round(zoom)}`, { zoom_level: zoom }, { lat, lng, zoom });
    }, 500);
  }, []);
  const getZoom = useCallback(() => zoomRef.current, []);
  const getCenter = useCallback(() => centerRef.current, []);

  // ── Restore the last session (logged-in users; snapshot read in AuthProvider before `ready`) ──
  // Camera, basemap and layers always come back; the selected plot only if the user left < 30 min ago
  // (the map screen then shows its plot card, as on a tap). Runs once per app start.
  const { ready, isLoggedIn } = useAuth();
  // Applied while rendering (React's "adjust state when an input changes" pattern) rather than in an
  // effect: `restored` guards it to once, and the values are in place before the children render.
  const [restored, setRestored] = useState(false);
  const [restoredCamera, setRestoredCamera] = useState<{ zoom: number; center: [number, number] } | null>(null);
  if (ready && !restored) {
    setRestored(true);
    const s = getRestoredSession();
    if (isLoggedIn) {
      if (s.camera) {
        const { zoom, center } = s.camera;
        setRestoredCamera({ zoom, center });
        setLiveZoom(Math.round(zoom * 10) / 10);
        setAtPlotZoom(zoom >= PLOT_ZOOM);
        setAtDpZoom(zoom >= DP_ZOOM);
      }
      if (s.basemap && s.basemap in BASEMAPS) setBasemap_(s.basemap as Basemap);
      const savedVis = s.visibility;
      // Once per install: Maharashtra Authorities used to be switched on for every Pro user and saved that
      // way, so a saved "on" from before isn't the user's choice: it starts off (stays at the default) once
      const resetAuthorities = !kv.get(AUTHORITIES_RESET_KEY);
      if (savedVis) {
        setVisibility((v) => {
          const next = { ...v };
          (Object.keys(DEFAULT_VISIBILITY) as (keyof LayerVisibility)[]).forEach((k) => {
            if (k === 'authorities' && resetAuthorities) return;
            if (typeof savedVis[k] === 'boolean') next[k] = savedVis[k];
          });
          return next;
        });
      }
      if (typeof s.dpVisible === 'boolean') setDpVisible_(s.dpVisible);
      if (typeof s.opacity === 'number' && s.opacity >= 0 && s.opacity <= 1) setOpacity(s.opacity);
      // Only real coordinates: the plot's dot is a native map marker, and a non-number position can crash it
      const c = s.parcel?.coordinates;
      const validCoords = !!c && Number.isFinite(c.lng) && Number.isFinite(c.lat) && Math.abs(c.lng) <= 180 && Math.abs(c.lat) <= 90;
      if (isSessionFresh() && s.parcel && validCoords) setSelectedParcel(s.parcel);
    }
  }
  // Refs can't be written during render, so the restored camera reaches them right after that commit
  useEffect(() => {
    if (!restoredCamera) return;
    zoomRef.current = restoredCamera.zoom;
    centerRef.current = restoredCamera.center;
    trackedZoom.current = restoredCamera.zoom;   // no "zoom" analytics event for the restore itself
  }, [restoredCamera]);

  // The one-time Maharashtra Authorities reset above is done (from now on a saved "on" is the user's choice).
  // Only after a logged-in restore: that is when a saved snapshot is applied.
  useEffect(() => {
    if (restored && isLoggedIn && !kv.get(AUTHORITIES_RESET_KEY)) kv.set(AUTHORITIES_RESET_KEY, '1');
  }, [restored, isLoggedIn]);

  // Keep the snapshot up to date (the camera is saved by PlotMap when a move ends)
  useEffect(() => {
    if (!restored || !isLoggedIn) return;
    updateSession({ basemap, visibility, dpVisible, opacity, parcel: selectedParcel });
  }, [restored, isLoggedIn, basemap, visibility, dpVisible, opacity, selectedParcel]);

  const setLayer = useCallback((key: keyof LayerVisibility, on: boolean, track = true) => {
    setVisibility((v) => ({ ...v, [key]: on }));
    const t = TRACKED_LAYERS[key];
    if (t && track) trackLayer(t.name, t.layer, on);
  }, []);
  // The DP toggle is the web app's "Land Use Zones" (plu1) layer
  const setDpVisible = useCallback((on: boolean) => {
    setDpVisible_(on);
    trackLayer('Land Use Zones', 'plu1', on);
  }, []);
  const setBasemap = useCallback((b: Basemap) => {
    setBasemap_(b);
    analytics.trackEvent('basemap_change', 'interaction', `Switched to ${b}`, { basemap: b });
  }, []);
  const setOverlays = useCallback((on: boolean) => {
    setVisibility((v) => ({ ...v, ...Object.fromEntries(OVERLAY_KEYS.map((k) => [k, on])) }));
  }, []);

  const claimPress = useCallback((handler: (e: MapPress) => void) => {
    pressHandler.current = handler;
    return () => { if (pressHandler.current === handler) pressHandler.current = null; };
  }, []);

  const setOverlay = useCallback((key: string, o: ToolOverlay | null) => {
    setOverlays_((prev) => ({ ...prev, [key]: o }));
  }, []);

  const flyTo = useCallback((c: [number, number], z = 15, duration = 1800) => {
    cameraRef.current?.flyTo({ center: c, zoom: z, duration });
  }, []);

  const fitBounds = useCallback((sw: [number, number], ne: [number, number]) => {
    cameraRef.current?.fitBounds([sw[0], sw[1], ne[0], ne[1]], {
      padding: { top: 80, bottom: 80, left: 80, right: 80 }, duration: 1200, easing: 'ease',
    });
  }, []);

  const goToPlace = useCallback((p: PlaceSelection) => {
    analytics.trackEvent('search', 'navigation', p.name,
      { village: p.name, district: p.properties?.district, taluka: p.properties?.taluka },
      { lat: p.center[1], lng: p.center[0], zoom: 14 });
    if (p.isCoordinate || !p.bounds) {
      flyTo(p.center, 15);
      setSearchMarker({
        coord: p.center, color: '#10b981', title: `📍 ${p.name}`,
        subtitle: `${p.center[1].toFixed(6)}, ${p.center[0].toFixed(6)}`,
      });
      return;
    }
    const [[w, s], [e, n]] = p.bounds;
    cameraRef.current?.fitBounds([w, s, e, n], {
      padding: { top: 80, bottom: 80, left: 80, right: 80 }, duration: 1800, easing: 'fly',
    });
    // Design: name only above a red #e3262d dot
    setSearchMarker({ coord: p.center, color: '#e3262d', title: p.name });
  }, [flyTo]);

  const queryAt = useCallback((point: [number, number], layers: string[]) =>
    nativeCall((map) => map.queryRenderedFeatures(point, { layers })), [nativeCall]);

  const parcelAt = useCallback(async (point: [number, number], lngLat: [number, number]): Promise<Parcel | null> => {
    if (!readyRef.current || !mapRef.current) return null;
    const gen = mapGen.current;
    // Authorities: both fills are invisible and always on, so the authority is found whether or not the
    // Maharashtra Authorities overlay (outlines) is switched on
    const [plots, villages, authorities, regions, htFeatures] = (await Promise.all([
      queryAt(point, ['all_features_fill']),
      queryAt(point, ['villagesmh_fill']),
      queryAt(point, ['authorities']),
      queryAt(point, ['authority_fill']),
      // Electric line zones under the point: only while the Pro layer is switched on (web addLayers.js)
      htLinesOn.current ? queryAt(point, ['htlines']) : Promise.resolve([]),
    ])).map((r) => r ?? []);
    // The map went away (background, unmount) while the queries ran: no plot from a half answer
    if (gen !== mapGen.current || !readyRef.current) return null;
    const p = (plots[0]?.properties ?? {}) as Record<string, unknown>;
    let vp = villages[0]?.properties as Record<string, unknown> | undefined;
    // The English names come from the village layer. Right after a search flies here its tiles can still be
    // loading while the plot's are in: wait a little for them (the point is worked out again in case the map moved)
    for (let i = 0; !vp && plots.length > 0 && i < VILLAGE_RETRIES; i++) {
      await new Promise((r) => setTimeout(r, VILLAGE_RETRY_MS));
      if (gen !== mapGen.current || !readyRef.current) return null;
      const pt = await nativeCall((map) => map.project(lngLat) as Promise<[number, number]>);
      if (gen !== mapGen.current || !readyRef.current) return null;
      if (!pt) break;
      vp = ((await queryAt(pt, ['villagesmh_fill'])) ?? [])[0]?.properties as Record<string, unknown> | undefined;
    }
    if (gen !== mapGen.current || !readyRef.current) return null;
    const ap = authorities[0]?.properties as Record<string, unknown> | undefined;
    // All text is the DB's own values (same as the web app, addLayers.js):
    // 1. maharashtra_authorities (name / category / district): city, council or Nagar Panchayat
    // 2. otherwise the authority table row (authorityname / authoritytype / district), e.g.
    //    PMR / Metropolitian Region; "restrict" rows (camp / defence) are skipped.
    //    No local-body chip here: the DB has no Gram Panchayat data for villages.
    const rp = regions
      .map((f) => (f.properties ?? {}) as Record<string, unknown>)
      .find((r) => str(r.authorityname) && str(r.authoritytype)?.toLowerCase() !== 'restrict');
    const authority: Parcel['authority'] = ap
      ? {
          name: str(ap.name), category: str(ap.category), district: str(ap.district),
          fullName: str(ap.name) && str(ap.category) ? `${str(ap.name)} ${str(ap.category)}` : null,
        }
      : rp
        ? { name: str(rp.authorityname), fullName: str(rp.authoritytype), category: null, district: str(rp.district) }
        : null;
    // electric_layer columns: subcategor (Transmission line / tower), voltage, buff_dist. One line can come back
    // more than once (tile edges), so the same details are kept once.
    const htZones = [...new Map(htFeatures.map((f) => {
      const h = (f.properties ?? {}) as Record<string, unknown>;
      const zone = { type: str(h.subcategor), voltage: str(h.voltage), buffer: str(h.buff_dist) };
      return [JSON.stringify(zone), zone] as const;
    })).values()];
    return {
      gut: str(p.guts),
      village: str(p.villages),
      taluka: str(p.talukas),
      district: str(p.districts),
      villageEn: str(vp?.village) || str(p.villages),
      talukaEn: str(vp?.taluka) || str(p.talukas),
      districtEn: str(vp?.district) || str(p.districts),
      coordinates: { lng: lngLat[0], lat: lngLat[1] },
      authority,
      // "Who governs this land?" (Land Insights): the region row even when a town matched above
      planningRegion: rp ? { name: str(rp.authorityname)!, type: str(rp.authoritytype) } : null,
      htZones,
    };
  }, [queryAt, nativeCall]);

  const project = useCallback((c: [number, number]) =>
    nativeCall((map) => map.project(c) as Promise<[number, number]>), [nativeCall]);
  const unproject = useCallback((point: [number, number]) =>
    nativeCall((map) => map.unproject(point) as Promise<[number, number]>), [nativeCall]);

  // ── Selected plot's outline + area (plot card, blue outline) ──
  // Found from the plot tiles under the plot's point. A plot picked from Bookmarks or search may still be
  // off screen while the map flies there, so it tries again a few times.
  const [shape, setShape] = useState<SelectedShape | null>(null);
  useEffect(() => {
    const p = selectedParcel;
    if (!p?.gut || !mapReady) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const find = async (tries: number) => {
      const lngLat: [number, number] = [p.coordinates.lng, p.coordinates.lat];
      const point = await project(lngLat);
      const hit = point && (await queryAt(point, ['all_features_fill']))?.find((f) => str(f.properties?.guts) === p.gut);
      if (!alive) return;
      if (!hit) {
        if (tries > 0) timer = setTimeout(() => find(tries - 1), 1200);
        return;
      }
      const pr = hit.properties ?? {};
      const plot: HighlightPlot = { guts: pr.guts, villages: pr.villages, talukas: pr.talukas, districts: pr.districts, coord: lngLat };
      setShape({ key: p, plot, areaM2: null });   // outline straight away; area follows
      const pieces = await nativeCall((map) => map.queryRenderedFeatures({ layers: ['all_features_fill'], filter: plotFilter(plot) as any }));
      if (!alive) return;
      const polys = (pieces?.length ? pieces : [hit]).filter((f) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon');
      let areaM2: number | null = null;
      let ring: [number, number][] | null = null;
      let outline: GeoJSON.Polygon | GeoJSON.MultiPolygon | null = null;
      try {
        const whole = polys.length > 1
          ? turfUnion(featureCollection(polys as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[]))
          : polys[0];
        areaM2 = whole ? turfArea(whole) : null;
        outline = whole ? (whole.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon) : null;
        // Its own try: a failed boundary must not lose the area
        try { ring = whole ? outerRing(whole.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon) : null; } catch { ring = null; }
      } catch {
        areaM2 = null;
      }
      if (alive) setShape({ key: p, plot, areaM2: areaM2 && areaM2 > 0 ? areaM2 : null, ring, outline });
    };
    find(3);
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [selectedParcel, mapReady, project, queryAt, nativeCall]);
  // Only the current plot's shape counts (no extra render to clear an old one)
  const selectedShape = shape && shape.key === selectedParcel ? shape : null;

  const value = useMemo<MapState>(() => ({
    cameraRef, mapReady, isMapReady, markMapReady, releaseMap, setCamera, getCenter, atPlotZoom, atDpZoom,
    basemap, setBasemap, visibility, setLayer, setOverlays, dpVisible, setDpVisible, opacity, setOpacity,
    tool, setTool, claimPress, pressHandler, blockParcelTap, setBlockParcelTap, viewSync, setViewSync,
    selectedParcel, setSelectedParcel, selectedShape,
    overlays, setOverlay, searchMarker, setSearchMarker, highlightPlot, setHighlightPlot, waybackRelease, setWaybackRelease, waybackDrawn, markFrameDrawn,
    layoutShapes, setLayoutShapes,
    flyTo, fitBounds, getZoom, goToPlace, parcelAt, project, unproject, queryAt,
  }), [mapReady, isMapReady, markMapReady, releaseMap, setCamera, getCenter, atPlotZoom, atDpZoom, basemap, setBasemap, visibility, setLayer, setOverlays, dpVisible, setDpVisible, opacity, tool, claimPress, setBlockParcelTap, setViewSync,
    selectedParcel, selectedShape, overlays, setOverlay, searchMarker, highlightPlot, layoutShapes, waybackRelease, waybackDrawn, setWaybackRelease, markFrameDrawn, flyTo, fitBounds, getZoom, goToPlace, parcelAt, project, unproject, queryAt]);

  return (
    <Ctx.Provider value={value}>
      <ZoomCtx.Provider value={liveZoom}>{children}</ZoomCtx.Provider>
    </Ctx.Provider>
  );
}

export function useMapState() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useMapState must be used inside MapProvider');
  return ctx;
}

/** Live zoom (0.1 steps). Re-renders on every zoom step — use only in small components. */
export const useLiveZoom = () => useContext(ZoomCtx);
