import { http } from '@/lib/http';

export type GeolocationRouteResponse = {
  source: 'valhalla' | 'osrm' | 'direct';
  encodedPolyline: string;
  distanceKm: number;
  durationMin: number;
};

export type GeolocationStatusResponse = {
  module: string;
  status: 'ready' | 'degraded';
  valhalla: {
    enabled: boolean;
    reachable: boolean;
    version: string | null;
    tilesetLastModified: string | null;
  };
};

export function getGeolocationRoute(params: {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  costing?: 'auto' | 'truck' | 'bicycle' | 'pedestrian';
}) {
  return http
    .get<GeolocationRouteResponse>('/geolocation/route', { params })
    .then((r) => r.data);
}

export type AuLocality = {
  postcode: string;
  suburb: string;
  state: string;
  lat: number;
  lng: number;
};

export type ResolvedAuLocality = AuLocality & {
  matchType: 'exact' | 'suburb_postcode' | 'suburb_state' | 'postcode_centroid' | 'state_fallback';
};

export function getGeolocationStatus() {
  return http
    .get<GeolocationStatusResponse>('/geolocation/_status')
    .then((r) => r.data);
}

export function searchAuLocalities(params: {
  q: string;
  state?: string;
  preferState?: string;
  limit?: number;
}) {
  return http
    .get<{ items: AuLocality[] }>('/geolocation/localities', { params })
    .then((r) => r.data.items);
}

export function resolveAuLocality(params: {
  suburb?: string;
  state?: string;
  postcode?: string;
}) {
  return http
    .get<ResolvedAuLocality>('/geolocation/resolve', { params })
    .then((r) => r.data);
}
