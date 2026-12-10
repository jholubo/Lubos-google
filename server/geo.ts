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

function parseDmsToDecimal(dmsStr: string): [number, number] | null {
  // Matches e.g. 10°29'06.4"N 66°51'40.4"W or 10°29'06.4"N+66°51'40.4"W
  const dmsRegex = /(\d{1,3})\s*°\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″]|''|)\s*([NSns])[\s,+]+(\d{1,3})\s*°\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″]|''|)\s*([EWewOo])/;
  const m = dmsStr.match(dmsRegex);
  if (!m) return null;
  let lat = parseInt(m[1], 10) + parseInt(m[2], 10) / 60 + parseFloat(m[3]) / 3600;
  if (m[4].toUpperCase() === 'S') lat = -lat;
  let lng = parseInt(m[5], 10) + parseInt(m[6], 10) / 60 + parseFloat(m[7]) / 3600;
  const ew = m[8].toUpperCase();
  if (ew === 'W' || ew === 'O') lng = -lng;
  lat = Math.round(lat * 1e6) / 1e6;
  lng = Math.round(lng * 1e6) / 1e6;
  return isValidLatLng(lat, lng) ? [lat, lng] : null;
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
  // If multiple exist (e.g. a route/directions URL), the last pair is the destination pin.
  const all3d4d = [...text.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
  if (all3d4d.length > 0) {
    const last = all3d4d[all3d4d.length - 1];
    const lat = parseFloat(last[1]);
    const lng = parseFloat(last[2]);
    if (isValidLatLng(lat, lng)) return [lat, lng];
  }

  // Priority 1b: !2d(lng)!3d(lat) in Google Maps embed/pb links
  const m2d3d = text.match(/!2d(-?\d+\.\d+)!3d(-?\d+\.\d+)/);
  if (m2d3d) {
    const lng = parseFloat(m2d3d[1]);
    const lat = parseFloat(m2d3d[2]);
    if (isValidLatLng(lat, lng)) return [lat, lng];
  }

  // Priority 2: Explicit query/pin parameters (?q=lat,lng, ?query=lat,lng, ?ll=lat,lng, ?destination=lat,lng, ?center=lat,lng)
  const mParam = text.match(/[?&](?:q|query|ll|sll|center|destination|daddr| latlng)=(-?\d+\.\d+)\s*(?:,|%2C|\s)\s*(-?\d+\.\d+)/i);
  if (mParam) {
    const lat = parseFloat(mParam[1]);
    const lng = parseFloat(mParam[2]);
    if (isValidLatLng(lat, lng)) return [lat, lng];
  }

  // Priority 2b: Google Maps /search/lat,lng or /place/lat,lng or /dir//lat,lng (common expansion of maps.app.goo.gl dropped pins)
  const mPath = text.match(/\/maps\/(?:search|place|dir\/[^/]*)\/\s*(-?\d+\.\d+)\s*(?:,|%2C|\+|\s)\s*\+?(-?\d+\.\d+)/i);
  if (mPath) {
    const lat = parseFloat(mPath[1]);
    const lng = parseFloat(mPath[2]);
    if (isValidLatLng(lat, lng)) return [lat, lng];
  }

  // Priority 2c: DMS coordinates (e.g. 10°29'06.4"N 66°51'40.4"W often present in mobile shared pins)
  const dmsCoords = parseDmsToDecimal(text);
  if (dmsCoords) return dmsCoords;

  // Priority 3: @lat,lng = camera center in Google Maps URLs
  const mAt = text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (mAt) {
    const lat = parseFloat(mAt[1]);
    const lng = parseFloat(mAt[2]);
    if (isValidLatLng(lat, lng)) return [lat, lng];
  }

  // Priority 4: Raw coordinate pair pasted directly (e.g. "10.485123, -66.861234")
  const mRaw = text.match(/(?:^|[\s(])(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})(?:$|[\s)])/);
  if (mRaw) {
    const lat = parseFloat(mRaw[1]);
    const lng = parseFloat(mRaw[2]);
    if (isValidLatLng(lat, lng)) return [lat, lng];
  }

  return null;
}

// In-memory LRU cache for resolved short links so we never query Google twice for the same link
const resolvedUrlCache = new Map<string, { coords: [number, number]; expandedUrl: string }>();
const MAX_URL_CACHE_SIZE = 500;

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

export async function resolveCoordsFromUrl(
  input: string
): Promise<{ coords: [number, number]; expandedUrl?: string } | null> {
  if (!input || typeof input !== 'string') return null;

  // 1. Try fast synchronous extraction first (0 network requests)
  const syncCoords = parseCoordsFromUrl(input);
  if (syncCoords) {
    return {
      coords: syncCoords,
      expandedUrl: buildCanonicalMapsUrl(syncCoords[0], syncCoords[1]),
    };
  }

  // 2. Extract URL if present (e.g. maps.app.goo.gl, goo.gl/maps, g.co, bit.ly, etc.)
  const candidateUrl = extractCandidateUrl(input);
  if (!candidateUrl) return null;

  // 3. Check in-memory cache first (0 network requests)
  const cached = resolvedUrlCache.get(candidateUrl);
  if (cached) {
    return cached;
  }

  // 4. Follow redirects on the server to unwrap the short link
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(candidateUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
      },
    });

    const finalUrl = res.url ? unwrapRedirectUrl(res.url) : candidateUrl;
    let coords = parseCoordsFromUrl(finalUrl);

    // If the redirected URL bar didn't contain the coordinates directly (e.g. /maps/place/Name?ftid=...),
    // inspect the initial HTML metadata where Google embeds the staticmap center or initialization coords.
    if (!coords) {
      const html = (await res.text()).slice(0, 150000);
      coords = parseCoordsFromUrl(html);
      if (!coords) {
        // Check og:image staticmap center=lat,lng
        const staticMapMatch = html.match(/center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/i);
        if (staticMapMatch) {
          const lat = parseFloat(staticMapMatch[1]);
          const lng = parseFloat(staticMapMatch[2]);
          if (isValidLatLng(lat, lng)) coords = [lat, lng];
        }
      }
      if (!coords) {
        // Check APP_INITIALIZATION_STATE [null,null,lat,lng]
        const initMatch = html.match(/\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/);
        if (initMatch) {
          const lat = parseFloat(initMatch[1]);
          const lng = parseFloat(initMatch[2]);
          if (isValidLatLng(lat, lng)) coords = [lat, lng];
        }
      }
    }

    if (coords) {
      const result = {
        coords,
        expandedUrl: buildCanonicalMapsUrl(coords[0], coords[1]),
      };
      if (resolvedUrlCache.size >= MAX_URL_CACHE_SIZE) {
        const firstKey = resolvedUrlCache.keys().next().value;
        if (firstKey) resolvedUrlCache.delete(firstKey);
      }
      resolvedUrlCache.set(candidateUrl, result);
      return result;
    }
  } catch (err) {
    console.warn('Short link resolution failed or timed out:', err);
  } finally {
    clearTimeout(timeoutId);
  }

  return null;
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

// In-memory LRU cache for Reverse Geocoding so we never query twice for the same ~11m coordinate cell
const reverseGeocodeCache = new Map<string, { formatted_address: string; short_address: string }>();
const MAX_GEOCODE_CACHE_SIZE = 600;

const CITY_PATTERNS = /^(Maracay|Turmero|Cagua|El Lim[oó]n|Palo Negro|Santa Cruz|Santa Cruz de Aragua|La Victoria|San Mateo|Villa de Cura|Mariara|San Joaqu[ií]n|Guacara|Valencia|Naguanagua|San Diego|Caracas|Los Teques|Charallave|La Encrucijada|Ocumare de la Costa|Colonia Tovar|Municipio\s+.+)$/i;
const STATE_PATTERNS = /^(Aragua|Estado Aragua|Carabobo|Estado Carabobo|Miranda|Estado Miranda|Distrito Capital|Gu[aá]rico|Estado Gu[aá]rico|La Guaira|Vargas)$/i;
const STREET_PATTERNS = /^(Av\.?|Avenida|Calle|C\.|Carrera|Vereda|Pasaje|Callej[oó]n|Prolongaci[oó]n|Autopista|Carretera|Transversal|Bulevar|Blvr\.?)\b/i;

export function abbreviateAddressTerms(text?: string | null): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\b(?:Urbanizaci[oó]n|Urb\.)\s+/gi, 'Urb ')
    .replace(/\bUrbanizaci[oó]n\b/gi, 'Urb');
}

export function cleanFormattedAddress(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = abbreviateAddressTerms(raw.trim().replace(/\.+$/, ''));
  // Remove leading Plus Codes (e.g. "6CX3+89M, " or "7C22+ABC Maracay, ")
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
    .map((p) => abbreviateAddressTerms(p.trim().replace(/\.+$/, '')))
    .filter(
      (p) =>
        p &&
        !/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,5}\b/i.test(p) &&
        !/^(Unnamed Road|Carretera sin nombre|Venezuela|Parroquia\s+.+|Municipio\s+.+)$/i.test(p)
    );

  const deduped: string[] = [];
  for (const part of parts) {
    if (!deduped.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      deduped.push(part);
    }
  }

  // Reorder hierarchically: [Urbanización / Barrio / Sector] -> [Street (if no sector)] -> [City (e.g. Maracay)] -> [State (e.g. Aragua)]
  const sectors: string[] = [];
  const streets: string[] = [];
  const cities: string[] = [];
  const states: string[] = [];

  for (const part of deduped) {
    if (STATE_PATTERNS.test(part)) {
      states.push(part);
    } else if (CITY_PATTERNS.test(part)) {
      cities.push(part);
    } else if (STREET_PATTERNS.test(part)) {
      streets.push(part);
    } else {
      sectors.push(part);
    }
  }

  const primaryArea = sectors.length > 0 ? sectors : streets;
  const ordered = [...primaryArea, ...cities].join(', ').trim();
  return ordered ? `${ordered}.` : '';
}

export function buildShortAddressFromText(formatted?: string | null): string {
  const clean = cleanFormattedAddress(formatted).replace(/\.+$/, '');
  if (!clean) return '';
  const parts = clean
    .split(',')
    .map((p) => abbreviateAddressTerms(p.trim()))
    .filter(Boolean);

  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 48);

  // Filter out generic city/state/country labels if we already have more specific street/sector segments
  const specific = parts.filter((p) => !STATE_PATTERNS.test(p) && !CITY_PATTERNS.test(p));
  const chosen = (specific.length >= 2
    ? specific.slice(0, 2)
    : specific.length === 1
      ? [specific[0], ...parts.filter((p) => p !== specific[0] && !STATE_PATTERNS.test(p)).slice(0, 1)]
      : parts.slice(0, 2)
  ).join(' · ');
  return chosen.length > 48 ? `${chosen.slice(0, 45).trim()}...` : chosen;
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
  fallbackRouteAddress?: string | null
): Promise<{ formatted_address: string; short_address: string } | null> {
  if (!isValidLatLng(Number(lat), Number(lng))) return null;
  const nLat = Number(lat);
  const nLng = Number(lng);
  const cacheKey = `${nLat.toFixed(4)},${nLng.toFixed(4)}`;

  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const saveAndReturnGeocode = (sectorName: string, routeName: string, premiseName: string, localityName: string, rawDisplay?: string) => {
    let formatted = '';
    if (sectorName || localityName || routeName || premiseName) {
      const structuredParts = [
        sectorName || routeName || premiseName,
        routeName && sectorName && routeName.toLowerCase() !== sectorName.toLowerCase() ? routeName : '',
        localityName,
      ].filter(Boolean);
      formatted = cleanFormattedAddress(structuredParts.join(', '));
    }
    if (!formatted && rawDisplay) {
      formatted = cleanFormattedAddress(rawDisplay);
    }
    if (!formatted) return null;

    const shortParts: string[] = [];
    if (sectorName) shortParts.push(sectorName);
    if (routeName && routeName.toLowerCase() !== sectorName.toLowerCase()) {
      shortParts.push(routeName);
    } else if (premiseName && premiseName.toLowerCase() !== sectorName.toLowerCase()) {
      shortParts.push(premiseName);
    }
    if (shortParts.length === 1 && localityName && localityName.toLowerCase() !== shortParts[0].toLowerCase()) {
      shortParts.push(localityName);
    }

    let shortAddr = abbreviateAddressTerms(
      shortParts.length > 0 ? shortParts.slice(0, 2).join(' · ') : buildShortAddressFromText(formatted)
    );
    if (shortAddr.length > 48) {
      shortAddr = `${shortAddr.slice(0, 45).trim()}...`;
    }

    const resultObj = {
      formatted_address: formatted,
      short_address: shortAddr || buildShortAddressFromText(formatted),
    };
    if (reverseGeocodeCache.size >= MAX_GEOCODE_CACHE_SIZE) {
      const firstKey = reverseGeocodeCache.keys().next().value;
      if (firstKey) reverseGeocodeCache.delete(firstKey);
    }
    reverseGeocodeCache.set(cacheKey, resultObj);
    return resultObj;
  };

  // 1. Primary ($0.00): OpenStreetMap Nominatim Reverse Geocoding
  try {
    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${nLat}&lon=${nLng}&zoom=18&addressdetails=1&accept-language=es`;
    const res = await fetch(nominatimUrl, {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        'Accept-Language': 'es',
      },
    });
    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const sectorName = abbreviateAddressTerms(
        addr.suburb ||
          addr.neighbourhood ||
          addr.residential ||
          addr.quarter ||
          addr.city_district ||
          addr.allotments ||
          addr.hamlet ||
          ''
      ).trim();
      const rawRoad = abbreviateAddressTerms(addr.road || addr.pedestrian || addr.footway || addr.path || '').trim();
      const routeName = /^(Unnamed Road|Carretera sin nombre)$/i.test(rawRoad) ? '' : rawRoad;
      const premiseName = abbreviateAddressTerms(
        addr.amenity || addr.shop || addr.building || addr.office || addr.commercial || addr.tourism || data?.name || ''
      ).trim();
      const rawLocality = abbreviateAddressTerms(
        addr.city || addr.town || addr.village || addr.municipality || ''
      ).replace(/^Municipio\s+/i, '').trim();
      const localityName = rawLocality || 'Maracay';

      const built = saveAndReturnGeocode(sectorName, routeName, premiseName, localityName, data?.display_name || '');
      if (built) return built;
    }
  } catch (err) {
    console.warn('[Nominatim Reverse Geocode] warning:', err);
  }

  // 2. Secondary ($0.00): Photon Komoot Reverse Geocoding
  try {
    const photonUrl = `https://photon.komoot.io/reverse?lat=${nLat}&lon=${nLng}`;
    const res = await fetch(photonUrl, {
      headers: { 'User-Agent': OSM_USER_AGENT },
    });
    if (res.ok) {
      const data = await res.json();
      const props = data?.features?.[0]?.properties;
      if (props) {
        const sectorName = abbreviateAddressTerms(props.district || props.locality || '').trim();
        const routeName = abbreviateAddressTerms(props.street || '').trim();
        const premiseName = abbreviateAddressTerms(props.name || '').trim();
        const localityName = abbreviateAddressTerms(props.city || props.county || 'Maracay')
          .replace(/^Municipio\s+/i, '')
          .trim();
        const built = saveAndReturnGeocode(
          sectorName,
          routeName,
          premiseName,
          localityName,
          [premiseName, sectorName, routeName, localityName].filter(Boolean).join(', ')
        );
        if (built) return built;
      }
    }
  } catch (err) {
    console.warn('[Photon Reverse Geocode] warning:', err);
  }

  // Fallback to cleaned route destination_address if provided
  if (fallbackRouteAddress) {
    const cleaned = cleanFormattedAddress(fallbackRouteAddress);
    if (cleaned) {
      const resultObj = {
        formatted_address: cleaned,
        short_address: buildShortAddressFromText(cleaned),
      };
      reverseGeocodeCache.set(cacheKey, resultObj);
      return resultObj;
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

const placeSearchCache = new Map<string, PlaceSearchResult[]>();
const MAX_PLACE_SEARCH_CACHE_SIZE = 400;

export async function searchPlacesByText(
  query: string,
  centerLat?: number | null,
  centerLng?: number | null
): Promise<PlaceSearchResult[]> {
  if (!query || typeof query !== 'string') return [];
  const cleanQuery = query.trim().replace(/\s{2,}/g, ' ');
  if (cleanQuery.length < 3) return [];

  const biasLat = isValidLatLng(Number(centerLat), Number(centerLng)) ? Number(centerLat) : 10.2512;
  const biasLng = isValidLatLng(Number(centerLat), Number(centerLng)) ? Number(centerLng) : -67.6014;
  const cacheKey = `${cleanQuery.toLowerCase()}|${biasLat.toFixed(2)},${biasLng.toFixed(2)}`;

  const cached = placeSearchCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const results: PlaceSearchResult[] = [];
  const seenCoords = new Set<string>();

  const buildDisplayLabel = (rawName: string, rawAddr: string): { name: string; formatted: string; display: string } => {
    const name = abbreviateAddressTerms(rawName.trim().replace(/\.+$/, ''));
    const formatted = cleanFormattedAddress(rawAddr || rawName);
    const formattedNoDot = formatted.replace(/\.+$/, '').trim();
    if (!name) {
      return {
        name: formattedNoDot || 'Ubicación',
        formatted: formatted || '',
        display: formatted || '',
      };
    }
    const lowerFormatted = formattedNoDot.toLowerCase();
    const lowerName = name.toLowerCase();
    if (!formattedNoDot) {
      return { name, formatted: `${name}.`, display: `${name}.` };
    }
    if (lowerFormatted.includes(lowerName)) {
      return { name, formatted, display: formatted };
    }
    if (lowerName.includes(lowerFormatted)) {
      return { name, formatted, display: `${name}.` };
    }
    const display = `${name}, ${formattedNoDot}.`;
    return { name, formatted, display };
  };

  const mentionsExternalCity = /\b(valencia|naguanagua|san diego|guacara|caracas|los teques|charallave|turmero|cagua|el lim[oó]n|palo negro|la victoria)\b/i.test(cleanQuery);
  const effectiveQuery = mentionsExternalCity ? cleanQuery : `${cleanQuery}, Maracay, Aragua`;

  // 1. Primary ($0.00): OpenStreetMap Nominatim Search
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
          if (!isValidLatLng(lat, lng)) continue;
          const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (seenCoords.has(coordKey)) continue;
          seenCoords.add(coordKey);

          const addr = item.address || {};
          const sector = addr.suburb || addr.neighbourhood || addr.residential || addr.quarter || '';
          const road = addr.road || addr.pedestrian || '';
          const city = (addr.city || addr.town || addr.municipality || 'Maracay').replace(/^Municipio\s+/i, '');
          const rawName = item.name || sector || road || (item.display_name || '').split(',')[0] || cleanQuery;
          const rawAddr = [sector, road, city].filter(Boolean).join(', ') || item.display_name || '';

          const { name, formatted, display } = buildDisplayLabel(rawName, rawAddr);
          const placeItem: PlaceSearchResult = {
            id: String(item.place_id || coordKey),
            name,
            formatted_address: formatted,
            display_label: display,
            lat: Math.round(lat * 1e6) / 1e6,
            lng: Math.round(lng * 1e6) / 1e6,
            maps_url: buildCanonicalMapsUrl(lat, lng),
          };
          results.push(placeItem);

          reverseGeocodeCache.set(coordKey, {
            formatted_address: display,
            short_address: name.length > 48 ? `${name.slice(0, 45).trim()}...` : name,
          });
        }
      }
    }
  } catch (err) {
    console.warn('[Nominatim Search] warning:', err);
  }

  // 2. Complement / Fallback ($0.00): Photon Komoot Search (fast fuzzy place search on OpenStreetMap data)
  if (results.length < 5) {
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
          if (!isValidLatLng(lat, lng)) continue;
          const props = f?.properties || {};
          if (props.countrycode && String(props.countrycode).toUpperCase() !== 'VE') continue;

          const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (seenCoords.has(coordKey)) continue;
          seenCoords.add(coordKey);

          const rawName = props.name || props.district || props.street || cleanQuery;
          const city = (props.city || props.county || 'Maracay').replace(/^Municipio\s+/i, '');
          const rawAddr = [props.district || props.locality, props.street, city].filter(Boolean).join(', ');
          const { name, formatted, display } = buildDisplayLabel(rawName, rawAddr);

          const placeItem: PlaceSearchResult = {
            id: String(props.osm_id || coordKey),
            name,
            formatted_address: formatted,
            display_label: display,
            lat: Math.round(lat * 1e6) / 1e6,
            lng: Math.round(lng * 1e6) / 1e6,
            maps_url: buildCanonicalMapsUrl(lat, lng),
          };
          results.push(placeItem);

          reverseGeocodeCache.set(coordKey, {
            formatted_address: display,
            short_address: name.length > 48 ? `${name.slice(0, 45).trim()}...` : name,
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
    placeSearchCache.set(cacheKey, results);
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

