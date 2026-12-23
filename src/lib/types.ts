export type LngLatObj = { lng: number; lat: number };

/** A tapped plot (built from the all_features / villagesmh tiles) */
export type Parcel = {
  gut: string | null;
  village: string | null;
  taluka: string | null;
  district: string | null;
  villageEn: string | null;
  talukaEn: string | null;
  districtEn: string | null;
  coordinates: LngLatObj;
  zone?: string;
  area?: string;
  /** Planning authority under the tap (maharashtra_authorities, or the authority table row, e.g. PMR) */
  authority?: { name: string | null; fullName: string | null; category: string | null; district: string | null } | null;
  /** Planning region under the tap (the authority table row: PMC / PCMC / PMR), kept even when `authority`
   *  is a town from maharashtra_authorities. Undefined = not looked up (e.g. a bookmark), null = none. */
  planningRegion?: { name: string; type: string | null } | null;
  /** Electric line zones under the tap (electric_layer, only while that layer is on, as the web app): the
   *  "Electric line zone" note on the plot card and in Land Insights. Undefined / empty = none. */
  htZones?: { type: string | null; voltage: string | null; buffer: string | null }[];
};

export const parcelPlace = (p: Parcel | null) =>
  p ? [p.villageEn || p.village, p.talukaEn || p.taluka, p.districtEn || p.district].filter(Boolean).join(' · ') : '';

export const parcelKey = (p: Parcel | null) =>
  p ? `${p.gut}|${p.village}|${p.coordinates?.lat}|${p.coordinates?.lng}` : '';

/** Search result handed to the map (village, place, or typed coordinates) */
export type PlaceSelection = {
  name: string;
  center: [number, number];
  bounds?: [[number, number], [number, number]] | null;
  isCoordinate?: boolean;
  properties?: { taluka?: string; district?: string };
};
