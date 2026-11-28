import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
} from '@maplibre/maplibre-react-native';
import { getCurrentAccessToken, onAccessTokenChange } from '@/lib/storage';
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
import { useMapState, type ToolOverlay } from './MapContext';

const AUTH_HEADER_ID = 'pm-tiles-auth';

/** Keeps the Authorization header on tiles.geopulsea.com requests in sync with the session */
function useTileAuth() {
  const [token, setToken] = useState<string | null>(getCurrentAccessToken());
  // True once the header is registered; tile sources mount only after that, so their very
  // first requests already carry the token (a tile that got 401 is not requested again)
  const [headerReady, setHeaderReady] = useState(false);
  useEffect(() => onAccessTokenChange(setToken), []);
  useEffect(() => {
    if (token) {
      // Same id → updated in place on refresh, so the sources need no remount
      TransformRequestManager.addHeader({
        id: AUTH_HEADER_ID,
        match: 'tiles\\.geopulsea\\.com',
        name: 'Authorization',
        value: `Bearer ${token}`,
      });
      setHeaderReady(true);
    } else {
      try { TransformRequestManager.removeHeader(AUTH_HEADER_ID); } catch { /* not set */ }
      setHeaderReady(false);
    }
  }, [token]);
  return { token, headerReady };
}

type VisCtx = { visibility: LayerVisibility; dp: boolean };

const isVisible = (group: string, { visibility, dp }: VisCtx) => {
  if (group === 'always') return true;
  if (group === 'dp') return dp && visibility.plu;
  return visibility[group as keyof LayerVisibility];
};

const SourceLayers = memo(function SourceLayers({
  def, vis, opacity, satellite, keySuffix,
}: { def: VectorSourceDef; vis: VisCtx; opacity: number; satellite: boolean; keySuffix: string }) {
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
  o.points.forEach((p) => features.push({ type: 'Feature', properties: { kind: 'point' }, geometry: { type: 'Point', coordinates: p } }));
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

export const OVERLAY_IDS = ['kml', 'draw', 'measure', 'slope'] as const;

type Props = { showUserLocation?: boolean };

export function PlotMap({ showUserLocation }: Props) {
  const { token, headerReady } = useTileAuth();
  const { isLoggedIn } = useAuth();
  const m = useMapState();
  const main = true;
  const satellite = !!m.waybackRelease;
  const vis: VisCtx = { visibility: m.visibility, dp: m.dpVisible };
  // The geopulsea tile sources need the login token (401 without it), so they are not mounted
  // while logged out: no failing requests. The web app shows none of these layers logged out either.
  const authed = isLoggedIn && !!token && headerReady;
  // Contours and tool overlays re-key on login so they are re-added above the tile sources
  const keySuffix = authed ? 'in' : 'out';

  const onPress = async (e: any) => {
    const { lngLat, point } = e.nativeEvent as { lngLat: [number, number]; point: [number, number] };
    if (m.pressHandler.current) { m.pressHandler.current({ lngLat, point }); return; }
    if (m.blockParcelTap.current) return;
    const parcel = await m.parcelAt(point, lngLat);
    if (parcel) m.setSelectedParcel(parcel);
  };

  return (
    <Map
      ref={main ? m.mapRef : undefined}
      style={StyleSheet.absoluteFill}
      mapStyle={BASE_STYLE as any}
      logo={false}
      attribution={main}
      attributionPosition={{ bottom: 70, right: 8 }}
      compass={main}
      compassPosition={{ top: 330, right: 12 }}
      scaleBar={main}
      scaleBarPosition={{ bottom: 70, left: 8 }}
      touchPitch={false}
      dragPan={main}
      touchZoom={main}
      doubleTapZoom={main && m.tool === 'none'}
      touchRotate={main}
      onPress={main ? onPress : undefined}
      onRegionDidChange={main ? (e) => {
        const { zoom, center, bearing } = e.nativeEvent;
        m.setCamera(zoom, center);
        m.viewSync.current?.({ center, zoom, bearing });
      } : undefined}
      onRegionIsChanging={main ? (e) => {
        const { zoom, center, bearing } = e.nativeEvent;
        m.setCamera(zoom, center);
        m.viewSync.current?.({ center, zoom, bearing });
      } : undefined}
    >
      <Camera ref={main ? m.cameraRef : undefined} initialViewState={{ center: [73.8567, 18.5204], zoom: 10 }} />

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

      {main && (
        <>
          {authed && (
            <>
              <SourceLayers def={AUTH_SOURCES[0]} vis={vis} opacity={m.opacity} satellite={satellite} keySuffix={keySuffix} />
              <SourceLayers def={AUTH_SOURCES[1]} vis={vis} opacity={m.opacity} satellite={satellite} keySuffix={keySuffix} />
            </>
          )}

          {/* DP plan raster (GeoServer WMS through the backend, token in the URL), from zoom 15 */}
          {authed && token && (
            <RasterSource key={`dp-${token.slice(-12)}`} id="geoserver-dp-source" tiles={[DP_WMS_URL(token)]} tileSize={256}>
              {/* Below the plot boundaries, like the web app (added before all_features_fill) */}
              <Layer id="geoserver-dp-layer" type="raster" minzoom={15} beforeId="all_features_fill"
                layout={{ visibility: m.dpVisible ? 'visible' : 'none' }}
                paint={{ 'raster-opacity': m.opacity, 'raster-fade-duration': 300 }} />
            </RasterSource>
          )}

          {authed && AUTH_SOURCES.slice(2).map((def) => (
            <SourceLayers key={def.id} def={def} vis={vis} opacity={m.opacity} satellite={satellite} keySuffix={keySuffix} />
          ))}
          {/* Contours and tool overlays are re-keyed with the tile sources so that, when the
              sources remount after login, everything is re-added in this (top-most) order */}
          <SourceLayers def={CONTOUR_SOURCE} vis={vis} opacity={m.opacity} satellite={satellite} keySuffix={keySuffix} />

          {OVERLAY_IDS.map((id) => <OverlayLayers key={`${id}-${keySuffix}`} id={id} overlay={m.overlays[id] ?? null} />)}

          {m.selectedParcel && m.tool === 'none' && (
            <Marker id="parcel-dot" lngLat={[m.selectedParcel.coordinates.lng, m.selectedParcel.coordinates.lat]} anchor="center">
              <View style={styles.parcelDot} />
            </Marker>
          )}

          {m.searchMarker && (
            <Marker id="search-pin" lngLat={m.searchMarker.coord} anchor="bottom">
              <View style={styles.pinWrap}>
                <View style={styles.pinCard}>
                  <Text style={styles.pinTitle} numberOfLines={1}>{m.searchMarker.title}</Text>
                  {!!m.searchMarker.subtitle && <Text style={styles.pinSub} numberOfLines={1}>{m.searchMarker.subtitle}</Text>}
                </View>
                <View style={[styles.pin, { backgroundColor: m.searchMarker.color }]} />
              </View>
            </Marker>
          )}

          {showUserLocation && <NativeUserLocation />}
        </>
      )}
    </Map>
  );
}

const styles = StyleSheet.create({
  parcelDot: {
    width: 16, height: 16, borderRadius: 8, backgroundColor: '#a855f7',
    borderWidth: 3, borderColor: '#fff', elevation: 4,
  },
  pinWrap: { alignItems: 'center' },
  pinCard: {
    backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8,
    maxWidth: 240, elevation: 6, marginBottom: 6,
  },
  pinTitle: { fontSize: 13, fontWeight: '700', color: '#111827' },
  pinSub: { fontSize: 11, color: '#6b7280', marginTop: 2 },
  pin: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: '#fff', elevation: 4 },
});
