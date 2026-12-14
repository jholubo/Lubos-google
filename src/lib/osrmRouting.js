import { useState, useEffect, useRef } from 'react';

// In-memory LRU cache for client-side OSRM routes so identical origin->dest pairs are never re-fetched
const clientRouteCache = new Map();
const MAX_CLIENT_ROUTE_CACHE = 300;

// Maximum off-route distance (in meters) from pure road geometry before triggering immediate OSRM recalculation
const OFF_ROUTE_RECALC_THRESHOLD_METERS = 26;
// Forward lookahead along road (in meters) so the polyline exits cleanly from the front of the driver marker
const DRIVER_MARKER_LOOKAHEAD_METERS = 8;
// Cooldown (in ms) between consecutive off-route OSRM recalculations for the same leg
const MIN_RECALC_COOLDOWN_MS = 2200;

export function distanceMetersBetween(lat1, lng1, lat2, lng2) {
  if (lat1 === lat2 && lng1 === lng2) return 0;
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const EMPTY_DRIVERS = [];

function areDriverListsEqual(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const da = a[i];
    const db = b[i];
    if (
      da?.delivery_id !== db?.delivery_id ||
      da?.lat !== db?.lat ||
      da?.lng !== db?.lng ||
      da?.color !== db?.color ||
      da?.name !== db?.name ||
      da?.photo_url !== db?.photo_url ||
      da?.updated_at !== db?.updated_at
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Smoothly interpolates an array of live delivery drivers using requestAnimationFrame
 * so driver pins glide seamlessly across the map instead of jumping between GPS updates.
 * Zero extra server/network requests.
 */
export function useSmoothDriverLocations(rawDrivers = EMPTY_DRIVERS, durationMs = 1150) {
  const [smoothDrivers, setSmoothDrivers] = useState(() =>
    Array.isArray(rawDrivers) && rawDrivers.length > 0 ? rawDrivers : EMPTY_DRIVERS
  );
  const animStateRef = useRef(new Map()); // Map<delivery_id, { fromLat, fromLng, toLat, toLng, currentLat, currentLng, startMs }>
  const rafRef = useRef(null);

  useEffect(() => {
    if (!Array.isArray(rawDrivers) || rawDrivers.length === 0) {
      animStateRef.current.clear();
      setSmoothDrivers((prev) => (prev.length === 0 ? prev : EMPTY_DRIVERS));
      return;
    }

    const now = performance.now();
    const stateMap = animStateRef.current;
    const activeIds = new Set();
    let needsAnimation = false;

    for (const d of rawDrivers) {
      if (!d || d.delivery_id == null) continue;
      const id = String(d.delivery_id);
      activeIds.add(id);
      const targetLat = Number(d.lat);
      const targetLng = Number(d.lng);
      if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) continue;

      const existing = stateMap.get(id);
      if (!existing) {
        stateMap.set(id, {
          fromLat: targetLat,
          fromLng: targetLng,
          toLat: targetLat,
          toLng: targetLng,
          currentLat: targetLat,
          currentLng: targetLng,
          startMs: now,
          done: true,
        });
      } else if (
        Math.abs(existing.toLat - targetLat) > 0.000008 ||
        Math.abs(existing.toLng - targetLng) > 0.000008
      ) {
        const dist = distanceMetersBetween(existing.currentLat, existing.currentLng, targetLat, targetLng);
        // Smoothly animate movements between 1m and 2000m; snap immediately if teleported > 2km
        if (dist >= 1 && dist <= 2000) {
          existing.fromLat = existing.currentLat;
          existing.fromLng = existing.currentLng;
          existing.toLat = targetLat;
          existing.toLng = targetLng;
          existing.startMs = now;
          existing.done = false;
          needsAnimation = true;
        } else {
          existing.fromLat = targetLat;
          existing.fromLng = targetLng;
          existing.toLat = targetLat;
          existing.toLng = targetLng;
          existing.currentLat = targetLat;
          existing.currentLng = targetLng;
          existing.done = true;
        }
      } else if (!existing.done) {
        needsAnimation = true;
      }
    }

    for (const key of stateMap.keys()) {
      if (!activeIds.has(key)) stateMap.delete(key);
    }

    const buildSnapshot = () =>
      rawDrivers.map((d) => {
        if (!d || d.delivery_id == null) return d;
        const st = stateMap.get(String(d.delivery_id));
        if (!st) return d;
        return {
          ...d,
          lat: st.currentLat,
          lng: st.currentLng,
        };
      });

    if (!needsAnimation) {
      const nextSnap = buildSnapshot();
      setSmoothDrivers((prev) => (areDriverListsEqual(prev, nextSnap) ? prev : nextSnap));
      return;
    }

    const step = (ts) => {
      let anyActive = false;
      for (const st of stateMap.values()) {
        if (st.done) continue;
        const elapsed = ts - st.startMs;
        const t = Math.min(1, Math.max(0, elapsed / durationMs));
        // Smooth cubic ease-out so movement feels natural
        const eased = 1 - Math.pow(1 - t, 3);
        st.currentLat = st.fromLat + (st.toLat - st.fromLat) * eased;
        st.currentLng = st.fromLng + (st.toLng - st.fromLng) * eased;
        if (t >= 1) {
          st.currentLat = st.toLat;
          st.currentLng = st.toLng;
          st.done = true;
        } else {
          anyActive = true;
        }
      }

      const nextSnap = buildSnapshot();
      setSmoothDrivers((prev) => (areDriverListsEqual(prev, nextSnap) ? prev : nextSnap));

      if (anyActive) {
        rafRef.current = requestAnimationFrame(step);
      }
    };

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [rawDrivers, durationMs]);

  return smoothDrivers;
}

/**
 * Smoothly interpolates a single { lat, lng } coordinate object (used on OrderTrackingPage).
 */
export function useSmoothSingleCoord(targetCoord, durationMs = 1150) {
  const [smoothCoord, setSmoothCoord] = useState(targetCoord);
  const stateRef = useRef(null);
  const rafRef = useRef(null);
  const hasCoord =
    Boolean(targetCoord) &&
    typeof targetCoord.lat === 'number' &&
    typeof targetCoord.lng === 'number' &&
    !isNaN(targetCoord.lat) &&
    !isNaN(targetCoord.lng);
  const targetLatProp = hasCoord ? Number(targetCoord.lat) : null;
  const targetLngProp = hasCoord ? Number(targetCoord.lng) : null;

  useEffect(() => {
    if (!hasCoord || targetLatProp === null || targetLngProp === null) {
      stateRef.current = null;
      setSmoothCoord((prev) => (prev == null ? prev : null));
      return;
    }

    const targetLat = targetLatProp;
    const targetLng = targetLngProp;
    const now = performance.now();

    if (!stateRef.current) {
      stateRef.current = {
        fromLat: targetLat,
        fromLng: targetLng,
        toLat: targetLat,
        toLng: targetLng,
        currentLat: targetLat,
        currentLng: targetLng,
        startMs: now,
      };
      setSmoothCoord((prev) =>
        prev && prev.lat === targetLat && prev.lng === targetLng
          ? prev
          : { lat: targetLat, lng: targetLng }
      );
      return;
    }

    const st = stateRef.current;
    const dist = distanceMetersBetween(st.currentLat, st.currentLng, targetLat, targetLng);
    if (dist < 1 || dist > 2000) {
      st.fromLat = targetLat;
      st.fromLng = targetLng;
      st.toLat = targetLat;
      st.toLng = targetLng;
      st.currentLat = targetLat;
      st.currentLng = targetLng;
      setSmoothCoord((prev) =>
        prev && prev.lat === targetLat && prev.lng === targetLng
          ? prev
          : { lat: targetLat, lng: targetLng }
      );
      return;
    }

    st.fromLat = st.currentLat;
    st.fromLng = st.currentLng;
    st.toLat = targetLat;
    st.toLng = targetLng;
    st.startMs = now;

    const step = (ts) => {
      const elapsed = ts - st.startMs;
      const t = Math.min(1, Math.max(0, elapsed / durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      st.currentLat = st.fromLat + (st.toLat - st.fromLat) * eased;
      st.currentLng = st.fromLng + (st.toLng - st.fromLng) * eased;

      setSmoothCoord({
        lat: st.currentLat,
        lng: st.currentLng,
      });

      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      }
    };

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [hasCoord, targetLatProp, targetLngProp, durationMs]);

  return smoothCoord;
}

/**
 * Fetches 100% free ($0.00) road route coordinates and distance via OSRM directly,
 * with fallback to backend /api/public/route-polyline (which also uses OSRM).
 */
export async function fetchOsrmRoute(origLat, origLng, destLat, destLng) {
  const oLat = Number(origLat);
  const oLng = Number(origLng);
  const dLat = Number(destLat);
  const dLng = Number(destLng);

  if (
    !Number.isFinite(oLat) ||
    !Number.isFinite(oLng) ||
    !Number.isFinite(dLat) ||
    !Number.isFinite(dLng)
  ) {
    return null;
  }

  const cacheKey = `${oLat.toFixed(4)},${oLng.toFixed(4)}->${dLat.toFixed(4)},${dLng.toFixed(4)}`;
  const cached = clientRouteCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  // 1. Direct OSRM query ($0.00, 0 server load)
  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?geometries=geojson&overview=full`;
    const res = await fetch(osrmUrl);
    if (res.ok) {
      const data = await res.json();
      const route = data?.routes?.[0];
      const coords = route?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        const points = coords.map((c) => ({ lat: Number(c[1]), lng: Number(c[0]) }));
        const distanceKm =
          typeof route.distance === 'number'
            ? Math.round((route.distance / 1000) * 10) / 10
            : null;
        const result = {
          points,
          distanceKm,
          distanceText: distanceKm !== null ? `${distanceKm} km` : null,
        };
        if (clientRouteCache.size >= MAX_CLIENT_ROUTE_CACHE) {
          const firstKey = clientRouteCache.keys().next().value;
          if (firstKey) clientRouteCache.delete(firstKey);
        }
        clientRouteCache.set(cacheKey, result);
        return result;
      }
    }
  } catch {
    // Fallback to backend OSRM endpoint below
  }

  // 2. Fallback: Server OSRM route endpoint ($0.00)
  try {
    const srvRes = await fetch(
      `/api/public/route-polyline?orig_lat=${oLat}&orig_lng=${oLng}&dest_lat=${dLat}&dest_lng=${dLng}`
    );
    if (srvRes.ok) {
      const srvData = await srvRes.json();
      if (Array.isArray(srvData.points) && srvData.points.length >= 2) {
        const result = {
          points: srvData.points,
          distanceKm: null,
          distanceText: null,
        };
        clientRouteCache.set(cacheKey, result);
        return result;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Walks `advanceMeters` forward along a road polyline starting from vertex 0,
 * returning `[lookaheadPoint, ...verticesAfterLookahead]`.
 * This prevents sideways perpendicular "hooks" when the driver's GPS is slightly off the street centerline
 * and ensures the line always emerges cleanly from the front edge of the driver's avatar.
 */
function buildLookaheadRenderedPath(roadVertices, driverLat, driverLng, advanceMeters = DRIVER_MARKER_LOOKAHEAD_METERS) {
  if (!Array.isArray(roadVertices) || roadVertices.length === 0) {
    return [{ lat: driverLat, lng: driverLng }];
  }
  if (roadVertices.length === 1) {
    return [{ lat: driverLat, lng: driverLng }, roadVertices[0]];
  }

  let remainingAdvance = advanceMeters;
  let cutIndex = 0;
  let lookaheadPoint = roadVertices[0];

  for (let i = 0; i < roadVertices.length - 1; i++) {
    const a = roadVertices[i];
    const b = roadVertices[i + 1];
    const segLen = distanceMetersBetween(a.lat, a.lng, b.lat, b.lng);
    if (segLen <= 0.05) {
      cutIndex = i + 1;
      lookaheadPoint = b;
      continue;
    }
    if (remainingAdvance <= segLen) {
      const ratio = remainingAdvance / segLen;
      lookaheadPoint = {
        lat: a.lat + ratio * (b.lat - a.lat),
        lng: a.lng + ratio * (b.lng - a.lng),
      };
      cutIndex = i + 1;
      remainingAdvance = 0;
      break;
    }
    remainingAdvance -= segLen;
    cutIndex = i + 1;
    lookaheadPoint = b;
  }

  const tail = roadVertices.slice(cutIndex);
  const result = [{ lat: driverLat, lng: driverLng }, lookaheadPoint, ...tail];
  return result.length >= 2
    ? result
    : [{ lat: driverLat, lng: driverLng }, roadVertices[roadVertices.length - 1]];
}

/**
 * Projects a driver's current GPS position onto pure OSRM road geometry (`baseRoadPath`).
 * - NEVER inserts the driver's off-road GPS coordinate into `nextBaseRoadPath` (which previously caused a
 *   rubber-band segment that prevented off-route detection and made the driver pass over the line).
 * - Monotonically slices off already-traveled road segments behind `bestProjectedPoint` so the traveled line
 *   can never reappear behind or underneath the driver.
 * - Uses forward-lookahead rendering so the visible polyline exits cleanly from the front of the driver pin.
 * - Immediately returns `{ needsRecalc: true }` as soon as the driver deviates > 26m onto another street or reverses > 26m.
 */
export function trimRouteOrCheckDeviation(baseRoadPath, driverLat, driverLng) {
  if (!Array.isArray(baseRoadPath) || baseRoadPath.length < 2) {
    return { needsRecalc: true, nextBaseRoadPath: null, trimmedPath: null };
  }

  const pLat = Number(driverLat);
  const pLng = Number(driverLng);
  const cosLat = Math.cos((pLat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * cosLat;

  let minTrueDistanceMeters = Infinity;
  let bestScore = Infinity;
  let bestSegmentIndex = 0;
  let bestProjectedPoint = baseRoadPath[0];
  let cumulativeAlongRoadMeters = 0;

  for (let i = 0; i < baseRoadPath.length - 1; i++) {
    const a = baseRoadPath[i];
    const b = baseRoadPath[i + 1];

    const bx = (b.lng - a.lng) * metersPerDegLng;
    const by = (b.lat - a.lat) * metersPerDegLat;
    const px = (pLng - a.lng) * metersPerDegLng;
    const py = (pLat - a.lat) * metersPerDegLat;

    const abLenSq = bx * bx + by * by;
    const segLenMeters = Math.sqrt(abLenSq);
    let t = 0;
    if (abLenSq > 0.0001) {
      t = Math.max(0, Math.min(1, (px * bx + py * by) / abLenSq));
    }

    const projX = t * bx;
    const projY = t * by;
    const dist = Math.hypot(px - projX, py - projY);

    // Small forward-continuity penalty after 200m so intersecting/parallel streets 1km ahead aren't picked prematurely
    const alongPenalty =
      cumulativeAlongRoadMeters > 200 ? (cumulativeAlongRoadMeters - 200) * 0.015 : 0;
    const score = dist + alongPenalty;

    if (score < bestScore) {
      bestScore = score;
      minTrueDistanceMeters = dist;
      bestSegmentIndex = i;
      bestProjectedPoint = {
        lat: a.lat + t * (b.lat - a.lat),
        lng: a.lng + t * (b.lng - a.lng),
      };
    }

    cumulativeAlongRoadMeters += segLenMeters;
  }

  if (minTrueDistanceMeters > OFF_ROUTE_RECALC_THRESHOLD_METERS) {
    return { needsRecalc: true, nextBaseRoadPath: null, trimmedPath: null };
  }

  // Pure road geometry from the driver's projected point forward (monotonically shrinking, never polluted by off-road GPS)
  const remainingRoadVertices = baseRoadPath.slice(bestSegmentIndex + 1);
  const nextBaseRoadPath = [bestProjectedPoint, ...remainingRoadVertices];
  if (nextBaseRoadPath.length < 2) {
    nextBaseRoadPath.push(baseRoadPath[baseRoadPath.length - 1]);
  }

  // Visual polyline path with forward lookahead so the driver never drives over a trailing/sideways line
  const renderedPath = buildLookaheadRenderedPath(
    nextBaseRoadPath,
    pLat,
    pLng,
    DRIVER_MARKER_LOOKAHEAD_METERS
  );

  return {
    needsRecalc: false,
    nextBaseRoadPath,
    trimmedPath: renderedPath,
  };
}

function getOrderEnCaminoTimestamp(o) {
  if (typeof o?.en_camino_at_ms === 'number' && Number.isFinite(o.en_camino_at_ms)) {
    return o.en_camino_at_ms;
  }
  const qd = String(o?.quote_description || '');
  const m = qd.match(/EN_CAMINO_TS:(\d+)/);
  if (m && m[1]) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (o?.updated_at) {
    const uMs = new Date(o.updated_at).getTime();
    if (Number.isFinite(uMs)) return uMs;
  }
  if (o?.created_at) {
    const cMs = new Date(o.created_at).getTime();
    if (Number.isFinite(cMs)) return cMs;
  }
  return 0;
}

/**
 * Builds chained route segments for every delivery driver that has at least one order in `status === 'en_camino'`:
 * - Works EVEN WHEN the driver is still inside the store (< 80m) or hasn't sent a GPS update in the last 5 minutes
 *   by resolving the driver's coordinates from `roadDrivers` -> `allKnownDrivers` -> `fallbackOrigin` (store coordinates).
 * - Sorted chronologically by when "En camino" was clicked (`en_camino_at_ms` ascending).
 * - 1st order in "en_camino": SOLID line from the delivery driver's current GPS (or store) -> 1st order
 *   (trimmed dynamically at 60fps in memory as the driver advances).
 * - 2nd order (and any subsequent order) put in "en_camino" without having delivered the previous one:
 *   DOTTED/DASHED line from the previous order (1st order) -> 2nd order.
 */
export function buildDriverRouteTargets(
  roadDrivers = [],
  orderPoints = [],
  resolveColor,
  fallbackOrigin = null,
  allKnownDrivers = []
) {
  if (!Array.isArray(orderPoints) || orderPoints.length === 0) return [];

  // Map active smoothed drivers and raw known drivers by delivery_id
  const driverMap = new Map();
  if (Array.isArray(allKnownDrivers)) {
    for (const d of allKnownDrivers) {
      if (!d || d.delivery_id == null) continue;
      const lat = Number(d.lat);
      const lng = Number(d.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        driverMap.set(String(d.delivery_id), { ...d, lat, lng });
      }
    }
  }
  if (Array.isArray(roadDrivers)) {
    for (const d of roadDrivers) {
      if (!d || d.delivery_id == null) continue;
      const lat = Number(d.lat);
      const lng = Number(d.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        driverMap.set(String(d.delivery_id), { ...d, lat, lng });
      }
    }
  }

  // Group all actively "en_camino" orders by delivery_id
  const ordersByDriver = new Map();
  for (const o of orderPoints) {
    if (
      !o ||
      o.delivery_id == null ||
      o.wait_for_notice ||
      o.status !== 'en_camino' ||
      !Number.isFinite(Number(o.lat)) ||
      !Number.isFinite(Number(o.lng))
    ) {
      continue;
    }
    const dId = String(o.delivery_id);
    if (!ordersByDriver.has(dId)) {
      ordersByDriver.set(dId, []);
    }
    ordersByDriver.get(dId).push(o);
  }

  if (ordersByDriver.size === 0) return [];

  const hasFallbackOrigin =
    fallbackOrigin &&
    Number.isFinite(Number(fallbackOrigin.lat)) &&
    Number.isFinite(Number(fallbackOrigin.lng));

  const targets = [];

  for (const [driverId, driverOrders] of ordersByDriver.entries()) {
    const knownDriver = driverMap.get(driverId);
    let dLat = knownDriver ? Number(knownDriver.lat) : NaN;
    let dLng = knownDriver ? Number(knownDriver.lng) : NaN;

    if (!Number.isFinite(dLat) || !Number.isFinite(dLng)) {
      if (hasFallbackOrigin) {
        dLat = Number(fallbackOrigin.lat);
        dLng = Number(fallbackOrigin.lng);
      } else {
        continue;
      }
    }

    const enCaminoOrders = driverOrders.slice().sort((a, b) => {
      const tsA = getOrderEnCaminoTimestamp(a);
      const tsB = getOrderEnCaminoTimestamp(b);
      if (tsA !== tsB) return tsA - tsB;
      return String(a.id).localeCompare(String(b.id));
    });

    const firstOrderColor = enCaminoOrders[0]?.delivery_color || null;
    const color =
      knownDriver?.color ||
      firstOrderColor ||
      (typeof resolveColor === 'function' ? resolveColor(driverId) : '#4285F4');

    for (let idx = 0; idx < enCaminoOrders.length; idx++) {
      const o = enCaminoOrders[idx];
      const isFirstStop = idx === 0;
      const prevOrder = idx > 0 ? enCaminoOrders[idx - 1] : null;

      const origLat = isFirstStop ? dLat : Number(prevOrder.lat);
      const origLng = isFirstStop ? dLng : Number(prevOrder.lng);
      const destLat = Number(o.lat);
      const destLng = Number(o.lng);

      targets.push({
        key: isFirstStop
          ? `drv:${driverId}->ord:${o.id}:solid`
          : `ord:${prevOrder.id}->ord:${o.id}:dashed`,
        driverId,
        orderId: String(o.id),
        origLat,
        origLng,
        destLat,
        destLng,
        color,
        isDashed: !isFirstStop,
        trimWithDriver: isFirstStop,
      });
    }
  }

  return targets;
}

/**
 * React hook that draws and live-updates chained OSRM road route polylines on a GoogleMap instance
 * for every active delivery driver in their exact assigned color:
 * - Solid line from driver (or store if driver is still at store) -> 1st "en_camino" order (with live 60fps local trimming).
 * - Dotted/dashed line from 1st "en_camino" order -> 2nd "en_camino" order (when 2+ orders are "en_camino").
 * - In-flight OSRM requests are NEVER cancelled by 60fps animation re-renders.
 */
export function useDriverLiveRoutes({
  mapInstance,
  roadDrivers = [],
  orderPoints = [],
  resolveColor,
  enabled = true,
  fallbackOrigin = null,
  allKnownDrivers = [],
}) {
  // Map<key, { shadowPoly, mainPoly, mapInstance, baseRoadPath, origLat, origLng, destLat, destLng, color, isDashed, fetching, lastFetchMs, lastFetchOrigLat, lastFetchOrigLng }>
  const routeEntriesRef = useRef(new Map());
  const isMountedRef = useRef(true);
  const activeKeysRef = useRef(new Set());
  const latestTargetsRef = useRef(new Map());
  const mapInstanceRef = useRef(mapInstance);
  mapInstanceRef.current = mapInstance;

  useEffect(() => {
    isMountedRef.current = true;
    const entries = routeEntriesRef.current;
    return () => {
      isMountedRef.current = false;
      for (const entry of entries.values()) {
        try { entry.shadowPoly?.setMap(null); } catch { /* ignore */ }
        try { entry.mainPoly?.setMap(null); } catch { /* ignore */ }
      }
      entries.clear();
    };
  }, []);

  useEffect(() => {
    const entries = routeEntriesRef.current;
    mapInstanceRef.current = mapInstance;

    if (!enabled || !mapInstance || !window.google?.maps?.Polyline) {
      for (const entry of entries.values()) {
        try { entry.shadowPoly?.setMap(null); } catch { /* ignore */ }
        try { entry.mainPoly?.setMap(null); } catch { /* ignore */ }
      }
      entries.clear();
      activeKeysRef.current.clear();
      latestTargetsRef.current.clear();
      return;
    }

    const targets = buildDriverRouteTargets(
      roadDrivers,
      orderPoints,
      resolveColor,
      fallbackOrigin,
      allKnownDrivers
    );
    const activeKeys = new Set(targets.map((t) => t.key));
    activeKeysRef.current = activeKeys;

    const targetMap = new Map();
    for (const t of targets) {
      targetMap.set(t.key, t);
    }
    latestTargetsRef.current = targetMap;

    // Remove polylines for completed/unassigned/changed legs
    for (const [key, entry] of entries.entries()) {
      if (!activeKeys.has(key)) {
        try { entry.shadowPoly?.setMap(null); } catch { /* ignore */ }
        try { entry.mainPoly?.setMap(null); } catch { /* ignore */ }
        entries.delete(key);
      }
    }

    const buildDashedIcons = (strokeColor) => [
      {
        icon: {
          path: 'M 0,-1 0,1',
          strokeOpacity: 1,
          strokeColor,
          strokeWeight: 4.5,
          scale: 3.5,
        },
        offset: '0',
        repeat: '16px',
      },
    ];

    const renderOrUpdatePolyline = (
      key,
      renderedCoords,
      baseRoadCoords,
      color,
      origLat,
      origLng,
      destLat,
      destLng,
      isDashed
    ) => {
      const activeMap = mapInstanceRef.current || mapInstance;
      if (!isMountedRef.current || !activeMap || !window.google?.maps?.Polyline) return;
      if (!Array.isArray(renderedCoords) || renderedCoords.length < 2) return;

      const existing = entries.get(key);
      if (existing && existing.shadowPoly && existing.mainPoly) {
        if (existing.mapInstance !== activeMap) {
          try { existing.shadowPoly.setMap(activeMap); } catch { /* ignore */ }
          try { existing.mainPoly.setMap(activeMap); } catch { /* ignore */ }
          existing.mapInstance = activeMap;
        }
        existing.shadowPoly.setPath(renderedCoords);
        existing.mainPoly.setPath(renderedCoords);
        if (existing.color !== color || existing.isDashed !== isDashed) {
          existing.mainPoly.setOptions(
            isDashed
              ? {
                  strokeColor: color,
                  strokeOpacity: 0,
                  icons: buildDashedIcons(color),
                }
              : {
                  strokeColor: color,
                  strokeOpacity: 0.94,
                  icons: null,
                }
          );
          existing.color = color;
          existing.isDashed = isDashed;
        }
        if (Array.isArray(baseRoadCoords) && baseRoadCoords.length >= 2) {
          existing.baseRoadPath = baseRoadCoords;
        }
        existing.origLat = origLat;
        existing.origLng = origLng;
        existing.destLat = destLat;
        existing.destLng = destLng;
      } else {
        const shadowPoly = new window.google.maps.Polyline({
          path: renderedCoords,
          strokeColor: '#1F1517',
          strokeOpacity: isDashed ? 0.18 : 0.28,
          strokeWeight: isDashed ? 6 : 7,
          geodesic: true,
          clickable: false,
          zIndex: isDashed ? 10 : 12,
          map: activeMap,
        });
        const mainPoly = new window.google.maps.Polyline({
          path: renderedCoords,
          strokeColor: color,
          strokeOpacity: isDashed ? 0 : 0.94,
          strokeWeight: 4.5,
          icons: isDashed ? buildDashedIcons(color) : null,
          geodesic: true,
          clickable: false,
          zIndex: isDashed ? 11 : 13,
          map: activeMap,
        });
        const prevMeta = entries.get(key);
        entries.set(key, {
          shadowPoly,
          mainPoly,
          mapInstance: activeMap,
          baseRoadPath:
            Array.isArray(baseRoadCoords) && baseRoadCoords.length >= 2
              ? baseRoadCoords
              : renderedCoords,
          origLat,
          origLng,
          destLat,
          destLng,
          color,
          isDashed,
          fetching: false,
          lastFetchMs: prevMeta?.lastFetchMs || Date.now(),
          lastFetchOrigLat: prevMeta?.lastFetchOrigLat ?? origLat,
          lastFetchOrigLng: prevMeta?.lastFetchOrigLng ?? origLng,
        });
      }
    };

    const nowMs = Date.now();

    for (const target of targets) {
      const { key, origLat, origLng, destLat, destLng, color, isDashed, trimWithDriver } = target;

      // For the active driver->1st stop leg, if driver has arrived within 20m of destination, hide leg
      if (trimWithDriver && distanceMetersBetween(origLat, origLng, destLat, destLng) < 20) {
        const existing = entries.get(key);
        if (existing) {
          try { existing.shadowPoly?.setMap(null); } catch { /* ignore */ }
          try { existing.mainPoly?.setMap(null); } catch { /* ignore */ }
          entries.delete(key);
        }
        continue;
      }

      const existing = entries.get(key);
      const destChanged =
        existing &&
        (Math.abs(existing.destLat - destLat) > 0.0001 ||
          Math.abs(existing.destLng - destLng) > 0.0001);

      if (
        existing &&
        Array.isArray(existing.baseRoadPath) &&
        existing.baseRoadPath.length >= 2 &&
        !destChanged
      ) {
        if (trimWithDriver) {
          const { needsRecalc, nextBaseRoadPath, trimmedPath } = trimRouteOrCheckDeviation(
            existing.baseRoadPath,
            origLat,
            origLng
          );
          if (!needsRecalc && trimmedPath && nextBaseRoadPath) {
            // 0 network calls: update solid polyline path in memory at 60fps as driver glides along the route!
            renderOrUpdatePolyline(
              key,
              trimmedPath,
              nextBaseRoadPath,
              color,
              origLat,
              origLng,
              destLat,
              destLng,
              isDashed
            );
            continue;
          }

          // Driver went off-route (> 26m): check cooldown so we don't spam OSRM on every 16ms frame while waiting
          const sinceLastFetch = nowMs - (existing.lastFetchMs || 0);
          const movedSinceFetch =
            existing.lastFetchOrigLat != null && existing.lastFetchOrigLng != null
              ? distanceMetersBetween(
                  existing.lastFetchOrigLat,
                  existing.lastFetchOrigLng,
                  origLat,
                  origLng
                )
              : Infinity;

          if (existing.fetching || (sinceLastFetch < MIN_RECALC_COOLDOWN_MS && movedSinceFetch < 14)) {
            continue;
          }
        } else {
          // Static chained leg (Order 1 -> Order 2 dashed): if origin hasn't changed, keep existing polyline (0 calls)
          const origChanged =
            Math.abs(existing.origLat - origLat) > 0.0001 ||
            Math.abs(existing.origLng - origLng) > 0.0001;
          if (!origChanged) {
            renderOrUpdatePolyline(
              key,
              existing.baseRoadPath,
              existing.baseRoadPath,
              color,
              origLat,
              origLng,
              destLat,
              destLng,
              isDashed
            );
            continue;
          }
        }
      }

      // Avoid duplicate concurrent OSRM requests for the same leg key
      if (existing?.fetching) continue;
      if (existing) {
        existing.fetching = true;
        existing.lastFetchMs = nowMs;
        existing.lastFetchOrigLat = origLat;
        existing.lastFetchOrigLng = origLng;
      } else {
        entries.set(key, {
          shadowPoly: null,
          mainPoly: null,
          baseRoadPath: null,
          origLat,
          origLng,
          destLat,
          destLng,
          color,
          isDashed,
          fetching: true,
          lastFetchMs: nowMs,
          lastFetchOrigLat: origLat,
          lastFetchOrigLng: origLng,
        });
      }

      fetchOsrmRoute(origLat, origLng, destLat, destLng)
        .then((res) => {
          const currentEntry = entries.get(key);
          if (currentEntry) currentEntry.fetching = false;
          if (!isMountedRef.current || !activeKeysRef.current.has(key)) return;

          const latestTarget = latestTargetsRef.current.get(key) || target;
          const curOrigLat = latestTarget.origLat;
          const curOrigLng = latestTarget.origLng;
          const curDestLat = latestTarget.destLat;
          const curDestLng = latestTarget.destLng;
          const curColor = latestTarget.color;
          const curDashed = latestTarget.isDashed;

          if (res && Array.isArray(res.points) && res.points.length >= 2) {
            if (latestTarget.trimWithDriver) {
              const trimmed = trimRouteOrCheckDeviation(res.points, curOrigLat, curOrigLng);
              const basePath = trimmed.nextBaseRoadPath || res.points;
              const visualPath =
                trimmed.trimmedPath ||
                buildLookaheadRenderedPath(res.points, curOrigLat, curOrigLng, DRIVER_MARKER_LOOKAHEAD_METERS);
              renderOrUpdatePolyline(
                key,
                visualPath,
                basePath,
                curColor,
                curOrigLat,
                curOrigLng,
                curDestLat,
                curDestLng,
                curDashed
              );
            } else {
              renderOrUpdatePolyline(
                key,
                res.points,
                res.points,
                curColor,
                curOrigLat,
                curOrigLng,
                curDestLat,
                curDestLng,
                curDashed
              );
            }
          } else {
            // Straight-line fallback if OSRM is temporarily unreachable so the route is never invisible
            const fallbackPts = [
              { lat: curOrigLat, lng: curOrigLng },
              { lat: curDestLat, lng: curDestLng },
            ];
            renderOrUpdatePolyline(
              key,
              fallbackPts,
              fallbackPts,
              curColor,
              curOrigLat,
              curOrigLng,
              curDestLat,
              curDestLng,
              curDashed
            );
          }
        })
        .catch(() => {
          const currentEntry = entries.get(key);
          if (currentEntry) currentEntry.fetching = false;
        });
    }
  }, [mapInstance, roadDrivers, orderPoints, resolveColor, enabled, fallbackOrigin, allKnownDrivers]);
}
