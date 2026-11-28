export type LngLatObj = { lng: number; lat: number };

/** A tapped plot (built from the all_features / villagesmh / authorities tiles) */
export type Parcel = {
  gut: string | null;
  village: string | null;
  taluka: string | null;
  district: string | null;
  villageEn: string | null;
  talukaEn: string | null;
  districtEn: string | null;
  coordinates: LngLatObj;
  authority?: { name: string | null; category: string | null; district: string | null } | null;
  zone?: string;
  area?: string;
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
