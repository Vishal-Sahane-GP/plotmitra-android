import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import {
  Camera, GeoJSONSource, Layer, Map as MapLibre, VectorSource, type CameraRef, type MapRef,
} from '@maplibre/maplibre-react-native';
import { GLYPHS, TILE_HOST } from '@/map/layers';
import { useMapState } from '@/map/MapContext';
import { fonts } from '@/lib/fonts';
import type { Governance } from '@/lib/governance';
import type { Parcel } from '@/lib/types';

// "Who governs this land?" sheet (design screenshot): the governing body's boundary filling the box (dashed line,
// light fill, its short name just inside its top-left corner) and the plot in yellow with "Gut 260" under it.
// A small map that takes no touches, on the same geopulsea tiles as the main map (the tile login header is
// app-wide, set by the main map). The plot is drawn at its real position (user's choice, 2026-12-15).
// The complete boundary is always shown (user's choice, 2026-12-15). Steps, on the map's fully drawn frames:
// 1. fit what is drawn of the boundary; 2. check the box edges: if the boundary still reaches one, part of it
// was off screen (never drawn), so zoom out and fit again; 3. measure the gut and enlarge it (near the boundary
// line only as much as fits before the line); 4. place the two labels; then show the box.
// Rural plots: the village is found by the plot's position in the village tiles, not by its name, because a plot
// opened from search can carry Marathi names while the tiles hold English ones (e.g. सोहाळे vs Sohale).

const STYLE = {
  version: 8 as const,
  glyphs: GLYPHS,
  sources: {},
  layers: [{ id: 'background', type: 'background' as const, paint: { 'background-color': '#f5f7fa' } }],
};

/** Opening zoom by size of the body: far enough out that most boundaries are whole from the start */
const START_ZOOM: Record<string, number> = { 'Municipal Corporation': 10, 'Municipal Council': 11, 'Nagar Panchayat': 11.5 };
const VILLAGE_ZOOM = 11.5;
/** The boundary tiles start at zoom 10: never further out */
const MIN_ZOOM = 10;
/** Zoom-outs tried when the boundary still reaches the box edge */
const MAX_ZOOM_OUTS = 4;
/** Width (px) of the strips along the box edges checked for the boundary */
const EDGE = 2;
/** Least distance (px) from the plot's centre to the box edges when the boundary can't fit (bottom: the label) */
const GUT_MARGIN = { x: 50, top: 24, bottom: 40 };

const BOX_H = 160;
/** Even margin around the fitted boundary (design: it fills the box) */
const PAD = { top: 18, right: 20, bottom: 18, left: 20 };
const PLOT = '#facc15';
const PLOT_LINE = '#1f2937';
/** Drawn size of the gut (px across) and the most it is enlarged */
const PLOT_PX = 26;
const MAX_SCALE = 400;
/** Gap (px) kept between the enlarged gut and the boundary line */
const BORDER_GAP = 3;
/** Sizes (px) tried for a gut near the boundary line, largest first; the last is the least it is drawn */
const NEAR_LINE_PX = [22, 18, 14, 10];
/** Wait for the map to draw a camera change before checking / measuring / placing (it may send no new frame) */
const SETTLE_MS = 150;
/** After a zoom-out: the new tiles' full frame normally comes first; this is only the fallback */
const ZOOM_OUT_MS = 900;
/** Village not found under the plot by then: fall back to its name */
const PROBE_MS = 2000;
/** Retry of the village lookup when no new frame comes */
const PROBE_RETRY_MS = 400;
/** Matches no feature: the village boundary stays hidden until the village is known */
const NO_VILLAGE: any = ['==', ['get', 'village'], '\u0000'];

type Pt = [number, number];
type Labels = { area: { x: number; y: number } | null; gut: { x: number; y: number } };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function GovernsMiniMap({ gov, parcel, onVillage }: {
  gov: Governance; parcel: Parcel;
  /** The village's name as the tiles have it (English), once found under the plot */
  onVillage?: (name: string) => void;
}) {
  const m = useMapState();
  const mapRef = useRef<MapRef | null>(null);
  const camRef = useRef<CameraRef | null>(null);
  const b = gov.boundary;
  const { lng, lat } = parcel.coordinates;
  const center: Pt = [lng, lat];
  const ring = m.selectedShape?.key === parcel ? m.selectedShape.ring ?? null : null;
  const hasRing = !!ring && ring.length >= 3;
  // Rural: the village boundary; it is looked up under the plot (see above), the parcel's names are the fallback
  const rural = !gov.urban;
  const hasBoundary = rural || b?.kind === 'authority';
  const [vill, setVill] = useState<{ village: string; taluka: string | null } | null>(null);
  // When the village lookup began (set on mount)
  const probeFrom = useRef(0);
  useEffect(() => { probeFrom.current = Date.now(); }, []);

  // The gut's real outline, enlarged around its centre to about PLOT_PX across (design: the plot stays visible
  // next to a whole village or town; at true scale a 0.42 ha gut is ~5 px). null until measured; plots without
  // an outline show a dot instead.
  const [scale, setScale] = useState<number | null>(null);
  // Label positions in the box (px), set once the view is final
  const [labels, setLabels] = useState<Labels | null>(null);
  // The box shows the map only once it is final, so the views in between are not seen
  const [settled, setSettled] = useState(false);
  // fit → check (whole boundary in the box? else zoom out and fit again) → measure → done
  const step = useRef<'fit' | 'check' | 'measure' | 'done'>('fit');
  /** When the step began: frames drawn before a camera change has taken effect are ignored */
  const stepAt = useRef(0);
  const zoomOuts = useRef(0);
  const busy = useRef(false);
  // Boundary never drawn (e.g. its names not found in the tiles) or very slow: go on with what there is
  const runRef = useRef<() => void>(() => {});
  useEffect(() => {
    const t = setTimeout(() => {
      if (step.current === 'fit' || step.current === 'check') { step.current = 'measure'; stepAt.current = 0; runRef.current(); }
      else setSettled(true);
    }, 4000);
    return () => clearTimeout(t);
  }, []);
  const boxW = useRef(0);
  const onLayout = (e: LayoutChangeEvent) => { boxW.current = e.nativeEvent.layout.width; };

  const mid = useMemo<Pt>(() => {
    if (!ring || ring.length < 3) return [lng, lat];
    return [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
  }, [ring, lng, lat]);
  const shapeAt = (k: number): Pt[] => (ring ?? []).map(([x, y]) => [mid[0] + (x - mid[0]) * k, mid[1] + (y - mid[1]) * k]);

  const plot = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    if (ring && ring.length >= 3) {
      if (scale != null) {   // not measured yet: nothing (no jump)
        const big = ring.map(([x, y]) => [mid[0] + (x - mid[0]) * scale, mid[1] + (y - mid[1]) * scale]);
        features.push({ type: 'Feature', properties: { kind: 'shape' }, geometry: { type: 'Polygon', coordinates: [[...big, big[0]]] } });
      }
    } else {
      features.push({ type: 'Feature', properties: { kind: 'dot' }, geometry: { type: 'Point', coordinates: [lng, lat] } });
    }
    return { type: 'FeatureCollection', features };
  }, [ring, scale, mid, lng, lat]);

  const filter: any = !rural && b?.kind === 'authority'
    ? ['all', ['==', ['get', 'name'], b.name], ['==', ['get', 'category'], b.category]]
    : !vill ? NO_VILLAGE
    : vill.taluka
      ? ['all', ['==', ['get', 'village'], vill.village], ['==', ['get', 'taluka'], vill.taluka]]
      : ['==', ['get', 'village'], vill.village];
  const source = !rural ? { path: 'maharashtra_authorities', layer: 'maharashtra_authorities', min: 10, max: 22 }
    : { path: 'villagesmh', layer: 'villagesmh', min: 10, max: 15 };
  const startZoom = !rural && b?.kind === 'authority' ? START_ZOOM[b.category] ?? 11 : VILLAGE_ZOOM;
  const short = rural && vill ? `${vill.village} GP` : gov.short;

  /** The boundary's top-left corner (lng/lat), for its name label */
  const corner = useRef<Pt | null>(null);

  /** Step 3: the boundary's name just inside its top-left corner, "Gut 260" centred under the plot; then show */
  const place = async (k: number) => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const W = boxW.current || 320;
      const shape = hasRing ? shapeAt(k) : [center];
      const px = await Promise.all(shape.map((p) => map.project(p)));
      const xs = px.map((p) => p[0]); const ys = px.map((p) => p[1]);
      const bottom = Math.max(...ys) + (hasRing ? 0 : 7);   // a dot: under its 6 px radius
      const gut = { x: clamp((Math.min(...xs) + Math.max(...xs)) / 2, 40, W - 40), y: clamp(bottom + 3, 4, BOX_H - 18) };
      let area: Labels['area'] = null;
      if (corner.current) {
        const [cx, cy] = await map.project(corner.current);
        area = { x: clamp(cx + 12, 8, W - 90), y: clamp(cy + 10, 6, BOX_H - 20) };
      }
      setLabels({ area, gut });
    } catch { /* map gone: no labels */ }
    setSettled(true);
  };

  const goTo = (next: typeof step.current, wait: number) => {
    step.current = next;
    stepAt.current = Date.now();
    setTimeout(() => { runRef.current(); }, wait);
  };

  /** Steps fit / check / measure, run on each fully drawn frame (and after each camera change) until done */
  const run = async () => {
    const map = mapRef.current;
    if (!map || step.current === 'done' || busy.current) return;
    // A frame from before the last camera change: wait for the next one (or the timer)
    if (Date.now() - stepAt.current < SETTLE_MS) return;
    busy.current = true;
    try {
      if (step.current === 'fit') {
        if (!hasBoundary) { step.current = 'measure'; }
        else if (rural && !vill) {
          // The village under the plot (an invisible layer of all villages), then the boundary is drawn and fitted
          const [x, y] = await map.project(center);
          const hit = await map.queryRenderedFeatures([[x - 2, y - 2], [x + 2, y + 2]], { layers: ['gov-village-probe'] });
          const pr: any = hit[0]?.properties ?? {};
          const name = typeof pr.village === 'string' ? pr.village.trim() : '';
          if (name) {
            setVill({ village: name, taluka: typeof pr.taluka === 'string' && pr.taluka.trim() ? pr.taluka.trim() : null });
            onVillage?.(name);
          } else if (Date.now() - probeFrom.current > PROBE_MS && b?.kind === 'village') {
            setVill({ village: b.village, taluka: b.taluka });
          }
          // The next frame (new filter or loaded tiles) goes on; this timer if none comes
          goTo('fit', name ? SETTLE_MS : PROBE_RETRY_MS);
          return;
        } else {
          // Fit what is drawn of the boundary (its pieces from every tile on screen)
          const fs = await map.queryRenderedFeatures({ layers: ['gov-boundary-fill'] });
          const pts: Pt[] = [];
          const walk = (c: any) => { if (typeof c[0] === 'number') pts.push([c[0], c[1]]); else c.forEach(walk); };
          fs.forEach((f) => { const g = f.geometry as any; if (g?.coordinates) walk(g.coordinates); });
          if (pts.length < 3) return;   // not drawn yet: the next full frame tries again
          const lngs = [...pts.map((p) => p[0]), lng]; const lats = [...pts.map((p) => p[1]), lat];
          const minLng = Math.min(...lngs); const maxLat = Math.max(...lats);
          // Top-left on screen: least (distance from the left + distance from the top), east-west shrunk by latitude
          const k = Math.cos((lat * Math.PI) / 180);
          corner.current = pts.reduce((best, p) =>
            ((p[0] - minLng) * k + (maxLat - p[1]) < (best[0] - minLng) * k + (maxLat - best[1]) ? p : best), pts[0]);
          camRef.current?.fitBounds([minLng, Math.min(...lats), Math.max(...lngs), maxLat], { padding: PAD, duration: 0 });
          goTo('check', SETTLE_MS);
          return;
        }
      }
      if (step.current === 'check') {
        // Whole boundary in the box? Part of it off screen was never drawn, so the fit above missed it: then it
        // still reaches an edge of the box. Zoom out one step and fit again (not past the tiles' first zoom).
        const W = boxW.current || 320;
        const strips: [Pt, Pt][] = [[[0, 0], [W, EDGE]], [[0, BOX_H - EDGE], [W, BOX_H]], [[0, 0], [EDGE, BOX_H]], [[W - EDGE, 0], [W, BOX_H]]];
        const hits = await Promise.all(strips.map((r) => map.queryRenderedFeatures(r, { layers: ['gov-boundary-fill', 'gov-boundary-line'] })));
        const zoom = await map.getZoom();
        if (hits.some((h) => h.length) && zoomOuts.current < MAX_ZOOM_OUTS && zoom > MIN_ZOOM + 0.05) {
          zoomOuts.current += 1;
          const c = await map.getCenter();
          camRef.current?.jumpTo({ center: c, zoom: Math.max(MIN_ZOOM, zoom - 1) });
          goTo('fit', ZOOM_OUT_MS);
          return;
        }
        // Still too big for the box at the widest zoom (e.g. Pune Municipal Corporation): the fit centred the
        // boundary, which can leave a plot near its edge outside the box. Slide the map (same zoom) so the plot
        // is inside, with room for its "Gut 260" label; that part of the boundary is cut off instead.
        if (hits.some((h) => h.length)) {
          const [gx, gy] = await map.project(mid);
          const dx = gx < GUT_MARGIN.x ? gx - GUT_MARGIN.x : gx > W - GUT_MARGIN.x ? gx - (W - GUT_MARGIN.x) : 0;
          const dy = gy < GUT_MARGIN.top ? gy - GUT_MARGIN.top : gy > BOX_H - GUT_MARGIN.bottom ? gy - (BOX_H - GUT_MARGIN.bottom) : 0;
          if (dx || dy) {
            const c = await map.unproject([W / 2 + dx, BOX_H / 2 + dy]);
            camRef.current?.jumpTo({ center: c, zoom });
            goTo('measure', SETTLE_MS);
            return;
          }
        }
        step.current = 'measure';
      }
      // measure (once)
      step.current = 'done';
      if (!hasRing) { setTimeout(() => place(1), 0); return; }
      const px = await Promise.all(ring!.map((p) => map.project(p)));
      const xs = px.map((p) => p[0]); const ys = px.map((p) => p[1]);
      const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      let target = PLOT_PX;
      if (hasBoundary && size > 0 && size < PLOT_PX) {
        // Near the boundary line: enlarged only as much as fits before the line (the plot stays on its side),
        // never below the last size so it stays visible
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2; const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const free = async (px2: number) => {
          const r = px2 / 2 + BORDER_GAP;
          return !(await map.queryRenderedFeatures([[cx - r, cy - r], [cx + r, cy + r]], { layers: ['gov-boundary-line'] })).length;
        };
        if (!(await free(PLOT_PX))) {
          target = NEAR_LINE_PX[NEAR_LINE_PX.length - 1];
          for (const t2 of NEAR_LINE_PX) { if (await free(t2)) { target = t2; break; } }
        }
      }
      const want = size > 0 && size < target ? Math.min(target / size, MAX_SCALE) : 1;
      setScale(want);
      setTimeout(() => place(want), SETTLE_MS);
    } catch {
      // Map gone, or the measuring failed: the gut at true size rather than nothing
      if (step.current === 'done') { setScale((v) => v ?? 1); setSettled(true); }
    } finally {
      busy.current = false;
    }
  };

  useEffect(() => { runRef.current = run; });

  const gutText = parcel.gut ? `Gut ${parcel.gut}` : '';
  return (
    <View style={s.box} onLayout={onLayout}>
      <MapLibre
        ref={mapRef}
        style={[StyleSheet.absoluteFill, { opacity: settled ? 1 : 0 }]}
        // A TextureView clips to the rounded box and stacks like any view (see PlotMap's compare copy)
        androidView="texture"
        mapStyle={STYLE as any}
        logo={false} attribution={false} compass={false} scaleBar={false}
        dragPan={false} touchZoom={false} doubleTapZoom={false} touchRotate={false} touchPitch={false}
        onDidFinishRenderingFrameFully={run}
      >
        <Camera ref={camRef} initialViewState={{ center, zoom: startZoom }} minZoom={10} />
        {hasBoundary && (
          <VectorSource id="gov-boundary" tiles={[`${TILE_HOST}/${source.path}/{z}/{x}/{y}`]} minzoom={source.min} maxzoom={source.max}>
            {[
              // Rural: every village, not seen (same colour as the background, almost clear), only to find the one
              // under the plot
              ...(rural ? [<Layer key="probe" id="gov-village-probe" type="fill" source-layer={source.layer}
                paint={{ 'fill-color': '#f5f7fa', 'fill-opacity': 0.01 }} />] : []),
              <Layer key="fill" id="gov-boundary-fill" type="fill" source-layer={source.layer} filter={filter}
                paint={{ 'fill-color': gov.bg, 'fill-opacity': 0.85 }} />,
              // Design: even dashes, about 7 px on / 5 px off at this width
              <Layer key="line" id="gov-boundary-line" type="line" source-layer={source.layer} filter={filter}
                layout={{ 'line-join': 'round' }}
                paint={{ 'line-color': gov.c, 'line-width': 2, 'line-dasharray': [3.5, 2.5] }} />,
            ]}
          </VectorSource>
        )}
        <GeoJSONSource id="gov-plot" data={plot}>
          <Layer id="gov-plot-fill" type="fill" filter={['==', ['get', 'kind'], 'shape']}
            paint={{ 'fill-color': PLOT, 'fill-opacity': 1 }} />
          <Layer id="gov-plot-line" type="line" filter={['==', ['get', 'kind'], 'shape']}
            paint={{ 'line-color': PLOT_LINE, 'line-width': 1.5 }} />
          <Layer id="gov-plot-dot" type="circle" filter={['==', ['get', 'kind'], 'dot']}
            paint={{ 'circle-radius': 6, 'circle-color': PLOT, 'circle-stroke-width': 1.5, 'circle-stroke-color': PLOT_LINE }} />
        </GeoJSONSource>
      </MapLibre>
      {!settled && <ActivityIndicator style={StyleSheet.absoluteFill} size="small" color={gov.c} />}
      {/* Labels in the app's font (design), placed from the map once the view is final */}
      {settled && !!short && (
        <Text style={[s.area, { color: gov.c }, labels?.area ? { left: labels.area.x, top: labels.area.y } : s.areaCorner]} numberOfLines={1}>
          {short}
        </Text>
      )}
      {settled && labels && !!gutText && (
        <Text style={[s.gut, { left: labels.gut.x - 50, top: labels.gut.y }]} numberOfLines={1}>{gutText}</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  box: { height: BOX_H, borderRadius: 12, overflow: 'hidden', backgroundColor: '#f5f7fa' },
  area: { position: 'absolute', maxWidth: 160, fontSize: 11, fontFamily: fonts.bold },
  areaCorner: { top: 10, left: 12 },
  gut: { position: 'absolute', width: 100, textAlign: 'center', fontSize: 11, fontFamily: fonts.semibold, color: '#14181f' },
});
