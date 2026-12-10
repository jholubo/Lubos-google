import { useState, useMemo, useCallback, useEffect, useRef, memo } from 'react';
import { GoogleMap, MarkerF, OverlayViewF } from '@react-google-maps/api';
import { SafeMapsLoader, DEFAULT_CENTER, DEFAULT_ZOOM, MAP_STYLES } from '@/lib/mapsLoader';
import { Loader2, Maximize2, MapPin, Crosshair, Frame, Package, Navigation, X } from 'lucide-react';
import { formatMapScheduleLabel, getCalendarDayDiff } from '@/lib/scheduleUtils';
import LubosStorePin from '@/components/LubosStorePin';
import { fetchOsrmRoute, useDriverLiveRoutes, useSmoothDriverLocations } from '@/lib/osrmRouting';

const MAX_VIEWER_AUTOZOOM_METERS = 2500;

const STATUS_COLOR = {
  pendiente: '#C27A29',  // amber / amarillo normal
  preparando: '#C27A29',
  listo: '#C27A29',
  en_camino: '#4285F4',  // blue
};

// Deterministic hue per delivery id. Same delivery → same color, always.
export function deliveryColor(id) {
  const s = String(id || 'x');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue}, 78%, 44%)`;
}

// Order pin color helper:
// When assigned to a driver (delivery_id), the pin immediately adopts that driver's color.
// When unassigned (or removed), it reverts to its normal yellow/amber status color.
export function getOrderPinColor(o, deliveryLocations = []) {
  if (o.wait_for_notice) return '#808080';

  if (o.delivery_id) {
    const driver = (deliveryLocations || []).find(dl => String(dl.delivery_id) === String(o.delivery_id));
    if (driver?.color) return driver.color;
    if (o.delivery_color) return o.delivery_color;
    return deliveryColor(o.delivery_id);
  }

  if (o.status === 'en_camino') {
    return STATUS_COLOR.en_camino;
  }

  return STATUS_COLOR[o.status] || '#C27A29';
}

// Distance calculation in meters between two lat/lng pairs
export function getDistanceMeters(lat1, lon1, lat2, lon2) {
  if (lat1 === lat2 && lon1 === lon2) return 0;
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Pin SVG path
export const buildPinIcon = (color, opacity = 1) => ({
  path: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z',
  fillColor: color,
  fillOpacity: opacity,
  strokeColor: '#fff',
  strokeWeight: 1.5,
  scale: 1.6,
  anchor: { x: 12, y: 22 },
});

// Memoized custom Overlay component for live delivery drivers to prevent flickering on position changes
export const LiveDriverOverlay = memo(({ d, position, pixelOffsetX, pixelOffsetY, color, isInactive }) => {
  const posLat = position?.lat;
  const posLng = position?.lng;
  const stablePosition = useMemo(() => ({ lat: posLat, lng: posLng }), [posLat, posLng]);

  const getOffset = useCallback((w, h) => ({
    x: -(w / 2) + pixelOffsetX,
    y: -(h / 2) + pixelOffsetY,
  }), [pixelOffsetX, pixelOffsetY]);

  return (
    <OverlayViewF
      position={stablePosition}
      mapPaneName="overlayMouseTarget"
      getPixelPositionOffset={getOffset}
    >
      <div
        className={`pointer-events-none flex flex-col items-center transition-opacity duration-300 ${isInactive ? 'opacity-80' : ''}`}
        data-testid={`delivery-live-${d.delivery_id}`}
        title={`${d.name} - ${isInactive ? 'Sin señal' : 'En ruta'}`}
      >
        <div className="relative">
          <div
            className={`relative w-9 h-9 rounded-full overflow-hidden border-[3px] shadow-lg bg-white flex items-center justify-center transition-transform hover:scale-110 ${!isInactive ? 'animate-driver-pulse' : 'grayscale'}`}
            style={{ borderColor: color, '--pulse-color': color }}
          >
            {d.photo_url ? (
              <img src={d.photo_url} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <span className="text-[11px] font-bold text-[#501122]">{(d.name || '?')[0]}</span>
            )}
          </div>
        </div>
        <span className="mt-0.5 px-1.5 py-0 rounded-full text-white text-[9px] font-bold uppercase tracking-wider shadow-md whitespace-nowrap" style={{ background: color }}>
          {d.name || 'Delivery'}{isInactive ? ' (Sin señal)' : ''}
        </span>
      </div>
    </OverlayViewF>
  );
});

const EMPTY_ARRAY = [];

export function MapBody({ 
  orders = EMPTY_ARRAY, 
  height, 
  centralPoint, 
  centerRequestId = 0, 
  defaultZoom = DEFAULT_ZOOM, 
  hideCentralPin = false, 
  draggablePinId = null, 
  onPinDragEnd = null, 
  showRoute = false, 
  onRouteStatus = null, 
  fitAllRequestId = 0, 
  deliveryLocations = EMPTY_ARRAY, 
  viewerLocations = EMPTY_ARRAY,
  excludeStoreFromBounds = false,
  userPanned, 
  setUserPanned, 
  interactive = true, 
  autoFitAll = false, 
  fitPadding = null,
}) {
  const [localUserPanned, setLocalUserPanned] = useState(false);
  const isPanned = userPanned !== undefined ? userPanned : localUserPanned;
  const setPanned = setUserPanned !== undefined ? setUserPanned : setLocalUserPanned;

  const [mapInstance, setMapInstance] = useState(null);
  const [labelPrecision, setLabelPrecision] = useState(defaultZoom >= 16 ? 4 : defaultZoom >= 14 ? 3 : 2);
  const [routePath, setRoutePath] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [selectedViewerKey, setSelectedViewerKey] = useState(null);
  const programmaticMoveUntilRef = useRef(0);

  const markProgrammaticMove = useCallback((durationMs = 1100) => {
    programmaticMoveUntilRef.current = Date.now() + durationMs;
  }, []);

  useEffect(() => {
    const updateNow = () => setNow(Date.now());
    window.addEventListener('lubos:tab_visible', updateNow);
    return () => {
      window.removeEventListener('lubos:tab_visible', updateNow);
    };
  }, []);

  useEffect(() => {
    const currentMs = Date.now();
    let nextExpiry = Infinity;
    for (const d of deliveryLocations || []) {
      if (!d?.updated_at) continue;
      const t = new Date(d.updated_at).getTime();
      if (isNaN(t)) continue;
      const threeMin = t + 3 * 60 * 1000;
      const fiveMin = t + 5 * 60 * 1000;
      if (threeMin > currentMs && threeMin < nextExpiry) nextExpiry = threeMin;
      if (fiveMin > currentMs && fiveMin < nextExpiry) nextExpiry = fiveMin;
    }
    for (const v of viewerLocations || []) {
      if (!v?.updated_at) continue;
      const t = new Date(v.updated_at).getTime();
      if (isNaN(t)) continue;
      const fourMin = t + 4 * 60 * 1000;
      const twentyFiveMin = t + 25 * 60 * 1000;
      if (fourMin > currentMs && fourMin < nextExpiry) nextExpiry = fourMin;
      if (twentyFiveMin > currentMs && twentyFiveMin < nextExpiry) nextExpiry = twentyFiveMin;
    }
    if (nextExpiry === Infinity) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(500, nextExpiry - currentMs + 250));
    return () => clearTimeout(timer);
  }, [deliveryLocations, viewerLocations, now]);

  const hasCentral = Boolean(centralPoint && typeof centralPoint.lat === 'number' && typeof centralPoint.lng === 'number');
  const centralLat = hasCentral ? centralPoint.lat : null;
  const centralLng = hasCentral ? centralPoint.lng : null;

  const getCentralOffset = useCallback((w, h) => ({ x: -(w / 2), y: -h }), []);
  const getLabelOffset = useCallback((w, h) => ({ x: -(w / 2), y: -(h + 38) }), []);

  const onZoomChanged = useCallback(() => {
    if (mapInstance) {
      const z = mapInstance.getZoom();
      if (typeof z === 'number') {
        const nextPrecision = z >= 16 ? 4 : z >= 14 ? 3 : 2;
        setLabelPrecision(prev => (prev === nextPrecision ? prev : nextPrecision));
        if (interactive !== false && Date.now() > programmaticMoveUntilRef.current) {
          setPanned(true);
        }
      }
    }
  }, [mapInstance, interactive, setPanned]);

  // Set initial center once on load; do NOT keep the map centered on subsequent renders
  const handleLoad = useCallback((m) => {
    markProgrammaticMove(1400);
    const initial = (centralLat != null && centralLng != null) ? { lat: centralLat, lng: centralLng } : DEFAULT_CENTER;
    m.setCenter(initial);
    m.setZoom(defaultZoom);
    setMapInstance(m);
  }, [centralLat, centralLng, defaultZoom, markProgrammaticMove]);

  // Explicit re-center only when parent bumps centerRequestId
  // (Skip this when we are showing a route — fitBounds handles framing there.)
  useEffect(() => {
    if (!mapInstance || centerRequestId <= 0 || centralLat == null || centralLng == null || showRoute) return;
    markProgrammaticMove(1200);
    mapInstance.panTo({ lat: centralLat, lng: centralLng });
    mapInstance.setZoom(defaultZoom);
  }, [centerRequestId, mapInstance, centralLat, centralLng, defaultZoom, showRoute, markProgrammaticMove]);

  // Per-order schedule info (used for label badge under the customer name)
  const orderPoints = useMemo(() => {
    return (orders || [])
      .filter(o => typeof o.lat === 'number' && typeof o.lng === 'number')
      .map(o => {
        let scheduleLabel = null;
        if (o.scheduled_for) {
          try {
            scheduleLabel = formatMapScheduleLabel(o.scheduled_for);
          } catch (_) { /* ignore */ }
        }
        return { ...o, scheduleLabel };
      });
  }, [orders]);

  // Stack labels for nearby orders (visual clustering by rounded coords + zoom precision)
  const labelGroups = useMemo(() => {
    const map = new Map();
    for (const o of orderPoints) {
      const key = `${o.lat.toFixed(labelPrecision)}|${o.lng.toFixed(labelPrecision)}`;
      if (!map.has(key)) map.set(key, { lat: o.lat, lng: o.lng, items: [] });
      map.get(key).items.push(o);
    }
    return Array.from(map.values());
  }, [orderPoints, labelPrecision]);

  // Filter active live delivery drivers (seen in last 5 minutes, matching server threshold)
  const activeDrivers = useMemo(() => {
    return (deliveryLocations || []).filter(d => {
      if (typeof d.lat !== 'number' || typeof d.lng !== 'number') return false;
      if (d.updated_at) {
        const updatedMs = new Date(d.updated_at).getTime();
        const fiveMinutesAgo = now - 5 * 60 * 1000;
        if (updatedMs < fiveMinutesAgo) return false;
      }
      return true;
    });
  }, [deliveryLocations, now]);

  // Smoothly interpolated driver coordinates for fluid marker movement & route trimming (60fps)
  const smoothActiveDrivers = useSmoothDriverLocations(activeDrivers);

  // Filter active customer viewer locations shared from the unique tracking page (visible up to 25 min, turns gray after 4 min without signal)
  const activeViewers = useMemo(() => {
    return (viewerLocations || []).filter(v => {
      if (!v || typeof v.lat !== 'number' || typeof v.lng !== 'number' || isNaN(v.lat) || isNaN(v.lng)) return false;
      if (v.updated_at) {
        const updatedMs = new Date(v.updated_at).getTime();
        if (!isNaN(updatedMs) && now - updatedMs > 25 * 60 * 1000) return false;
      }
      return true;
    });
  }, [viewerLocations, now]);

  // Offset viewer markers slightly if multiple people are sharing location from the same spot (< 15m)
  const viewerMarkers = useMemo(() => {
    if (!activeViewers.length) return [];
    const clusters = [];
    for (const v of activeViewers) {
      let added = false;
      for (const c of clusters) {
        const ref = c[0];
        if (getDistanceMeters(v.lat, v.lng, ref.lat, ref.lng) < 15) {
          c.push(v);
          added = true;
          break;
        }
      }
      if (!added) clusters.push([v]);
    }
    const markers = [];
    for (const c of clusters) {
      if (c.length === 1) {
        markers.push({ viewer: c[0], pixelOffsetX: 0, pixelOffsetY: 0 });
      } else {
        const count = c.length;
        const radius = 18;
        c.forEach((v, i) => {
          const angle = (-Math.PI / 2) + (i * (2 * Math.PI / count));
          markers.push({
            viewer: v,
            pixelOffsetX: Math.round(radius * Math.cos(angle)),
            pixelOffsetY: Math.round(radius * Math.sin(angle)),
          });
        });
      }
    }
    return markers;
  }, [activeViewers]);

  // Calculate route between central point and order pin when showRoute is enabled
  const routeDestLat = showRoute && orderPoints.length === 1 ? orderPoints[0].lat : null;
  const routeDestLng = showRoute && orderPoints.length === 1 ? orderPoints[0].lng : null;
  const cpLat = hasCentral ? centralPoint.lat : null;
  const cpLng = hasCentral ? centralPoint.lng : null;
  const onRouteStatusRef = useRef(onRouteStatus);
  const activeRoutePolylinesRef = useRef([]);
  useEffect(() => { onRouteStatusRef.current = onRouteStatus; }, [onRouteStatus]);

  const clearActiveRoutePolylines = useCallback(() => {
    if (activeRoutePolylinesRef.current.length > 0) {
      for (const poly of activeRoutePolylinesRef.current) {
        try { poly.setMap(null); } catch { /* ignore */ }
      }
      activeRoutePolylinesRef.current = [];
    }
  }, []);

  useEffect(() => {
    // Always clear any previously drawn polyline immediately when destination changes or is cleared
    clearActiveRoutePolylines();
    setRoutePath((prev) => (prev === null ? prev : null));

    if (!mapInstance || !showRoute || routeDestLat == null || routeDestLng == null || cpLat == null || cpLng == null) {
      if (onRouteStatusRef.current) onRouteStatusRef.current(null);
      return;
    }

    const origin = { lat: cpLat, lng: cpLng };
    const destination = { lat: routeDestLat, lng: routeDestLng };
    const straightPath = [origin, destination];

    let cancelled = false;

    const singleOrder = orderPoints.length === 1 ? orderPoints[0] : null;
    const routeStrokeColor =
      singleOrder && singleOrder.delivery_id
        ? getOrderPinColor(singleOrder, deliveryLocations)
        : '#501122';

    const drawPolylinesOnMap = (pathCoords) => {
      clearActiveRoutePolylines();
      if (cancelled || !mapInstance || !window.google?.maps?.Polyline || !Array.isArray(pathCoords) || pathCoords.length < 2) {
        return;
      }
      const shadowPoly = new window.google.maps.Polyline({
        path: pathCoords,
        strokeColor: '#2B0912',
        strokeOpacity: 0.35,
        strokeWeight: 6,
        geodesic: true,
        clickable: false,
        map: mapInstance,
      });
      const mainPoly = new window.google.maps.Polyline({
        path: pathCoords,
        strokeColor: routeStrokeColor,
        strokeOpacity: 0.95,
        strokeWeight: 4,
        geodesic: true,
        clickable: false,
        map: mapInstance,
      });
      activeRoutePolylinesRef.current = [shadowPoly, mainPoly];
    };

    fetchOsrmRoute(origin.lat, origin.lng, destination.lat, destination.lng)
      .then((res) => {
        if (cancelled) return;
        if (res && Array.isArray(res.points) && res.points.length >= 2) {
          setRoutePath(res.points);
          drawPolylinesOnMap(res.points);
          if (onRouteStatusRef.current) onRouteStatusRef.current('route');
          try {
            markProgrammaticMove(1200);
            const bounds = new window.google.maps.LatLngBounds();
            res.points.forEach((p) => bounds.extend(p));
            mapInstance.fitBounds(bounds, { top: 50, bottom: 50, left: 50, right: 50 });
          } catch { /* ignore */ }
        } else {
          setRoutePath(straightPath);
          drawPolylinesOnMap(straightPath);
          if (onRouteStatusRef.current) onRouteStatusRef.current('fallback');
          try {
            markProgrammaticMove(1200);
            const bounds = new window.google.maps.LatLngBounds();
            straightPath.forEach((p) => bounds.extend(p));
            mapInstance.fitBounds(bounds, { top: 50, bottom: 50, left: 50, right: 50 });
          } catch { /* ignore */ }
        }
      })
      .catch(() => {
        if (cancelled) return;
        setRoutePath(straightPath);
        drawPolylinesOnMap(straightPath);
        if (onRouteStatusRef.current) onRouteStatusRef.current('fallback');
      });

    return () => {
      cancelled = true;
      clearActiveRoutePolylines();
    };
  }, [mapInstance, showRoute, routeDestLat, routeDestLng, cpLat, cpLng, orderPoints, deliveryLocations, clearActiveRoutePolylines, markProgrammaticMove]);

  // Set of driver IDs that currently have at least one order actively "en_camino"
  const enCaminoDriverIds = useMemo(() => {
    const ids = new Set();
    for (const o of orderPoints) {
      if (o && o.delivery_id != null && !o.wait_for_notice && o.status === 'en_camino') {
        ids.add(String(o.delivery_id));
      }
    }
    return ids;
  }, [orderPoints]);

  // Raw un-interpolated road drivers strictly for camera bounds fingerprinting
  const rawRoadDriversForBounds = useMemo(() => {
    if (!activeDrivers.length) return [];
    return activeDrivers.filter((d) => {
      if (d?.delivery_id != null && enCaminoDriverIds.has(String(d.delivery_id))) {
        return true;
      }
      if (!excludeStoreFromBounds && centralLat != null && centralLng != null) {
        return getDistanceMeters(d.lat, d.lng, centralLat, centralLng) >= 80;
      }
      return true;
    });
  }, [activeDrivers, centralLat, centralLng, excludeStoreFromBounds, enCaminoDriverIds]);

  // Separate active drivers into: drivers at store (< 80m from store & no order "en_camino") vs drivers on the road / en_camino (smoothly animated)
  const { driversAtStore, roadDriverMarkers } = useMemo(() => {
    if (!smoothActiveDrivers.length) return { driversAtStore: [], roadDrivers: [], roadDriverMarkers: [] };

    const storeDrivers = [];
    const onRoadDrivers = [];

    for (const d of smoothActiveDrivers) {
      const hasOrderEnCamino = d?.delivery_id != null && enCaminoDriverIds.has(String(d.delivery_id));
      if (!hasOrderEnCamino && !excludeStoreFromBounds && centralLat != null && centralLng != null) {
        const distToStore = getDistanceMeters(d.lat, d.lng, centralLat, centralLng);
        if (distToStore < 80) { // < 80 meters from store and not yet "en_camino"
          storeDrivers.push(d);
          continue;
        }
      }
      onRoadDrivers.push(d);
    }

    // Group drivers on the road if they are very close (< 30m) to avoid exact overlap
    const clusters = [];
    for (const d of onRoadDrivers) {
      let added = false;
      for (const c of clusters) {
        const ref = c[0];
        if (getDistanceMeters(d.lat, d.lng, ref.lat, ref.lng) < 30) {
          c.push(d);
          added = true;
          break;
        }
      }
      if (!added) clusters.push([d]);
    }

    const markers = [];
    for (const c of clusters) {
      const count = c.length;
      if (count === 1) {
        const d = c[0];
        markers.push({
          driver: d,
          position: { lat: d.lat, lng: d.lng },
          pixelOffsetX: 0,
          pixelOffsetY: 0,
        });
      } else {
        const avgLat = c.reduce((sum, item) => sum + item.lat, 0) / count;
        const avgLng = c.reduce((sum, item) => sum + item.lng, 0) / count;
        const radius = Math.max(26, 16 + count * 4);

        c.forEach((d, i) => {
          const angle = (-Math.PI / 2) + (i * (2 * Math.PI / count));
          const offsetX = Math.round(radius * Math.cos(angle));
          const offsetY = Math.round(radius * Math.sin(angle));

          markers.push({
            driver: d,
            position: { lat: avgLat, lng: avgLng },
            pixelOffsetX: offsetX,
            pixelOffsetY: offsetY,
          });
        });
      }
    }

    return { driversAtStore: storeDrivers, roadDrivers: onRoadDrivers, roadDriverMarkers: markers };
  }, [smoothActiveDrivers, centralLat, centralLng, excludeStoreFromBounds, enCaminoDriverIds]);

  // Draw live OSRM road route polylines for all drivers with "en_camino" orders (including when departing from store) in each delivery driver's color ($0.00)
  useDriverLiveRoutes({
    mapInstance,
    roadDrivers: smoothActiveDrivers,
    orderPoints,
    resolveColor: deliveryColor,
    enabled: !showRoute,
    fallbackOrigin: hasCentral ? centralPoint : null,
    allKnownDrivers: deliveryLocations,
  });

  // Filter activeViewers that are within <= 2.5km of their delivery point for auto-zoom
  const nearViewersForBounds = useMemo(() => {
    return activeViewers.filter(v => {
      if (typeof v.lat !== 'number' || typeof v.lng !== 'number') return false;
      if (typeof v.order_lat === 'number' && typeof v.order_lng === 'number') {
        return getDistanceMeters(v.order_lat, v.order_lng, v.lat, v.lng) <= MAX_VIEWER_AUTOZOOM_METERS;
      }
      if (orderPoints.length > 0) {
        const matchedOrder = v.order_id
          ? orderPoints.find(o => String(o.id) === String(v.order_id))
          : null;
        if (matchedOrder) {
          return getDistanceMeters(matchedOrder.lat, matchedOrder.lng, v.lat, v.lng) <= MAX_VIEWER_AUTOZOOM_METERS;
        }
        return orderPoints.some(
          o => getDistanceMeters(o.lat, o.lng, v.lat, v.lng) <= MAX_VIEWER_AUTOZOOM_METERS
        );
      }
      return true;
    });
  }, [activeViewers, orderPoints]);

  // Compute a stable fingerprint of active map points (rounded to ~11m) so auto-fit only triggers
  // when geographical points meaningfully change or when the user clicks Encuadrar.
  const pointsFingerprint = useMemo(() => {
    const parts = [];
    if (!excludeStoreFromBounds && centralLat != null && centralLng != null) {
      parts.push(`CP:${centralLat.toFixed(4)},${centralLng.toFixed(4)}`);
    }
    for (const o of orderPoints) {
      parts.push(`O:${o.id}:${o.lat.toFixed(4)},${o.lng.toFixed(4)}`);
    }
    for (const d of rawRoadDriversForBounds) {
      if (typeof d.lat === 'number' && typeof d.lng === 'number') {
        parts.push(`D:${d.delivery_id}:${d.lat.toFixed(4)},${d.lng.toFixed(4)}`);
      }
    }
    for (const v of nearViewersForBounds) {
      parts.push(`V:${v.viewer_id}:${v.lat.toFixed(4)},${v.lng.toFixed(4)}`);
    }
    if (parts.length === 0 && centralLat != null && centralLng != null) {
      parts.push(`FALLBACK:${centralLat.toFixed(4)},${centralLng.toFixed(4)}`);
    }
    return parts.join('|');
  }, [excludeStoreFromBounds, centralLat, centralLng, orderPoints, rawRoadDriversForBounds, nearViewersForBounds]);

  // "Encuadrar" (fit-all) — auto-frames active points while isPanned is false,
  // and immediately re-frames & re-activates auto-fit when user clicks the Encuadrar button.
  const lastFitAllIdRef = useRef(fitAllRequestId);
  const lastFramedFingerprintRef = useRef('');

  useEffect(() => {
    if (!mapInstance || !window.google?.maps) return;

    const isManualClick = fitAllRequestId > 0 && fitAllRequestId !== lastFitAllIdRef.current;
    if (isManualClick) {
      setPanned(false);
      lastFitAllIdRef.current = fitAllRequestId;
    } else if (!autoFitAll) {
      if (fitAllRequestId <= 0) return;
      if (isPanned) return;
      if (lastFramedFingerprintRef.current === pointsFingerprint) return;
    } else if (lastFramedFingerprintRef.current === pointsFingerprint) {
      return;
    }

    lastFramedFingerprintRef.current = pointsFingerprint;

    const pts = [];
    if (!excludeStoreFromBounds && centralLat != null && centralLng != null) {
      pts.push({ lat: centralLat, lng: centralLng });
    }
    orderPoints.forEach(o => pts.push({ lat: o.lat, lng: o.lng }));
    rawRoadDriversForBounds.forEach(d => {
      if (typeof d.lat === 'number' && typeof d.lng === 'number') {
        pts.push({ lat: d.lat, lng: d.lng });
      }
    });
    nearViewersForBounds.forEach(v => {
      pts.push({ lat: v.lat, lng: v.lng });
    });

    if (pts.length === 0 && centralLat != null && centralLng != null) {
      pts.push({ lat: centralLat, lng: centralLng });
    }
    if (pts.length === 0) return;

    markProgrammaticMove(1200);

    // Cuando no hay pedidos ni repartidores en ruta (todos están en tienda o hay un solo punto):
    // En el mapa general (!excludeStoreFromBounds) se usa defaultZoom (13, vista panorámica alejada igual que en /mapaentregas).
    if (pts.length === 1) {
      mapInstance.panTo(pts[0]);
      const targetSingleZoom = excludeStoreFromBounds
        ? (orderPoints.length === 0 ? 14 : 16)
        : defaultZoom;
      mapInstance.setZoom(targetSingleZoom);
      return;
    }

    try {
      const bounds = new window.google.maps.LatLngBounds();
      pts.forEach(p => bounds.extend(p));
      // Garantizar un span mínimo (~310m) alrededor del centro para evitar que puntos muy cercanos
      // hagan zoom 20-21 y reboten
      const center = bounds.getCenter();
      if (center) {
        const MIN_HALF_SPAN_DEG = 0.0014;
        bounds.extend({ lat: center.lat() + MIN_HALF_SPAN_DEG, lng: center.lng() + MIN_HALF_SPAN_DEG });
        bounds.extend({ lat: center.lat() - MIN_HALF_SPAN_DEG, lng: center.lng() - MIN_HALF_SPAN_DEG });
      }
      const padding = fitPadding || (excludeStoreFromBounds ? { top: 58, bottom: 52, left: 48, right: 48 } : 80);
      mapInstance.fitBounds(bounds, padding);
    } catch { /* ignore */ }
  }, [
    fitAllRequestId,
    autoFitAll,
    fitPadding,
    isPanned,
    setPanned,
    mapInstance,
    pointsFingerprint,
    excludeStoreFromBounds,
    centralLat,
    centralLng,
    defaultZoom,
    orderPoints,
    rawRoadDriversForBounds,
    nearViewersForBounds,
    markProgrammaticMove,
  ]);

  const mapOptions = useMemo(() => {
    const base = {
      styles: MAP_STYLES,
      streetViewControl: false,
      mapTypeControl: false,
      fullscreenControl: false,
      zoomControl: false,
    };
    if (interactive === false) {
      return {
        ...base,
        gestureHandling: 'none',
        draggable: false,
        zoomControl: false,
        scrollwheel: false,
        disableDoubleClickZoom: true,
        keyboardShortcuts: false,
        clickableIcons: false,
      };
    }
    return base;
  }, [interactive]);

  return (
    <GoogleMap
      mapContainerStyle={{ width: '100%', height }}
      onLoad={handleLoad}
      onZoomChanged={onZoomChanged}
      onDragStart={interactive !== false ? () => setPanned(true) : undefined}
      onClick={() => setSelectedViewerKey(null)}
      options={mapOptions}
    >
      {hasCentral && !hideCentralPin && (
        <OverlayViewF
          position={{ lat: centralPoint.lat, lng: centralPoint.lng }}
          mapPaneName="overlayMouseTarget"
          getPixelPositionOffset={getCentralOffset}
        >
          <div className="flex flex-col items-center pointer-events-none" data-testid="map-central-point">
            {/* Repartidores actualmente en la tienda: se ven como un grupo compacto de puntos con sus colores */}
            {driversAtStore.length > 0 && (
              <div
                className="mb-1 pointer-events-auto flex items-center gap-1.5 bg-[#1F1517]/90 backdrop-blur-xs border border-white/20 px-2 py-0.5 rounded-full shadow-lg"
                title={`Repartidores en tienda: ${driversAtStore.map(d => d.name || 'Delivery').join(', ')}`}
              >
                <div className="flex items-center -space-x-1">
                  {driversAtStore.map((d) => {
                    const isInactive = d.updated_at ? (now - new Date(d.updated_at).getTime() > 3 * 60 * 1000) : false;
                    const color = isInactive ? '#9CA3AF' : (d.color || deliveryColor(d.delivery_id));
                    return (
                      <span
                        key={`store-dot-${d.delivery_id}`}
                        className={`block w-3.5 h-3.5 rounded-full border-2 border-white shadow-xs transition-transform hover:scale-125 ${isInactive ? 'opacity-70 grayscale' : ''}`}
                        style={{ backgroundColor: color }}
                        title={`${d.name || 'Delivery'} ${isInactive ? '(Sin señal)' : '(En tienda)'}`}
                      />
                    );
                  })}
                </div>
                <span className="text-[9px] font-extrabold text-amber-300 uppercase tracking-wider whitespace-nowrap">
                  {driversAtStore.length} en tienda
                </span>
              </div>
            )}

            <LubosStorePin />
          </div>
        </OverlayViewF>
      )}

      {orderPoints.map(o => {
        const isWaitNotice = !!o.wait_for_notice;
        const color = getOrderPinColor(o, deliveryLocations);
        const opacity = isWaitNotice ? 0.6 : 1;
        const icon = window.google ? buildPinIcon(color, opacity) : null;
        const isDraggable = draggablePinId && o.id === draggablePinId;
        return (
          <MarkerF
            key={o.id}
            position={{ lat: o.lat, lng: o.lng }}
            icon={icon}
            draggable={isDraggable}
            onDragEnd={isDraggable && onPinDragEnd ? (e) => {
              onPinDragEnd(o.id, e.latLng.lat(), e.latLng.lng());
            } : undefined}
            title={`${o.customer_name} - ${o.order_number}${isWaitNotice ? ' - Esperar aviso' : o.scheduleLabel ? ' - ' + o.scheduleLabel : ''}${isDraggable ? ' (arrastra para ajustar)' : ''}`}
          />
        );
      })}

      {labelGroups.map((g, gi) => (
        <OverlayViewF
          key={`g-${gi}`}
          position={{ lat: g.lat, lng: g.lng }}
          mapPaneName="overlayMouseTarget"
          getPixelPositionOffset={getLabelOffset}
        >
          <div className="flex flex-col gap-0.5 items-center pointer-events-none">
            {g.items.map(o => {
              const isWaitNotice = !!o.wait_for_notice;
              const color = getOrderPinColor(o, deliveryLocations);
              return (
                <div
                  key={o.id}
                  className={`rounded-xl bg-[#1F1517]/95 text-white whitespace-nowrap shadow-md border px-2 py-0.5 flex flex-col items-center leading-tight ${isWaitNotice ? 'opacity-70 grayscale border-gray-400' : ''}`}
                  style={{ borderColor: color }}
                  title={o.order_number}
                >
                  <span className="text-[10px] font-semibold">{o.customer_name}</span>
                  {isWaitNotice ? (
                    <span className="text-[9px] font-bold text-gray-300 uppercase tracking-wider">esperar aviso</span>
                  ) : o.scheduleLabel ? (
                    <span className="text-[9px] font-bold text-[#FFD68A]">{o.scheduleLabel}</span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </OverlayViewF>
      ))}

      {/* Ubicacion en vivo de los repartidores en ruta */}
      {roadDriverMarkers.map(({ driver: d, position, pixelOffsetX, pixelOffsetY }) => {
        const isInactive = d.updated_at ? (now - new Date(d.updated_at).getTime() > 3 * 60 * 1000) : false;
        const color = isInactive ? '#9CA3AF' : (d.color || deliveryColor(d.delivery_id));
        return (
          <LiveDriverOverlay
            key={`dloc-${d.delivery_id}`}
            d={d}
            position={position}
            pixelOffsetX={pixelOffsetX}
            pixelOffsetY={pixelOffsetY}
            color={color}
            isInactive={isInactive}
          />
        );
      })}

      {/* Ubicación en vivo compartida por clientes desde la página única del pedido */}
      {viewerMarkers.map(({ viewer: v, pixelOffsetX, pixelOffsetY }) => {
        const vKey = `vloc-${v.order_id || 'ord'}-${v.viewer_id}`;
        const isSelected = selectedViewerKey === vKey;
        const hasMultipleOrders = (orders || []).length > 1;
        const matchedOrder = (orders || []).find(o => String(o.id) === String(v.order_id));
        const resolvedShortName =
          v.short_name ||
          String(matchedOrder?.receiver_name || matchedOrder?.customer_name || '')
            .trim()
            .split(/\s+/)[0] ||
          '';
        const fullDisplayName =
          v.receiver_name || v.customer_name || matchedOrder?.receiver_name || matchedOrder?.customer_name || 'Cliente';
        const updatedMs = v.updated_at ? new Date(v.updated_at).getTime() : 0;
        const isInactive = updatedMs > 0 ? (now - updatedMs > 4 * 60 * 1000) : false;
        const elapsedMin = updatedMs > 0 ? Math.max(1, Math.floor((now - updatedMs) / 60000)) : 0;
        const baseBadge = hasMultipleOrders && resolvedShortName ? `cliente · ${resolvedShortName}` : 'cliente';
        const badgeLabel = isInactive ? `${baseBadge} (sin señal)` : baseBadge;
        const badgeBgClass = isInactive ? 'bg-[#6B7280]' : 'bg-[#16A34A] group-hover:bg-[#15803D]';
        const dotBgClass = isInactive ? 'bg-[#9CA3AF]' : 'bg-[#16A34A]';
        const mapsLiveHref = `https://www.google.com/maps?q=${Number(v.lat)},${Number(v.lng)}`;

        return (
          <OverlayViewF
            key={vKey}
            position={{ lat: Number(v.lat), lng: Number(v.lng) }}
            mapPaneName="floatPane"
            getPixelPositionOffset={(w, h) => ({
              x: -(w / 2) + (pixelOffsetX || 0),
              y: -(h / 2) + (pixelOffsetY || 0),
            })}
          >
            <div
              className="flex flex-col items-center select-none pointer-events-auto"
              style={{ position: 'relative', zIndex: isSelected ? 10005 : 9999 }}
              data-testid={`driver-map-viewer-${v.viewer_id}`}
            >
              {isSelected && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  data-testid={`driver-map-viewer-popup-${v.viewer_id}`}
                  className="mb-1.5 bg-[#1F1517]/95 backdrop-blur-xs text-white rounded-2xl px-2.5 py-2 shadow-xl border border-white/20 flex flex-col items-center gap-1.5 min-w-[148px] animate-in fade-in zoom-in-95 duration-150"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <div className="flex flex-col truncate">
                      <span className={`text-[10px] font-extrabold ${isInactive ? 'text-gray-300' : 'text-emerald-400'} truncate max-w-[120px]`}>
                        {fullDisplayName}
                      </span>
                      {isInactive ? (
                        <span className="text-[8.5px] text-amber-300 font-semibold">
                          Sin señal en vivo (hace {elapsedMin} min)
                        </span>
                      ) : (
                        typeof v.accuracy === 'number' && v.accuracy > 0 && (
                          <span className="text-[8.5px] text-white/60">
                            Precisión GPS: ±{Math.round(v.accuracy)}m
                          </span>
                        )
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedViewerKey(null);
                      }}
                      className="text-white/60 hover:text-white p-0.5 rounded-full cursor-pointer"
                      aria-label="Cerrar"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  <a
                    href={mapsLiveHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    data-testid={`driver-map-viewer-gmaps-${v.viewer_id}`}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full ${isInactive ? 'bg-[#4B5563] hover:bg-[#374151]' : 'bg-[#16A34A] hover:bg-[#15803D]'} text-white text-[10px] font-extrabold shadow-sm active:scale-95 transition-all whitespace-nowrap`}
                  >
                    <Navigation className="w-3 h-3 fill-current shrink-0" />
                    <span>{isInactive ? 'Ir a última ubicación' : 'Ir en Google Maps'}</span>
                  </a>
                </div>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedViewerKey((prev) => (prev === vKey ? null : vKey));
                }}
                title={`Ubicación de ${fullDisplayName}${isInactive ? ` (sin señal hace ${elapsedMin} min)` : typeof v.accuracy === 'number' && v.accuracy > 0 ? ` (GPS ±${Math.round(v.accuracy)}m)` : ''}`}
                className="flex flex-col items-center cursor-pointer group focus:outline-none"
              >
                <div className={`${badgeBgClass} text-white text-[8.5px] font-bold px-1.5 py-0.5 rounded-full shadow-md whitespace-nowrap mb-0.5 border border-white leading-none transition-transform group-active:scale-95`}>
                  {badgeLabel}
                </div>
                <div className="relative flex items-center justify-center">
                  {!isInactive && (
                    <div className="absolute w-7 h-7 rounded-full bg-[#16A34A]/35 animate-ping" />
                  )}
                  <div className={`relative w-4 h-4 rounded-full ${dotBgClass} border-2 border-white shadow-md group-hover:scale-110 transition-transform`} />
                </div>
              </button>
            </div>
          </OverlayViewF>
        );
      })}
    </GoogleMap>
  );
}

export function isScheduledForFutureDay(scheduledForStr) {
  if (!scheduledForStr) return false;
  try {
    return getCalendarDayDiff(scheduledForStr) > 0;
  } catch (_) {
    return false;
  }
}

function DeliveryMapInner({
  isLoaded,
  loadError,
  orders,
  allOrders,
  users,
  title = 'Mapa de Entregas',
  subtitle,
  testId = 'delivery-map',
  hideFutureDays = true,
  centralPoint = null,
  expandHref = null,
  defaultHeight = 320,
  minimal = false,
  deliveryLocations = [],
  viewerLocations = [],
  excludeStoreFromBounds = false,
  showRoute = false,
}) {
  const [centerRequestId, setCenterRequestId] = useState(0);
  const [fitAllRequestId, setFitAllRequestId] = useState(1);
  const [userPanned, setUserPanned] = useState(false);

  // Filter out orders scheduled for a future day so they only appear starting on their scheduled date.
  const visibleOrders = useMemo(() => {
    if (!hideFutureDays) return orders || [];
    return (orders || []).filter(o => !isScheduledForFutureDay(o.scheduled_for));
  }, [orders, hideFutureDays]);

  const effectiveCentralPoint = useMemo(() => {
    if (centralPoint && typeof centralPoint.lat === 'number' && typeof centralPoint.lng === 'number') {
      return { lat: centralPoint.lat, lng: centralPoint.lng };
    }
    return DEFAULT_CENTER;
  }, [centralPoint?.lat, centralPoint?.lng]);

  // JS-based resizable wrapper (CSS `resize` is not supported on divs in Safari).
  // Users can drag the bottom edge/handle to grow the map up to viewport height.
  const wrapperRef = useRef(null);
  const [mapHeight, setMapHeight] = useState(defaultHeight);
  const draggingRef = useRef(null); // { startY, startH }

  const onDragStart = useCallback((clientY) => {
    draggingRef.current = { startY: clientY, startH: mapHeight };
  }, [mapHeight]);

  const onDragMove = useCallback((clientY) => {
    const d = draggingRef.current;
    if (!d) return;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
    const minH = 240;
    const maxH = Math.max(minH + 60, vh - 40);
    const next = Math.min(maxH, Math.max(minH, d.startH + (clientY - d.startY)));
    setMapHeight(next);
  }, []);

  const onDragEnd = useCallback(() => { draggingRef.current = null; }, []);

  useEffect(() => {
    const onMouseMove = (e) => onDragMove(e.clientY);
    const onTouchMove = (e) => {
      if (!draggingRef.current) return;
      if (e.touches && e.touches[0]) onDragMove(e.touches[0].clientY);
      // Prevent page scroll while resizing on touch devices
      if (e.cancelable) e.preventDefault();
    };
    const stop = () => onDragEnd();
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', stop);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', stop);
    window.addEventListener('touchcancel', stop);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', stop);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', stop);
      window.removeEventListener('touchcancel', stop);
    };
  }, [onDragMove, onDragEnd]);

  return (
    <div className={`bg-white rounded-[1.5rem] border border-[#501122]/10 shadow-[0_8px_30px_rgba(80,17,34,0.03)] overflow-hidden ${minimal ? 'h-full flex flex-col min-h-[340px]' : ''}`} data-testid={testId}>
      <div className={minimal ? 'flex-1 min-h-[340px] relative' : 'relative'}>
        {loadError && (
          <p className="text-center py-10 text-[#78686C] text-sm">
            {loadError.message === 'GOOGLE_MAPS_KEY_MISSING'
              ? 'Google Maps no configurado (falta GOOGLE_MAPS_KEY)'
              : 'Error cargando Google Maps'}
          </p>
        )}
        {!isLoaded && !loadError && (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-[#501122]" /></div>
        )}
        {isLoaded && (
          <div
            ref={wrapperRef}
            className={minimal ? 'w-full h-full min-h-[340px] relative' : 'min-h-[240px] relative'}
            style={{ height: minimal ? '100%' : `${mapHeight}px`, touchAction: draggingRef.current ? 'none' : undefined }}
            data-testid={`${testId}-resizable`}
          >
            <div
              className="w-full h-full"
              onWheel={() => setUserPanned(true)}
              onDoubleClick={() => setUserPanned(true)}
              onTouchStart={(e) => {
                if (e.touches && e.touches.length >= 2) {
                  setUserPanned(true);
                }
              }}
              onTouchMove={(e) => {
                if (e.touches && e.touches.length >= 1) {
                  setUserPanned(true);
                }
              }}
            >
              <MapBody
                orders={visibleOrders}
                height="100%"
                centralPoint={effectiveCentralPoint}
                centerRequestId={centerRequestId}
                fitAllRequestId={fitAllRequestId}
                deliveryLocations={deliveryLocations}
                viewerLocations={viewerLocations}
                excludeStoreFromBounds={excludeStoreFromBounds}
                showRoute={showRoute}
                userPanned={userPanned}
                setUserPanned={setUserPanned}
              />
            </div>

            {/* Bottom Right Floating Encuadrar Icon Button */}
            <button
              type="button"
              onClick={() => {
                setFitAllRequestId(id => id + 1);
                setUserPanned(false);
              }}
              data-testid={`${testId}-fit-all-btn`}
              title="Encuadrar automáticamente"
              aria-label="Encuadrar mapa"
              className={`absolute right-3.5 bottom-5 z-10 w-10 h-10 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-all cursor-pointer ${
                userPanned
                  ? 'bg-white text-[#501122] border-2 border-[#501122]/25 hover:bg-[#F3EBE0]'
                  : 'bg-[#501122] hover:bg-[#3D0C19] text-white ring-2 ring-white/80'
              }`}
            >
              <Frame className="h-4.5 w-4.5" />
            </button>

            {!minimal && (
              <>
                <div
                  className="absolute left-0 right-0 bottom-0 h-5 flex items-center justify-center cursor-ns-resize select-none group z-10"
                  style={{ touchAction: 'none', background: 'linear-gradient(to top, rgba(80,17,34,0.06), transparent)' }}
                  onMouseDown={(e) => { e.preventDefault(); onDragStart(e.clientY); }}
                  onTouchStart={(e) => { if (e.touches && e.touches[0]) onDragStart(e.touches[0].clientY); }}
                  onDoubleClick={() => setMapHeight(defaultHeight)}
                  data-testid={`${testId}-resize-handle`}
                  title="Arrastra para ampliar el mapa"
                >
                  <div className="h-1.5 w-14 rounded-full bg-[#501122]/25 group-hover:bg-[#501122]/50 transition-colors"></div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function DeliveryMap(props) {
  return (
    <SafeMapsLoader>
      {({ isLoaded, loadError }) => (
        <DeliveryMapInner isLoaded={isLoaded} loadError={loadError} {...props} />
      )}
    </SafeMapsLoader>
  );
}
