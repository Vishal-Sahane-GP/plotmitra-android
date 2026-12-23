import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Keyboard, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  NativeUserLocation,
  RasterSource,
  TransformRequestManager,
  VectorSource,
  type CameraRef,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import { getCurrentAccessToken, onAccessTokenChange, tokenExpiry } from '@/lib/storage';
import { getRestoredSession, updateSession } from '@/lib/session';
import { fonts } from '@/lib/fonts';
import { useAuth } from '@/auth/AuthContext';
import {
  AUTH_SOURCES,
  BASE_STYLE,
  BASEMAPS,
  CONTOUR_SOURCE,
  DP_WMS_URL,
  TILE_HOST,
  waybackTiles,
  type LayerVisibility,
  type VectorSourceDef,
} from './layers';
import { plotFilter, useMapState, type HighlightPlot, type LayoutShape, type ToolOverlay } from './MapContext';
import { events } from '@/lib/events';
import { analytics } from '@/lib/analytics';
import { X } from 'lucide-react-native';
import { markPopupPress, popupPressedRecently } from '@/features/plot/ParcelMapPopup';

const AUTH_HEADER_ID = 'pm-tiles-auth';

const setAuthHeader = (token: string) => TransformRequestManager.addHeader({
  id: AUTH_HEADER_ID,
  match: 'tiles\\.geopulsea\\.com',
  name: 'Authorization',
  value: `Bearer ${token}`,
});

/** Registers the header for a token, or removes it when signed out. Always called before the
 *  token reaches state, so nothing renders with a token whose header isn't in place yet.
 *  Same id → updated in place on refresh, so the sources need no remount. */
const applyAuthHeader = (token: string | null) => {
  if (token) setAuthHeader(token);
  else { try { TransformRequestManager.removeHeader(AUTH_HEADER_ID); } catch { /* not set */ } }
};

/** Keeps the Authorization header on tiles.geopulsea.com requests in sync with the session */
function useTileAuth() {
  const [token, setToken] = useState<string | null>(() => {
    const t = getCurrentAccessToken();
    applyAuthHeader(t);
    return t;
  });
  // The header is registered whenever there's a token; tile sources mount only then, so their very
  // first requests already carry the token (a tile that got 401 is not requested again)
  const headerReady = !!token;
  // App came back with an expired token: tiles asked for before the renewal got 401 and MapLibre
  // won't ask again, so once the new token arrives the token-header sources are reloaded once.
  const staleOnResume = useRef(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      const t = getCurrentAccessToken();
      const exp = t ? tokenExpiry(t) : null;
      staleOnResume.current = !!exp && exp * 1000 - Date.now() < 60_000;
    });
    const off = onAccessTokenChange((t) => {
      // Header first, so the (reloaded) sources' next requests already carry the new token
      applyAuthHeader(t);
      if (t && staleOnResume.current) {
        staleOnResume.current = false;
        setReload((n) => n + 1);
      }
      setToken(t);
    });
    return () => { sub.remove(); off(); };
  }, []);
  return { token, headerReady, reload };
}

type VisCtx = { visibility: LayerVisibility; dp: boolean };

const isVisible = (group: string, { visibility, dp }: VisCtx) => {
  if (group === 'always') return true;
  if (group === 'dp') return dp && visibility.plu;
  return visibility[group as keyof LayerVisibility];
};

const SourceLayers = memo(function SourceLayers({
  def, vis, opacity, satellite, keySuffix, highlight,
}: { def: VectorSourceDef; vis: VisCtx; opacity: number; satellite: boolean; keySuffix: string; highlight?: HighlightPlot | null }) {
  return (
    <VectorSource
      key={`${def.id}-${keySuffix}`}
      id={def.id}
      {...(def.url ? { url: def.url } : { tiles: [`${TILE_HOST}/${def.path}/{z}/{x}/{y}`] })}
      minzoom={def.minzoom}
      maxzoom={def.maxzoom}
    >
      {def.layers.map(({ group, ...l }) => {
        let paint = l.paint as Record<string, unknown> | undefined;
        // Opacity slider drives the DP / RP fills (same as web)
        if (l.id === 'plu1_fill' || l.id === 'RP_fill') paint = { ...paint, 'fill-opacity': opacity };
        // On historical imagery the boundaries are drawn thicker (SatelliteTool.jsx)
        if (satellite && (l.id === 'all_features_outline' || l.id === 'villagesmh_outline')) {
          paint = { ...paint, 'line-width': 2, 'line-opacity': 1 };
        }
        const layout = { ...(l as { layout?: object }).layout, visibility: isVisible(group, vis) ? 'visible' : 'none' };
        return <Layer key={l.id} {...(l as any)} paint={paint} layout={layout} />;
      })}
      {/* Picked plot (Download panel) or tapped plot: light-blue fill + blue outline, on top of the plot layers.
          A plain list, not a <>…</> fragment: VectorSource gives its `source` prop to each direct child. */}
      {def.id === 'all_features_source' && highlight && [
        <Layer key="highlight_plot_fill" id="highlight_plot_fill" type="fill" source-layer="all_features" filter={plotFilter(highlight) as any}
          paint={{ 'fill-color': '#0b4aa2', 'fill-opacity': 0.12 }} />,
        <Layer key="highlight_plot_line" id="highlight_plot_line" type="line" source-layer="all_features" filter={plotFilter(highlight) as any}
          paint={{ 'line-color': '#0b4aa2', 'line-width': 2.5 }} />,
      ]}
    </VectorSource>
  );
});

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function overlayToGeoJSON(o: ToolOverlay | null): GeoJSON.FeatureCollection {
  if (!o) return EMPTY_FC;
  const features: GeoJSON.Feature[] = [];
  if (o.polygon && o.polygon.length >= 4) {
    features.push({ type: 'Feature', properties: { kind: 'polygon' }, geometry: { type: 'Polygon', coordinates: [o.polygon] } });
  }
  if (o.line && o.line.length >= 2) {
    features.push({ type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: o.line } });
  }
  if (!o.ab && !o.vertices) o.points.forEach((p) => features.push({ type: 'Feature', properties: { kind: 'point' }, geometry: { type: 'Point', coordinates: p } }));
  o.labels?.forEach((l) => features.push({ type: 'Feature', properties: { kind: 'label', text: l.text }, geometry: { type: 'Point', coordinates: l.coord } }));
  return { type: 'FeatureCollection', features };
}

function OverlayLayers({ id, overlay }: { id: string; overlay: ToolOverlay | null }) {
  const data = useMemo(() => overlayToGeoJSON(overlay), [overlay]);
  const color = overlay?.color ?? '#a855f7';
  return (
    <GeoJSONSource id={`ov-${id}`} data={data}>
      <Layer id={`ov-${id}-fill`} type="fill" filter={['==', ['get', 'kind'], 'polygon']}
        paint={{ 'fill-color': color, 'fill-opacity': 0.18 }} />
      <Layer id={`ov-${id}-casing`} type="line" filter={['==', ['get', 'kind'], 'line']}
        layout={{ 'line-join': 'round', 'line-cap': 'round' }}
        paint={{ 'line-color': '#ffffff', 'line-width': overlay?.casing ? 5.5 : 0 }} />
      <Layer id={`ov-${id}-line`} type="line" filter={['==', ['get', 'kind'], 'line']}
        paint={{ 'line-color': color, 'line-width': 2.5, ...(overlay?.dashed ? { 'line-dasharray': [2, 1] } : {}) }} />
      <Layer id={`ov-${id}-pt`} type="circle" filter={['==', ['get', 'kind'], 'point']}
        paint={{ 'circle-radius': 6, 'circle-color': color, 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' }} />
      <Layer id={`ov-${id}-label`} type="symbol" filter={['==', ['get', 'kind'], 'label']}
        layout={{ 'text-field': ['get', 'text'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, -1.4], 'text-anchor': 'bottom', 'text-allow-overlap': true }}
        paint={{ 'text-color': color, 'text-halo-color': '#ffffff', 'text-halo-width': 2 }} />
    </GeoJSONSource>
  );
}

/** Sanctioned layouts (Land Insights "View on map", design): green fill 18%, white casing 5, green outline 2.5 */
const LAYOUT_GREEN = '#16a34a';
function LayoutLayers({ shapes }: { shapes: LayoutShape[] | null }) {
  const data = useMemo<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: (shapes ?? []).map((l) => ({ type: 'Feature', properties: {}, geometry: l.geometry as GeoJSON.Geometry })),
  }), [shapes]);
  return (
    <GeoJSONSource id="layouts" data={data}>
      <Layer id="layouts-fill" type="fill" paint={{ 'fill-color': LAYOUT_GREEN, 'fill-opacity': 0.18 }} />
      <Layer id="layouts-casing" type="line" layout={{ 'line-join': 'round' }} paint={{ 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.85 }} />
      <Layer id="layouts-line" type="line" layout={{ 'line-join': 'round' }} paint={{ 'line-color': LAYOUT_GREEN, 'line-width': 2.5 }} />
      {/* A layout sent as a point: a green dot ringed in white */}
      <Layer id="layouts-point" type="circle" filter={['==', ['geometry-type'], 'Point']}
        paint={{ 'circle-radius': 6, 'circle-color': LAYOUT_GREEN, 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' }} />
    </GeoJSONSource>
  );
}

/** Where a layout's name goes: the middle of the corners of its largest ring (as the design: corners averaged) */
export function layoutLabelAt(g: LayoutShape['geometry']): [number, number] | null {
  if (g.type === 'Point') return [g.coordinates[0], g.coordinates[1]];
  const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]);
  const ring = rings.filter(Boolean).sort((a, b) => b.length - a.length)[0];
  if (!ring?.length) return null;
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}

export const OVERLAY_IDS = ['kml', 'draw', 'measure', 'slope'] as const;

type Props = {
  showUserLocation?: boolean;
  /**
   * 'compare': the copy the compare slider shows above its line. The web app (Mobilecompareslider.jsx)
   * clips only the layers from plu1_fill up to geoserver-dp-layer — DP fill/outline, RP fill/outline and
   * the DP raster — so this copy draws everything else (same basemap, history imagery, boundaries,
   * zones, contours, tool shapes), takes no touches and follows the main map's camera.
   */
  variant?: 'main' | 'compare';
  /** compare variant: camera the slider moves in step with the main map */
  compareCameraRef?: React.Ref<CameraRef>;
  /** compare variant: where the copy opens (the main map's view when compare was opened) */
  compareInitialView?: { center: [number, number]; zoom: number };
};

export function PlotMap({ showUserLocation, variant = 'main', compareCameraRef, compareInitialView }: Props) {
  const { token, headerReady, reload } = useTileAuth();
  const { isLoggedIn } = useAuth();
  const m = useMapState();
  // design: DP / regional plan layers fully solid below zoom 14, the opacity slider's value (0.7 default) from 14
  const dpOpacity = m.atDpZoom ? m.opacity : 1;
  const main = variant === 'main';

  // The native map methods (project, unproject, queryRenderedFeatures…) crash the app on Android with a
  // NullPointerException when called before the native map exists (MLRNMapView uses mapLibreMap!!).
  // So this map is registered as ready (MapContext) only on events that come from a live native map:
  // map / style loaded, the first frame after a resume (MapContext marks it not ready in the background,
  // when Android may rebuild it), a tap or a finished camera move. Unmounting forgets it, only if it is
  // still this map (another map screen may have registered its own meanwhile).
  const nativeRef = useRef<MapRef | null>(null);
  const registered = useRef<MapRef | null>(null);
  const { markMapReady, releaseMap } = m;
  const ready = useCallback(() => {
    if (!main || !nativeRef.current) return;
    registered.current = nativeRef.current;
    markMapReady(nativeRef.current);
  }, [main, markMapReady]);
  useEffect(() => {
    if (!main) return;
    const mine = registered;
    return () => releaseMap(mine.current);
  }, [main, releaseMap]);
  const satellite = !!m.waybackRelease;
  const vis: VisCtx = { visibility: m.visibility, dp: m.dpVisible };
  // The geopulsea tile sources need the login token (401 without it), so they are not mounted
  // while logged out: no failing requests. The web app shows none of these layers logged out either.
  const authed = isLoggedIn && !!token && headerReady;
  // Contours and tool overlays re-key on login so they are re-added above the tile sources
  // …and on a reload after an expired-token resume (useTileAuth), so refused tiles are asked for again
  const keySuffix = authed ? `in-${reload}` : 'out';
  // Opens where the user left it (snapshot exists only for logged-in users), else Pune
  const [initialView] = useState(() => (!main && compareInitialView)
    || getRestoredSession().camera
    || { center: [73.8567, 18.5204] as [number, number], zoom: 10, bearing: 0 });

  const onPress = async (e: any) => {
    const { lngLat, point } = e.nativeEvent as { lngLat: [number, number]; point: [number, number] };
    ready();   // a tap comes from a live native map
    // Android keeps the keyboard open on taps outside the text box: close it (and the search list)
    Keyboard.dismiss();
    events.mapTap.emit();
    // Same tap as closing the searched-place card: not a measure / elevation point either
    if (popupPressedRecently()) return;
    if (m.pressHandler.current) { m.pressHandler.current({ lngLat, point }); return; }
    if (m.blockParcelTap.current) return;
    // Same tap as a "Get report" press: no plot lookup. Checked again after the lookup,
    // in case the popup's press event arrives after the map's.
    if (popupPressedRecently()) return;
    const parcel = await m.parcelAt(point, lngLat);
    if (popupPressedRecently()) return;
    if (parcel) m.setSelectedParcel(parcel);
    // Analytics, as the web app: only taps that land on a plot (user's choice, 2026-12-23)
    if (parcel?.gut) analytics.trackPlot('plot_tap', parcel, {}, m.getZoom());
  };

  return (
    <Map
      ref={main ? nativeRef : undefined}
      onDidFinishLoadingStyle={main ? ready : undefined}
      onDidFinishLoadingMap={main ? ready : undefined}
      // Only while not ready (after a resume): not on every frame in normal use
      onDidFinishRenderingFrame={main && !m.mapReady ? ready : undefined}
      // Satellite history: "Loading imagery…" until a frame is drawn with all the new tiles
      onDidFinishRenderingFrameFully={main && m.waybackRelease && m.waybackDrawn !== m.waybackRelease ? m.markFrameDrawn : undefined}
      // Android: the default GLSurfaceView draws in its own window layer — it ignores the compare clip
      // box (overflow: hidden) and ends up behind the main map. A TextureView clips and stacks like any view.
      androidView={main ? 'surface' : 'texture'}
      style={StyleSheet.absoluteFill}
      mapStyle={BASE_STYLE as any}
      logo={false}
      // plotmitrafront hides the compass and the scale bar (index.css); the (i) attribution is hidden too (user's choice)
      attribution={false}
      compass={false}
      scaleBar={false}
      touchPitch={false}
      dragPan={main}
      touchZoom={main}
      doubleTapZoom={main && m.tool === 'none'}
      touchRotate={main}
      onPress={main ? onPress : undefined}
      onRegionDidChange={main ? (e) => {
        ready();   // a finished camera move comes from a live native map
        const { zoom, center, bearing } = e.nativeEvent;
        m.setCamera(zoom, center);
        m.viewSync.current?.({ center, zoom, bearing });
        if (isLoggedIn) updateSession({ camera: { center, zoom, bearing: bearing ?? 0 } });
      } : undefined}
      onRegionIsChanging={main ? (e) => {
        const { zoom, center, bearing } = e.nativeEvent;
        m.setCamera(zoom, center);
        m.viewSync.current?.({ center, zoom, bearing });
      } : undefined}
    >
      <Camera ref={main ? m.cameraRef : compareCameraRef} initialViewState={initialView} />

      {/* Basemaps (both mounted; only one visible, so switching is instant) */}
      {(['osm', 'satellite'] as const).map((b) => (
        <RasterSource key={b} id={`basemap-${b}`} tiles={[...BASEMAPS[b].tiles]} tileSize={256} maxzoom={BASEMAPS[b].maxzoom}>
          <Layer id={`basemap-${b}-layer`} type="raster"
            layout={{ visibility: m.basemap === b && !satellite ? 'visible' : 'none' }} />
        </RasterSource>
      ))}

      {/* Historical imagery (Satellite tool) — sits right above the basemap */}
      {satellite && (
        <RasterSource key={m.waybackRelease!} id={`wayback-${m.waybackRelease}`} tiles={waybackTiles(m.waybackRelease!)}
          tileSize={256} minzoom={1} maxzoom={19}>
          <Layer id={`wayback-${m.waybackRelease}-layer`} type="raster" afterId="basemap-satellite-layer"
            paint={{ 'raster-fade-duration': 300 }} />
        </RasterSource>
      )}

      <>
          {/* DP (plu1) and RP vectors — left out of the compare copy, like the web's scissor clip */}
          {authed && main && (
            <>
              <SourceLayers def={AUTH_SOURCES[0]} vis={vis} opacity={dpOpacity} satellite={satellite} keySuffix={keySuffix} />
              <SourceLayers def={AUTH_SOURCES[1]} vis={vis} opacity={dpOpacity} satellite={satellite} keySuffix={keySuffix} />
            </>
          )}

          {/* DP plan raster (GeoServer WMS through the backend, token in the URL), from zoom 15 */}
          {authed && token && main && (
            <RasterSource key={`dp-${token.slice(-12)}`} id="geoserver-dp-source" tiles={[DP_WMS_URL(token)]} tileSize={256}>
              {/* Below the plot boundaries, like the web app (added before all_features_fill) */}
              <Layer id="geoserver-dp-layer" type="raster" minzoom={15} beforeId="all_features_fill"
                layout={{ visibility: m.dpVisible ? 'visible' : 'none' }}
                paint={{ 'raster-opacity': dpOpacity, 'raster-fade-duration': 300 }} />
            </RasterSource>
          )}

          {authed && AUTH_SOURCES.slice(2).map((def) => (
            <SourceLayers key={def.id} def={def} vis={vis} opacity={dpOpacity} satellite={satellite} keySuffix={keySuffix}
              // Download panel's picked plot, else the tapped plot (plot card), both as a blue outline
              highlight={def.id === 'all_features_source' && main
                ? (m.highlightPlot ?? (m.tool === 'none' ? m.selectedShape?.plot ?? null : null)) : null} />
          ))}
          {/* Contours and tool overlays are re-keyed with the tile sources so that, when the
              sources remount after login, everything is re-added in this (top-most) order */}
          <SourceLayers def={CONTOUR_SOURCE} vis={vis} opacity={dpOpacity} satellite={satellite} keySuffix={keySuffix} />

          {OVERLAY_IDS.map((id) => <OverlayLayers key={`${id}-${keySuffix}`} id={id} overlay={m.overlays[id] ?? null} />)}
          {main && <LayoutLayers key={`layouts-${keySuffix}`} shapes={m.layoutShapes} />}
          {main && m.layoutShapes?.map((l, i) => {
            const at = layoutLabelAt(l.geometry);
            const point = l.geometry.type === 'Point';
            return at && (
              // A point's name sits just above its dot; an outline's in its middle
              <Marker key={`lay-${i}`} id={`layout-name-${i}`} lngLat={at} anchor={point ? 'bottom' : 'center'}>
                <View pointerEvents="none" style={[styles.layoutName, point && { marginBottom: 10 }]}><Text style={styles.layoutNameText} numberOfLines={1}>{l.name}</Text></View>
              </Marker>
            );
          })}

          {/* Slope tool: arrow following the elevation chart (web SlopeTool hover marker) */}
          {m.overlays.slope?.arrow && (
            <Marker id="slope-arrow" lngLat={m.overlays.slope.arrow.coord} anchor="center">
              <View pointerEvents="none" style={{ transform: [{ rotate: `${m.overlays.slope.arrow.bearing}deg` }] }}>
                <Svg width={36} height={36} viewBox="0 0 36 36">
                  <Circle cx={18} cy={18} r={16} fill="#fff" stroke="#004aad" strokeWidth={2.5} />
                  <Path d="M18 7 L26 24 L18 20 L10 24 Z" fill="#004aad" />
                  <Circle cx={18} cy={18} r={3} fill="#004aad" />
                </Svg>
              </View>
            </Marker>
          )}

          {/* Elevation / Measure tools: lettered points A, B, C… — the first blue, the newest red (PlotMitra Prototype v2) */}
          {(['slope', 'measure'] as const).map((id) => {
            const o = m.overlays[id];
            if (!o?.ab) return null;
            const pts = id === 'slope' ? o.points.slice(0, 2) : o.points;
            return pts.map((p, i) => {
              const last = pts.length > 1 && i === pts.length - 1;
              const letter = i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
              return (
                <Marker key={`${id}-${i}`} id={`${id}-pt-${i}`} lngLat={p} anchor="center">
                  <View pointerEvents="none" style={[styles.abPin, { backgroundColor: last ? '#e81515' : '#004aad' }]}>
                    <Text style={styles.abText}>{letter}</Text>
                  </View>
                </Marker>
              );
            });
          })}

          {/* Measure tool (PlotMitra Prototype v2): corners — the first large and filled, the rest small
              white rings — then the length / area pills on top */}
          {main && m.overlays.measure?.vertices && m.overlays.measure.points.map((p, i) => (
            <Marker key={`mv-${i}`} id={`measure-v-${i}`} lngLat={p} anchor="center">
              <View pointerEvents="none" style={i === 0
                ? [styles.mvFirst, { backgroundColor: m.overlays.measure!.color }]
                : [styles.mvDot, { borderColor: m.overlays.measure!.color }]} />
            </Marker>
          ))}
          {main && m.overlays.measure?.pills?.map((l, i) => {
            const c = m.overlays.measure!.color;
            return (
              <Marker key={`mp-${i}`} id={`measure-p-${i}`} lngLat={l.coord} anchor="center">
                <View pointerEvents="none" style={[l.solid ? styles.mPillSolid : styles.mPill, l.solid ? { backgroundColor: c } : { borderColor: c }]}>
                  <Text style={[l.solid ? styles.mPillSolidText : styles.mPillText, !l.solid && { color: c }]}>{l.text}</Text>
                </View>
              </Marker>
            );
          })}

          {m.selectedParcel && m.tool === 'none' && (
            <Marker id="parcel-dot" lngLat={[m.selectedParcel.coordinates.lng, m.selectedParcel.coordinates.lat]} anchor="center">
              <View style={styles.parcelDot} />
            </Marker>
          )}

          {/* Download panel's picked plot: blue dot in the middle of its outline */}
          {main && m.highlightPlot && (
            <Marker id="highlight-dot" lngLat={m.highlightPlot.coord} anchor="center">
              <View pointerEvents="none" style={styles.highlightDot} />
            </Marker>
          )}

          {m.searchMarker?.pin && (
            <Marker key={`pin-${m.searchMarker.coord.join(',')}`} id="select-pin" lngLat={m.searchMarker.coord} anchor="bottom">
              <Svg width={27} height={41} viewBox="0 0 27 41">
                <Path d="M13.5 0C6.04 0 0 6.04 0 13.5 0 23.6 13.5 41 13.5 41S27 23.6 27 13.5C27 6.04 20.96 0 13.5 0z" fill={m.searchMarker.color} />
                <Circle cx={13.5} cy={13.5} r={5.5} fill="#fff" />
              </Svg>
            </Marker>
          )}

          {/* Searched place: a tap anywhere on the card closes it (a Marker takes one tap for the whole
              card, see ParcelMapPopup); the ✕ shows that it can be closed */}
          {m.searchMarker && !m.searchMarker.pin && (
            <Marker id="search-pin" lngLat={m.searchMarker.coord} anchor="bottom"
              onPress={main ? () => { markPopupPress(); m.setSearchMarker(null); } : undefined}>
              <View style={styles.pinWrap}>
                <View style={styles.pinCard} accessibilityRole="button" accessibilityLabel={`Close ${m.searchMarker.title}`}>
                  <View style={styles.pinTexts}>
                    <Text style={styles.pinTitle} numberOfLines={1}>{m.searchMarker.title}</Text>
                    {!!m.searchMarker.subtitle && <Text style={styles.pinSub} numberOfLines={1}>{m.searchMarker.subtitle}</Text>}
                  </View>
                  <View style={styles.pinClose}><X size={11} color="#4b5563" strokeWidth={2.5} /></View>
                </View>
                {/* Design: 14px dot, 3px white border, soft 6px halo in the dot's colour */}
                <View style={[styles.pin, { backgroundColor: m.searchMarker.color, boxShadow: `0px 0px 0px 6px ${m.searchMarker.color}33` }]} />
              </View>
            </Marker>
          )}

          {showUserLocation && <NativeUserLocation />}
      </>
    </Map>
  );
}

const styles = StyleSheet.create({
  // Sanctioned layout's name on the map (design: #15803d, 11 bold white, 2/7, radius 6)
  layoutName: { backgroundColor: '#15803d', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, boxShadow: '0px 2px 6px rgba(0,0,0,0.25)' },
  layoutNameText: { fontSize: 11, fontFamily: fonts.bold, color: '#fff' },
  highlightDot: {
    width: 14, height: 14, borderRadius: 7, backgroundColor: '#0b4aa2', borderWidth: 2.5, borderColor: '#fff',
    elevation: 4, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 1 },
  },
  // Brand blue, like the plot card and the outline (was purple)
  parcelDot: {
    width: 16, height: 16, borderRadius: 8, backgroundColor: '#0b4aa2',
    borderWidth: 3, borderColor: '#fff', elevation: 4,
  },
  // Design: white pill (name in blue) 4px above the dot; room around it so the dot's halo isn't cut off
  pinWrap: { alignItems: 'center', gap: 4, padding: 6 },
  pinCard: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4,
    maxWidth: 240, boxShadow: '0px 4px 10px rgba(20,24,40,0.18)',
  },
  pinTexts: { flexShrink: 1 },
  pinClose: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  pinTitle: { fontSize: 12, fontFamily: fonts.bold, color: '#004aad' },
  pinSub: { fontSize: 11, color: '#6b7280', marginTop: 2 },
  pin: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: '#fff' },
  abPin: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center',
    elevation: 4, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 1 },
  },
  abText: { fontSize: 11, fontFamily: fonts.bold, color: '#fff', includeFontPadding: false },
  mvFirst: {
    width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: '#fff',
    elevation: 3, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 },
  },
  mvDot: {
    width: 12, height: 12, borderRadius: 6, borderWidth: 2, backgroundColor: '#fff',
    elevation: 3, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 },
  },
  mPill: { backgroundColor: '#fff', borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, elevation: 2 },
  mPillText: { fontSize: 9, fontFamily: fonts.bold, includeFontPadding: false },
  mPillSolid: { borderRadius: 4, paddingHorizontal: 7, paddingVertical: 3, elevation: 3 },
  mPillSolidText: { fontSize: 11, fontFamily: fonts.bold, color: '#fff', includeFontPadding: false },
});
