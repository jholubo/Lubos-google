export function parseCoordsFromUrl(url: string): [number, number] | null {
  if (!url) return null;

  // Unwrap Facebook redirect
  if (url.includes('l.facebook.com') && url.includes('u=')) {
    try {
      const parsed = new URL(url);
      const inner = parsed.searchParams.get('u');
      if (inner) url = decodeURIComponent(inner);
    } catch {
      // ignore
    }
  }

  // Priority 1: !3d!4d = place data
  let m = url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (m) {
    return [parseFloat(m[1]), parseFloat(m[2])];
  }

  // Priority 2: ?q=lat,lng or &q=lat,lng
  m = url.match(/[?&]q=(-?\d+\.\d+)\s*(?:,|%2C)\s*(-?\d+\.\d+)/i);
  if (m) {
    return [parseFloat(m[1]), parseFloat(m[2])];
  }

  // Priority 3: @lat,lng = camera center
  m = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (m) {
    return [parseFloat(m[1]), parseFloat(m[2])];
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

export async function roadDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): Promise<[number, string]> {
  const apiKey = process.env.GOOGLE_MAPS_KEY;
  if (!apiKey) {
    return [haversineKm(lat1, lng1, lat2, lng2), 'haversine_fallback'];
  }
  try {
    const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${lat1},${lng1}&destinations=${lat2},${lng2}&mode=driving&units=metric&key=${apiKey}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data.status === 'OK' && data.rows?.[0]?.elements?.[0]?.status === 'OK') {
        const meters = data.rows[0].elements[0].distance.value;
        return [meters / 1000.0, 'google'];
      }
    }
  } catch (err) {
    console.warn('Distance Matrix API failed:', err);
  }
  return [haversineKm(lat1, lng1, lat2, lng2), 'haversine_fallback'];
}

export function calcDeliveryCost(distanceKm: number): number {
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
  const apiKey = process.env.GOOGLE_MAPS_KEY;
  if (!apiKey) return null;
  try {
    const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${lat1},${lng1}&destination=${lat2},${lng2}&mode=driving&key=${apiKey}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data.status === 'OK' && data.routes?.[0]?.overview_polyline?.points) {
        return data.routes[0].overview_polyline.points;
      }
    }
  } catch (err) {
    console.warn('Directions API failed:', err);
  }
  return null;
}
