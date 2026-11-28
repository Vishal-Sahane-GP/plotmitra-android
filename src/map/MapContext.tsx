import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CameraRef, MapRef } from '@maplibre/maplibre-react-native';
import type { Parcel, PlaceSelection } from '@/lib/types';
import { DEFAULT_VISIBILITY, OVERLAY_KEYS, type Basemap, type LayerVisibility } from './layers';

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
};

export type SearchMarker = { coord: [number, number]; title: string; subtitle?: string; color: string };

type MapState = {
  mapRef: React.RefObject<MapRef | null>;
  cameraRef: React.RefObject<CameraRef | null>;

  /** Called on every camera frame: updates refs only, so panning doesn't re-render the app */
  setCamera: (zoom: number, center: [number, number]) => void;
  getCenter: () => [number, number];
  /** zoom >= 15 (plot level); changes only when that line is crossed */
  atPlotZoom: boolean;

  basemap: Basemap;
  setBasemap: (b: Basemap) => void;
  visibility: LayerVisibility;
  setLayer: (key: keyof LayerVisibility, on: boolean) => void;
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
  /** Called on every camera frame (compare slider keeps its second map in step) */
  viewSync: React.RefObject<((v: { center: [number, number]; zoom: number; bearing: number }) => void) | null>;

  selectedParcel: Parcel | null;
  setSelectedParcel: (p: Parcel | null) => void;

  overlays: Record<string, ToolOverlay | null>;
  setOverlay: (key: string, o: ToolOverlay | null) => void;
  searchMarker: SearchMarker | null;
  setSearchMarker: (m: SearchMarker | null) => void;
  waybackRelease: string | null;
  setWaybackRelease: (r: string | null) => void;

  flyTo: (center: [number, number], zoom?: number, duration?: number) => void;
  fitBounds: (sw: [number, number], ne: [number, number]) => void;
  getZoom: () => number;
  goToPlace: (p: PlaceSelection) => void;
  /** Parcel attributes under a screen point (all_features / villagesmh / authorities) */
  parcelAt: (point: [number, number], lngLat: [number, number]) => Promise<Parcel | null>;
  project: (c: [number, number]) => Promise<[number, number] | null>;
};

const Ctx = createContext<MapState | null>(null);
// Live zoom, rounded to 0.1, in its own context so only the small zoom badge re-renders while the map moves
const ZoomCtx = createContext(10);
export const PLOT_ZOOM = 15;

const str = (v: unknown) => (v == null ? null : String(v).trim() || null);

export function MapProvider({ children }: { children: ReactNode }) {
  const mapRef = useRef<MapRef | null>(null);
  const cameraRef = useRef<CameraRef | null>(null);
  const pressHandler = useRef<((e: MapPress) => void) | null>(null);
  const blockParcelTap = useRef(false);
  const viewSync = useRef<((v: { center: [number, number]; zoom: number; bearing: number }) => void) | null>(null);
  const zoomRef = useRef(10);
  const centerRef = useRef<[number, number]>([73.8567, 18.5204]);

  const [liveZoom, setLiveZoom] = useState(10);
  const [atPlotZoom, setAtPlotZoom] = useState(false);
  const [basemap, setBasemap] = useState<Basemap>('osm');
  const [visibility, setVisibility] = useState<LayerVisibility>(DEFAULT_VISIBILITY);
  const [dpVisible, setDpVisible] = useState(true);
  const [opacity, setOpacity] = useState(0.7);
  const [tool, setTool] = useState<Tool>('none');
  const [selectedParcel, setSelectedParcel] = useState<Parcel | null>(null);
  const [overlays, setOverlays_] = useState<Record<string, ToolOverlay | null>>({});
  const [searchMarker, setSearchMarker] = useState<SearchMarker | null>(null);
  const [waybackRelease, setWaybackRelease] = useState<string | null>(null);

  const setCamera = useCallback((z: number, c: [number, number]) => {
    zoomRef.current = z;
    centerRef.current = c;
    setLiveZoom(Math.round(z * 10) / 10);   // same value → no re-render
    setAtPlotZoom(z >= PLOT_ZOOM);
  }, []);
  const getZoom = useCallback(() => zoomRef.current, []);
  const getCenter = useCallback(() => centerRef.current, []);

  const setLayer = useCallback((key: keyof LayerVisibility, on: boolean) => {
    setVisibility((v) => ({ ...v, [key]: on }));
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
    setSearchMarker({
      coord: p.center, color: '#ef4444', title: p.name,
      subtitle: [p.properties?.taluka && `Taluka ${p.properties.taluka}`, p.properties?.district && `District ${p.properties.district}`]
        .filter(Boolean).join(' · ') || undefined,
    });
  }, [flyTo]);

  const parcelAt = useCallback(async (point: [number, number], lngLat: [number, number]): Promise<Parcel | null> => {
    const map = mapRef.current;
    if (!map) return null;
    const [plots, villages, auth] = await Promise.all([
      map.queryRenderedFeatures(point, { layers: ['all_features_fill'] }).catch(() => []),
      map.queryRenderedFeatures(point, { layers: ['villagesmh_fill'] }).catch(() => []),
      map.queryRenderedFeatures(point, { layers: ['authorities'] }).catch(() => []),
    ]);
    const p = (plots[0]?.properties ?? {}) as Record<string, unknown>;
    const vp = villages[0]?.properties as Record<string, unknown> | undefined;
    const ap = auth[0]?.properties as Record<string, unknown> | undefined;
    return {
      gut: str(p.guts),
      village: str(p.villages),
      taluka: str(p.talukas),
      district: str(p.districts),
      villageEn: str(vp?.village) || str(p.villages),
      talukaEn: str(vp?.taluka) || str(p.talukas),
      districtEn: str(vp?.district) || str(p.districts),
      coordinates: { lng: lngLat[0], lat: lngLat[1] },
      authority: ap ? { name: str(ap.name), category: str(ap.category), district: str(ap.district) } : null,
    };
  }, []);

  const project = useCallback(async (c: [number, number]) => {
    try { return (await mapRef.current?.project(c)) ?? null; } catch { return null; }
  }, []);

  const value = useMemo<MapState>(() => ({
    mapRef, cameraRef, setCamera, getCenter, atPlotZoom,
    basemap, setBasemap, visibility, setLayer, setOverlays, dpVisible, setDpVisible, opacity, setOpacity,
    tool, setTool, claimPress, pressHandler, blockParcelTap, viewSync,
    selectedParcel, setSelectedParcel,
    overlays, setOverlay, searchMarker, setSearchMarker, waybackRelease, setWaybackRelease,
    flyTo, fitBounds, getZoom, goToPlace, parcelAt, project,
  }), [setCamera, getCenter, atPlotZoom, basemap, visibility, setLayer, setOverlays, dpVisible, opacity, tool, claimPress,
    selectedParcel, overlays, setOverlay, searchMarker, waybackRelease, flyTo, fitBounds, getZoom, goToPlace, parcelAt, project]);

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
