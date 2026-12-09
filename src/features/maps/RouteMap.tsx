import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import polyline from '@mapbox/polyline';
import { cn } from '@/lib/cn';
import { TruckMarker } from './TruckMarker';

export type MapStopPin = {
  id?: string;
  sequence?: number;
  stopType: string;
  label?: string | null;
  suburb?: string | null;
  lat: number;
  lng: number;
  isNext?: boolean;
};

export type MapTruckPosition = {
  lat: number;
  lng: number;
  heading?: number | null;
  paused?: boolean;
  label?: string | null;
};

export type MapTruckItem = MapTruckPosition & {
  id: string;
  selected?: boolean;
};

export type RouteMapProps = {
  /** Valhalla precision-6 encoded polyline. */
  encodedPolyline?: string | null;
  stops?: MapStopPin[];
  /** Single truck (sender / driver track). */
  truck?: MapTruckPosition | null;
  /** Multiple trucks (carrier fleet live map). */
  trucks?: MapTruckItem[];
  onSelectTruck?: (id: string) => void;
  /** Gently pan camera when truck moves near viewport edge. */
  followTruck?: boolean;
  /** Optional Google-Directions-style stop legend bar above the map. */
  showLegend?: boolean;
  /** Allow dragging stop markers to fine-tune exact depot/gate coordinates. */
  draggableStops?: boolean;
  onStopDragEnd?: (stop: MapStopPin, coords: { lat: number; lng: number }) => void;
  distanceKm?: number | null;
  durationMinutes?: number | null;
  hasToll?: boolean | null;
  className?: string;
  /** Accessible label for the map region. */
  ariaLabel?: string;
};

const ROUTE_SOURCE_ID = 'clox-route-source';
const ROUTE_OUTLINE_LAYER_ID = 'clox-route-outline';
const ROUTE_LINE_LAYER_ID = 'clox-route-line';
const ROUTE_ARROWS_LAYER_ID = 'clox-route-arrows';
const ROUTE_ARROW_ICON_ID = 'clox-route-chevron';

function createChevronImageData(): { width: number; height: number; data: Uint8Array } {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(5, 3.5);
    ctx.lineTo(11, 8);
    ctx.lineTo(5, 12.5);
    ctx.stroke();
    const img = ctx.getImageData(0, 0, size, size);
    return { width: size, height: size, data: new Uint8Array(img.data.buffer) };
  }
  return { width: size, height: size, data: new Uint8Array(size * size * 4) };
}

const OSM_RASTER_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function isValidCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function createStopMarkerEl(stop: MapStopPin, index: number): HTMLDivElement {
  const isPickup = stop.stopType === 'PICKUP';
  const badgeNumber = stop.sequence != null ? stop.sequence + 1 : index + 1;
  const el = document.createElement('div');
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.width = stop.isNext ? '30px' : '26px';
  el.style.height = stop.isNext ? '30px' : '26px';
  el.style.borderRadius = '9999px';
  el.style.fontSize = '11px';
  el.style.fontWeight = '700';
  el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  el.style.color = '#ffffff';
  el.style.background = stop.isNext
    ? '#ff6a00'
    : isPickup
      ? '#0f766e'
      : '#1e293b';
  el.style.border = stop.isNext ? '3px solid #fff7ed' : '2px solid #ffffff';
  el.style.boxShadow = '0 2px 8px rgba(15, 23, 42, 0.35)';
  el.textContent = String(badgeNumber);
  el.title = [
    `#${badgeNumber} ${stop.stopType}`,
    stop.suburb ?? stop.label ?? '',
    stop.isNext ? '(Next stop)' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return el;
}

export function RouteMap({
  encodedPolyline,
  stops = [],
  truck = null,
  trucks = [],
  onSelectTruck,
  followTruck = false,
  showLegend = false,
  draggableStops = false,
  onStopDragEnd,
  distanceKm = null,
  durationMinutes = null,
  hasToll = null,
  className,
  ariaLabel = 'Route map',
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stopMarkersRef = useRef<maplibregl.Marker[]>([]);
  const hasFitInitialBoundsRef = useRef(false);
  const lastFitPolylineRef = useRef<string | null | undefined>(undefined);
  const [mapInstance, setMapInstance] = useState<maplibregl.Map | null>(null);
  const [styleReady, setStyleReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [userPannedAway, setUserPannedAway] = useState(false);

  const routeCoordinates = useMemo<Array<[number, number]>>(() => {
    if (!encodedPolyline) return [];
    try {
      const decoded = polyline.decode(encodedPolyline, 6);
      return decoded
        .filter(([lat, lng]) => isValidCoord(lat, lng))
        .map(([lat, lng]) => [lng, lat]);
    } catch {
      return [];
    }
  }, [encodedPolyline]);

  const validStops = useMemo(
    () => stops.filter((s) => isValidCoord(s.lat, s.lng)),
    [stops],
  );

  const validTruck = useMemo(
    () => (truck && isValidCoord(truck.lat, truck.lng) ? truck : null),
    [truck],
  );

  const validTrucks = useMemo(
    () => trucks.filter((item) => isValidCoord(item.lat, item.lng)),
    [trucks],
  );

  // Initialize MapLibre once + ResizeObserver for responsive sidebar/orientation changes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialCenter: [number, number] = validTruck
      ? [validTruck.lng, validTruck.lat]
      : validTrucks[0]
        ? [validTrucks[0].lng, validTrucks[0].lat]
        : validStops[0]
          ? [validStops[0].lng, validStops[0].lat]
          : [144.9631, -37.8136]; // Melbourne default

    const isTouchDevice =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container,
        style: OSM_RASTER_STYLE,
        center: initialCenter,
        zoom: 11,
        attributionControl: { compact: true },
        cooperativeGestures: isTouchDevice,
      });
    } catch {
      setMapError('Interactive map is unavailable on this browser (WebGL disabled).');
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    map.on('load', () => {
      setStyleReady(true);
      setMapError(null);
    });

    map.on('dragstart', () => {
      setUserPannedAway(true);
    });

    const canvas = map.getCanvas();
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setMapError('Map rendering paused (WebGL context lost).');
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);

    // Keep map tiles aligned when sidebar collapses/expands or screen rotates
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        map.resize();
      });
      ro.observe(container);
    }

    mapRef.current = map;
    setMapInstance(map);

    return () => {
      ro?.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      stopMarkersRef.current.forEach((m) => m.remove());
      stopMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapInstance(null);
      setStyleReady(false);
      hasFitInitialBoundsRef.current = false;
      lastFitPolylineRef.current = undefined;
    };
    // Mount map once per component lifecycle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw or update road polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;

    const geojson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features:
        routeCoordinates.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: routeCoordinates,
                },
              },
            ]
          : [],
    };

    const existing = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(geojson);
    } else {
      map.addSource(ROUTE_SOURCE_ID, {
        type: 'geojson',
        data: geojson,
      });
      map.addLayer({
        id: ROUTE_OUTLINE_LAYER_ID,
        type: 'line',
        source: ROUTE_SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 7,
          'line-opacity': 0.85,
        },
      });
      map.addLayer({
        id: ROUTE_LINE_LAYER_ID,
        type: 'line',
        source: ROUTE_SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#ff6a00',
          'line-width': 4,
          'line-opacity': 0.95,
        },
      });
      if (!map.hasImage(ROUTE_ARROW_ICON_ID)) {
        try {
          map.addImage(ROUTE_ARROW_ICON_ID, createChevronImageData(), { pixelRatio: 2 });
        } catch {
          // Ignore if headless canvas unavailable
        }
      }
      if (map.hasImage(ROUTE_ARROW_ICON_ID) && !map.getLayer(ROUTE_ARROWS_LAYER_ID)) {
        map.addLayer({
          id: ROUTE_ARROWS_LAYER_ID,
          type: 'symbol',
          source: ROUTE_SOURCE_ID,
          layout: {
            'symbol-placement': 'line',
            'symbol-spacing': 90,
            'icon-image': ROUTE_ARROW_ICON_ID,
            'icon-size': 0.95,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-rotation-alignment': 'map',
          },
        });
      }
    }
  }, [routeCoordinates, styleReady]);

  const onStopDragEndRef = useRef(onStopDragEnd);
  onStopDragEndRef.current = onStopDragEnd;

  // Render stop markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    stopMarkersRef.current.forEach((m) => m.remove());
    stopMarkersRef.current = validStops.map((stop, idx) => {
      const el = createStopMarkerEl(stop, idx);
      if (draggableStops) {
        el.style.cursor = 'grab';
      }
      const popupText = [
        `#${stop.sequence != null ? stop.sequence + 1 : idx + 1} ${stop.stopType}`,
        stop.suburb ?? stop.label ?? '',
        draggableStops ? '(Drag pin to adjust gate/dock)' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const marker = new maplibregl.Marker({ element: el, draggable: draggableStops })
        .setLngLat([stop.lng, stop.lat])
        .setPopup(new maplibregl.Popup({ offset: 18 }).setText(popupText))
        .addTo(map);
      if (draggableStops) {
        marker.on('dragend', () => {
          const pos = marker.getLngLat();
          onStopDragEndRef.current?.(stop, {
            lat: Number(pos.lat.toFixed(5)),
            lng: Number(pos.lng.toFixed(5)),
          });
        });
      }
      return marker;
    });
  }, [validStops, mapInstance, draggableStops]);

  // Fit bounds on initial data paint, or when a new road route polyline arrives (not on every GPS ping)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;

    const polylineChanged =
      Boolean(encodedPolyline) && encodedPolyline !== lastFitPolylineRef.current;
    if (hasFitInitialBoundsRef.current && !polylineChanged) return;

    const bounds = new maplibregl.LngLatBounds();
    let count = 0;
    for (const coord of routeCoordinates) {
      bounds.extend(coord);
      count += 1;
    }
    for (const s of validStops) {
      bounds.extend([s.lng, s.lat]);
      count += 1;
    }
    if (validTruck) {
      bounds.extend([validTruck.lng, validTruck.lat]);
      count += 1;
    }
    for (const item of validTrucks) {
      bounds.extend([item.lng, item.lat]);
      count += 1;
    }

    if (count >= 2) {
      map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 });
      hasFitInitialBoundsRef.current = true;
      lastFitPolylineRef.current = encodedPolyline;
    } else if (count === 1) {
      const single: [number, number] = validTruck
        ? [validTruck.lng, validTruck.lat]
        : validTrucks[0]
          ? [validTrucks[0].lng, validTrucks[0].lat]
          : validStops[0]
            ? [validStops[0].lng, validStops[0].lat]
            : routeCoordinates[0];
      map.easeTo({ center: single, zoom: 13, duration: 400 });
      hasFitInitialBoundsRef.current = true;
      lastFitPolylineRef.current = encodedPolyline;
    }
  }, [encodedPolyline, routeCoordinates, validStops, validTruck, validTrucks, styleReady]);

  // Loosely follow truck when followTruck is enabled (unless user manually panned away)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady || !followTruck || !validTruck || validTruck.paused) return;
    if (!hasFitInitialBoundsRef.current || userPannedAway) return;

    const bounds = map.getBounds();
    const west = bounds.getWest();
    const east = bounds.getEast();
    const south = bounds.getSouth();
    const north = bounds.getNorth();
    const padLng = (east - west) * 0.2;
    const padLat = (north - south) * 0.2;

    const insideInnerBox =
      validTruck.lng >= west + padLng &&
      validTruck.lng <= east - padLng &&
      validTruck.lat >= south + padLat &&
      validTruck.lat <= north - padLat;

    if (!insideInnerBox) {
      map.easeTo({ center: [validTruck.lng, validTruck.lat], duration: 600 });
    }
  }, [validTruck, followTruck, userPannedAway, styleReady]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map || !validTruck) return;
    setUserPannedAway(false);
    map.easeTo({ center: [validTruck.lng, validTruck.lat], zoom: Math.max(map.getZoom(), 13), duration: 500 });
  };

  if (mapError) {
    return (
      <div
        role="region"
        aria-label={ariaLabel}
        className={cn(
          'flex h-48 w-full items-center justify-center rounded-clox-lg border border-clox-border bg-clox-surface px-4 text-center text-xs text-clox-mute',
          className,
        )}
      >
        {mapError}
      </div>
    );
  }

  const orderedStops = useMemo(
    () =>
      validStops
        .slice()
        .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)),
    [validStops],
  );

  return (
    <div className="w-full">
      {showLegend && orderedStops.length >= 2 ? (
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-clox-md border border-clox-border bg-clox-surface-alt px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-clox-ink">
            {orderedStops.map((stop, idx) => {
              const badgeNum = stop.sequence != null ? stop.sequence + 1 : idx + 1;
              const isPickup = stop.stopType === 'PICKUP';
              return (
                <span key={`${stop.id ?? idx}-${badgeNum}`} className="inline-flex items-center gap-1">
                  {idx > 0 ? <span className="text-clox-faint">→</span> : null}
                  <span
                    className={cn(
                      'inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-bold text-white',
                      isPickup ? 'bg-[#0f766e]' : 'bg-[#1e293b]',
                    )}
                  >
                    {badgeNum}
                  </span>
                  <span className="font-medium">
                    {stop.suburb || stop.label || (isPickup ? 'Pickup' : 'Dropoff')}
                  </span>
                </span>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-clox-mute">
            {distanceKm != null && distanceKm > 0 ? <span>{distanceKm} km</span> : null}
            {durationMinutes != null && durationMinutes > 0 ? <span>· {durationMinutes} min</span> : null}
            {hasToll ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-sans text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                Toll road
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
      <div
        role="region"
        aria-label={ariaLabel}
        className={cn(
          'relative isolate z-0 h-72 w-full overflow-hidden rounded-clox-lg border border-clox-border bg-clox-surface sm:h-80',
          className,
        )}
      >
        <div ref={containerRef} className="h-full w-full" />
        {followTruck && userPannedAway && validTruck && !validTruck.paused ? (
          <button
            type="button"
            onClick={handleRecenter}
            className="absolute bottom-3 left-3 z-10 rounded-full border border-clox-border bg-white/95 px-3 py-1.5 text-xs font-semibold text-clox-ink shadow-md hover:bg-white"
          >
            Re-center on truck
          </button>
        ) : null}
        {validTruck && styleReady ? (
          <TruckMarker
            map={mapInstance}
            lat={validTruck.lat}
            lng={validTruck.lng}
            heading={validTruck.heading}
            paused={validTruck.paused}
            label={validTruck.label}
          />
        ) : null}
        {styleReady
          ? validTrucks.map((item) => (
              <TruckMarker
                key={item.id}
                map={mapInstance}
                lat={item.lat}
                lng={item.lng}
                heading={item.heading}
                paused={item.paused}
                label={item.label}
                selected={item.selected}
                onClick={onSelectTruck ? () => onSelectTruck(item.id) : undefined}
              />
            ))
          : null}
      </div>
    </div>
  );
}
