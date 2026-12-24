import fs from 'node:fs';
import path from 'node:path';

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    !isNaN(lat) &&
    !isNaN(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export function isVenezuelaCoords(lat: number, lng: number): boolean {
  return (
    isValidLatLng(lat, lng) &&
    lat >= 0.5 &&
    lat <= 13.0 &&
    lng >= -73.6 &&
    lng <= -59.5
  );
}

function roundCoord6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function parseDmsToDecimal(dmsStr: string): [number, number] | null {
  // Matches e.g. 10°29'06.4"N 66°51'40.4"W or 10°29'06.4"N+66°51'40.4"W
  const dmsRegex = /(\d{1,3})\s*°\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″]|''|)\s*([NSns])[\s,+]+(\d{1,3})\s*°\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″]|''|)\s*([EWewOo])/g;
  for (const m of dmsStr.matchAll(dmsRegex)) {
    let lat = parseInt(m[1], 10) + parseInt(m[2], 10) / 60 + parseFloat(m[3]) / 3600;
    if (m[4].toUpperCase() === 'S') lat = -lat;
    let lng = parseInt(m[5], 10) + parseInt(m[6], 10) / 60 + parseFloat(m[7]) / 3600;
    const ew = m[8].toUpperCase();
    if (ew === 'W' || ew === 'O') lng = -lng;
    lat = roundCoord6(lat);
    lng = roundCoord6(lng);
    if (isVenezuelaCoords(lat, lng)) return [lat, lng];
  }
  return null;
}

function unwrapRedirectUrl(rawUrl: string): string {
  let url = rawUrl.trim();
  for (let i = 0; i < 3; i++) {
    try {
      if (
        (url.includes('l.facebook.com') ||
          url.includes('lm.facebook.com') ||
          url.includes('consent.google.com') ||
          url.includes('google.com/url')) &&
        (url.includes('u=') || url.includes('continue=') || url.includes('url=') || url.includes('q='))
      ) {
        const parsed = new URL(url);
        const inner =
          parsed.searchParams.get('u') ||
          parsed.searchParams.get('continue') ||
          parsed.searchParams.get('url') ||
          parsed.searchParams.get('q');
        if (inner && inner.startsWith('http')) {
          url = decodeURIComponent(inner);
          continue;
        }
      }
    } catch {
      // ignore malformed URL
    }
    break;
  }
  return url;
}

export function parseCoordsFromUrl(input: string): [number, number] | null {
  if (!input || typeof input !== 'string') return null;

  let text = unwrapRedirectUrl(input);
  try {
    // Also prepare a decoded version for percent-encoded coordinates/DMS
    const decoded = decodeURIComponent(text);
    text = `${text} ${decoded}`;
  } catch {
    // ignore partial encoding errors
  }

  // Priority 1: !3d!4d = exact place/pin coordinates in Google Maps data payload.
  // Filter strictly to Venezuela so placeholder US coords are never accepted.
  const all3d4d = [...text.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
  for (let i = all3d4d.length - 1; i >= 0; i--) {
    const lat = parseFloat(all3d4d[i][1]);
    const lng = parseFloat(all3d4d[i][2]);
    if (isVenezuelaCoords(lat, lng)) return [roundCoord6(lat), roundCoord6(lng)];
  }

  // Priority 1b: !2d(lng)!3d(lat) in Google Maps embed/pb links
  for (const m2d3d of text.matchAll(/!2d(-?\d+\.\d+)!3d(-?\d+\.\d+)/g)) {
    const lng = parseFloat(m2d3d[1]);
    const lat = parseFloat(m2d3d[2]);
    if (isVenezuelaCoords(lat, lng)) return [roundCoord6(lat), roundCoord6(lng)];
  }

  // Priority 2: Explicit query/pin parameters (?q=lat,lng, ?query=lat,lng, ?ll=lat,lng, ?destination=lat,lng, ?center=lat,lng)
  for (const mParam of text.matchAll(/[?&](?:q|query|ll|sll|center|destination|daddr|latlng)=(-?\d+\.\d+)\s*(?:,|%2C|\s)\s*(-?\d+\.\d+)/gi)) {
    const lat = parseFloat(mParam[1]);
    const lng = parseFloat(mParam[2]);
    if (isVenezuelaCoords(lat, lng)) return [roundCoord6(lat), roundCoord6(lng)];
  }

  // Priority 2b: Google Maps /search/lat,lng or /place/lat,lng or /dir//lat,lng (common expansion of maps.app.goo.gl dropped pins)
  for (const mPath of text.matchAll(/\/maps\/(?:search|place|dir\/[^/]*)\/\s*(-?\d+\.\d+)\s*(?:,|%2C|\+|\s)\s*\+?(-?\d+\.\d+)/gi)) {
    const lat = parseFloat(mPath[1]);
    const lng = parseFloat(mPath[2]);
    if (isVenezuelaCoords(lat, lng)) return [roundCoord6(lat), roundCoord6(lng)];
  }

  // Priority 2c: DMS coordinates (e.g. 10°29'06.4"N 66°51'40.4"W often present in mobile shared pins)
  const dmsCoords = parseDmsToDecimal(text);
  if (dmsCoords) return dmsCoords;

  // Priority 3: @lat,lng = camera center in Google Maps URLs
  for (const mAt of text.matchAll(/@(-?\d+\.\d+),(-?\d+\.\d+)/g)) {
    const lat = parseFloat(mAt[1]);
    const lng = parseFloat(mAt[2]);
    if (isVenezuelaCoords(lat, lng)) return [roundCoord6(lat), roundCoord6(lng)];
  }

  // Priority 4: Raw coordinate pair pasted directly (e.g. "10.485123, -66.861234")
  for (const mRaw of text.matchAll(/(?:^|[\s(])(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})(?:$|[\s)])/g)) {
    const lat = parseFloat(mRaw[1]);
    const lng = parseFloat(mRaw[2]);
    if (isVenezuelaCoords(lat, lng)) return [roundCoord6(lat), roundCoord6(lng)];
  }

  return null;
}

// In-memory LRU cache for resolved short links so we never query Google twice for the same link
const resolvedUrlCache = new Map<string, { coords: [number, number]; expandedUrl: string; placeName?: string }>();
const MAX_URL_CACHE_SIZE = 500;

export function extractPlaceNameFromGoogleUrl(input?: string | null): string {
  if (!input || typeof input !== 'string') return '';
  try {
    const m = input.match(/\/maps\/place\/([^/@?#]+)/i);
    if (!m?.[1]) return '';
    const decoded = decodeURIComponent(m[1].replace(/\+/g, ' ')).trim();
    if (!decoded || /^-?\d+\.\d+/.test(decoded)) return '';
    return decoded;
  } catch {
    return '';
  }
}

function extractCandidateUrl(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  const httpMatch = trimmed.match(/https?:\/\/[^\s)"'<>]+/i);
  if (httpMatch) return unwrapRedirectUrl(httpMatch[0]);
  const bareShortMatch = trimmed.match(/(?:^|\s)((?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|maps\.google\.[a-z.]+|www\.google\.[a-z.]+\/maps|waze\.com\/ul)\/[^\s)"'<>]+)/i);
  if (bareShortMatch) return `https://${bareShortMatch[1]}`;
  return null;
}

export function buildCanonicalMapsUrl(lat: number, lng: number): string {
  const cleanLat = Math.round(Number(lat) * 1e6) / 1e6;
  const cleanLng = Math.round(Number(lng) * 1e6) / 1e6;
  return `https://www.google.com/maps?q=${cleanLat},${cleanLng}`;
}

export function normalizeDeliveryAddressWithCoords(
  rawAddress: string,
  coords: [number, number] | null
): string {
  const trimmed = (rawAddress || '').trim();
  if (!coords) return trimmed;
  const canonicalUrl = buildCanonicalMapsUrl(coords[0], coords[1]);
  if (!trimmed || trimmed === 'Ubicación GPS fijada en mapa') {
    return canonicalUrl;
  }
  // If the address contains a URL, replace the URL with the exact coordinate link while keeping any written reference text
  const urlRegex = /https?:\/\/[^\s)"'<>]+|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\/[^\s)"'<>]+/gi;
  if (urlRegex.test(trimmed)) {
    const withoutUrls = trimmed
      .replace(urlRegex, '')
      .replace(/\(\s*\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return withoutUrls ? `${withoutUrls} (${canonicalUrl})` : canonicalUrl;
  }
  return `${trimmed} (${canonicalUrl})`;
}

const DESKTOP_CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

function extractVenezuelaCoordsFromPreviewText(previewText: string): [number, number] | null {
  if (!previewText) return null;

  for (const m of previewText.matchAll(/\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/g)) {
    const lat = parseFloat(m[1]);
    const lng = parseFloat(m[2]);
    if (isVenezuelaCoords(lat, lng)) {
      return [roundCoord6(lat), roundCoord6(lng)];
    }
  }

  for (const m of previewText.matchAll(/\/@(-?\d+\.\d+),(-?\d+\.\d+)/g)) {
    const lat = parseFloat(m[1]);
    const lng = parseFloat(m[2]);
    if (isVenezuelaCoords(lat, lng)) {
      return [roundCoord6(lat), roundCoord6(lng)];
    }
  }

  return null;
}

export async function resolveGoogleMapsUrlForZones(
  input: string
): Promise<{ coords: [number, number] | null; expandedUrl?: string; placeName?: string }> {
  if (!input || typeof input !== 'string') return { coords: null };

  const directPlaceName = extractPlaceNameFromGoogleUrl(input);

  // 1. Try fast synchronous extraction first (0 network requests)
  const syncCoords = parseCoordsFromUrl(input);
  if (syncCoords && isVenezuelaCoords(syncCoords[0], syncCoords[1])) {
    return {
      coords: syncCoords,
      expandedUrl: buildCanonicalMapsUrl(syncCoords[0], syncCoords[1]),
      ...(directPlaceName ? { placeName: directPlaceName } : {}),
    };
  }

  // 2. Extract URL if present (e.g. maps.app.goo.gl, goo.gl/maps, g.co, bit.ly, etc.)
  const candidateUrl = extractCandidateUrl(input);
  if (!candidateUrl) {
    return {
      coords: null,
      ...(directPlaceName ? { placeName: directPlaceName } : {}),
    };
  }

  // 3. Check in-memory cache first (0 network requests; never trust non-Venezuela coords)
  const cached = resolvedUrlCache.get(candidateUrl);
  if (cached) {
    if (isVenezuelaCoords(cached.coords[0], cached.coords[1])) {
      return cached;
    }
    resolvedUrlCache.delete(candidateUrl);
  }

  // 4. Follow redirects on the server with desktop Chrome UA + Accept-Encoding: gzip, deflate
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);
  let expandedPlaceName = directPlaceName;

  try {
    const fetchHeaders: Record<string, string> = {
      'User-Agent': DESKTOP_CHROME_USER_AGENT,
      'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
      'Accept-Encoding': 'gzip, deflate',
    };

    const res = await fetch(candidateUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: fetchHeaders,
    });

    const finalUrl = res.url ? unwrapRedirectUrl(res.url) : candidateUrl;
    expandedPlaceName = extractPlaceNameFromGoogleUrl(finalUrl) || directPlaceName;

    let coords = parseCoordsFromUrl(finalUrl);

    // If redirected URL bar didn't contain Venezuela coordinates directly (e.g. /maps/place/Name/data=!...),
    // parse initial HTML & Google's /maps/preview/place endpoint ($0 Google API cost).
    if (!coords) {
      const html = (await res.text()).slice(0, 400000);

      // 4a. Look for !3d!4d inside HTML strictly within Venezuela bounds
      const all3d4d = [...html.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
      for (let i = all3d4d.length - 1; i >= 0; i--) {
        const lat = parseFloat(all3d4d[i][1]);
        const lng = parseFloat(all3d4d[i][2]);
        if (isVenezuelaCoords(lat, lng)) {
          coords = [roundCoord6(lat), roundCoord6(lng)];
          break;
        }
      }

      // 4b. Extract href="(/maps/preview/place?...)" and fetch JSON pin payload
      if (!coords) {
        const previewMatch =
          html.match(/href="(\/maps\/preview\/place\?[^"]+)"/i) ||
          html.match(/href='(\/maps\/preview\/place\?[^']+)'/i);
        if (previewMatch?.[1]) {
          const decodedPreviewPath = previewMatch[1].replace(/&amp;/g, '&');
          // Removing Google's tactile &sig= parameter ensures JSON text output instead of scrambled octet-stream binary
          const previewPathsToTry = /&sig=[^&]+/i.test(decodedPreviewPath)
            ? [decodedPreviewPath.replace(/&sig=[^&]+/gi, ''), decodedPreviewPath]
            : [decodedPreviewPath];

          for (const previewPath of previewPathsToTry) {
            try {
              const previewRes = await fetch(`https://www.google.com${previewPath}`, {
                method: 'GET',
                redirect: 'follow',
                signal: controller.signal,
                headers: fetchHeaders,
              });
              if (previewRes.ok) {
                const previewText = await previewRes.text();
                const previewCoords = extractVenezuelaCoordsFromPreviewText(previewText);
                if (previewCoords) {
                  coords = previewCoords;
                  break;
                }
              }
            } catch (previewErr) {
              console.warn('Preview place fetch failed:', previewErr);
            }
          }
        }
      }

      // 4c. Last HTML fallback scan, strictly restricted to Venezuela bounds (never US placeholders like 45.26,-121.08)
      if (!coords) {
        coords = parseCoordsFromUrl(html);
      }
      if (!coords) {
        for (const staticMapMatch of html.matchAll(/center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/gi)) {
          const lat = parseFloat(staticMapMatch[1]);
          const lng = parseFloat(staticMapMatch[2]);
          if (isVenezuelaCoords(lat, lng)) {
            coords = [roundCoord6(lat), roundCoord6(lng)];
            break;
          }
        }
      }
      if (!coords) {
        coords = extractVenezuelaCoordsFromPreviewText(html);
      }
    }

    if (coords && isVenezuelaCoords(coords[0], coords[1])) {
      const cleanCoords: [number, number] = [roundCoord6(coords[0]), roundCoord6(coords[1])];
      const result = {
        coords: cleanCoords,
        expandedUrl: buildCanonicalMapsUrl(cleanCoords[0], cleanCoords[1]),
        ...(expandedPlaceName ? { placeName: expandedPlaceName } : {}),
      };
      if (resolvedUrlCache.size >= MAX_URL_CACHE_SIZE) {
        const firstKey = resolvedUrlCache.keys().next().value;
        if (firstKey) resolvedUrlCache.delete(firstKey);
      }
      resolvedUrlCache.set(candidateUrl, result);
      return result;
    }

    return {
      coords: null,
      expandedUrl: finalUrl,
      ...(expandedPlaceName ? { placeName: expandedPlaceName } : {}),
    };
  } catch (err) {
    console.warn('Short link resolution failed or timed out:', err);
  } finally {
    clearTimeout(timeoutId);
  }

  return {
    coords: null,
    ...(expandedPlaceName ? { placeName: expandedPlaceName } : {}),
  };
}

export async function resolveCoordsFromUrl(
  input: string
): Promise<{ coords: [number, number]; expandedUrl?: string; placeName?: string } | null> {
  const resolved = await resolveGoogleMapsUrlForZones(input);
  if (!resolved.coords || !isVenezuelaCoords(resolved.coords[0], resolved.coords[1])) {
    return null;
  }
  return {
    coords: resolved.coords,
    expandedUrl: resolved.expandedUrl,
    ...(resolved.placeName ? { placeName: resolved.placeName } : {}),
  };
}

export function pointInPolygon(lat: number, lng: number, polygon: number[][]): boolean {
  const n = polygon.length;
  if (n < 3) return false;
  let inside = false;
  let j = n - 1;
  for (let i = 0; i < n; i++) {
    const [lat_i, lng_i] = polygon[i];
    const [lat_j, lng_j] = polygon[j];
    if (
      (lng_i > lng) !== (lng_j > lng) &&
      lat < ((lat_j - lat_i) * (lng - lng_i)) / ((lng_j - lng_i) || 1e-12) + lat_i
    ) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dphi = toRad(lat2 - lat1);
  const dlmb = toRad(lng2 - lng1);

  const a =
    Math.sin(dphi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dlmb / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function decodeGooglePolyline(encoded: string): Array<{ lat: number; lng: number }> {
  const points: Array<{ lat: number; lng: number }> = [];
  let index = 0, len = encoded.length;
  let lat = 0, lng = 0;
  while (index < len) {
    let b, shift = 0, result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = ((result & 1) ? ~(result >> 1) : (result >> 1));
    lat += dlat;
    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = ((result & 1) ? ~(result >> 1) : (result >> 1));
    lng += dlng;
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

// Caché en memoria LRU para distancias y trazados de OSRM (evita recalcular las mismas coordenadas)
const routeDistanceCache = new Map<string, [number, string]>();
const routeCoordsCache = new Map<string, Array<{ lat: number; lng: number }>>();
const MAX_ROUTE_CACHE_SIZE = 500;

const OSM_USER_AGENT = 'LubosTiramisuApp/1.0 (https://lubostiramisu.com; contacto@lubostiramisu.com)';

export async function roadDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  retries: number = 3
): Promise<[number, string, string?]> {
  // Si la ubicación es en la tienda o justo al lado (< 20m), la distancia por carretera es 0 km
  if (Math.abs(lat1 - lat2) < 0.0002 && Math.abs(lng1 - lng2) < 0.0002) {
    return [0, 'osrm', 'Cerca de tienda Lubos'];
  }

  const cacheKey = `${Number(lat1).toFixed(4)},${Number(lng1).toFixed(4)}->${Number(lat2).toFixed(4)},${Number(lng2).toFixed(4)}`;
  const cached = routeDistanceCache.get(cacheKey);
  if (cached) {
    return [cached[0], cached[1]];
  }

  for (let attempt = 1; attempt <= retries; attempt++) {
    // OSRM Driving Engine ($0.00 — Ruta 100% por carretera real)
    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=false`;
      const osrmRes = await fetch(osrmUrl, {
        headers: { 'User-Agent': OSM_USER_AGENT },
      });
      if (osrmRes.ok) {
        const osrmData = await osrmRes.json();
        if (osrmData.code === 'Ok' && typeof osrmData.routes?.[0]?.distance === 'number') {
          const km = osrmData.routes[0].distance / 1000.0;
          if (routeDistanceCache.size >= MAX_ROUTE_CACHE_SIZE) {
            const firstKey = routeDistanceCache.keys().next().value;
            if (firstKey) routeDistanceCache.delete(firstKey);
          }
          routeDistanceCache.set(cacheKey, [km, 'osrm']);
          return [km, 'osrm'];
        }
      }
    } catch (err) {
      console.warn(`[OSRM] intento ${attempt} falló:`, err);
    }

    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  // NUNCA devolver cálculo lineal
  return [0, 'failed'];
}

export async function fetchRoadRouteCoordinates(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): Promise<Array<{ lat: number; lng: number }>> {
  const cacheKey = `${Number(lat1).toFixed(4)},${Number(lng1).toFixed(4)}->${Number(lat2).toFixed(4)},${Number(lng2).toFixed(4)}`;
  const cached = routeCoordsCache.get(cacheKey);
  if (cached && cached.length > 0) {
    return cached;
  }

  // Ruta por carretera 100% gratuita con OSRM ($0.00)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?geometries=geojson&overview=full`;
      const res = await fetch(osrmUrl, {
        headers: { 'User-Agent': OSM_USER_AGENT },
      });
      if (res.ok) {
        const data = await res.json();
        const coords = data.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 0) {
          const pts = coords.map((c: [number, number]) => ({ lat: c[1], lng: c[0] }));
          if (routeCoordsCache.size >= MAX_ROUTE_CACHE_SIZE) {
            const firstKey = routeCoordsCache.keys().next().value;
            if (firstKey) routeCoordsCache.delete(firstKey);
          }
          routeCoordsCache.set(cacheKey, pts);
          if (typeof data.routes?.[0]?.distance === 'number') {
            routeDistanceCache.set(cacheKey, [data.routes[0].distance / 1000.0, 'osrm']);
          }
          return pts;
        }
      }
    } catch (err) {
      console.warn(`[OSRM route coordinates] intento ${attempt} falló:`, err);
    }
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 180));
    }
  }

  return [];
}

export interface AddressSector {
  id: string;
  name: string;
  color: string;
  polygon: number[][];
  is_active: boolean;
  priority: number;
  description?: string | null;
  created_at?: string;
}

let activeAddressSectors: AddressSector[] = [];

export function getAddressSectors(): AddressSector[] {
  return activeAddressSectors;
}

function computePolygonApproxArea(polygon: number[][]): number {
  if (!Array.isArray(polygon) || polygon.length < 3) return Infinity;
  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

function computePolygonCentroidDistSq(lat: number, lng: number, polygon: number[][]): number {
  if (!Array.isArray(polygon) || polygon.length === 0) return Infinity;
  let sLat = 0;
  let sLng = 0;
  for (const pt of polygon) {
    sLat += pt[0];
    sLng += pt[1];
  }
  const cLat = sLat / polygon.length;
  const cLng = sLng / polygon.length;
  return (lat - cLat) ** 2 + (lng - cLng) ** 2;
}

export function resolveAddressSectorForCoords(lat: number, lng: number): AddressSector | null {
  if (!isValidLatLng(Number(lat), Number(lng))) return null;
  const nLat = Number(lat);
  const nLng = Number(lng);
  const matches = activeAddressSectors.filter(
    (s) =>
      s &&
      s.is_active !== false &&
      Array.isArray(s.polygon) &&
      s.polygon.length >= 3 &&
      pointInPolygon(nLat, nLng, s.polygon)
  );
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  matches.sort((a, b) => {
    const pDiff = (Number(b.priority) || 0) - (Number(a.priority) || 0);
    if (pDiff !== 0) return pDiff;
    const areaDiff = computePolygonApproxArea(a.polygon) - computePolygonApproxArea(b.polygon);
    if (Math.abs(areaDiff) > 1e-10) return areaDiff;
    return computePolygonCentroidDistSq(nLat, nLng, a.polygon) - computePolygonCentroidDistSq(nLat, nLng, b.polygon);
  });
  return matches[0];
}

export interface PublicInstitutionEntry {
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  category?: string;
}

const ARAGUA_PUBLIC_INSTITUTIONS_BASELINE: PublicInstitutionEntry[] = [
  // Poder Judicial, Gobierno, Alcaldías y Organismos Públicos principales de Maracay / Aragua
  { name: 'Palacio de Justicia de Maracay', lat: 10.25435, lng: -67.59360, radiusMeters: 95, category: 'courthouse' },
  { name: 'Gobernación del Estado Aragua', lat: 10.25395, lng: -67.59235, radiusMeters: 75, category: 'government' },
  { name: 'Palacio de Gobierno del Estado Aragua', lat: 10.24872, lng: -67.59414, radiusMeters: 75, category: 'government' },
  { name: 'Alcaldía del Municipio Girardot', lat: 10.25555, lng: -67.59276, radiusMeters: 80, category: 'townhall' },
  { name: 'SAIME El Limón', lat: 10.28419, lng: -67.62165, radiusMeters: 75, category: 'government' },
  { name: 'SAIME Maracay', lat: 10.19750, lng: -67.57365, radiusMeters: 85, category: 'government' },
  { name: 'SAIME Cagua', lat: 10.18713, lng: -67.46198, radiusMeters: 65, category: 'government' },
  { name: 'SAIME Mariara', lat: 10.29062, lng: -67.71865, radiusMeters: 65, category: 'government' },
  { name: 'SENIAT Maracay', lat: 10.29072, lng: -67.56490, radiusMeters: 85, category: 'government' },
  { name: 'INTT Maracay', lat: 10.24383, lng: -67.58946, radiusMeters: 70, category: 'government' },
  { name: 'IVSS Oficina Regional Maracay', lat: 10.25148, lng: -67.61095, radiusMeters: 70, category: 'government' },
  { name: 'Ministerio Público (Fiscalía) Maracay', lat: 10.25054, lng: -67.60799, radiusMeters: 70, category: 'government' },
  { name: 'Defensoría Pública del Estado Aragua', lat: 10.25535, lng: -67.60430, radiusMeters: 65, category: 'government' },
  { name: 'Contraloría del Estado Aragua', lat: 10.24802, lng: -67.59497, radiusMeters: 65, category: 'government' },
  { name: 'Consejo Legislativo del Estado Aragua', lat: 10.24787, lng: -67.59403, radiusMeters: 65, category: 'government' },
  { name: 'SETA Servicio Tributario de Aragua', lat: 10.24763, lng: -67.59787, radiusMeters: 60, category: 'government' },
  { name: 'Registro Principal del Estado Aragua (SAREN)', lat: 10.25082, lng: -67.59624, radiusMeters: 65, category: 'government' },
  { name: 'Registro Público Primer Circuito (SAREN)', lat: 10.24208, lng: -67.59280, radiusMeters: 60, category: 'government' },
  { name: 'Registro Mercantil Primero de Aragua', lat: 10.24850, lng: -67.59078, radiusMeters: 60, category: 'government' },
  { name: 'Registro Mercantil (Av. Bolívar)', lat: 10.25091, lng: -67.60005, radiusMeters: 55, category: 'government' },
  { name: 'Registro Mercantil (Las Acacias)', lat: 10.23254, lng: -67.58458, radiusMeters: 55, category: 'government' },
  { name: 'Notaría Pública Primera de Maracay', lat: 10.25620, lng: -67.60403, radiusMeters: 55, category: 'government' },
  { name: 'CNE Aragua (Consejo Nacional Electoral)', lat: 10.24548, lng: -67.56684, radiusMeters: 75, category: 'government' },
  { name: 'CICPC Aragua (Caña de Azúcar)', lat: 10.27433, lng: -67.62110, radiusMeters: 90, category: 'police' },
  { name: 'CICPC Turmero', lat: 10.21821, lng: -67.47003, radiusMeters: 75, category: 'police' },
  { name: 'Casa de la Moneda de Venezuela', lat: 10.25474, lng: -67.56726, radiusMeters: 90, category: 'public_building' },
  { name: 'Ministerio de Agricultura y Tierras', lat: 10.25012, lng: -67.61212, radiusMeters: 70, category: 'government' },
  { name: 'Hospital Central de Maracay', lat: 10.27449, lng: -67.58955, radiusMeters: 120, category: 'hospital' },
  { name: 'Hospital Militar de Maracay', lat: 10.24725, lng: -67.57385, radiusMeters: 110, category: 'hospital' },
  { name: 'Hospital Seguro Social Carabaño Tosta', lat: 10.24296, lng: -67.58520, radiusMeters: 105, category: 'hospital' },
  { name: 'Hospital de Los Samanes', lat: 10.21940, lng: -67.59301, radiusMeters: 90, category: 'hospital' },
  { name: 'Hospital de Cagua', lat: 10.17772, lng: -67.45130, radiusMeters: 85, category: 'hospital' },
  { name: 'Maternidad La Floresta', lat: 10.26805, lng: -67.58785, radiusMeters: 80, category: 'hospital' },
  { name: 'Seguro Social de El Limón', lat: 10.28906, lng: -67.62667, radiusMeters: 75, category: 'hospital' },
  { name: 'Seguro Social La Ovallera', lat: 10.17114, lng: -67.57691, radiusMeters: 75, category: 'hospital' },
  { name: 'Seguro Social de Cagua', lat: 10.15404, lng: -67.45991, radiusMeters: 75, category: 'hospital' },
  { name: 'IPASME Maracay', lat: 10.27456, lng: -67.58741, radiusMeters: 65, category: 'hospital' },
  { name: 'Corposalud Aragua', lat: 10.27112, lng: -67.58266, radiusMeters: 75, category: 'hospital' },
  { name: 'Ambulatorio del Norte', lat: 10.26853, lng: -67.58127, radiusMeters: 65, category: 'hospital' },
  { name: 'Ambulatorio de Palo Negro', lat: 10.16678, lng: -67.55765, radiusMeters: 65, category: 'hospital' },
  { name: 'Ambulatorio de Paraparal', lat: 10.20102, lng: -67.58208, radiusMeters: 65, category: 'hospital' },
  { name: 'CANTV Central Maracay', lat: 10.25040, lng: -67.59990, radiusMeters: 60, category: 'government' },
  { name: 'CANTV Av. Bolívar Este', lat: 10.24756, lng: -67.58217, radiusMeters: 60, category: 'government' },
  { name: 'Corpoelec Maracay II', lat: 10.25619, lng: -67.60403, radiusMeters: 55, category: 'government' },
  { name: 'Corpoelec Maracay III', lat: 10.24918, lng: -67.58542, radiusMeters: 55, category: 'government' },
  { name: 'Corpoelec Maracay IV', lat: 10.24511, lng: -67.57728, radiusMeters: 55, category: 'government' },
  { name: 'Alcaldía de Palo Negro', lat: 10.17086, lng: -67.54678, radiusMeters: 65, category: 'townhall' },
  { name: 'Prefectura de Palo Negro', lat: 10.17021, lng: -67.54715, radiusMeters: 55, category: 'government' },
  { name: 'Alcaldía de Cagua', lat: 10.18755, lng: -67.46147, radiusMeters: 65, category: 'townhall' },
  { name: 'Alcaldía de Turmero (Santiago Mariño)', lat: 10.22307, lng: -67.47530, radiusMeters: 70, category: 'townhall' },
  { name: 'PoliAragua', lat: 10.23611, lng: -67.56477, radiusMeters: 80, category: 'police' },
  { name: 'Cruz Roja Aragua', lat: 10.25091, lng: -67.60128, radiusMeters: 60, category: 'hospital' },
];

const PUBLIC_INSTITUTIONS_CACHE_FILE = path.join(process.cwd(), 'aragua_public_institutions.json');
const PUBLIC_INSTITUTIONS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
let dynamicPublicInstitutions: PublicInstitutionEntry[] = [...ARAGUA_PUBLIC_INSTITUTIONS_BASELINE];

function mergePublicInstitutionsLists(extra: PublicInstitutionEntry[]): PublicInstitutionEntry[] {
  const merged: PublicInstitutionEntry[] = [...ARAGUA_PUBLIC_INSTITUTIONS_BASELINE];
  for (const item of extra) {
    if (!item || !item.name || !isValidLatLng(item.lat, item.lng)) continue;
    const cleanName = item.name.trim();
    if (!cleanName || /^(?:Comisaría|Policía|Módulo|Ambulatorio|Registro|Alcaldía|Prefectura)$/i.test(cleanName)) {
      // Keep baseline entries or descriptive names (avoid overly generic single-word names if baseline already nearby)
      const nearExisting = merged.some((m) => haversineKm(m.lat, m.lng, item.lat, item.lng) * 1000 < 90);
      if (nearExisting) continue;
    }
    const duplicate = merged.some(
      (m) =>
        m.name.toLowerCase() === cleanName.toLowerCase() &&
        haversineKm(m.lat, m.lng, item.lat, item.lng) * 1000 < 120
    );
    if (!duplicate) {
      merged.push({
        name: cleanName,
        lat: item.lat,
        lng: item.lng,
        radiusMeters: item.radiusMeters || 65,
        category: item.category || 'government',
      });
    }
  }
  return merged;
}

export async function initPublicInstitutionsCache(): Promise<void> {
  // 1. Load local cache immediately ($0.00)
  let cacheFresh = false;
  if (fs.existsSync(PUBLIC_INSTITUTIONS_CACHE_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(PUBLIC_INSTITUTIONS_CACHE_FILE, 'utf-8'));
      if (Array.isArray(raw?.items)) {
        dynamicPublicInstitutions = mergePublicInstitutionsLists(raw.items);
        if (raw.updatedAt && Date.now() - Number(raw.updatedAt) < PUBLIC_INSTITUTIONS_CACHE_TTL_MS) {
          cacheFresh = true;
        }
      }
    } catch {
      // ignore corrupted cache
    }
  }
  if (cacheFresh) return;

  // 2. Background refresh from OpenStreetMap Overpass ($0.00, 0 Google API calls)
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);
  try {
    const q = `[out:json][timeout:12];
    (
      node(10.12,-67.72,10.35,-67.40)["office"="government"];
      way(10.12,-67.72,10.35,-67.40)["office"="government"];
      node(10.12,-67.72,10.35,-67.40)["amenity"~"courthouse|townhall|public_building|police|hospital"];
      way(10.12,-67.72,10.35,-67.40)["amenity"~"courthouse|townhall|public_building|police|hospital"];
      node(10.12,-67.72,10.35,-67.40)["name"~"SAIME|SENIAT|Palacio de Justicia|Tribunal|Alcald|Gobernaci|Registro|Notar|IVSS|INTT|CNE|CICPC|Fiscal|Contralor|Defensor|Saren|Corpoelec|Seguro Social|Hospital Central|IPASME|CANTV",i];
      way(10.12,-67.72,10.35,-67.40)["name"~"SAIME|SENIAT|Palacio de Justicia|Tribunal|Alcald|Gobernaci|Registro|Notar|IVSS|INTT|CNE|CICPC|Fiscal|Contralor|Defensor|Saren|Corpoelec|Seguro Social|Hospital Central|IPASME|CANTV",i];
    );
    out center tags;`;
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal: controller.signal,
      body: `data=${encodeURIComponent(q)}`,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': OSM_USER_AGENT,
      },
    });
    if (!res.ok) return;
    const data = await res.json();
    const elements = Array.isArray(data?.elements) ? data.elements : [];
    const parsed: PublicInstitutionEntry[] = [];
    for (const el of elements) {
      const tags = el?.tags || {};
      const name = String(tags.name || '').trim();
      if (!name || STREET_PATTERNS.test(name)) continue;
      const isStrictGovOrPublic =
        tags.office === 'government' ||
        /^(courthouse|townhall|public_building|police|hospital)$/i.test(String(tags.amenity || '')) ||
        PUBLIC_INSTITUTION_PATTERNS.test(name);
      if (!isStrictGovOrPublic) continue;
      const lat = Number(el.lat ?? el.center?.lat);
      const lng = Number(el.lon ?? el.center?.lon);
      if (!isValidLatLng(lat, lng)) continue;
      const cat = String(tags.office || tags.amenity || 'government');
      const radiusMeters = cat === 'hospital' ? 95 : cat === 'courthouse' || cat === 'townhall' ? 80 : 65;
      parsed.push({ name, lat, lng, radiusMeters, category: cat });
    }
    if (parsed.length > 0) {
      dynamicPublicInstitutions = mergePublicInstitutionsLists(parsed);
      try {
        fs.writeFileSync(
          PUBLIC_INSTITUTIONS_CACHE_FILE,
          JSON.stringify({ updatedAt: Date.now(), items: parsed }, null, 2),
          'utf-8'
        );
      } catch {
        // ignore file write issues
      }
    }
  } catch {
    // non-fatal background enrichment
  } finally {
    clearTimeout(timeoutId);
  }
}

export function resolvePublicInstitutionForCoords(lat: number, lng: number): PublicInstitutionEntry | null {
  if (!isValidLatLng(Number(lat), Number(lng))) return null;
  const nLat = Number(lat);
  const nLng = Number(lng);
  let best: PublicInstitutionEntry | null = null;
  let bestDistMeters = Infinity;
  for (const inst of dynamicPublicInstitutions) {
    // Fast bounding precheck (~0.002 deg ~ 220m)
    if (Math.abs(nLat - inst.lat) > 0.0022 || Math.abs(nLng - inst.lng) > 0.0022) continue;
    const distMeters = haversineKm(nLat, nLng, inst.lat, inst.lng) * 1000;
    if (distMeters <= inst.radiusMeters && distMeters < bestDistMeters) {
      best = inst;
      bestDistMeters = distMeters;
    }
  }
  return best;
}

// In-memory LRU cache for Reverse Geocoding (<= 7 days, strictly under Google Maps 30-day ToS cache limit)
export type ReverseGeocodeSource = 'public_institution' | 'sector_polygon' | 'google' | 'osm' | 'fallback';

const MAX_GEOCODE_CACHE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const reverseGeocodeCache = new Map<
  string,
  {
    formatted_address: string;
    short_address: string;
    source?: ReverseGeocodeSource;
    cachedAt: number;
  }
>();
const MAX_GEOCODE_CACHE_SIZE = 2500;

let googleGeocodingCooldownUntil = 0;
let googlePlacesCooldownUntil = 0;
const GOOGLE_ERROR_COOLDOWN_MS = 10 * 60 * 1000;

export function getGoogleMapsServerKey(): string {
  return (
    process.env.GOOGLE_MAPS_KEY ||
    process.env.VITE_GOOGLE_MAPS_KEY ||
    process.env.GOOGLE_MAPS_PLATFORM_KEY ||
    ''
  ).trim();
}

export function hasGoogleMapsServerKey(): boolean {
  return Boolean(getGoogleMapsServerKey());
}

const CITY_PATTERNS = /^(Maracay|Turmero|Cagua|El Lim[oó]n|Ca[nñ]a de Az[uú]car|Santa Rita|La Morita|Palo Negro|Santa Cruz|Santa Cruz de Aragua|La Victoria|San Mateo|Villa de Cura|Mariara|San Joaqu[ií]n|Guacara|Valencia|Naguanagua|San Diego|Caracas|Los Teques|Charallave|La Encrucijada|Ocumare de la Costa|Colonia Tovar|Choron[ií]|Municipio\s+.+)$/i;
const STATE_PATTERNS = /^(Aragua|Estado Aragua|Carabobo|Estado Carabobo|Miranda|Estado Miranda|Distrito Capital|Gu[aá]rico|Estado Gu[aá]rico|La Guaira|Vargas)$/i;
const STREET_PATTERNS = /^(?:Av\.?|Avenida|Calle|C\.|Carrera|Vereda|Pasaje|Callej[oó]n|Prolongaci[oó]n|Autopista|Carretera|Transversal|Bulevar|Blvr\.?|Redoma|Esquina|Distribuidor|Casanova\s+Godoy)(?=\s|$)/i;

const KNOWN_PARISH_TOWNS = /^(El Lim[oó]n|Santa Rita|Ca[nñ]a de Az[uú]car|Las Delicias|Turmero|Cagua|Palo Negro|Santa Cruz|Santa Cruz de Aragua|La Victoria|San Mateo|Villa de Cura|Mariara|San Joaqu[ií]n|Guacara|Choron[ií]|Ocumare de la Costa)$/i;

const PARISH_ADMIN_REGEX = /^(?:(?:Parroquia|Municipio)\s+.+|Madre\s+Mar[ií]a\s+de\s+San\s+Jos[eé]|Joaqu[ií]n\s+Crespo|Jos[eé]\s+Casanova\s+Godoy|Pedro\s+Jos[eé]\s+Ovalles|Andr[eé]s\s+Eloy\s+Blanco|Los\s+Tacariguas|Alfredo\s+Pacheco\s+Miranda)$/i;

const WELL_KNOWN_ZONES_REGEX = /^(Terminal(?:\s+Central)?\s+de\s+Maracay|Base Aragua|Calicanto|(?:Urb\.?\s+)?El Casta[nñ]o|La Soledad|San Isidro|La Floresta|El Bosque|Los Olivos|Andr[eé]s Bello|(?:Urb\.?\s+)?Andr[eé]s Bello|San Jacinto|La Placera|Las Delicias|El Toro|Cantarrana|La Arboleda|La Esperanza|La Democracia|La Cooperativa|(?:Urb\.?\s+)?Los Naranjos|La Barraca|San Agust[ií]n|(?:Urb\.?\s+)?El Centro|Centro de Maracay|Fundaci[oó]n Mendoza|Las Acacias|Los Samanes|Campo Alegre|La Romana|23 de Enero|La Coromoto|San Vicente|Brisas del Lago|(?:Urb\.?\s+)?Madre Mar[ií]a|(?:Urb\.?\s+)?La Mulera|(?:Urb\.?\s+)?Berm[uú]dez|(?:Urb\.?\s+)?San Miguel|Mata Redonda|(?:Urb\.?\s+)?Araguama Country|Paraparal|Monta[nñ]a Fresca|Guasimal|Pi[nñ]onal|Santa Rosa|El Hip[oó]dromo|La Pedrera|El Lim[oó]n|Mata Seca|La Candelaria|Ca[nñ]a de Az[uú]car|Base Sucre|(?:Urb\.?\s+)?Antonio Jos[eé] de Sucre|Santa Rita|La Morita|El M[aá]caro|La Encrucijada|Los Hornos|Corinsa|Turmero|Cagua|Palo Negro|Santa Cruz|Parque Aragua)$/i;

const LANDMARK_PATTERNS = /^(?:Terminal\b|C\.?C\.?(?=\s|$)|Centro Comercial\b|Hospital\b|Cl[ií]nica\b|Universidad\b|Aeropuerto\b|Hotel\b|Estadio\b|Cuartel\b|Ambulatorio\b|Polideportivo\b|Maestranza\b|Obelisco\b|Hyper\s*Jumbo\b|Unicentro\b|Las\s+Am[eé]ricas\b)/i;

const PUBLIC_INSTITUTION_PATTERNS = /\b(?:Palacio\s+de\s+Justicia|Palacio\s+de\s+Gobierno|SAIME|SENIAT|IVSS|INTT|SAREN|SETA|C\.?N\.?E\.?|Consejo\s+Nacional\s+Electoral|CICPC|C\.I\.C\.P\.C\.?|SEBIN|DIGECIM|GNB|Guardia\s+Nacional|Poli(?:c[ií]a|Aragua)|Alcald[ií]a|Gobernaci[oó]n|Prefectura|Ministerio\s+P[uú]blico|Ministerio\s+de|Fiscal[ií]a|Tribunal(?:es)?|Juzgado|Defensor[ií]a|Contralor[ií]a|Procuradur[ií]a|Consejo\s+Legislativo|Registro\s+(?:Principal|P[uú]blico|Civil|Mercantil|Inmobiliario|SAREN)|Notar[ií]a|Seguro\s+Social|Hospital(?:\s+(?:Central|Militar|del|de))?|Ambulatorio|CDI\b|IPASME|Corposalud|Corpoelec|CANTV|Hidrocentro|Ipostel|SUNDDE|SUNAGRO|Casa\s+de\s+la\s+Moneda|Bomberos|Protecci[oó]n\s+Civil|Cruz\s+Roja|Cuartel|Base\s+A[eé]rea|Banco\s+(?:de\s+Venezuela|Bicentenario|del\s+Tesoro|Central))\b/i;

const REDUNDANT_LOCAL_PATTERNS = /^(?:Maracay|Aragua|Estado\s+Aragua)$/i;

const OBSCURE_MICRO_ZONE_REGEX = /^(?:Barrio|Sector|Parcelamiento|Callej[oó]n|Vereda|Pasaje|Conjunto(?:\s+Residencial(?:\s+y\s+Comercial)?)?|Residencias|Res\.?|Condominio|Edificio|Bloque|Manzana|Poligonal|Antiguo|Etapa|Zona Industrial|R[ií]o|Quebrada|Ca[nñ]o)(?=\s|$)|\b(?:C\.?\s*A\.?|S\.?\s*A\.?|S\.?\s*R\.?\s*L\.?)$/i;

export function isPublicInstitutionName(name?: string | null): boolean {
  if (!name || typeof name !== 'string') return false;
  return PUBLIC_INSTITUTION_PATTERNS.test(name.trim());
}

export function isLandmarkName(name?: string | null): boolean {
  if (!name || typeof name !== 'string') return false;
  const s = name.trim();
  return LANDMARK_PATTERNS.test(s) || PUBLIC_INSTITUTION_PATTERNS.test(s);
}

export function isObscureMicroZone(name?: string | null): boolean {
  if (!name || typeof name !== 'string') return false;
  const s = name.trim();
  if (!s) return true;
  if (WELL_KNOWN_ZONES_REGEX.test(s) || LANDMARK_PATTERNS.test(s) || PUBLIC_INSTITUTION_PATTERNS.test(s)) return false;
  if (OBSCURE_MICRO_ZONE_REGEX.test(s)) return true;
  return false;
}

export function isStreetOrMicroZoneLabel(text?: string | null): boolean {
  if (!text || typeof text !== 'string') return true;
  const first = text.split(',')[0]?.replace(/\.+$/, '').trim() || '';
  if (!first) return true;
  if (/^(?:Unnamed Road|Carretera sin nombre|Ubicaci[oó]n guardada|Ubicaci[oó]n GPS|Pin\s*\(|-?\d{1,2}\.\d{2,}|Maracay|Aragua|Estado Aragua)$/i.test(first)) {
    return true;
  }
  if (STREET_PATTERNS.test(first)) return true;
  if (isObscureMicroZone(first)) return true;
  return false;
}

const CANONICAL_ZONE_NAMES: Record<string, string> = {
  'base aragua': 'Base Aragua',
  'calicanto': 'Calicanto',
  'la soledad': 'La Soledad',
  'san isidro': 'San Isidro',
  'la floresta': 'La Floresta',
  'el bosque': 'El Bosque',
  'los olivos': 'Los Olivos',
  'andres bello': 'Andrés Bello',
  'san jacinto': 'San Jacinto',
  'la placera': 'La Placera',
  'las delicias': 'Las Delicias',
  'el toro': 'El Toro',
  'cantarrana': 'Cantarrana',
  'la arboleda': 'La Arboleda',
  'la esperanza': 'La Esperanza',
  'la democracia': 'La Democracia',
  'la cooperativa': 'La Cooperativa',
  'urb los naranjos': 'Urb Los Naranjos',
  'la barraca': 'La Barraca',
  'san agustin': 'San Agustín',
  'centro de maracay': 'Centro de Maracay',
  'fundacion mendoza': 'Fundación Mendoza',
  'las acacias': 'Las Acacias',
  'los samanes': 'Los Samanes',
  'campo alegre': 'Campo Alegre',
  'la romana': 'La Romana',
  '23 de enero': '23 de Enero',
  'la coromoto': 'La Coromoto',
  'san vicente': 'San Vicente',
  'brisas del lago': 'Brisas del Lago',
  'urb madre maria': 'Urb Madre María',
  'la mulera': 'La Mulera',
  'urb bermudez': 'Urb Bermúdez',
  'urb san miguel': 'Urb San Miguel',
  'mata redonda': 'Mata Redonda',
  'urb araguama country': 'Urb Araguama Country',
  'paraparal': 'Paraparal',
  'montana fresca': 'Montaña Fresca',
  'guasimal': 'Guasimal',
  'pinonal': 'Piñonal',
  'santa rosa': 'Santa Rosa',
  'el hipodromo': 'El Hipódromo',
  'la pedrera': 'La Pedrera',
  'el limon': 'El Limón',
  'mata seca': 'Mata Seca',
  'la candelaria': 'La Candelaria',
  'cana de azucar': 'Caña de Azúcar',
  'base sucre': 'Base Sucre',
  'santa rita': 'Santa Rita',
  'la morita': 'La Morita',
  'el macaro': 'El Mácaro',
  'la encrucijada': 'La Encrucijada',
  'los hornos': 'Los Hornos',
  'corinsa': 'Corinsa',
  'turmero': 'Turmero',
  'cagua': 'Cagua',
  'palo negro': 'Palo Negro',
  'santa cruz': 'Santa Cruz',
  'parque aragua': 'Parque Aragua',
};

function canonicalZoneLookupKey(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeKnownZoneLabel(name?: string | null): string {
  if (!name || typeof name !== 'string') return '';
  const cleaned = abbreviateAddressTerms(name.trim().replace(/\.+$/, ''));
  if (!cleaned) return '';
  if (PARISH_ADMIN_REGEX.test(cleaned)) {
    return '';
  }
  if (/^Terminal(?:\s+Central)?\s+de\s+Maracay$/i.test(cleaned)) {
    return 'Terminal de Maracay';
  }
  if (/^(?:Barrio\s+Ojo\s+de\s+Agua|Ojo\s+de\s+Agua|(?:Urb\s+)?El\s+Casta[nñ]o)$/i.test(cleaned)) {
    return 'Urb El Castaño';
  }
  if (/^(?:Urb\s+)?Antonio\s+Jos[eé]\s+de\s+Sucre$/i.test(cleaned)) {
    return 'Base Sucre';
  }
  if (/^(?:Barrio\s+)?La\s+Lagunita$/i.test(cleaned)) {
    return 'Parque Aragua';
  }
  if (/^Urbanizaci[oó]n\s+Centro$|^Urb\s+El\s+Centro$|^El\s+Centro$/i.test(cleaned)) {
    return 'Centro de Maracay';
  }
  if (/^(?:Urb\s+)?Berm[uú]dez$/i.test(cleaned)) {
    return 'Urb Bermúdez';
  }
  if (/^(?:Barrio\s+)?23\s+de\s+Enero$/i.test(cleaned)) {
    return '23 de Enero';
  }
  if (/^(?:Barrio\s+)?Coromoto$/i.test(cleaned)) {
    return 'La Coromoto';
  }
  if (/^(?:Barrio\s+)?San\s+Vicente$/i.test(cleaned)) {
    return 'San Vicente';
  }
  if (/^(?:Barrio\s+)?Santa\s+Rosa$/i.test(cleaned)) {
    return 'Santa Rosa';
  }
  if (/^(?:Urb\s+)?Madre\s+Mar[ií]a$/i.test(cleaned)) {
    return 'Urb Madre María';
  }
  if (/^(?:Urb\s+)?Andr[eé]s\s+Bello$/i.test(cleaned)) {
    return 'Andrés Bello';
  }
  if (/^(?:Barrio\s+)?Los\s+Olivos(?:\s+(?:Nuevos|Viejos))?$/i.test(cleaned)) {
    return 'Los Olivos';
  }
  if (/^(?:C\.?\s*C\.?|Centro\s+Comercial)\s+Las\s+Am[eé]ricas$/i.test(cleaned)) {
    return 'CC Las Américas';
  }
  if (/^(?:C\.?\s*C\.?|Centro\s+Comercial)\s+Global(?:\s*\([^)]*\))?$/i.test(cleaned)) {
    return 'CC Global';
  }
  if (/^(?:C\.?\s*C\.?|Centro\s+Comercial)\s+Gran\s+Bazar(?:\s+Maracay)?$/i.test(cleaned)) {
    return 'CC Gran Bazar';
  }
  if (/^(?:C\.?\s*C\.?|Centro\s+Comercial)\s+Parque\s+Aragua$/i.test(cleaned)) {
    return 'Parque Aragua';
  }
  const canonicalDirect = CANONICAL_ZONE_NAMES[canonicalZoneLookupKey(cleaned)];
  if (canonicalDirect) {
    return canonicalDirect;
  }
  const stripPrefixMatch = cleaned.match(/^(?:Urb|Barrio|Sector)\s+(.+)$/i);
  if (stripPrefixMatch) {
    const inner = stripPrefixMatch[1].trim();
    const canonicalInner = CANONICAL_ZONE_NAMES[canonicalZoneLookupKey(inner)];
    if (canonicalInner) {
      return canonicalInner;
    }
    if (
      WELL_KNOWN_ZONES_REGEX.test(inner) &&
      !/^(?:El\s+Casta[nñ]o|Los\s+Naranjos|Berm[uú]dez|San\s+Miguel|Madre\s+Mar[ií]a|Araguama\s+Country|El\s+Centro|Antonio\s+Jos[eé]\s+de\s+Sucre)$/i.test(
        inner
      )
    ) {
      return normalizeKnownZoneLabel(inner);
    }
  }
  return cleaned;
}

export function abbreviateAddressTerms(text?: string | null): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\b(?:Urbanizaci[oó]n|Urb\.)\s+/gi, 'Urb ')
    .replace(/\bUrbanizaci[oó]n\b/gi, 'Urb');
}

export function cleanFormattedAddress(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = abbreviateAddressTerms(raw.trim().replace(/\.+$/, ''));
  // Remove leading Plus Codes (including URL-decoded ones where '+' turned into a space, e.g. "7C38 JHQ San Antonio II, " or "7CPJ+87 ")
  text = text.replace(/^[2-9CFGHJMPQRVWX]{4}(?:\+|\s+)[2-9CFGHJMPQRVWX]{2,3}\b(?:\s+([^,]+))?\s*,?\s*/i, (_match, afterCode) => {
    if (afterCode && !CITY_PATTERNS.test(afterCode.trim()) && !STATE_PATTERNS.test(afterCode.trim())) {
      return `${afterCode.trim()}, `;
    }
    return '';
  });
  text = text.replace(/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,5}\b(?:\s+([^,]+))?\s*,?\s*/i, (_match, afterCode) => {
    if (afterCode && !CITY_PATTERNS.test(afterCode.trim()) && !STATE_PATTERNS.test(afterCode.trim())) {
      return `${afterCode.trim()}, `;
    }
    return '';
  });
  // Remove trailing ", Venezuela"
  text = text.replace(/,\s*Venezuela\s*$/i, '');
  // Remove 4-digit Venezuelan postal codes attached to city/state (e.g. "Maracay 2101" -> "Maracay")
  text = text.replace(/\b(\d{4})\b/g, '').replace(/\s{2,}/g, ' ');

  const parts = text
    .split(',')
    .map((p) => {
      let s = abbreviateAddressTerms(p.trim().replace(/\.+$/, ''));
      // Strip embedded leading Plus Code inside a segment
      s = s.replace(/^[2-9CFGHJMPQRVWX]{4}(?:\+|\s+)[2-9CFGHJMPQRVWX]{2,3}\s+/i, '').trim();
      // Convert recognizable "Parroquia El Limón" / "Parroquia Santa Rita" to clean zone names instead of dropping them
      const mParish = s.match(/^Parroquia\s+(.+)$/i);
      if (mParish && KNOWN_PARISH_TOWNS.test(mParish[1].trim())) {
        s = mParish[1].trim();
      }
      return normalizeKnownZoneLabel(s);
    })
    .filter(
      (p) =>
        p &&
        !/^[2-9CFGHJMPQRVWX]{4}(?:\+|\s+)[2-9CFGHJMPQRVWX]{2,3}$/i.test(p) &&
        !/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,5}\b/i.test(p) &&
        !/^(Unnamed Road|Carretera sin nombre|Venezuela|Parroquia\s+.+|Municipio\s+.+)$/i.test(p) &&
        !PARISH_ADMIN_REGEX.test(p)
    );

  const deduped: string[] = [];
  for (const part of parts) {
    if (!deduped.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      deduped.push(part);
    }
  }

  const landmarks: string[] = [];
  const knownSectors: string[] = [];
  const otherSectors: string[] = [];
  const streets: string[] = [];
  const specificCities: string[] = [];
  const externalStates: string[] = [];
  let hadMaracay = false;

  for (const part of deduped) {
    if (REDUNDANT_LOCAL_PATTERNS.test(part)) {
      if (/^Maracay$/i.test(part)) hadMaracay = true;
      continue;
    }
    if (STATE_PATTERNS.test(part)) {
      externalStates.push(part.replace(/^Estado\s+/i, ''));
    } else if (STREET_PATTERNS.test(part)) {
      streets.push(part);
    } else if (LANDMARK_PATTERNS.test(part) || PUBLIC_INSTITUTION_PATTERNS.test(part)) {
      landmarks.push(part);
    } else if (WELL_KNOWN_ZONES_REGEX.test(part)) {
      knownSectors.push(part);
    } else if (CITY_PATTERNS.test(part)) {
      specificCities.push(part);
    } else {
      otherSectors.push(part);
    }
  }

  const cleanOtherSectors = otherSectors.filter((s) => !isObscureMicroZone(s));

  // Priority: Landmark (e.g. "Terminal de Maracay") -> Known Zone ("Base Aragua", "Santa Rita") -> Clean Sector -> Specific Town ("Turmero", "Valencia") -> Fallback
  if (landmarks.length > 0) {
    return landmarks[0];
  }
  if (knownSectors.length > 0) {
    return knownSectors[0];
  }
  if (cleanOtherSectors.length > 0 && specificCities.length === 0) {
    return cleanOtherSectors[0];
  }
  if (specificCities.length > 0) {
    // Keep external state only for non-Aragua cities (e.g. "Valencia, Carabobo")
    if (cleanOtherSectors.length > 0 && externalStates.length > 0) {
      return `${cleanOtherSectors[0]}, ${specificCities[0]}`;
    }
    return specificCities[0];
  }
  if (otherSectors.length > 0) {
    return otherSectors[0];
  }
  if (streets.length > 0) {
    return streets[0];
  }
  if (externalStates.length > 0) {
    return externalStates[0];
  }
  return hadMaracay ? 'Maracay' : '';
}

export function buildShortAddressFromText(formatted?: string | null): string {
  const clean = cleanFormattedAddress(formatted).replace(/\.+$/, '');
  if (!clean) return '';
  const parts = clean
    .split(',')
    .map((p) => normalizeKnownZoneLabel(abbreviateAddressTerms(p.trim())))
    .filter((p) => p && !REDUNDANT_LOCAL_PATTERNS.test(p));

  if (parts.length === 0) return clean.slice(0, 48);
  const chosen = parts[0];
  return chosen.length > 48 ? `${chosen.slice(0, 45).trim()}...` : chosen;
}

const URL_IN_ADDRESS_REGEX = /https?:\/\/[^\s)"'<>]+|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\/[^\s)"'<>]+/gi;

function looksLikeCoordOrUrlFragment(str: string): boolean {
  const s = (str || '').trim();
  if (!s) return true;
  if (/@-?\d+\.\d+/.test(s)) return true;
  if (/data=!|!\d+m|!\d+d|!3d|!4d|entry=ttu|g_ep=/.test(s)) return true;
  if (/https?:|\/maps|\.goo\.gl|goo\.gl|g\.co/.test(s)) return true;
  if (/%22[NSEW]|%C2%B0|[°'"”][NSEW]|[\d.]+[°'"”][\d.]+[NSEW]/i.test(s)) return true;
  if (/^[-+0-9.,\s@/%()]+$/.test(s)) return true;
  return false;
}

const HUMAN_REFERENCE_CUE_REGEX = /\b(?:frente\s+a|frente\s+al|frente\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]|diagonal\s+a|diagonal\s+al|diagonal\s+la|al\s+lado\s+de|entrando\s+por|cerca\s+de|detr[aá]s\s+de|pasando\s+el|pasando\s+la|casa\s+#?[A-Za-z0-9-]+|apto\.?\s+[A-Za-z0-9-]+|apartamento\s+[A-Za-z0-9-]+|piso\s+\d+|port[oó]n\b|reja\b|estacionamiento\b|exactamente\s+en)\b/i;

export function resolveCleanOrderLocation(
  deliveryAddress?: string | null,
  quoteDesc?: string | null,
  lat?: number | null,
  lng?: number | null
): {
  displayRef: string;
  customerReference: string;
  normalizedDeliveryAddress: string;
  isManualRef: boolean;
  hasDirRefInQuote: boolean;
} {
  const rawAddr = String(deliveryAddress || '').trim();
  const qd = String(quoteDesc || '');

  // 1. Extract explicit customer-written reference from web checkout (DIR_REF:)
  let dirRefFromQuote = '';
  const hasDirRefInQuote = qd.includes('DIR_REF:');
  if (hasDirRefInQuote) {
    const m = qd.match(/DIR_REF:([^|]*)/);
    const candidate = (m?.[1] || '')
      .replace(URL_IN_ADDRESS_REGEX, '')
      .replace(/\(\s*\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (
      candidate &&
      !/^(?:Ubicaci[oó]n GPS(?:\s+fijada en mapa)?|Ubicaci[oó]n guardada|Delivery|Pickup(?:\s+en\s+tienda)?|Venta\s+en\s+tienda|Retiro\s+en\s+tienda)$/i.test(
        candidate
      ) &&
      !looksLikeCoordOrUrlFragment(candidate)
    ) {
      dirRefFromQuote = candidate;
    }
  }

  // Resolve coordinates from arguments or embedded URL
  let nLat = typeof lat === 'number' && isValidLatLng(lat, Number(lng)) ? lat : null;
  let nLng = typeof lng === 'number' && nLat != null ? lng : null;
  if ((nLat == null || nLng == null) && rawAddr) {
    const parsed = parseCoordsFromUrl(rawAddr);
    if (parsed) {
      [nLat, nLng] = parsed;
    }
  }

  // Strip URLs & empty parens to inspect text portion of delivery_address
  const strippedText = rawAddr
    .replace(URL_IN_ADDRESS_REGEX, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const isPlaceholderText =
    !strippedText ||
    /^(?:Ubicaci[oó]n GPS(?:\s+fijada en mapa)?|Ubicaci[oó]n guardada|Delivery|Pickup(?:\s+en\s+tienda)?|Venta\s+en\s+tienda|Retiro\s+en\s+tienda)$/i.test(
      strippedText
    ) ||
    looksLikeCoordOrUrlFragment(strippedText);

  const hasGeocodedSuffix = /,\s*(?:Maracay(?:\s+\d{4})?|(?:Estado\s+)?Aragua(?:\s+\d{4})?|Parroquia\s+[^,]+|Municipio\s+[^,]+|Venezuela)\.?$/i.test(
    strippedText
  );

  // Detect whether strippedText itself is a customer-written reference (either matching DIR_REF or containing human reference cues)
  const textIsManualCustomerRef = Boolean(
    !isPlaceholderText &&
    !hasGeocodedSuffix &&
    (
      (dirRefFromQuote && strippedText.toLowerCase() === dirRefFromQuote.toLowerCase()) ||
      HUMAN_REFERENCE_CUE_REGEX.test(strippedText)
    )
  );

  // 2. Always resolve the clean location name for the coordinates (independent of customer reference)
  const matchedPublicOrg =
    nLat != null && nLng != null ? resolvePublicInstitutionForCoords(nLat, nLng) : null;
  const matchedSector =
    nLat != null && nLng != null ? resolveAddressSectorForCoords(nLat, nLng) : null;

  const cleanedText =
    !isPlaceholderText && !textIsManualCustomerRef ? cleanFormattedAddress(strippedText) : '';

  let chosenLabel = '';
  if (cleanedText && PUBLIC_INSTITUTION_PATTERNS.test(cleanedText)) {
    chosenLabel = cleanedText;
  } else if (matchedPublicOrg?.name) {
    chosenLabel = matchedPublicOrg.name.trim();
  } else if (matchedSector?.name) {
    chosenLabel = matchedSector.name.trim();
  } else if (cleanedText && (LANDMARK_PATTERNS.test(cleanedText) || PUBLIC_INSTITUTION_PATTERNS.test(cleanedText))) {
    chosenLabel = cleanedText;
  } else if (cleanedText && !/^Maracay$/i.test(cleanedText)) {
    chosenLabel = cleanedText;
  }

  // 3. Determine customer-written reference to show as a separate note (suppress only if identical to chosenLabel)
  let customerReference = dirRefFromQuote || (textIsManualCustomerRef ? strippedText : '');
  if (
    customerReference &&
    chosenLabel &&
    customerReference.trim().toLowerCase() === chosenLabel.trim().toLowerCase()
  ) {
    customerReference = '';
  }

  // Only treat as legacy unmigrated manual-only address if customer reference lives ONLY in delivery_address (not in DIR_REF:)
  const isManualRefOnly = Boolean(!hasDirRefInQuote && textIsManualCustomerRef);

  const normalizedAddr =
    isManualRefOnly
      ? (nLat != null && nLng != null ? normalizeDeliveryAddressWithCoords(strippedText, [nLat, nLng]) : rawAddr)
      : nLat != null && nLng != null
        ? chosenLabel
          ? `${chosenLabel} (${buildCanonicalMapsUrl(nLat, nLng)})`
          : buildCanonicalMapsUrl(nLat, nLng)
        : chosenLabel || rawAddr;

  return {
    displayRef: chosenLabel,
    customerReference,
    normalizedDeliveryAddress: normalizedAddr,
    isManualRef: isManualRefOnly,
    hasDirRefInQuote,
  };
}

interface GoogleGeocodeAddressComponent {
  longText?: string;
  shortText?: string;
  types?: string[];
}

interface GoogleGeocodeV4Result {
  placeId?: string;
  formattedAddress?: string;
  addressComponents?: GoogleGeocodeAddressComponent[];
  types?: string[];
  location?: { latitude?: number; longitude?: number };
}

function cleanGoogleComponentText(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = abbreviateAddressTerms(raw.trim().replace(/\.+$/, ''));
  text = text.replace(/^[2-9CFGHJMPQRVWX]{4}(?:\+|\s+)[2-9CFGHJMPQRVWX]{2,3}\b\s*/i, '').trim();
  if (!text || /^\d{4}$/.test(text)) return '';
  if (PARISH_ADMIN_REGEX.test(text)) return '';
  if (/^(?:Unnamed Road|Carretera sin nombre|Venezuela|Aragua|Estado Aragua)$/i.test(text)) return '';
  return normalizeKnownZoneLabel(text);
}

async function reverseGeocodeWithGoogleV4(
  lat: number,
  lng: number,
  apiKey: string
): Promise<{ label: string; specificity: 'landmark' | 'zone' | 'town' | 'street' | 'city' } | null> {
  if (!apiKey || Date.now() < googleGeocodingCooldownUntil) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3800);
  try {
    const url = `https://geocode.googleapis.com/v4/geocode/location/${lat},${lng}?languageCode=es`;
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.addressComponents,results.types',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
    });

    if (res.status === 429 || res.status === 403 || res.status === 400) {
      googleGeocodingCooldownUntil = Date.now() + GOOGLE_ERROR_COOLDOWN_MS;
      console.warn(`[Google Geocoding v4] HTTP ${res.status}, cooldown activated.`);
      return null;
    }

    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    const results: GoogleGeocodeV4Result[] = Array.isArray(data?.results) ? data.results : [];
    if (results.length === 0) return null;

    // 1. Notable Landmarks & Public Institutions (Palacio de Justicia, SAIME, SENIAT, Terminal, Hospitales, etc.)
    for (const item of results) {
      const comps = Array.isArray(item.addressComponents) ? item.addressComponents : [];
      for (const comp of comps) {
        const types = Array.isArray(comp.types) ? comp.types : [];
        const isPlaceComp =
          types.includes('establishment') ||
          types.includes('point_of_interest') ||
          types.includes('premise') ||
          types.includes('local_government_office') ||
          types.includes('courthouse') ||
          types.includes('city_hall') ||
          types.includes('police') ||
          types.includes('hospital') ||
          types.includes('embassy') ||
          types.includes('post_office') ||
          types.includes('bus_station') ||
          types.includes('transit_station');
        if (!isPlaceComp || types.includes('plus_code') || types.includes('route') || types.includes('street_number')) {
          continue;
        }
        const candidate = cleanGoogleComponentText(comp.longText || comp.shortText);
        if (candidate && (LANDMARK_PATTERNS.test(candidate) || PUBLIC_INSTITUTION_PATTERNS.test(candidate))) {
          return { label: candidate, specificity: 'landmark' };
        }
      }
    }

    // 2. Google Maps Sublocality / Neighborhood (e.g. "Urb. Montaña Fresca", "La Soledad", "Barrio El Carmen", "La Morita")
    const zoneCandidates: string[] = [];
    const townCandidates: string[] = [];
    const streetCandidates: string[] = [];
    let sawMaracay = false;

    for (const item of results) {
      const comps = Array.isArray(item.addressComponents) ? item.addressComponents : [];
      for (const comp of comps) {
        const types = Array.isArray(comp.types) ? comp.types : [];
        if (types.includes('plus_code') || types.includes('postal_code') || types.includes('country') || types.includes('administrative_area_level_1')) {
          continue;
        }
        const rawText = String(comp.shortText || comp.longText || '').trim();
        if (!rawText) continue;

        if (types.includes('sublocality_level_1') || types.includes('sublocality') || types.includes('neighborhood')) {
          const cleaned = cleanGoogleComponentText(comp.shortText || comp.longText);
          if (cleaned && !REDUNDANT_LOCAL_PATTERNS.test(cleaned)) {
            zoneCandidates.push(cleaned);
          }
        } else if (types.includes('locality')) {
          const cleaned = cleanGoogleComponentText(comp.longText || comp.shortText);
          if (/^Maracay$/i.test(cleaned)) {
            sawMaracay = true;
          } else if (cleaned) {
            townCandidates.push(cleaned);
          }
        } else if (types.includes('administrative_area_level_3')) {
          const stripped = rawText.replace(/^(?:Parroquia|Municipio)\s+/i, '').trim();
          if (KNOWN_PARISH_TOWNS.test(stripped) && !/^Las Delicias$/i.test(stripped)) {
            const normalized = normalizeKnownZoneLabel(stripped);
            if (normalized) townCandidates.push(normalized);
          }
        } else if (types.includes('route')) {
          const cleanedRoad = abbreviateAddressTerms(rawText.replace(/\.+$/, ''));
          if (cleanedRoad && !/^(?:Unnamed Road|Carretera sin nombre)$/i.test(cleanedRoad)) {
            streetCandidates.push(cleanedRoad);
          }
        }
      }
    }

    if (zoneCandidates.length > 0) {
      const preferredKnown = zoneCandidates.find((z) => WELL_KNOWN_ZONES_REGEX.test(z));
      return { label: preferredKnown || zoneCandidates[0], specificity: 'zone' };
    }

    if (townCandidates.length > 0) {
      return { label: townCandidates[0], specificity: 'town' };
    }

    if (streetCandidates.length > 0) {
      return { label: streetCandidates[0], specificity: 'street' };
    }

    if (sawMaracay) {
      return { label: 'Maracay', specificity: 'city' };
    }
  } catch (err) {
    console.warn('[Google Geocoding v4] warning:', err);
  } finally {
    clearTimeout(timeoutId);
  }

  return null;
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
  fallbackRouteAddress?: string | null
): Promise<{
  formatted_address: string;
  short_address: string;
  source?: ReverseGeocodeSource;
  matched_sector?: string;
  matched_public_institution?: string;
} | null> {
  if (!isValidLatLng(Number(lat), Number(lng))) return null;
  const nLat = Number(lat);
  const nLng = Number(lng);

  // 0a. Public Institutions / Government Buildings ($0.00, 0 Google API calls — takes priority even inside sector polygons)
  const matchedPublicOrg = resolvePublicInstitutionForCoords(nLat, nLng);
  if (matchedPublicOrg && matchedPublicOrg.name) {
    const orgName = matchedPublicOrg.name.trim();
    const shortOrg = orgName.length > 48 ? `${orgName.slice(0, 45).trim()}...` : orgName;
    return {
      formatted_address: orgName,
      short_address: shortOrg,
      source: 'public_institution',
      matched_public_institution: orgName,
    };
  }

  // 0b. User-drawn polygons from Config > Mapa > Direcciones ($0.00, 0 Google API calls)
  const matchedSector = resolveAddressSectorForCoords(nLat, nLng);
  if (matchedSector && matchedSector.name) {
    const sectorName = matchedSector.name.trim();
    const shortSector = sectorName.length > 48 ? `${sectorName.slice(0, 45).trim()}...` : sectorName;
    return {
      formatted_address: sectorName,
      short_address: shortSector,
      source: 'sector_polygon',
      matched_sector: sectorName,
    };
  }

  const cacheKey = `${nLat.toFixed(4)},${nLng.toFixed(4)}`;

  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < MAX_GEOCODE_CACHE_AGE_MS) {
    return {
      formatted_address: cached.formatted_address,
      short_address: cached.short_address,
      source: cached.source,
    };
  }
  if (cached) {
    reverseGeocodeCache.delete(cacheKey);
  }

  const googleApiKey = getGoogleMapsServerKey();

  const storeAndReturn = (
    formatted: string,
    shortAddr?: string,
    source: ReverseGeocodeSource = 'osm'
  ) => {
    const cleanFmt = formatted.replace(/\.+$/, '').trim();
    const rawShort = shortAddr || buildShortAddressFromText(cleanFmt) || cleanFmt;
    const cleanShort = (rawShort.length > 48 ? `${rawShort.slice(0, 45).trim()}...` : rawShort).replace(/\.+$/, '').trim();
    const resultObj = {
      formatted_address: cleanFmt,
      short_address: cleanShort || cleanFmt,
      source,
    };
    if (reverseGeocodeCache.size >= MAX_GEOCODE_CACHE_SIZE) {
      const firstKey = reverseGeocodeCache.keys().next().value;
      if (firstKey) reverseGeocodeCache.delete(firstKey);
    }
    reverseGeocodeCache.set(cacheKey, {
      ...resultObj,
      cachedAt: Date.now(),
    });
    return resultObj;
  };

  // 1. Primary: Google Maps Geocoding API v4 (lugares definidos oficialmente por Google Maps)
  if (googleApiKey) {
    const googleMatch = await reverseGeocodeWithGoogleV4(nLat, nLng, googleApiKey);
    if (googleMatch) {
      return storeAndReturn(googleMatch.label, googleMatch.label, 'google');
    }
  }

  // 2. Fallback ($0.00): OpenStreetMap Nominatim / Photon (solo si Google no respondió)
  const buildZoneFirstFromOsm = (params: {
    suburb?: string;
    quarter?: string;
    cityDistrict?: string;
    neighbourhood?: string;
    residential?: string;
    hamlet?: string;
    road?: string;
    premise?: string;
    city?: string;
    parish?: string;
    rawDisplay?: string;
  }) => {
    const cleanPremise = normalizeKnownZoneLabel(abbreviateAddressTerms((params.premise || '').trim()));
    if (cleanPremise && LANDMARK_PATTERNS.test(cleanPremise)) {
      return storeAndReturn(cleanPremise, cleanPremise, 'osm');
    }

    const rawParishClean = abbreviateAddressTerms(
      (params.parish || '').replace(/^(?:Parroquia|Municipio)\s+/i, '').trim()
    );
    const knownParish = KNOWN_PARISH_TOWNS.test(rawParishClean) ? normalizeKnownZoneLabel(rawParishClean) : '';

    const rawCityStr = (params.city || '').trim();
    const isAdminParishOrCounty = /^(?:Parroquia|Municipio)\s+/i.test(rawCityStr);
    const strippedCity = abbreviateAddressTerms(rawCityStr.replace(/^(?:Parroquia|Municipio)\s+/i, '').trim());
    const validCity =
      !isAdminParishOrCounty
        ? strippedCity
        : (KNOWN_PARISH_TOWNS.test(strippedCity) && !/^Las Delicias$/i.test(strippedCity) ? strippedCity : '');
    const localityName = normalizeKnownZoneLabel(validCity || knownParish || '');

    const candidateFields = [
      { value: params.suburb, trusted: true },
      { value: params.quarter, trusted: true },
      { value: params.cityDistrict, trusted: true },
      { value: params.neighbourhood, trusted: false },
      { value: params.residential, trusted: false },
      { value: params.hamlet, trusted: false },
    ];

    let osmZone = '';
    for (const c of candidateFields) {
      const normalized = normalizeKnownZoneLabel(abbreviateAddressTerms(c.value || ''));
      if (!normalized) continue;
      if (WELL_KNOWN_ZONES_REGEX.test(normalized)) {
        osmZone = normalized;
        break;
      }
      if (c.trusted && !isObscureMicroZone(normalized)) {
        osmZone = normalized;
        break;
      }
    }

    const isSatelliteTown = /^(Santa Rita|El Lim[oó]n|Turmero|Cagua|Palo Negro|Santa Cruz|La Morita)$/i.test(localityName);
    if (!osmZone && isSatelliteTown) {
      return storeAndReturn(localityName, localityName, 'osm');
    }

    if (osmZone) {
      return storeAndReturn(osmZone, osmZone, 'osm');
    }

    if (localityName && !REDUNDANT_LOCAL_PATTERNS.test(localityName)) {
      return storeAndReturn(localityName, localityName, 'osm');
    }

    const cleanRoad = abbreviateAddressTerms((params.road || '').trim());
    const safeRoad = /^(Unnamed Road|Carretera sin nombre)$/i.test(cleanRoad) ? '' : cleanRoad;
    if (safeRoad) {
      return storeAndReturn(safeRoad, safeRoad.slice(0, 48), 'osm');
    }

    if (params.rawDisplay) {
      const cleaned = cleanFormattedAddress(params.rawDisplay);
      if (cleaned) return storeAndReturn(cleaned, buildShortAddressFromText(cleaned), 'osm');
    }
    return null;
  };

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${nLat}&lon=${nLng}&zoom=18&addressdetails=1&accept-language=es`;
    const res = await fetch(nominatimUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': OSM_USER_AGENT,
        'Accept-Language': 'es',
      },
    }).finally(() => clearTimeout(timeoutId));
    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const built = buildZoneFirstFromOsm({
        suburb: addr.suburb,
        quarter: addr.quarter,
        cityDistrict: addr.city_district,
        neighbourhood: addr.neighbourhood,
        residential: addr.residential,
        hamlet: addr.hamlet,
        road: addr.road || addr.pedestrian || addr.footway || addr.path,
        premise: addr.amenity || addr.tourism || data?.name,
        city: addr.city || addr.town || addr.village,
        parish: addr.municipality,
        rawDisplay: data?.display_name,
      });
      if (built) return built;
    }
  } catch (err) {
    console.warn('[Nominatim Reverse Geocode] warning:', err);
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const photonUrl = `https://photon.komoot.io/reverse?lat=${nLat}&lon=${nLng}`;
    const res = await fetch(photonUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': OSM_USER_AGENT },
    }).finally(() => clearTimeout(timeoutId));
    if (res.ok) {
      const data = await res.json();
      const props = data?.features?.[0]?.properties;
      if (props) {
        const built = buildZoneFirstFromOsm({
          suburb: props.district,
          neighbourhood: props.locality,
          road: props.street,
          premise: props.name && props.osm_key !== 'place' && props.osm_key !== 'shop' ? props.name : '',
          quarter: props.osm_key === 'place' ? props.name : '',
          city: props.city || props.county,
          parish: props.city,
        });
        if (built) return built;
      }
    }
  } catch (err) {
    console.warn('[Photon Reverse Geocode] warning:', err);
  }

  if (fallbackRouteAddress) {
    const cleaned = cleanFormattedAddress(fallbackRouteAddress);
    if (cleaned) {
      return storeAndReturn(cleaned, buildShortAddressFromText(cleaned), 'fallback');
    }
  }

  return null;
}

export interface PlaceSearchResult {
  id: string;
  name: string;
  formatted_address: string;
  display_label: string;
  lat: number;
  lng: number;
  maps_url: string;
}

const placeSearchCache = new Map<string, { results: PlaceSearchResult[]; cachedAt: number }>();
const MAX_PLACE_SEARCH_CACHE_SIZE = 400;

export function setAddressSectors(sectors: AddressSector[]): void {
  activeAddressSectors = Array.isArray(sectors) ? sectors : [];
  reverseGeocodeCache.clear();
  placeSearchCache.clear();
}

function isCountryComponentVenezuela(comps?: GoogleGeocodeAddressComponent[] | null): boolean {
  if (!Array.isArray(comps) || comps.length === 0) return true;
  const countryComp = comps.find((c) => Array.isArray(c.types) && c.types.includes('country'));
  if (!countryComp) return true;
  const code = String(countryComp.shortText || countryComp.longText || '').trim().toUpperCase();
  return !code || code === 'VE' || code === 'VENEZUELA';
}

export async function searchPlacesByText(
  query: string,
  centerLat?: number | null,
  centerLng?: number | null
): Promise<PlaceSearchResult[]> {
  if (!query || typeof query !== 'string') return [];
  let cleanQuery = query.trim().replace(/\s{2,}/g, ' ');
  if (cleanQuery.length < 3) return [];

  // Never feed raw map URLs directly into Google Places/Geocoding text search
  if (/^https?:\/\/|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(cleanQuery)) {
    const extractedFromUrl = extractPlaceNameFromGoogleUrl(cleanQuery);
    if (!extractedFromUrl) return [];
    cleanQuery = extractedFromUrl;
  }

  const biasLat = isVenezuelaCoords(Number(centerLat), Number(centerLng)) ? Number(centerLat) : 10.2512;
  const biasLng = isVenezuelaCoords(Number(centerLat), Number(centerLng)) ? Number(centerLng) : -67.6014;
  const cacheKey = `${cleanQuery.toLowerCase()}|${biasLat.toFixed(2)},${biasLng.toFixed(2)}`;

  const cached = placeSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < MAX_GEOCODE_CACHE_AGE_MS) {
    return cached.results.filter((r) => isVenezuelaCoords(r.lat, r.lng));
  }
  if (cached) {
    placeSearchCache.delete(cacheKey);
  }

  const results: PlaceSearchResult[] = [];
  const seenCoords = new Set<string>();

  const buildDisplayLabel = (rawName: string, rawAddr: string): { name: string; formatted: string; display: string } => {
    const cleanedName = cleanFormattedAddress(rawName) || normalizeKnownZoneLabel(abbreviateAddressTerms(rawName.trim().replace(/\.+$/, '')));
    const formatted = cleanFormattedAddress(rawAddr || rawName);
    if (!cleanedName) {
      const fallback = formatted || 'Ubicación';
      return {
        name: fallback,
        formatted: formatted || '',
        display: fallback,
      };
    }
    return {
      name: cleanedName,
      formatted: formatted || cleanedName,
      display: cleanedName,
    };
  };

  const mentionsVenezuela = /\bvenezuela\b/i.test(cleanQuery);
  const mentionsExternalCity = /\b(valencia|naguanagua|san diego|guacara|caracas|los teques|charallave|turmero|cagua|el lim[oó]n|palo negro|la victoria|santa rita|santa cruz|maracay|aragua)\b/i.test(cleanQuery);
  const effectiveQuery = mentionsExternalCity
    ? (mentionsVenezuela ? cleanQuery : `${cleanQuery}, Venezuela`)
    : (mentionsVenezuela ? cleanQuery : `${cleanQuery}, Maracay, Aragua, Venezuela`);
  const googleApiKey = getGoogleMapsServerKey();

  // 1. Primary (when GOOGLE_MAPS_KEY configured): Google Places API (New) Text Search strictly bounded to Venezuela
  if (googleApiKey && Date.now() >= googlePlacesCooldownUntil) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleApiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        body: JSON.stringify({
          textQuery: effectiveQuery,
          languageCode: 'es',
          regionCode: 'VE',
          pageSize: 6,
          locationBias: {
            rectangle: {
              low: { latitude: biasLat - 0.18, longitude: biasLng - 0.18 },
              high: { latitude: biasLat + 0.18, longitude: biasLng + 0.18 },
            },
          },
        }),
      });

      if (res.status === 429 || res.status === 403 || res.status === 400) {
        googlePlacesCooldownUntil = Date.now() + GOOGLE_ERROR_COOLDOWN_MS;
        console.warn(`[Google Places Search] HTTP ${res.status}, cooldown activated.`);
      } else if (res.ok) {
        const data = await res.json();
        const places = Array.isArray(data?.places) ? data.places : [];
        for (const p of places) {
          const lat = Number(p?.location?.latitude);
          const lng = Number(p?.location?.longitude);
          if (!isVenezuelaCoords(lat, lng)) continue;
          const comps: GoogleGeocodeAddressComponent[] = Array.isArray(p?.addressComponents) ? p.addressComponents : [];
          if (!isCountryComponentVenezuela(comps)) continue;

          const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (seenCoords.has(coordKey)) continue;
          seenCoords.add(coordKey);

          const rawDisplayName = String(p?.displayName?.text || '').trim();
          const subComp = comps.find((c) => {
            const t = Array.isArray(c.types) ? c.types : [];
            return t.includes('sublocality_level_1') || t.includes('sublocality') || t.includes('neighborhood');
          });
          const locComp = comps.find((c) => Array.isArray(c.types) && c.types.includes('locality'));
          const sectorLabel = cleanGoogleComponentText(subComp?.shortText || subComp?.longText);
          const localityLabel = cleanGoogleComponentText(locComp?.longText || locComp?.shortText);
          const normalizedDisplayName = normalizeKnownZoneLabel(abbreviateAddressTerms(rawDisplayName));
          const displayName = normalizedDisplayName || sectorLabel || localityLabel || cleanQuery;
          const subLineParts = [sectorLabel, localityLabel && !REDUNDANT_LOCAL_PATTERNS.test(localityLabel) ? localityLabel : '']
            .filter((part, i, arr) => part && part.toLowerCase() !== displayName.toLowerCase() && arr.indexOf(part) === i);
          const formatted = subLineParts.join(', ') || cleanFormattedAddress(p?.formattedAddress) || displayName;

          results.push({
            id: String(p?.id || coordKey),
            name: displayName,
            formatted_address: formatted,
            display_label: displayName,
            lat: roundCoord6(lat),
            lng: roundCoord6(lng),
            maps_url: buildCanonicalMapsUrl(lat, lng),
          });
        }
      }
    } catch (err) {
      console.warn('[Google Places Search] warning:', err);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // 1b. Secondary Google fallback: Geocoding API restricted to country:VE / region=ve with Maracay, Aragua bias
  if (results.length === 0 && googleApiKey && Date.now() >= googleGeocodingCooldownUntil) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3800);
    try {
      const url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(effectiveQuery)}?regionCode=ve&languageCode=es&locationBias.rectangle.low.latitude=${(biasLat - 0.18).toFixed(4)}&locationBias.rectangle.low.longitude=${(biasLng - 0.18).toFixed(4)}&locationBias.rectangle.high.latitude=${(biasLat + 0.18).toFixed(4)}&locationBias.rectangle.high.longitude=${(biasLng + 0.18).toFixed(4)}`;
      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleApiKey,
          'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.location,results.addressComponents',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      });
      if (res.status === 429 || res.status === 403 || res.status === 400) {
        googleGeocodingCooldownUntil = Date.now() + GOOGLE_ERROR_COOLDOWN_MS;
      } else if (res.ok) {
        const data = await res.json();
        const items: GoogleGeocodeV4Result[] = Array.isArray(data?.results) ? data.results : [];
        for (const item of items.slice(0, 5)) {
          const lat = Number(item?.location?.latitude);
          const lng = Number(item?.location?.longitude);
          if (!isVenezuelaCoords(lat, lng)) continue;
          if (!isCountryComponentVenezuela(item?.addressComponents)) continue;

          const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (seenCoords.has(coordKey)) continue;
          seenCoords.add(coordKey);
          const clean = cleanFormattedAddress(item?.formattedAddress) || cleanQuery;
          results.push({
            id: String(item?.placeId || coordKey),
            name: clean,
            formatted_address: clean,
            display_label: clean,
            lat: roundCoord6(lat),
            lng: roundCoord6(lng),
            maps_url: buildCanonicalMapsUrl(lat, lng),
          });
        }
      }

      // Legacy REST Geocoding fallback with explicit components=country:VE&region=ve&bounds=...
      if (results.length === 0 && Date.now() >= googleGeocodingCooldownUntil) {
        const boundsParam = `${(biasLat - 0.18).toFixed(4)},${(biasLng - 0.18).toFixed(4)}|${(biasLat + 0.18).toFixed(4)},${(biasLng + 0.18).toFixed(4)}`;
        const legacyGeocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(effectiveQuery)}&components=country:VE&region=ve&bounds=${encodeURIComponent(boundsParam)}&language=es&key=${encodeURIComponent(googleApiKey)}`;
        const legacyRes = await fetch(legacyGeocodeUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
        });
        if (legacyRes.ok) {
          const legacyData = await legacyRes.json();
          const legacyItems = Array.isArray(legacyData?.results) ? legacyData.results : [];
          for (const item of legacyItems.slice(0, 5)) {
            const lat = Number(item?.geometry?.location?.lat);
            const lng = Number(item?.geometry?.location?.lng);
            if (!isVenezuelaCoords(lat, lng)) continue;
            const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
            if (seenCoords.has(coordKey)) continue;
            seenCoords.add(coordKey);
            const clean = cleanFormattedAddress(item?.formatted_address) || cleanQuery;
            results.push({
              id: String(item?.place_id || coordKey),
              name: clean,
              formatted_address: clean,
              display_label: clean,
              lat: roundCoord6(lat),
              lng: roundCoord6(lng),
              maps_url: buildCanonicalMapsUrl(lat, lng),
            });
          }
        }
      }
    } catch (err) {
      console.warn('[Google Forward Geocoding] warning:', err);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // 2. Free Fallback ($0.00): OpenStreetMap Nominatim Search (only if Google returned no results)
  if (results.length === 0) {
    try {
      const viewbox = `${(biasLng - 0.35).toFixed(4)},${(biasLat + 0.35).toFixed(4)},${(biasLng + 0.35).toFixed(4)},${(biasLat - 0.35).toFixed(4)}`;
      const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=ve&limit=6&accept-language=es&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(effectiveQuery)}`;
      const res = await fetch(nominatimUrl, {
        headers: {
          'User-Agent': OSM_USER_AGENT,
          'Accept-Language': 'es',
        },
      });

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          for (const item of data) {
            const lat = Number(item.lat);
            const lng = Number(item.lon);
            if (!isVenezuelaCoords(lat, lng)) continue;
            const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
            if (seenCoords.has(coordKey)) continue;
            seenCoords.add(coordKey);

            const addr = item.address || {};
            const sector = addr.suburb || addr.quarter || addr.city_district || '';
            const parish = String(addr.municipality || '').replace(/^(?:Parroquia|Municipio)\s+/i, '').trim();
            const city = (addr.city || addr.town || (KNOWN_PARISH_TOWNS.test(parish) ? parish : '') || '').replace(/^(?:Parroquia|Municipio)\s+/i, '');
            const rawItemName = item.name && !STREET_PATTERNS.test(item.name) && !REDUNDANT_LOCAL_PATTERNS.test(item.name) ? item.name : '';
            const rawName = rawItemName || sector || (!REDUNDANT_LOCAL_PATTERNS.test(city) ? city : '') || cleanQuery;
            const rawAddr = [sector, !REDUNDANT_LOCAL_PATTERNS.test(city) ? city : ''].filter(Boolean).join(', ') || item.display_name || '';

            const { name, formatted, display } = buildDisplayLabel(rawName, rawAddr);
            const placeItem: PlaceSearchResult = {
              id: String(item.place_id || coordKey),
              name,
              formatted_address: formatted,
              display_label: display,
              lat: roundCoord6(lat),
              lng: roundCoord6(lng),
              maps_url: buildCanonicalMapsUrl(lat, lng),
            };
            results.push(placeItem);

            reverseGeocodeCache.set(coordKey, {
              formatted_address: display,
              short_address: name.length > 48 ? `${name.slice(0, 45).trim()}...` : name,
              source: 'osm',
              cachedAt: Date.now(),
            });
          }
        }
      }
    } catch (err) {
      console.warn('[Nominatim Search] warning:', err);
    }
  }

  // 3. Complement / Fallback ($0.00): Photon Komoot Search (only if still 0 results)
  if (results.length === 0) {
    try {
      const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(effectiveQuery)}&lat=${biasLat}&lon=${biasLng}&limit=6`;
      const res = await fetch(photonUrl, {
        headers: { 'User-Agent': OSM_USER_AGENT },
      });
      if (res.ok) {
        const data = await res.json();
        const features = Array.isArray(data?.features) ? data.features : [];
        for (const f of features) {
          if (results.length >= 6) break;
          const coords = f?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) continue;
          const lng = Number(coords[0]);
          const lat = Number(coords[1]);
          if (!isVenezuelaCoords(lat, lng)) continue;
          const props = f?.properties || {};
          if (props.countrycode && String(props.countrycode).toUpperCase() !== 'VE') continue;

          const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (seenCoords.has(coordKey)) continue;
          seenCoords.add(coordKey);

          const city = (props.city || props.county || '').replace(/^(?:Parroquia|Municipio)\s+/i, '');
          const sector = props.district || (!isObscureMicroZone(props.locality) ? props.locality : '') || '';
          const rawItemName = props.name && !STREET_PATTERNS.test(props.name) && !REDUNDANT_LOCAL_PATTERNS.test(props.name) ? props.name : '';
          const rawName = rawItemName || sector || (!REDUNDANT_LOCAL_PATTERNS.test(city) ? city : '') || cleanQuery;
          const rawAddr = [sector, !REDUNDANT_LOCAL_PATTERNS.test(city) ? city : ''].filter(Boolean).join(', ');
          const { name, formatted, display } = buildDisplayLabel(rawName, rawAddr);

          const placeItem: PlaceSearchResult = {
            id: String(props.osm_id || coordKey),
            name,
            formatted_address: formatted,
            display_label: display,
            lat: roundCoord6(lat),
            lng: roundCoord6(lng),
            maps_url: buildCanonicalMapsUrl(lat, lng),
          };
          results.push(placeItem);

          reverseGeocodeCache.set(coordKey, {
            formatted_address: display,
            short_address: name.length > 48 ? `${name.slice(0, 45).trim()}...` : name,
            source: 'osm',
            cachedAt: Date.now(),
          });
        }
      }
    } catch (err) {
      console.warn('[Photon Search] warning:', err);
    }
  }

  if (results.length > 0) {
    if (placeSearchCache.size >= MAX_PLACE_SEARCH_CACHE_SIZE) {
      const firstKey = placeSearchCache.keys().next().value;
      if (firstKey) placeSearchCache.delete(firstKey);
    }
    placeSearchCache.set(cacheKey, { results, cachedAt: Date.now() });
  }

  return results;
}

export function calcDeliveryCost(distanceKm: number): number {
  if (distanceKm <= 1) {
    return 0.5;
  }
  if (distanceKm <= 2) {
    return 1.5;
  }
  return Math.round((1.5 + (distanceKm - 2) * 0.5) * 10) / 10;
}

export function parseTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return null;
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  if (isNaN(hours) || isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

export function isZoneTimeActive(
  zone: any,
  dateInput?: Date | string | null,
  targetTimeOverride?: string | null
): boolean {
  if (!zone.has_time_restriction) return true;

  let currentMins: number | null = null;
  let dateObj = new Date();

  // 1. Explicit targetTimeOverride passed (e.g. "20:00")
  if (targetTimeOverride && typeof targetTimeOverride === 'string') {
    const trimmed = targetTimeOverride.trim();
    if (trimmed.includes(':')) {
      currentMins = parseTimeToMinutes(trimmed);
    }
  }

  // 2. Pure time string passed as dateInput (e.g. "20:00")
  if (currentMins == null && typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
      currentMins = parseTimeToMinutes(trimmed);
    }
  }

  // 3. Date object or parseable date string
  if (dateInput) {
    const d = new Date(dateInput);
    if (!isNaN(d.getTime())) {
      dateObj = d;
    }
  }

  // 4. If currentMins was not explicitly given, extract it from dateObj in Venezuela timezone (America/Caracas UTC-4)
  if (currentMins == null) {
    const timeFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Caracas',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    const timeStr = timeFormatter.format(dateObj); // "HH:MM"
    currentMins = parseTimeToMinutes(timeStr);
  }

  if (currentMins == null) return true;

  // Check days of week if specified (e.g. "0,1,2,3,4,5,6" where 0=Sunday)
  if (zone.days_of_week) {
    const daysArr = typeof zone.days_of_week === 'string'
      ? zone.days_of_week.split(',').map((s: string) => parseInt(s.trim(), 10)).filter((n: number) => !isNaN(n))
      : Array.isArray(zone.days_of_week) ? zone.days_of_week : [];

    if (daysArr.length > 0) {
      const dayNameFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Caracas', weekday: 'short' });
      const dayShort = dayNameFormatter.format(dateObj).toLowerCase();
      const dayMap: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
      const currentDay = dayMap[dayShort] ?? 0;
      if (!daysArr.includes(currentDay)) {
        return false;
      }
    }
  }

  const startMins = parseTimeToMinutes(zone.start_time);
  const endMins = parseTimeToMinutes(zone.end_time);

  if (startMins == null || endMins == null) return true;

  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins <= endMins;
  } else {
    // Overnight window (e.g. 20:00 to 02:00)
    return currentMins >= startMins || currentMins <= endMins;
  }
}

export function evaluateZoneAlgorithm(
  baseCost: number,
  zone: any,
  lat: number,
  lng: number,
  dateInput?: Date | string | null,
  targetTimeOverride?: string | null
): {
  matched: boolean;
  in_polygon: boolean;
  time_active: boolean;
  cost: number;
  blocked: boolean;
  explanation: string;
  rule_type: string;
  zone: any;
} {
  const polygon = Array.isArray(zone.polygon) ? zone.polygon : [];
  const inPolygon = pointInPolygon(lat, lng, polygon);
  if (!inPolygon) {
    return {
      matched: false,
      in_polygon: false,
      time_active: false,
      cost: baseCost,
      blocked: false,
      explanation: '',
      rule_type: zone.rule_type || 'multiplier',
      zone,
    };
  }

  const timeActive = isZoneTimeActive(zone, dateInput, targetTimeOverride);
  if (!timeActive) {
    return {
      matched: false,
      in_polygon: true,
      time_active: false,
      cost: baseCost,
      blocked: false,
      explanation: `Dentro de ${zone.name}, pero fuera del horario configurado (${zone.start_time || ''} - ${zone.end_time || ''})`,
      rule_type: zone.rule_type || 'multiplier',
      zone,
    };
  }

  const ruleType = zone.rule_type || 'multiplier';
  let finalCost = baseCost;
  let blocked = false;
  let explanation = '';

  if (ruleType === 'blocked') {
    blocked = true;
    finalCost = Math.round(baseCost * 10) / 10;
    explanation = zone.description || `Zona con advertencia de restricción (${zone.name}). Consultar previamente con el repartidor.`;
  } else if (ruleType === 'multiplier') {
    const mult = zone.multiplier != null ? Number(zone.multiplier) : 1.0;
    finalCost = Math.round(baseCost * mult * 10) / 10;
    if (mult > 1) {
      explanation = `Recargo de zona (${zone.name}) x${mult}: $${baseCost.toFixed(1)} -> $${finalCost.toFixed(1)}`;
    } else if (mult < 1) {
      explanation = `Descuento de zona (${zone.name}) x${mult}: $${baseCost.toFixed(1)} -> $${finalCost.toFixed(1)}`;
    } else {
      explanation = `Tarifa normal en zona ${zone.name}: $${finalCost.toFixed(1)}`;
    }
  } else if (ruleType === 'fixed') {
    const fixed = zone.fixed_cost_usd != null ? Number(zone.fixed_cost_usd) : (zone.delivery_cost_usd != null ? Number(zone.delivery_cost_usd) : baseCost);
    finalCost = Math.round(fixed * 10) / 10;
    explanation = `Tarifa fija (${zone.name}): $${finalCost.toFixed(1)}`;
  } else if (ruleType === 'surcharge') {
    const sur = zone.surcharge_usd != null ? Number(zone.surcharge_usd) : 0;
    finalCost = Math.round((baseCost + sur) * 10) / 10;
    explanation = `Tarifa base $${baseCost.toFixed(1)} + $${sur.toFixed(1)} recargo (${zone.name}) = $${finalCost.toFixed(1)}`;
  }

  return {
    matched: true,
    in_polygon: true,
    time_active: true,
    cost: finalCost,
    blocked,
    explanation,
    rule_type: ruleType,
    zone,
  };
}

export async function fetchDirectionsPolyline(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): Promise<string | null> {
  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?geometries=polyline&overview=full`;
    const res = await fetch(osrmUrl, {
      headers: { 'User-Agent': OSM_USER_AGENT },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.code === 'Ok' && typeof data.routes?.[0]?.geometry === 'string') {
        return data.routes[0].geometry;
      }
    }
  } catch (err) {
    console.warn('OSRM polyline failed:', err);
  }
  return null;
}

