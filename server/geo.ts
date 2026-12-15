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
const reverseGeocodeCache = new Map<
  string,
  {
    formatted_address: string;
    short_address: string;
    source?: 'sector_polygon' | 'osm' | 'fallback';
    matched_sector?: string;
  }
>();
const MAX_GEOCODE_CACHE_SIZE = 600;

const CITY_PATTERNS = /^(Maracay|Turmero|Cagua|El Lim[oó]n|Ca[nñ]a de Az[uú]car|Santa Rita|La Morita|Palo Negro|Santa Cruz|Santa Cruz de Aragua|La Victoria|San Mateo|Villa de Cura|Mariara|San Joaqu[ií]n|Guacara|Valencia|Naguanagua|San Diego|Caracas|Los Teques|Charallave|La Encrucijada|Ocumare de la Costa|Colonia Tovar|Choron[ií]|Municipio\s+.+)$/i;
const STATE_PATTERNS = /^(Aragua|Estado Aragua|Carabobo|Estado Carabobo|Miranda|Estado Miranda|Distrito Capital|Gu[aá]rico|Estado Gu[aá]rico|La Guaira|Vargas)$/i;
const STREET_PATTERNS = /^(?:Av\.?|Avenida|Calle|C\.|Carrera|Vereda|Pasaje|Callej[oó]n|Prolongaci[oó]n|Autopista|Carretera|Transversal|Bulevar|Blvr\.?|Redoma|Esquina|Distribuidor|Casanova\s+Godoy)(?=\s|$)/i;

const KNOWN_PARISH_TOWNS = /^(El Lim[oó]n|Santa Rita|Ca[nñ]a de Az[uú]car|Las Delicias|Turmero|Cagua|Palo Negro|Santa Cruz|Santa Cruz de Aragua|La Victoria|San Mateo|Villa de Cura|Mariara|San Joaqu[ií]n|Guacara|Choron[ií]|Ocumare de la Costa)$/i;

const PARISH_ADMIN_REGEX = /^(?:(?:Parroquia|Municipio)\s+.+|Madre\s+Mar[ií]a\s+de\s+San\s+Jos[eé]|Joaqu[ií]n\s+Crespo|Jos[eé]\s+Casanova\s+Godoy|Pedro\s+Jos[eé]\s+Ovalles|Andr[eé]s\s+Eloy\s+Blanco|Los\s+Tacariguas|Alfredo\s+Pacheco\s+Miranda)$/i;

const WELL_KNOWN_ZONES_REGEX = /^(Terminal(?:\s+Central)?\s+de\s+Maracay|Base Aragua|Calicanto|(?:Urb\.?\s+)?El Casta[nñ]o|La Soledad|San Isidro|La Floresta|El Bosque|Los Olivos|Andr[eé]s Bello|(?:Urb\.?\s+)?Andr[eé]s Bello|San Jacinto|La Placera|Las Delicias|El Toro|Cantarrana|La Arboleda|La Esperanza|La Democracia|La Cooperativa|(?:Urb\.?\s+)?Los Naranjos|La Barraca|San Agust[ií]n|(?:Urb\.?\s+)?El Centro|Centro de Maracay|Fundaci[oó]n Mendoza|Las Acacias|Los Samanes|Campo Alegre|La Romana|23 de Enero|La Coromoto|San Vicente|Brisas del Lago|(?:Urb\.?\s+)?Madre Mar[ií]a|(?:Urb\.?\s+)?La Mulera|(?:Urb\.?\s+)?Berm[uú]dez|(?:Urb\.?\s+)?San Miguel|Mata Redonda|(?:Urb\.?\s+)?Araguama Country|Paraparal|Monta[nñ]a Fresca|Guasimal|Pi[nñ]onal|Santa Rosa|El Hip[oó]dromo|La Pedrera|El Lim[oó]n|Mata Seca|La Candelaria|Ca[nñ]a de Az[uú]car|Base Sucre|(?:Urb\.?\s+)?Antonio Jos[eé] de Sucre|Santa Rita|La Morita|El M[aá]caro|La Encrucijada|Los Hornos|Corinsa|Turmero|Cagua|Palo Negro|Santa Cruz|Parque Aragua)$/i;

const LANDMARK_PATTERNS = /^(?:Terminal\b|C\.?C\.?(?=\s|$)|Centro Comercial\b|Hospital\b|Cl[ií]nica\b|Universidad\b|Aeropuerto\b|Hotel\b|Estadio\b|Cuartel\b|Ambulatorio\b|Polideportivo\b|Maestranza\b|Obelisco\b|Hyper\s*Jumbo\b|Unicentro\b|Las\s+Am[eé]ricas\b)/i;

const REDUNDANT_LOCAL_PATTERNS = /^(?:Maracay|Aragua|Estado\s+Aragua)$/i;

const OBSCURE_MICRO_ZONE_REGEX = /^(?:Barrio|Sector|Parcelamiento|Callej[oó]n|Vereda|Pasaje|Conjunto(?:\s+Residencial(?:\s+y\s+Comercial)?)?|Residencias|Res\.?|Condominio|Edificio|Bloque|Manzana|Poligonal|Antiguo|Etapa|Zona Industrial|R[ií]o|Quebrada|Ca[nñ]o)(?=\s|$)|\b(?:C\.?\s*A\.?|S\.?\s*A\.?|S\.?\s*R\.?\s*L\.?)$/i;

export interface AddressSector {
  id: string;
  name: string;
  city: string;
  tier: 'urbanizacion' | 'sector' | 'ciudad';
  color: string;
  polygon: number[][];
  is_active: boolean;
  priority: number;
  is_custom?: boolean;
}

interface KnownAraguaZoneSeed {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  radiusKm: number;
  tier: 'urbanizacion' | 'sector' | 'ciudad';
  box?: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  polygon?: number[][];
}

const SECTOR_PALETTE = [
  '#501122',
  '#15803d',
  '#1d4ed8',
  '#7c3aed',
  '#d97706',
  '#e11d48',
  '#0f766e',
  '#0284c7',
];

const KNOWN_ARAGUA_ZONES_SEED: KnownAraguaZoneSeed[] = [
  // Puntos emblemáticos y urbanizaciones muy reconocidas
  {
    id: 'sector-urb-el-castano',
    name: 'Urb El Castaño',
    city: 'Maracay',
    lat: 10.3145,
    lng: -67.5570,
    radiusKm: 2.2,
    tier: 'urbanizacion',
    box: { minLat: 10.2885, maxLat: 10.3420, minLng: -67.5730, maxLng: -67.5400 },
  },
  { id: 'sector-terminal-maracay', name: 'Terminal de Maracay', city: 'Maracay', lat: 10.2434, lng: -67.5898, radiusKm: 0.24, tier: 'urbanizacion' },
  { id: 'sector-parque-aragua', name: 'Parque Aragua', city: 'Maracay', lat: 10.2535, lng: -67.5835, radiusKm: 0.44, tier: 'urbanizacion' },
  { id: 'sector-base-aragua', name: 'Base Aragua', city: 'Maracay', lat: 10.2546, lng: -67.5890, radiusKm: 0.65, tier: 'urbanizacion' },
  { id: 'sector-los-olivos', name: 'Los Olivos', city: 'Maracay', lat: 10.2592, lng: -67.5848, radiusKm: 0.42, tier: 'urbanizacion' },
  { id: 'sector-calicanto', name: 'Calicanto', city: 'Maracay', lat: 10.2563, lng: -67.5992, radiusKm: 0.72, tier: 'urbanizacion' },
  { id: 'sector-san-isidro', name: 'San Isidro', city: 'Maracay', lat: 10.2569, lng: -67.5946, radiusKm: 0.44, tier: 'urbanizacion' },
  { id: 'sector-el-bosque', name: 'El Bosque', city: 'Maracay', lat: 10.2588, lng: -67.5891, radiusKm: 0.42, tier: 'urbanizacion' },
  { id: 'sector-la-soledad', name: 'La Soledad', city: 'Maracay', lat: 10.2625, lng: -67.5914, radiusKm: 0.65, tier: 'urbanizacion' },
  { id: 'sector-la-arboleda', name: 'La Arboleda', city: 'Maracay', lat: 10.2683, lng: -67.5919, radiusKm: 0.55, tier: 'urbanizacion' },
  { id: 'sector-la-floresta', name: 'La Floresta', city: 'Maracay', lat: 10.2707, lng: -67.5878, radiusKm: 0.65, tier: 'urbanizacion' },
  { id: 'sector-andres-bello', name: 'Andrés Bello', city: 'Maracay', lat: 10.2655, lng: -67.5820, radiusKm: 0.68, tier: 'urbanizacion' },
  { id: 'sector-urb-los-naranjos', name: 'Urb Los Naranjos', city: 'Maracay', lat: 10.2672, lng: -67.5744, radiusKm: 0.62, tier: 'urbanizacion' },
  { id: 'sector-cantarrana', name: 'Cantarrana', city: 'Maracay', lat: 10.2812, lng: -67.5726, radiusKm: 0.70, tier: 'urbanizacion' },
  { id: 'sector-el-toro', name: 'El Toro', city: 'Maracay', lat: 10.2885, lng: -67.5668, radiusKm: 0.75, tier: 'urbanizacion' },
  { id: 'sector-la-esperanza', name: 'La Esperanza', city: 'Maracay', lat: 10.2593, lng: -67.6045, radiusKm: 0.78, tier: 'urbanizacion' },
  { id: 'sector-la-democracia', name: 'La Democracia', city: 'Maracay', lat: 10.2565, lng: -67.6085, radiusKm: 0.65, tier: 'urbanizacion' },
  { id: 'sector-la-cooperativa', name: 'La Cooperativa', city: 'Maracay', lat: 10.2627, lng: -67.5798, radiusKm: 0.80, tier: 'urbanizacion' },
  { id: 'sector-la-placera', name: 'La Placera', city: 'Maracay', lat: 10.2430, lng: -67.5720, radiusKm: 0.68, tier: 'urbanizacion' },
  { id: 'sector-san-jacinto', name: 'San Jacinto', city: 'Maracay', lat: 10.2415, lng: -67.5615, radiusKm: 1.05, tier: 'urbanizacion' },
  {
    id: 'sector-montana-fresca',
    name: 'Montaña Fresca',
    city: 'Maracay',
    lat: 10.2448,
    lng: -67.5540,
    radiusKm: 1.20,
    tier: 'urbanizacion',
    polygon: [
      [10.2532, -67.5645],
      [10.2535, -67.5475],
      [10.2445, -67.5435],
      [10.2372, -67.5448],
      [10.2368, -67.5565],
      [10.2415, -67.5640],
    ],
  },
  { id: 'sector-la-barraca', name: 'La Barraca', city: 'Maracay', lat: 10.2463, lng: -67.5821, radiusKm: 0.75, tier: 'urbanizacion' },
  { id: 'sector-san-agustin', name: 'San Agustín', city: 'Maracay', lat: 10.2457, lng: -67.5866, radiusKm: 0.60, tier: 'urbanizacion' },
  { id: 'sector-centro-maracay', name: 'Centro de Maracay', city: 'Maracay', lat: 10.2485, lng: -67.5945, radiusKm: 0.85, tier: 'urbanizacion' },
  { id: 'sector-urb-bermudez', name: 'Urb Bermúdez', city: 'Maracay', lat: 10.2400, lng: -67.5919, radiusKm: 0.60, tier: 'urbanizacion' },
  { id: 'sector-santa-rosa', name: 'Santa Rosa', city: 'Maracay', lat: 10.2415, lng: -67.6045, radiusKm: 0.85, tier: 'urbanizacion' },
  { id: 'sector-urb-san-miguel', name: 'Urb San Miguel', city: 'Maracay', lat: 10.2371, lng: -67.6063, radiusKm: 0.70, tier: 'urbanizacion' },
  { id: 'sector-campo-alegre', name: 'Campo Alegre', city: 'Maracay', lat: 10.2285, lng: -67.6055, radiusKm: 0.90, tier: 'urbanizacion' },
  { id: 'sector-fundacion-mendoza', name: 'Fundación Mendoza', city: 'Maracay', lat: 10.2334, lng: -67.5896, radiusKm: 0.75, tier: 'urbanizacion' },
  { id: 'sector-las-acacias', name: 'Las Acacias', city: 'Maracay', lat: 10.2335, lng: -67.5838, radiusKm: 0.75, tier: 'urbanizacion' },
  { id: 'sector-pinonal', name: 'Piñonal', city: 'Maracay', lat: 10.2335, lng: -67.5735, radiusKm: 0.85, tier: 'urbanizacion' },
  { id: 'sector-los-samanes', name: 'Los Samanes', city: 'Maracay', lat: 10.2215, lng: -67.5720, radiusKm: 1.35, tier: 'urbanizacion' },
  { id: 'sector-mata-redonda', name: 'Mata Redonda', city: 'Maracay', lat: 10.2185, lng: -67.5840, radiusKm: 0.95, tier: 'urbanizacion' },
  { id: 'sector-la-romana', name: 'La Romana', city: 'Maracay', lat: 10.2543, lng: -67.6176, radiusKm: 0.85, tier: 'urbanizacion' },
  { id: 'sector-23-de-enero', name: '23 de Enero', city: 'Maracay', lat: 10.2474, lng: -67.6201, radiusKm: 0.85, tier: 'urbanizacion' },
  { id: 'sector-la-coromoto', name: 'La Coromoto', city: 'Maracay', lat: 10.2610, lng: -67.6223, radiusKm: 0.85, tier: 'urbanizacion' },
  { id: 'sector-san-vicente', name: 'San Vicente', city: 'Maracay', lat: 10.2395, lng: -67.6335, radiusKm: 1.85, tier: 'urbanizacion' },
  { id: 'sector-brisas-del-lago', name: 'Brisas del Lago', city: 'Maracay', lat: 10.2246, lng: -67.6182, radiusKm: 1.15, tier: 'urbanizacion' },
  { id: 'sector-urb-madre-maria', name: 'Urb Madre María', city: 'Maracay', lat: 10.2236, lng: -67.5964, radiusKm: 0.60, tier: 'urbanizacion' },
  { id: 'sector-la-mulera', name: 'La Mulera', city: 'Maracay', lat: 10.2226, lng: -67.5936, radiusKm: 0.60, tier: 'urbanizacion' },
  { id: 'sector-urb-araguama-country', name: 'Urb Araguama Country', city: 'Maracay', lat: 10.2132, lng: -67.5916, radiusKm: 0.65, tier: 'urbanizacion' },
  { id: 'sector-paraparal', name: 'Paraparal', city: 'Maracay', lat: 10.2021, lng: -67.5854, radiusKm: 1.25, tier: 'urbanizacion' },
  { id: 'sector-cana-de-azucar', name: 'Caña de Azúcar', city: 'El Limón', lat: 10.2755, lng: -67.6305, radiusKm: 1.55, tier: 'urbanizacion' },
  { id: 'sector-base-sucre', name: 'Base Sucre', city: 'Maracay', lat: 10.2583, lng: -67.6528, radiusKm: 1.25, tier: 'urbanizacion' },
  {
    id: 'sector-la-morita',
    name: 'La Morita',
    city: 'Aragua',
    lat: 10.2235,
    lng: -67.5375,
    radiusKm: 1.65,
    tier: 'urbanizacion',
    polygon: [
      [10.2355, -67.5515],
      [10.2355, -67.5235],
      [10.2130, -67.5210],
      [10.2105, -67.5390],
      [10.2175, -67.5540],
    ],
  },
  { id: 'sector-corinsa', name: 'Corinsa', city: 'Cagua', lat: 10.1668, lng: -67.4598, radiusKm: 1.20, tier: 'urbanizacion' },

  // Corredores / sectores amplios
  { id: 'sector-las-delicias', name: 'Las Delicias', city: 'Maracay', lat: 10.2880, lng: -67.5715, radiusKm: 1.85, tier: 'sector' },

  // Ciudades / localidades satélite del área metropolitana
  { id: 'sector-el-limon', name: 'El Limón', city: 'Aragua', lat: 10.2960, lng: -67.6340, radiusKm: 2.60, tier: 'ciudad' },
  { id: 'sector-santa-rita', name: 'Santa Rita', city: 'Aragua', lat: 10.2070, lng: -67.5560, radiusKm: 2.50, tier: 'ciudad' },
  { id: 'sector-palo-negro', name: 'Palo Negro', city: 'Aragua', lat: 10.1630, lng: -67.5534, radiusKm: 2.60, tier: 'ciudad' },
  { id: 'sector-turmero', name: 'Turmero', city: 'Aragua', lat: 10.2217, lng: -67.4866, radiusKm: 2.80, tier: 'ciudad' },
  { id: 'sector-cagua', name: 'Cagua', city: 'Aragua', lat: 10.1797, lng: -67.4607, radiusKm: 2.80, tier: 'ciudad' },
  { id: 'sector-santa-cruz', name: 'Santa Cruz', city: 'Aragua', lat: 10.1790, lng: -67.5115, radiusKm: 2.10, tier: 'ciudad' },
];

function circleToPolygon(lat: number, lng: number, radiusKm: number, sides: number = 8): number[][] {
  const pts: number[][] = [];
  const degPerKmLat = 1 / 111.32;
  const degPerKmLng = 1 / (111.32 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i < sides; i++) {
    const angle = (2 * Math.PI * i) / sides;
    const pLat = Math.round((lat + Math.sin(angle) * radiusKm * degPerKmLat) * 1e6) / 1e6;
    const pLng = Math.round((lng + Math.cos(angle) * radiusKm * degPerKmLng) * 1e6) / 1e6;
    pts.push([pLat, pLng]);
  }
  return pts;
}

function boxToPolygon(box: { minLat: number; maxLat: number; minLng: number; maxLng: number }): number[][] {
  return [
    [box.maxLat, box.minLng],
    [box.maxLat, box.maxLng],
    [box.minLat, box.maxLng],
    [box.minLat, box.minLng],
  ];
}

function defaultPriorityForTier(tier: AddressSector['tier']): number {
  if (tier === 'urbanizacion') return 30;
  if (tier === 'sector') return 20;
  return 10;
}

const SEED_SECTOR_IDS = new Set(KNOWN_ARAGUA_ZONES_SEED.map((z) => z.id));

export function getDefaultAddressSectors(): AddressSector[] {
  return KNOWN_ARAGUA_ZONES_SEED.map((z, idx) => {
    const polygon = z.polygon
      ? z.polygon.map(([la, ln]) => [Number(la), Number(ln)])
      : z.box
        ? boxToPolygon(z.box)
        : circleToPolygon(z.lat, z.lng, z.radiusKm, 8);
    return {
      id: z.id,
      name: z.name,
      city: z.city,
      tier: z.tier,
      color: SECTOR_PALETTE[idx % SECTOR_PALETTE.length],
      polygon,
      is_active: true,
      priority: defaultPriorityForTier(z.tier),
      is_custom: false,
    };
  });
}

let activeAddressSectors: AddressSector[] = getDefaultAddressSectors();

export function getAddressSectors(): AddressSector[] {
  return activeAddressSectors;
}

export function setAddressSectors(sectors: AddressSector[]): AddressSector[] {
  if (!Array.isArray(sectors)) return activeAddressSectors;
  const cleaned: AddressSector[] = [];
  for (const s of sectors) {
    if (!s || typeof s !== 'object') continue;
    const name = String(s.name || '').trim();
    const polygon = Array.isArray(s.polygon)
      ? s.polygon
          .filter((pt) => Array.isArray(pt) && pt.length >= 2 && isValidLatLng(Number(pt[0]), Number(pt[1])))
          .map((pt) => [Math.round(Number(pt[0]) * 1e6) / 1e6, Math.round(Number(pt[1]) * 1e6) / 1e6])
      : [];
    if (!name || polygon.length < 3) continue;
    const tier: AddressSector['tier'] =
      s.tier === 'ciudad' || s.tier === 'sector' || s.tier === 'urbanizacion' ? s.tier : 'urbanizacion';
    const sectorId = String(s.id || `sector-${cleaned.length + 1}`);
    const isCustom =
      typeof s.is_custom === 'boolean' ? s.is_custom : !SEED_SECTOR_IDS.has(sectorId);
    cleaned.push({
      id: sectorId,
      name,
      city: String(s.city || 'Maracay').trim() || 'Maracay',
      tier,
      color: String(s.color || '#501122'),
      polygon,
      is_active: s.is_active !== false,
      priority: s.priority != null && !isNaN(Number(s.priority)) ? Number(s.priority) : defaultPriorityForTier(tier),
      is_custom: isCustom,
    });
  }
  activeAddressSectors = cleaned;
  reverseGeocodeCache.clear();
  placeSearchCache.clear();
  return activeAddressSectors;
}

function polygonAreaApprox(polygon: number[][]): number {
  const n = polygon.length;
  if (n < 3) return Infinity;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % n];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

function polygonCentroid(polygon: number[][]): [number, number] {
  const n = polygon.length;
  if (n === 0) return [0, 0];
  let latSum = 0;
  let lngSum = 0;
  for (const [lat, lng] of polygon) {
    latSum += lat;
    lngSum += lng;
  }
  return [latSum / n, lngSum / n];
}

function quickKmBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * 111.32;
  const dLng = (lng2 - lng1) * 111.32 * Math.cos((lat1 * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

export function isLandmarkName(name?: string | null): boolean {
  if (!name || typeof name !== 'string') return false;
  return LANDMARK_PATTERNS.test(name.trim());
}

export function isObscureMicroZone(name?: string | null): boolean {
  if (!name || typeof name !== 'string') return false;
  const s = name.trim();
  if (!s) return true;
  if (WELL_KNOWN_ZONES_REGEX.test(s) || LANDMARK_PATTERNS.test(s)) return false;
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
  const stripPrefixMatch = cleaned.match(/^(?:Urb|Barrio|Sector)\s+(.+)$/i);
  if (stripPrefixMatch) {
    const inner = stripPrefixMatch[1].trim();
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

export function resolveKnownZoneForCoords(
  lat?: number | null,
  lng?: number | null,
  options?: { customOnly?: boolean }
): { id: string; name: string; city: string; tier: AddressSector['tier']; is_custom: boolean; formatted_address: string; short_address: string } | null {
  if (lat == null || lng == null || !isValidLatLng(Number(lat), Number(lng))) return null;
  const nLat = Number(lat);
  const nLng = Number(lng);
  const customOnly = Boolean(options?.customOnly);

  const matches: Array<{ sector: AddressSector; area: number; distKm: number }> = [];
  for (const s of activeAddressSectors) {
    if (!s || s.is_active === false || !Array.isArray(s.polygon) || s.polygon.length < 3) continue;
    if (customOnly && !s.is_custom) continue;
    if (pointInPolygon(nLat, nLng, s.polygon)) {
      const [cLat, cLng] = polygonCentroid(s.polygon);
      matches.push({
        sector: s,
        area: polygonAreaApprox(s.polygon),
        distKm: quickKmBetween(nLat, nLng, cLat, cLng),
      });
    }
  }

  if (matches.length === 0) return null;

  matches.sort((a, b) => {
    const customDiff = (b.sector.is_custom ? 1 : 0) - (a.sector.is_custom ? 1 : 0);
    if (customDiff !== 0) return customDiff;
    const pDiff = (b.sector.priority || 0) - (a.sector.priority || 0);
    if (pDiff !== 0) return pDiff;
    const areaDiff = a.area - b.area;
    if (Math.abs(areaDiff) > 1e-10) return areaDiff;
    return a.distKm - b.distKm;
  });

  const winner = matches[0].sector;
  return {
    id: winner.id,
    name: winner.name,
    city: winner.city,
    tier: winner.tier,
    is_custom: Boolean(winner.is_custom),
    formatted_address: winner.name,
    short_address: winner.name,
  };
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
    } else if (LANDMARK_PATTERNS.test(part)) {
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
  const cleanedText =
    !isPlaceholderText && !textIsManualCustomerRef ? cleanFormattedAddress(strippedText) : '';
  const knownZone = nLat != null && nLng != null ? resolveKnownZoneForCoords(nLat, nLng) : null;

  let chosenLabel = cleanedText;

  if (cleanedText && LANDMARK_PATTERNS.test(cleanedText)) {
    // Explicit landmarks like "Terminal de Maracay", "CC Las Américas", "CC Global", "Hospital Central de Maracay" win
    chosenLabel = cleanedText;
  } else if (knownZone) {
    // Coordinates fall inside an active sector polygon: drawn sector polygon ALWAYS beats stale/mismatched labels
    chosenLabel = knownZone.name;
  } else if (cleanedText && !/^Maracay$/i.test(cleanedText)) {
    chosenLabel = cleanedText;
  } else {
    chosenLabel = '';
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

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
  fallbackRouteAddress?: string | null
): Promise<{
  formatted_address: string;
  short_address: string;
  source?: 'sector_polygon' | 'osm' | 'fallback';
  matched_sector?: string;
} | null> {
  if (!isValidLatLng(Number(lat), Number(lng))) return null;
  const nLat = Number(lat);
  const nLng = Number(lng);
  const cacheKey = `${nLat.toFixed(4)},${nLng.toFixed(4)}`;

  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const knownLocalZone = resolveKnownZoneForCoords(nLat, nLng);

  const storeAndReturn = (
    formatted: string,
    shortAddr?: string,
    source: 'sector_polygon' | 'osm' | 'fallback' = 'osm',
    matchedSector?: string
  ) => {
    const cleanFmt = formatted.replace(/\.+$/, '').trim();
    const cleanShort = (shortAddr || buildShortAddressFromText(cleanFmt)).replace(/\.+$/, '').trim();
    const resultObj = {
      formatted_address: cleanFmt,
      short_address: cleanShort || cleanFmt,
      source,
      ...(matchedSector ? { matched_sector: matchedSector } : {}),
    };
    if (reverseGeocodeCache.size >= MAX_GEOCODE_CACHE_SIZE) {
      const firstKey = reverseGeocodeCache.keys().next().value;
      if (firstKey) reverseGeocodeCache.delete(firstKey);
    }
    reverseGeocodeCache.set(cacheKey, resultObj);
    return resultObj;
  };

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
      return storeAndReturn(cleanPremise, cleanPremise, 'osm', knownLocalZone?.name);
    }

    // Si el punto cae dentro de un sector/urbanización poligonal configurado, ese sector tiene prioridad directa
    if (knownLocalZone) {
      return storeAndReturn(knownLocalZone.formatted_address, knownLocalZone.short_address, 'sector_polygon', knownLocalZone.name);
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

  // 2. Free ($0.00): OpenStreetMap Nominatim Reverse Geocoding (with fast timeout when a sector polygon already matched)
  try {
    const controller = new AbortController();
    const timeoutMs = knownLocalZone ? 1600 : 4000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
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
    if (!knownLocalZone) {
      console.warn('[Nominatim Reverse Geocode] warning:', err);
    }
  }

  // If inside a configured sector polygon and Nominatim didn't return a landmark (or timed out), return the sector directly
  if (knownLocalZone) {
    return storeAndReturn(knownLocalZone.formatted_address, knownLocalZone.short_address, 'sector_polygon', knownLocalZone.name);
  }

  // 3. Secondary ($0.00): Photon Komoot Reverse Geocoding (only outside configured polygons)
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

  // 4. Fallback to cleaned route destination_address if provided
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

  const mentionsExternalCity = /\b(valencia|naguanagua|san diego|guacara|caracas|los teques|charallave|turmero|cagua|el lim[oó]n|palo negro|la victoria|santa rita|santa cruz)\b/i.test(cleanQuery);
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
          const knownZone = resolveKnownZoneForCoords(lat, lng);
          const sector = addr.suburb || addr.quarter || addr.city_district || knownZone?.name || '';
          const parish = String(addr.municipality || '').replace(/^(?:Parroquia|Municipio)\s+/i, '').trim();
          const city = (addr.city || addr.town || (KNOWN_PARISH_TOWNS.test(parish) ? parish : '') || '').replace(/^(?:Parroquia|Municipio)\s+/i, '');
          const rawItemName = item.name && !STREET_PATTERNS.test(item.name) && !REDUNDANT_LOCAL_PATTERNS.test(item.name) ? item.name : '';
          const rawName = rawItemName || sector || knownZone?.name || (!REDUNDANT_LOCAL_PATTERNS.test(city) ? city : '') || cleanQuery;
          const rawAddr = [sector, !REDUNDANT_LOCAL_PATTERNS.test(city) ? city : ''].filter(Boolean).join(', ') || item.display_name || '';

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

          const knownZone = resolveKnownZoneForCoords(lat, lng);
          const city = (props.city || props.county || '').replace(/^(?:Parroquia|Municipio)\s+/i, '');
          const sector = props.district || (!isObscureMicroZone(props.locality) ? props.locality : '') || knownZone?.name || '';
          const rawItemName = props.name && !STREET_PATTERNS.test(props.name) && !REDUNDANT_LOCAL_PATTERNS.test(props.name) ? props.name : '';
          const rawName = rawItemName || sector || knownZone?.name || (!REDUNDANT_LOCAL_PATTERNS.test(city) ? city : '') || cleanQuery;
          const rawAddr = [sector, !REDUNDANT_LOCAL_PATTERNS.test(city) ? city : ''].filter(Boolean).join(', ');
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

