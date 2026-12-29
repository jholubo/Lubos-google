process.env.TZ = 'America/Caracas';

import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import https from 'https';
import { v4 as uuidv4 } from 'uuid';
import { createServer as createViteServer } from 'vite';

import {
  prisma,
  formatUser,
  formatCustomer,
  formatFlavor,
  formatOrder,
  formatNotification,
  formatDeliveryZone,
  registerFlavorNameCanonicalizer,
  recordOrderEnCaminoTimestamp,
  clearOrderEnCaminoTimestamp,
  extractEnCaminoAtMs,
  GESTION_TABLES,
  EXTERNAL_LUBOS_CHATS_TABLES,
  inspectDatabaseConnectionConfig,
  getDbPoolQueueStats,
  runWithDbPriority,
  shutdownDatabasePool,
  type DbPriority,
  type User,
  type Customer,
  type Flavor,
  type Order,
  type Notification,
  type DeliveryZone,
} from './server/db.ts';

import {
  hashPassword,
  verifyPassword,
  createToken,
  getCurrentUser,
  authMiddleware,
  requireRoles,
  type AuthUser,
} from './server/security.ts';

import {
  isVenezuelaCoords,
  parseCoordsFromUrl,
  resolveCoordsFromUrl,
  resolveGoogleMapsUrlForZones,
  buildCanonicalMapsUrl,
  normalizeDeliveryAddressWithCoords,
  pointInPolygon,
  haversineKm,
  calcDeliveryCost,
  roadDistanceKm,
  reverseGeocodeCoords,
  cleanFormattedAddress,
  buildShortAddressFromText,
  abbreviateAddressTerms,
  resolveCleanOrderLocation,
  isObscureMicroZone,
  isStreetOrMicroZoneLabel,
  isLandmarkName,
  isPublicInstitutionName,
  extractPlaceNameFromGoogleUrl,
  hasGoogleMapsServerKey,
  searchPlacesByText,
  fetchDirectionsPolyline,
  fetchRoadRouteCoordinates,
  isZoneTimeActive,
  evaluateZoneAlgorithm,
  getAddressSectors,
  setAddressSectors,
  resolveAddressSectorForCoords,
  resolvePublicInstitutionForCoords,
  initPublicInstitutionsCache,
  type AddressSector,
} from './server/geo.ts';

import {
  uploadBase64ToSupabaseStorage,
  uploadNestedBase64Images,
  isBase64ImageString,
  isSupabaseStorageConfigured,
} from './server/supabaseStorage.ts';

import axios from 'axios';
import {
  getGoogleContactsSyncConfig,
  updateGoogleContactsSyncConfig,
  testGoogleContactsSync,
  syncCustomerToGoogleContacts,
  ensureKnownCustomersInitialized,
  detectAndSyncExternalCustomers,
  buildGoogleContactsExport,
} from './server/googleContactsSync.ts';

// ── TIMEZONE & DRIVER NAME HELPERS (America/Caracas UTC-4) ──
function getVeDateTimeParts(dtInput?: Date | string | null) {
  const d = dtInput ? new Date(dtInput) : new Date();
  const safeDate = isNaN(d.getTime()) ? new Date() : d;
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hour12: false,
    });
    const parts = formatter.formatToParts(safeDate);
    const map: Record<string, string> = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    const year = parseInt(map.year, 10);
    const month = parseInt(map.month, 10);
    const day = parseInt(map.day, 10);
    const rawHour = parseInt(map.hour, 10);
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = parseInt(map.minute, 10);
    const second = parseInt(map.second, 10);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${year}-${pad(month)}-${pad(day)}`;
    const timeStr = `${pad(hour)}:${pad(minute)}`;
    const localUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const dayOfWeek = localUtc.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
    return { year, month, day, hour, minute, second, dayOfWeek, dateStr, timeStr };
  } catch (_) {
    const year = safeDate.getFullYear();
    const month = safeDate.getMonth() + 1;
    const day = safeDate.getDate();
    const hour = safeDate.getHours();
    const minute = safeDate.getMinutes();
    const second = safeDate.getSeconds();
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${year}-${pad(month)}-${pad(day)}`;
    const timeStr = `${pad(hour)}:${pad(minute)}`;
    return { year, month, day, hour, minute, second, dayOfWeek: safeDate.getDay(), dateStr, timeStr };
  }
}

function getVeDateStr(dtInput?: Date | string | null): string {
  if (!dtInput) return '';
  const d = new Date(dtInput);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(d);
}

function getVeStartAndEndUtc(dateStr: string): { startUtc: Date; endUtc: Date } {
  const parts = dateStr.split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  // America/Caracas is UTC-4. Local 00:00:00 = 04:00:00 UTC same day
  const startUtc = new Date(Date.UTC(y, m - 1, d, 4, 0, 0, 0));
  const endUtc = new Date(Date.UTC(y, m - 1, d + 1, 3, 59, 59, 999));
  return { startUtc, endUtc };
}

function getVeTodayStr(): string {
  return getVeDateStr(new Date());
}

function isScheduledForFutureVeDay(
  scheduledFor?: string | Date | null,
  referenceDate?: Date | string | null
): boolean {
  if (!scheduledFor) return false;
  let schedStr = '';
  if (typeof scheduledFor === 'string') {
    const trimmed = scheduledFor.trim();
    if (!trimmed) return false;
    // Date-only "YYYY-MM-DD" or local Caracas datetime "YYYY-MM-DDTHH:mm(:ss)" without timezone offset
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      schedStr = trimmed;
    } else if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(trimmed)) {
      schedStr = trimmed.slice(0, 10);
    } else {
      schedStr = getVeDateTimeParts(trimmed).dateStr;
    }
  } else {
    schedStr = getVeDateTimeParts(scheduledFor).dateStr;
  }
  const refStr = referenceDate ? getVeDateTimeParts(referenceDate).dateStr : getVeTodayStr();
  if (!schedStr || !refStr) return false;
  return schedStr > refStr;
}

async function attachOrderScheduleMetaToNotifications(
  notifs: any[],
  knownOrders?: Array<{ id: string; scheduled_for?: string | null }>
) {
  const formatted = notifs.map(formatNotification);
  const scheduleMap = new Map<string, string | null>();
  if (Array.isArray(knownOrders)) {
    for (const o of knownOrders) {
      if (o?.id) scheduleMap.set(o.id, o.scheduled_for || null);
    }
  }
  const missingOrderIds = Array.from(
    new Set(
      formatted
        .map((n: any) => n?.order_id)
        .filter((id: any): id is string => typeof id === 'string' && id.length > 0 && !scheduleMap.has(id))
    )
  );
  if (missingOrderIds.length > 0) {
    try {
      const orders = await prisma.order.findMany({
        where: { id: { in: missingOrderIds } },
        select: { id: true, scheduled_for: true },
      });
      for (const o of orders) {
        scheduleMap.set(o.id, o.scheduled_for || null);
      }
    } catch (err) {
      console.warn('Non-fatal error attaching order schedule meta to notifications:', err);
    }
  }
  return formatted.map((n: any) => {
    const sched = n.order_id ? (scheduleMap.get(n.order_id) ?? null) : null;
    return {
      ...n,
      order_scheduled_for: sched,
      is_future_scheduled: isScheduledForFutureVeDay(sched),
    };
  });
}

function isRecentVeDate(dateStr?: string, maxDays = 3): boolean {
  if (!dateStr) return true;
  const todayStr = getVeTodayStr();
  if (dateStr === todayStr) return true;
  try {
    const txDate = new Date(`${dateStr}T12:00:00-04:00`);
    const todayDate = new Date(`${todayStr}T12:00:00-04:00`);
    const diffDays = Math.round((todayDate.getTime() - txDate.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays >= 0 && diffDays <= maxDays;
  } catch {
    return true;
  }
}

function getVeMondayStr(baseDate: Date = new Date()): string {
  const todayStr = getVeDateStr(baseDate);
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayOfWeek = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const daysSinceMonday = (dayOfWeek + 6) % 7; // Mon = 0, Tue = 1, ..., Sun = 6
  dt.setUTCDate(dt.getUTCDate() - daysSinceMonday);
  const monY = dt.getUTCFullYear();
  const monM = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const monD = String(dt.getUTCDate()).padStart(2, '0');
  return `${monY}-${monM}-${monD}`;
}

function cleanName(n?: string | null): string {
  if (!n) return '';
  return n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

// ── BCV RATE UTILITIES & SCHEDULER (America/Caracas) ──
// In-memory cache for tomorrow's (or next banking day's) rate published in advance by BCV
let scheduledNextDayBcvRate: { rate: number; fechaValor: string; fetchedAt: string } | null = null;

export async function resolveCurrentBcvRate(): Promise<{ activeRate: number; tomorrowRate?: { rate: number; fechaValor: string } | null; reason: string } | null> {
  const veTime = getVeDateTimeParts();
  const todayStr = veTime.dateStr; // e.g. "2026-08-28"

  // 1. Fetch from BCV official website
  let bcvData: { rate: number; fechaValor: string } | null = null;
  try {
    const httpsAgent = new https.Agent({ rejectUnauthorized: false });
    const response = await axios.get('https://www.bcv.org.ve', {
      httpsAgent,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-VE,es-ES;q=0.9,es;q=0.8,en;q=0.7'
      },
      timeout: 8000
    });

    if (response.data && typeof response.data === 'string') {
      const matchRate = response.data.match(/id=[\"\']dolar[\"\'][\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/i) ||
                        response.data.match(/id=[\"\']dolar[\"\'][\s\S]*?<strong>([\s\S]*?)<\/strong>/i) ||
                        response.data.match(/USD[\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/i);
      const matchDate = response.data.match(/Fecha Valor:[\s\S]*?content=[\"\']([^\"\']+)[\"\']/i) ||
                        response.data.match(/Fecha Valor:[^<]*<span[^>]*>([^<]+)<\/span>/i);

      if (matchRate && matchRate[1]) {
        const cleanStr = matchRate[1].trim().replace(/\./g, '').replace(',', '.');
        const num = parseFloat(cleanStr);
        if (!isNaN(num) && num > 0) {
          let fechaValor = '';
          if (matchDate && matchDate[1]) {
            const dMatch = matchDate[1].trim().match(/(\d{4}-\d{2}-\d{2})/);
            if (dMatch) fechaValor = dMatch[1];
          }
          bcvData = { rate: num, fechaValor };
        }
      }
    }
  } catch (err: any) {
    console.warn('[BCV RESOLVER] Direct BCV site fetch warning:', err.message || err);
  }

  // 2. Fetch from DolarAPI (official)
  let dolarApiData: { rate: number; fechaValor: string } | null = null;
  try {
    const response = await axios.get('https://ve.dolarapi.com/v1/dolares/oficial', { timeout: 8000 });
    if (response.data) {
      const val = parseFloat(response.data.promedio || response.data.venta || response.data.compra);
      if (val && !isNaN(val) && val > 0) {
        let fechaValor = '';
        if (response.data.fechaActualizacion) {
          const dMatch = String(response.data.fechaActualizacion).match(/(\d{4}-\d{2}-\d{2})/);
          if (dMatch) fechaValor = dMatch[1];
        }
        dolarApiData = { rate: val, fechaValor };
      }
    }
  } catch (err: any) {
    console.warn('[BCV RESOLVER] DolarAPI fetch warning:', err.message || err);
  }

  // If BCV has published a future date's rate (e.g. tomorrow or next Monday with fechaValor > todayStr),
  // store it in scheduledNextDayBcvRate for advance display and activation at 00:00 of that day.
  if (bcvData && bcvData.fechaValor && bcvData.fechaValor > todayStr) {
    scheduledNextDayBcvRate = {
      rate: bcvData.rate,
      fechaValor: bcvData.fechaValor,
      fetchedAt: new Date().toISOString()
    };
  }

  // Active rate determination:
  // RULE (Configuración solicitada por el usuario):
  // 1. De Lunes a Viernes: la tasa se actualiza a las 6:00 AM y dura todo el día.
  // 2. Sábado y Domingo: utiliza la tasa con valor oficial del lunes publicada por el BCV.
  // 3. El resto del día no se realizan consultas automáticas al BCV, salvo actualización manual por botón.
  let activeRate: number | null = null;
  let reason = '';
  const isWeekend = veTime.dayOfWeek === 0 || veTime.dayOfWeek === 6; // 0 = Domingo, 6 = Sábado

  if (isWeekend) {
    // Sábado y Domingo: usar la tasa con fecha valor del lunes publicada por el BCV
    if (bcvData && bcvData.rate > 0) {
      activeRate = bcvData.rate;
      reason = `Tasa fin de semana con valor del lunes (${bcvData.fechaValor || 'BCV'}) = ${bcvData.rate} Bs`;
    } else if (dolarApiData && dolarApiData.rate > 0) {
      activeRate = dolarApiData.rate;
      reason = `Tasa fin de semana con valor del lunes (DolarAPI) = ${dolarApiData.rate} Bs`;
    } else if (scheduledNextDayBcvRate && scheduledNextDayBcvRate.rate > 0) {
      activeRate = scheduledNextDayBcvRate.rate;
      reason = `Tasa fin de semana programada para el lunes = ${scheduledNextDayBcvRate.rate} Bs`;
    }
  } else {
    // Lunes a Viernes:
    // Prioridad 1: Si el sitio web del BCV tiene la tasa del día
    if (bcvData && bcvData.fechaValor === todayStr && bcvData.rate > 0) {
      activeRate = bcvData.rate;
      reason = `Tasa BCV del día (${todayStr}) = ${bcvData.rate} Bs`;
    }
    // Prioridad 2: Si DolarAPI tiene la tasa para hoy
    else if (dolarApiData && dolarApiData.fechaValor === todayStr && dolarApiData.rate > 0) {
      activeRate = dolarApiData.rate;
      reason = `Tasa oficial del día (${todayStr}) = ${dolarApiData.rate} Bs`;
    }
    // Prioridad 3: Tasa programada activa desde hoy
    else if (scheduledNextDayBcvRate && scheduledNextDayBcvRate.fechaValor === todayStr) {
      activeRate = scheduledNextDayBcvRate.rate;
      reason = `Tasa oficial programada activa desde hoy (${todayStr}) = ${scheduledNextDayBcvRate.rate} Bs`;
    }
    // Prioridad 4: Tasa oficial general más reciente
    else if (bcvData && bcvData.rate > 0) {
      activeRate = bcvData.rate;
      reason = `Tasa BCV = ${bcvData.rate} Bs`;
    }
    else if (dolarApiData && dolarApiData.rate > 0) {
      activeRate = dolarApiData.rate;
      reason = `Tasa oficial = ${dolarApiData.rate} Bs`;
    }
  }

  // Fallback: Mantener la tasa guardada en base de datos
  if (!activeRate) {
    const currentSettings = await getLightAppSettings();
    if (currentSettings && currentSettings.exchange_rate_ves && currentSettings.exchange_rate_ves > 0) {
      activeRate = currentSettings.exchange_rate_ves;
      reason = `Tasa vigente en base de datos (${todayStr}) = ${activeRate} Bs`;
    } else if (bcvData && bcvData.rate > 0) {
      activeRate = bcvData.rate;
      reason = `Tasa BCV = ${activeRate} Bs`;
    } else if (dolarApiData && dolarApiData.rate > 0) {
      activeRate = dolarApiData.rate;
      reason = `Tasa DolarAPI = ${activeRate} Bs`;
    }
  }

  if (activeRate && activeRate > 0) {
    return {
      activeRate,
      tomorrowRate: scheduledNextDayBcvRate,
      reason: `${reason}${scheduledNextDayBcvRate ? ` (Próxima tasa: ${scheduledNextDayBcvRate.rate} Bs para ${scheduledNextDayBcvRate.fechaValor})` : ''}`
    };
  }

  return null;
}

export async function fetchLiveBcvRate(): Promise<number | null> {
  const res = await resolveCurrentBcvRate();
  return res ? res.activeRate : null;
}

let lastBcvScheduledDate = '';

export async function runBcvUpdateScheduler(force: boolean = false) {
  try {
    const veTime = getVeDateTimeParts();
    const caracasDayStr = veTime.dateStr;
    const hour = veTime.hour;

    // Solo se actualiza de forma automática a las 6:00 AM (hora de Caracas), exactamente una vez por día
    const isTargetHour = hour === 6;

    if (force || (isTargetHour && lastBcvScheduledDate !== caracasDayStr)) {
      console.log(`[BCV SCHEDULER] Actualización diaria de las 6:00 AM (${caracasDayStr}, hora Caracas)...`);
      const result = await resolveCurrentBcvRate();
      if (result && result.activeRate > 0) {
        const liveRate = result.activeRate;
        const currentSettings = await getLightAppSettings();
        
        if (!currentSettings || Math.abs((currentSettings.exchange_rate_ves || 0) - liveRate) > 0.0001) {
          await prisma.appSettings.upsert({
            where: { key: 'app_settings' },
            update: { exchange_rate_ves: liveRate },
            create: { key: 'app_settings', exchange_rate_ves: liveRate, delivery_driver_pct: 85.0 }
          });
          console.log(`[BCV SCHEDULER SUCCESS] Tasa BCV actualizada a ${liveRate} Bs (${result.reason})`);
          broadcastEvent('settings_changed');
        } else {
          console.log(`[BCV SCHEDULER] Tasa ya sincronizada en ${liveRate} Bs.`);
        }
        
        lastBcvScheduledDate = caracasDayStr;
      }
    }
  } catch (err: any) {
    console.error('[BCV SCHEDULER ERROR] Falló en scheduler de las 6 AM:', err);
  }
}

// Calcula los milisegundos exactos hasta una hora:minuto específica en Caracas (cero polling cada 60s)
function msUntilNextCaracasTime(targetHour: number, targetMinute: number = 0): number {
  const ve = getVeDateTimeParts();
  const currentSeconds = ve.hour * 3600 + ve.minute * 60 + ve.second;
  const targetSeconds = targetHour * 3600 + targetMinute * 60;
  let diffSeconds = targetSeconds - currentSeconds;
  if (diffSeconds <= 0) {
    diffSeconds += 24 * 3600;
  }
  return diffSeconds * 1000 + 1500;
}

function scheduleNextBcvUpdate() {
  const delayMs = msUntilNextCaracasTime(6, 0);
  const timer = setTimeout(async () => {
    await runWithDbPriority('low', () => runBcvUpdateScheduler(false));
    scheduleNextBcvUpdate();
  }, delayMs);
  if (typeof timer.unref === 'function') timer.unref();
}
scheduleNextBcvUpdate();

const app = express();
const PORT = 3000;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(express.text({ type: 'text/plain' }));

function resolveRequestDbPriority(req: Request): DbPriority {
  const method = (req.method || 'GET').toUpperCase();
  const pathStr = req.path || '';

  // 1. GPS / trackeo y polling secundario -> prioridad baja (nunca saturan operaciones de gestión)
  if (
    pathStr.startsWith('/api/traccar') ||
    pathStr.startsWith('/traccar') ||
    pathStr === '/api/gps' ||
    pathStr === '/gps' ||
    pathStr === '/api/location/ping' ||
    pathStr.startsWith('/api/delivery/location') ||
    pathStr === '/api/delivery-room/data' ||
    pathStr === '/api/public/web-event'
  ) {
    return 'low';
  }

  // 2. Operaciones críticas de gestión (stock, pedidos, pagos, inventario, finanzas, clientes) -> prioridad alta
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    if (
      pathStr.startsWith('/api/flavors') ||
      pathStr.startsWith('/api/inventory') ||
      pathStr.startsWith('/api/production') ||
      pathStr.startsWith('/api/orders') ||
      pathStr.startsWith('/api/public/orders') ||
      pathStr.startsWith('/api/quotes') ||
      pathStr.startsWith('/api/pagomovil') ||
      pathStr.startsWith('/api/finance') ||
      pathStr.startsWith('/api/customers') ||
      pathStr.startsWith('/api/auth') ||
      pathStr.startsWith('/api/settings')
    ) {
      return 'high';
    }
  }

  return 'normal';
}

// Request logger, DB priority isolation, and Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (req.path.startsWith('/api')) {
    console.log(`[API] ${req.method} ${req.path}`);
  }

  // Intercept any Traccar or GPS tracking ping that hits the root URL or generic paths
  const q = (req.query || {}) as Record<string, any>;
  const hasGpsCoords = q.lat !== undefined || q.latitude !== undefined || q.location_lat !== undefined;
  const hasGpsId = q.id !== undefined || q.deviceid !== undefined || q.deviceId !== undefined || q.uniqueId !== undefined || q.user !== undefined;
  if ((hasGpsCoords || hasGpsId) && (req.path === '/' || req.path === '' || req.path === '/api' || req.path === '/gps' || req.path === '/traccar')) {
    if (!cachedTrackingEnabled) {
      return res.status(200).send('OK');
    }
    return runWithDbPriority('low', () => handleTraccarPing(req, res));
  }

  return runWithDbPriority(resolveRequestDbPriority(req), () => next());
});

app.get('/api/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// ── REAL-TIME EVENT STREAM (SSE) & IN-MEMORY CACHES ──
const sseClients = new Set<Response>();
let publicStoreInfoCache: { data: any; expiresAt: number } | null = null;
let recordsCache: { data: any; expiresAt: number } | null = null;
let lastKnownRecordsSnapshot: any = null;
let recordsInFlightPromise: Promise<any> | null = null;
let bankLogosMemCache: { logos: Record<string, any>; expiresAt: number } | null = null;
let lightAppSettingsMemCache: { data: any; expiresAt: number } | null = null;
let lightAppSettingsInFlight: Promise<any> | null = null;

const LIGHT_APP_SETTINGS_SELECT = {
  key: true,
  exchange_rate_ves: true,
  delivery_driver_pct: true,
  central_point_url: true,
  central_point_lat: true,
  central_point_lng: true,
  logo_url: true,
  favicon_url: true,
  font_family: true,
  primary_color: true,
  secondary_color: true,
  app_title: true,
  app_subtitle: true,
  tracking_enabled: true,
  tracking_auto_schedule: true,
  tracking_auto_start: true,
  tracking_auto_end: true,
  store_is_open: true,
  store_closed_reason: true,
  updated_at: true,
};

async function getLightAppSettings(): Promise<any> {
  const now = Date.now();
  if (lightAppSettingsMemCache && lightAppSettingsMemCache.expiresAt > now) {
    return lightAppSettingsMemCache.data;
  }
  if (lightAppSettingsInFlight) {
    return lightAppSettingsInFlight;
  }
  lightAppSettingsInFlight = (async () => {
    try {
      const s = await prisma.appSettings.findUnique({
        where: { key: 'app_settings' },
        select: LIGHT_APP_SETTINGS_SELECT,
      });
      if (s) {
        lightAppSettingsMemCache = { data: s, expiresAt: Date.now() + 60000 };
      }
      return s;
    } catch {
      return lightAppSettingsMemCache?.data || null;
    } finally {
      lightAppSettingsInFlight = null;
    }
  })();
  return lightAppSettingsInFlight;
}

async function getBankLogosMap(): Promise<Record<string, any>> {
  const now = Date.now();
  if (bankLogosMemCache && bankLogosMemCache.expiresAt > now) {
    return bankLogosMemCache.logos;
  }
  try {
    const settings = await prisma.appSettings.findUnique({
      where: { key: 'app_settings' },
      select: { bank_logos: true },
    });
    if (settings?.bank_logos && typeof settings.bank_logos === 'object') {
      const logosObj = settings.bank_logos as Record<string, any>;
      bankLogosMemCache = { logos: logosObj, expiresAt: now + 300000 };
      return logosObj;
    }
  } catch {}
  return bankLogosMemCache?.logos || {};
}

export function broadcastEvent(event: string, payload: any = {}) {
  if (
    event === 'flavors_changed' ||
    event === 'orders_changed' ||
    event === 'settings_changed' ||
    event === 'bank_logos_updated'
  ) {
    publicStoreInfoCache = null;
  }
  if (event === 'settings_changed') {
    lightAppSettingsMemCache = null;
  }
  if (event === 'orders_changed') {
    recordsCache = null;
  }
  if (event === 'bank_logos_updated') {
    bankLogosMemCache = null;
  }
  const dataString = `data: ${JSON.stringify({ event, payload, timestamp: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(dataString);
      if (typeof (client as any).flush === 'function') {
        (client as any).flush();
      }
    } catch {
      sseClients.delete(client);
    }
  }
}

app.get('/api/events', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable buffering in Nginx / Cloud Run proxies
  res.setHeader('Transfer-Encoding', 'chunked');
  res.flushHeaders();

  res.write(`data: ${JSON.stringify({ event: 'connected', timestamp: Date.now() })}\n\n`);
  if (typeof (res as any).flush === 'function') {
    (res as any).flush();
  }
  sseClients.add(res);

  req.on('close', () => {
    sseClients.delete(res);
  });
});

// Comentario SSE silencioso a nivel de transporte solo si hay clientes conectados (mantiene vivo el socket TCP sin disparar onmessage en el navegador)
const sseKeepaliveInterval = setInterval(() => {
  if (sseClients.size === 0) return;
  for (const client of sseClients) {
    try {
      client.write(': keepalive\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 45000);
if (typeof sseKeepaliveInterval.unref === 'function') sseKeepaliveInterval.unref();

async function getDeliveryDriverPct(): Promise<number> {
  try {
    const s = await getLightAppSettings();
    if (s && s.delivery_driver_pct != null) {
      return s.delivery_driver_pct;
    }
  } catch (e) {}
  return 85.0;
}

interface AuthRequest extends Request {
  user?: AuthUser;
}

// ── 1. AUTH ROUTES ──

app.get('/api/public/team', async (req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        username: true,
        name: true,
        role: true,
        photo_data_url: true,
      },
    });
    res.json(users);
  } catch (err: any) {
    console.error('Error in public team route:', err);
    res.status(500).json({ detail: 'Error al obtener miembros del equipo' });
  }
});

app.get('/api/public/maps-key', (req: Request, res: Response) => {
  const key = process.env.GOOGLE_MAPS_KEY || process.env.VITE_GOOGLE_MAPS_KEY || process.env.GOOGLE_MAPS_PLATFORM_KEY || '';
  res.json({ key });
});

let whatsappAccessColumnEnsured = false;
let whatsappAccessColumnPromise: Promise<void> | null = null;

async function ensureUserWhatsappAccessColumn(): Promise<void> {
  if (whatsappAccessColumnEnsured) return;
  if (!whatsappAccessColumnPromise) {
    whatsappAccessColumnPromise = (async () => {
      try {
        await prisma.$executeRawUnsafe(
          'ALTER TABLE "User" ADD COLUMN IF NOT EXISTS whatsapp_access BOOLEAN NOT NULL DEFAULT false'
        );
        whatsappAccessColumnEnsured = true;
      } catch {
        // Fallback store active or DB not ready yet
      } finally {
        whatsappAccessColumnPromise = null;
      }
    })();
  }
  await whatsappAccessColumnPromise;
}

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    await ensureUserWhatsappAccessColumn();
    const { username, password } = req.body || {};
    if (!username || !password) {
      res.status(400).json({ detail: 'Username y password requeridos' });
      return;
    }
    const cleanUsername = String(username).trim();
    const lowerUsername = cleanUsername.toLowerCase();
    
    // Find user by exact match, case-insensitive, or common aliases (e.g. victor -> vito)
    let user = await prisma.user.findUnique({ where: { username: cleanUsername } });
    if (!user) {
      user = await prisma.user.findFirst({
        where: {
          OR: [
            { username: { equals: lowerUsername, mode: 'insensitive' } },
            ...(lowerUsername === 'victor' ? [{ username: 'vito' }] : []),
            ...(lowerUsername === 'vito' ? [{ username: 'vito' }] : []),
            ...(lowerUsername === 'jose angel' || lowerUsername === 'jose_angel' || lowerUsername === 'jose' ? [{ username: 'joseangel' }] : []),
            ...(lowerUsername === 'jhonny' ? [{ username: 'jhonnylubo' }] : []),
          ]
        }
      });
    }

    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ detail: 'Credenciales incorrectas' });
      return;
    }
    const formatted = formatUser(user);
    const token = createToken(user.id, user.username, user.role, user.name);
    res.json({
      token,
      user: {
        id: formatted.id,
        username: formatted.username,
        name: formatted.name,
        role: formatted.role,
        allowed_panels: formatted.allowed_panels,
        photo_data_url: formatted.photo_data_url || null,
        whatsapp_access: Boolean(formatted.whatsapp_access),
      },
    });
  } catch (err: any) {
    console.error('Error in login:', err);
    res.status(500).json({ detail: 'Error en el servidor' });
  }
});

app.get('/api/auth/me', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    await ensureUserWhatsappAccessColumn();
    const currentUser = req.user!;
    const user = await prisma.user.findUnique({ where: { id: currentUser.user_id } });
    if (!user) {
      res.status(404).json({ detail: 'Usuario no encontrado' });
      return;
    }
    const formatted = formatUser(user);
    const { password_hash, ...dbUser } = formatted;
    res.json(dbUser);
  } catch (err: any) {
    console.error('Error in auth/me:', err);
    res.status(500).json({ detail: 'Error en el servidor' });
  }
});

// ── 2. USER ROUTES ──

app.get('/api/users', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureUserWhatsappAccessColumn();
    const users = await prisma.user.findMany({ orderBy: { created_at: 'asc' } });
    const result = users.map((u) => {
      const formatted = formatUser(u);
      const { password_hash, ...rest } = formatted;
      return rest;
    });
    res.json(result);
  } catch (err: any) {
    console.error('Error getting users:', err);
    res.status(500).json({ detail: 'Error al obtener usuarios' });
  }
});

app.get('/api/users/deliveries', requireRoles('admin', 'operador', 'vendedor'), async (req: Request, res: Response) => {
  try {
    await ensureUserWhatsappAccessColumn();
    const deliveries = await prisma.user.findMany({ where: { role: 'delivery' } });
    const result = deliveries.map((u) => {
      const formatted = formatUser(u);
      const { password_hash, ...rest } = formatted;
      return rest;
    });
    res.json(result);
  } catch (err: any) {
    console.error('Error getting deliveries:', err);
    res.status(500).json({ detail: 'Error al obtener repartidores' });
  }
});

app.post('/api/users', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureUserWhatsappAccessColumn();
    const { username, password, name, role, color, allowed_panels, phone, rif_ci, bank_info, whatsapp_access, photo_data_url } = req.body || {};
    if (!username || !password || !name) {
      res.status(400).json({ detail: 'Faltan campos requeridos' });
      return;
    }
    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
      res.status(400).json({ detail: 'Usuario ya existe' });
      return;
    }
    const allowedPanelsStr = allowed_panels !== undefined
      ? (typeof allowed_panels === 'string' ? allowed_panels : JSON.stringify(allowed_panels))
      : null;
    const whatsappAccessBool = Boolean(whatsapp_access);
    const newUserId = uuidv4();
    const resolvedPhotoUrl = photo_data_url
      ? await uploadBase64ToSupabaseStorage(photo_data_url, 'users', `user-${newUserId}`)
      : null;
    const newUser = await prisma.user.create({
      data: {
        id: newUserId,
        username,
        password_hash: hashPassword(password),
        name,
        role: role || 'operador',
        allowed_panels: allowedPanelsStr,
        color: color || null,
        phone: phone || null,
        rif_ci: rif_ci || null,
        bank_info: bank_info || null,
        photo_data_url: resolvedPhotoUrl || null,
        whatsapp_access: whatsappAccessBool,
      },
    });
    const formatted = formatUser(newUser);
    const { password_hash, ...rest } = formatted;
    if (whatsappAccessBool) {
      broadcastEvent('team_users_updated', {
        action: 'updated',
        user_id: newUser.id,
        whatsapp_access: true,
      });
    }
    res.json(rest);
  } catch (err: any) {
    console.error('Error creating user:', err);
    res.status(500).json({ detail: 'Error al crear usuario' });
  }
});

async function handleUpdateUser(req: Request, res: Response) {
  try {
    await ensureUserWhatsappAccessColumn();
    const { user_id } = req.params;
    const existing = await prisma.user.findUnique({ where: { id: user_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Usuario no encontrado' });
      return;
    }
    const { name, role, username, password, photo_data_url, color, allowed_panels, phone, rif_ci, bank_info, whatsapp_access } = req.body || {};
    const updateData: any = {};

    if (name !== undefined) updateData.name = name;
    if (role !== undefined) updateData.role = role;
    if (phone !== undefined) updateData.phone = phone || null;
    if (rif_ci !== undefined) updateData.rif_ci = rif_ci || null;
    if (bank_info !== undefined) updateData.bank_info = bank_info || null;
    if (whatsapp_access !== undefined) updateData.whatsapp_access = Boolean(whatsapp_access);
    if (allowed_panels !== undefined) {
      updateData.allowed_panels = allowed_panels !== null
        ? (typeof allowed_panels === 'string' ? allowed_panels : JSON.stringify(allowed_panels))
        : null;
    }
    if (username !== undefined) {
      const checkUsername = await prisma.user.findFirst({
        where: { username, NOT: { id: user_id } },
      });
      if (checkUsername) {
        res.status(400).json({ detail: 'Usuario ya existe' });
        return;
      }
      updateData.username = username;
    }
    if (password) {
      updateData.password_hash = hashPassword(password);
    }
    if (photo_data_url !== undefined) {
      const uploadedPhoto = photo_data_url
        ? await uploadBase64ToSupabaseStorage(photo_data_url, 'users', `user-${user_id}`)
        : null;
      updateData.photo_data_url = uploadedPhoto || null;
    }
    if (color !== undefined) {
      updateData.color = color || null;
    }

    const updated = await prisma.user.update({
      where: { id: user_id },
      data: updateData,
    });

    const formatted = formatUser(updated);
    const { password_hash, ...rest } = formatted;

    const hasRelevantSyncField =
      whatsapp_access !== undefined ||
      name !== undefined ||
      username !== undefined ||
      Boolean(password) ||
      role !== undefined ||
      photo_data_url !== undefined ||
      color !== undefined;

    if (hasRelevantSyncField && (Boolean(existing.whatsapp_access) || Boolean(updated.whatsapp_access) || whatsapp_access !== undefined)) {
      broadcastEvent('team_users_updated', {
        action: 'updated',
        user_id: updated.id,
        whatsapp_access: Boolean(updated.whatsapp_access),
      });
    }

    res.json(rest);
  } catch (err: any) {
    console.error('Error updating user:', err);
    res.status(500).json({ detail: 'Error al actualizar usuario' });
  }
}

app.put('/api/users/:user_id', requireRoles('admin'), handleUpdateUser);
app.patch('/api/users/:user_id', requireRoles('admin'), handleUpdateUser);

app.patch('/api/users/:user_id/whatsapp-access', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureUserWhatsappAccessColumn();
    const { user_id } = req.params;
    const existing = await prisma.user.findUnique({ where: { id: user_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Usuario no encontrado' });
      return;
    }
    const nextWhatsappAccess =
      req.body?.whatsapp_access !== undefined ? Boolean(req.body.whatsapp_access) : !Boolean(existing.whatsapp_access);

    const updated = await prisma.user.update({
      where: { id: user_id },
      data: { whatsapp_access: nextWhatsappAccess },
    });

    const formatted = formatUser(updated);
    const { password_hash, ...rest } = formatted;

    broadcastEvent('team_users_updated', {
      action: 'updated',
      user_id: updated.id,
      whatsapp_access: Boolean(updated.whatsapp_access),
    });

    res.json(rest);
  } catch (err: any) {
    console.error('Error updating whatsapp_access:', err);
    res.status(500).json({ detail: 'Error al actualizar acceso al WhatsApp' });
  }
});

app.delete('/api/users/:user_id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureUserWhatsappAccessColumn();
    const { user_id } = req.params;
    const existing = await prisma.user.findUnique({ where: { id: user_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Usuario no encontrado' });
      return;
    }
    await prisma.user.delete({ where: { id: user_id } });
    broadcastEvent('team_users_updated', {
      action: 'deleted',
      user_id,
      whatsapp_access: false,
    });
    res.json({ message: 'Usuario eliminado' });
  } catch (err: any) {
    console.error('Error deleting user:', err);
    res.status(500).json({ detail: 'Error al eliminar usuario' });
  }
});

// ── 3. CUSTOMER ROUTES ──

function normalizeText(s: string): string {
  return (s || '')
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

async function getNextCustomerNumber(): Promise<number> {
  try {
    const result: any = await prisma.$queryRawUnsafe('SELECT COALESCE(MAX(customer_number), 0) + 1 AS next_num FROM "Customer"');
    if (result && result[0] && result[0].next_num) {
      return Number(result[0].next_num);
    }
  } catch (err) {
    console.warn('[getNextCustomerNumber] raw SQL fallback:', err);
  }
  try {
    const maxCust = await prisma.customer.findFirst({
      where: { customer_number: { not: null } },
      orderBy: { customer_number: 'desc' },
      select: { customer_number: true },
    });
    if (maxCust && maxCust.customer_number != null) {
      return Number(maxCust.customer_number) + 1;
    }
  } catch (err) {
    console.warn('[getNextCustomerNumber] findFirst fallback:', err);
  }
  const count = await prisma.customer.count();
  return count + 1;
}

export async function ensureAllCustomersHaveNumbers() {
  try {
    // Self-heal: if any recurring customer was accidentally deleted while having valid approved orders, restore their Customer record
    const existingCustomers = await prisma.customer.findMany();
    const customerById = new Set(existingCustomers.map((c: any) => c.id));
    const customerByPhone = new Set(
      existingCustomers
        .map((c: any) => (c.phone || '').replace(/[^0-9]/g, '').slice(-10))
        .filter((p: string) => p.length >= 7)
    );

    const validOrders = await prisma.order.findMany({
      where: {
        is_quote: false,
        status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] },
        order_type: { not: 'tienda' },
      },
      orderBy: { created_at: 'desc' },
    });

    const missingCustomersMap = new Map<string, { id: string; name: string; phone: string; gender: string | null; count: number }>();
    for (const ord of validOrders) {
      if (!ord.customer_id || customerById.has(ord.customer_id)) continue;
      const phoneDigits = (ord.customer_phone || '').replace(/[^0-9]/g, '').slice(-10);
      if (phoneDigits.length >= 7 && customerByPhone.has(phoneDigits)) continue;
      if (!ord.customer_name || ord.customer_name === 'Venta en Tienda' || ord.customer_name === '(Sin cliente)') continue;

      const existingEntry = missingCustomersMap.get(ord.customer_id);
      if (existingEntry) {
        existingEntry.count += 1;
        if (!existingEntry.gender && ord.customer_gender) existingEntry.gender = ord.customer_gender;
      } else {
        missingCustomersMap.set(ord.customer_id, {
          id: ord.customer_id,
          name: ord.customer_name,
          phone: ord.customer_phone || '',
          gender: ord.customer_gender || null,
          count: 1,
        });
      }
    }

    for (const [, missing] of missingCustomersMap.entries()) {
      const nextNum = await getNextCustomerNumber();
      await prisma.customer.create({
        data: {
          id: missing.id,
          customer_number: nextNum,
          name: missing.name,
          phone: missing.phone,
          gender: missing.gender,
          order_count: missing.count,
        },
      }).catch(() => {});
      console.log(`[CustomerRecovery] Restored recurring customer "${missing.name}" (${missing.phone}) with ${missing.count} valid orders.`);
    }

    const unnumbered = await prisma.customer.findMany({
      where: { customer_number: null },
      orderBy: { created_at: 'asc' },
    });
    if (unnumbered.length > 0) {
      console.log(`[CustomerNumber] Found ${unnumbered.length} customers without numbers. Assigning numbers...`);
      for (const cust of unnumbered) {
        const nextNum = await getNextCustomerNumber();
        await prisma.customer.update({
          where: { id: cust.id },
          data: { customer_number: nextNum },
        });
        console.log(`[CustomerNumber] Assigned #${nextNum} to customer "${cust.name}" (${cust.phone || 'sin tlf'})`);
      }
      console.log(`[CustomerNumber] Successfully assigned numbers to all ${unnumbered.length} customers.`);
    }
    await ensureKnownCustomersInitialized();
  } catch (err) {
    console.error('[CustomerNumber] Error in ensureAllCustomersHaveNumbers:', err);
  }
}



// ── CUSTOMER SAVED LOCATIONS STORE (PostgreSQL + Local File Backup + In-Memory Cache) ──
export interface SavedCustomerLocation {
  id: string;
  url: string;
  maps_url?: string;
  lat: number;
  lng: number;
  label: string;
  short_address?: string;
  full_address: string;
  formatted_address?: string;
  used_count: number;
  last_used_at: string;
}

const CUSTOMER_LOCATIONS_FILE = path.join(process.cwd(), 'customer_locations.json');
const customerLocationsMap = new Map<string, SavedCustomerLocation[]>();
const backfilledCustomersSet = new Set<string>();
const upgradedLocationCoordKeys = new Set<string>();
let backgroundLocationMigrationStarted = false;

function isCoordOnlyLabel(str?: string | null): boolean {
  if (!str || typeof str !== 'string') return true;
  const trimmed = str.trim();
  if (!trimmed) return true;
  return /^(Pin\s*\(|Ubicaci[oó]n\s*\(?|-?\d{1,2}\.\d{2,}\s*,\s*-?\d{1,3}\.\d{2,})/i.test(trimmed);
}

function hasSavedLocationChanged(rawLoc: any, normalized: SavedCustomerLocation): boolean {
  if (!rawLoc || typeof rawLoc !== 'object') return true;
  return (
    String(rawLoc.label || '') !== String(normalized.label || '') ||
    String(rawLoc.short_address || '') !== String(normalized.short_address || '') ||
    String(rawLoc.full_address || '') !== String(normalized.full_address || '') ||
    String(rawLoc.formatted_address || '') !== String(normalized.formatted_address || '') ||
    String(rawLoc.url || '') !== String(normalized.url || '') ||
    String(rawLoc.maps_url || '') !== String(normalized.maps_url || '')
  );
}

const ADDRESS_SECTORS_FILE = path.join(process.cwd(), 'custom_address_polygons.json');

function sanitizePolygonPoints(raw: any): number[][] {
  if (!Array.isArray(raw)) return [];
  const pts: number[][] = [];
  for (const pt of raw) {
    let lat: number;
    let lng: number;
    if (Array.isArray(pt) && pt.length >= 2) {
      lat = Number(pt[0]);
      lng = Number(pt[1]);
    } else if (pt && typeof pt === 'object' && pt.lat != null && pt.lng != null) {
      lat = Number(pt.lat);
      lng = Number(pt.lng);
    } else {
      continue;
    }
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      pts.push([Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6]);
    }
  }
  return pts;
}

function normalizeAddressSector(raw: any): AddressSector | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim();
  const polygon = sanitizePolygonPoints(raw.polygon);
  if (!name || polygon.length < 3) return null;
  return {
    id: String(raw.id || `sector-${uuidv4().slice(0, 8)}`),
    name,
    color: String(raw.color || '#501122'),
    polygon,
    is_active: raw.is_active !== false,
    priority: Number.isFinite(Number(raw.priority)) ? parseInt(String(raw.priority), 10) : 1,
    description: raw.description ? String(raw.description).trim() : null,
    created_at: raw.created_at || new Date().toISOString(),
  };
}

function persistAddressSectorsToFile(sectors: AddressSector[]) {
  try {
    fs.writeFileSync(ADDRESS_SECTORS_FILE, JSON.stringify(sectors, null, 2), 'utf-8');
  } catch {
    // ignore file write errors
  }
}

let addressSectorsLoadedFromDb = false;
let addressSectorsInitPromise: Promise<void> | null = null;

async function saveAddressSectorsStore(sectors: AddressSector[]): Promise<AddressSector[]> {
  const normalized = sectors
    .map(normalizeAddressSector)
    .filter((s): s is AddressSector => Boolean(s));
  setAddressSectors(normalized);
  persistAddressSectorsToFile(normalized);
  try {
    await prisma.appSettings.upsert({
      where: { key: 'custom_address_polygons' },
      update: { sales_web_config: normalized as any },
      create: { key: 'custom_address_polygons', sales_web_config: normalized as any },
    });
    addressSectorsLoadedFromDb = true;
  } catch (err) {
    console.error('[AddressSectors] Error guardando en PostgreSQL:', err);
    throw err;
  }
  return normalized;
}

export async function initAddressSectorsStore() {
  let fileList: AddressSector[] = [];
  if (fs.existsSync(ADDRESS_SECTORS_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(ADDRESS_SECTORS_FILE, 'utf-8'));
      if (Array.isArray(raw)) {
        fileList = raw.map(normalizeAddressSector).filter((s): s is AddressSector => Boolean(s));
      }
    } catch {
      // ignore corrupted file
    }
  }

  let dbList: AddressSector[] | null = null;
  let dbReached = false;
  try {
    const row = await prisma.appSettings.findUnique({
      where: { key: 'custom_address_polygons' },
      select: { sales_web_config: true },
    });
    dbReached = true;
    if (Array.isArray(row?.sales_web_config)) {
      dbList = (row.sales_web_config as any[])
        .map(normalizeAddressSector)
        .filter((s): s is AddressSector => Boolean(s));
    }
  } catch {
    // DB unavailable fallback
  }

  if (dbList !== null) {
    setAddressSectors(dbList);
    persistAddressSectorsToFile(dbList);
    addressSectorsLoadedFromDb = true;
  } else if (fileList.length > 0) {
    setAddressSectors(fileList);
    try {
      await saveAddressSectorsStore(fileList);
    } catch {
      // keep local list in memory until DB is reachable
    }
  } else {
    setAddressSectors([]);
    if (dbReached) {
      addressSectorsLoadedFromDb = true;
    }
  }
}

export async function ensureAddressSectorsLoaded(): Promise<void> {
  if (addressSectorsLoadedFromDb) return;
  if (!addressSectorsInitPromise) {
    addressSectorsInitPromise = initAddressSectorsStore().finally(() => {
      addressSectorsInitPromise = null;
    });
  }
  await addressSectorsInitPromise;
}

function normalizeSavedLocationItem(loc: any): SavedCustomerLocation {
  const cleanLat = Math.round(Number(loc.lat) * 1e6) / 1e6;
  const cleanLng = Math.round(Number(loc.lng) * 1e6) / 1e6;
  const canonicalUrl = loc.url || loc.maps_url || buildCanonicalMapsUrl(cleanLat, cleanLng);

  const rawFullCandidate = String(loc.full_address || loc.formatted_address || loc.label || loc.short_address || '').trim();
  const matchedPublicOrg = resolvePublicInstitutionForCoords(cleanLat, cleanLng);
  if (matchedPublicOrg?.name || isPublicInstitutionName(rawFullCandidate)) {
    const orgName = isPublicInstitutionName(rawFullCandidate)
      ? cleanFormattedAddress(rawFullCandidate) || rawFullCandidate
      : matchedPublicOrg!.name.trim();
    const shortOrg = orgName.length > 48 ? `${orgName.slice(0, 45).trim()}...` : orgName;
    return {
      id: loc.id || `loc-${cleanLat}-${cleanLng}`,
      url: canonicalUrl,
      maps_url: canonicalUrl,
      lat: cleanLat,
      lng: cleanLng,
      label: orgName,
      short_address: shortOrg,
      full_address: orgName,
      formatted_address: orgName,
      used_count: loc.used_count || 1,
      last_used_at: loc.last_used_at || new Date().toISOString(),
    };
  }

  const matchedSector = resolveAddressSectorForCoords(cleanLat, cleanLng);
  if (matchedSector?.name) {
    const sectorName = matchedSector.name.trim();
    const shortSector = sectorName.length > 48 ? `${sectorName.slice(0, 45).trim()}...` : sectorName;
    return {
      id: loc.id || `loc-${cleanLat}-${cleanLng}`,
      url: canonicalUrl,
      maps_url: canonicalUrl,
      lat: cleanLat,
      lng: cleanLng,
      label: sectorName,
      short_address: shortSector,
      full_address: sectorName,
      formatted_address: sectorName,
      used_count: loc.used_count || 1,
      last_used_at: loc.last_used_at || new Date().toISOString(),
    };
  }

  const rawFull = loc.full_address || loc.formatted_address || loc.label || loc.short_address || '';
  let cleanedFull = !isCoordOnlyLabel(rawFull)
    ? cleanFormattedAddress(rawFull) || abbreviateAddressTerms(rawFull)
    : '';
  const rawShort = loc.label || loc.short_address || '';
  let cleanedShort = !isCoordOnlyLabel(rawShort)
    ? buildShortAddressFromText(rawShort) || abbreviateAddressTerms(rawShort)
    : cleanedFull
      ? buildShortAddressFromText(cleanedFull)
      : 'Ubicación guardada';

  const finalFull = cleanedFull || cleanedShort;

  return {
    id: loc.id || `loc-${cleanLat}-${cleanLng}`,
    url: canonicalUrl,
    maps_url: canonicalUrl,
    lat: cleanLat,
    lng: cleanLng,
    label: finalFull,
    short_address: cleanedShort,
    full_address: finalFull,
    formatted_address: finalFull,
    used_count: loc.used_count || 1,
    last_used_at: loc.last_used_at || new Date().toISOString(),
  };
}

function persistCustomerLocationsToFile() {
  try {
    const obj: Record<string, SavedCustomerLocation[]> = {};
    for (const [cid, locs] of customerLocationsMap.entries()) {
      if (Array.isArray(locs) && locs.length > 0) {
        obj[cid] = locs;
      }
    }
    fs.writeFileSync(CUSTOMER_LOCATIONS_FILE, JSON.stringify(obj, null, 2), 'utf-8');
  } catch {
    // ignore file write errors
  }
}

async function migrateExistingCustomerLocationsInBackground(initiallyChangedCustomerIds: string[]) {
  if (backgroundLocationMigrationStarted) return;
  backgroundLocationMigrationStarted = true;

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  await sleep(1500);

  let updatedCustomerCount = 0;

  // Phase 1: Persist synchronous zone/format upgrades to PostgreSQL gently
  for (const cid of initiallyChangedCustomerIds) {
    const locs = customerLocationsMap.get(cid);
    if (!locs || locs.length === 0) continue;
    try {
      await runWithDbPriority('low', () =>
        prisma.$executeRawUnsafe(
          'UPDATE "Customer" SET "saved_locations" = $1::jsonb WHERE id = $2',
          JSON.stringify(locs),
          cid
        )
      );
      updatedCustomerCount++;
    } catch {
      // ignore non-critical background write errors
    }
    await sleep(55);
  }

  // Phase 2: Re-geocode any remaining saved locations that still show a street or obscure micro-barrio
  let geocodedLookups = 0;
  let fileNeedsSave = false;
  const maxGeocodeLookupsPerBoot = 80;

  for (const [cid, locs] of [...customerLocationsMap.entries()]) {
    if (!Array.isArray(locs) || locs.length === 0) continue;
    let customerChanged = false;
    const nextLocs = [...locs];

    for (let i = 0; i < nextLocs.length; i++) {
      const loc = nextLocs[i];
      if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number' || isNaN(loc.lat) || isNaN(loc.lng)) {
        continue;
      }
      const currentText = loc.full_address || loc.label || loc.short_address || '';
      const needsUpgrade =
        isCoordOnlyLabel(currentText) ||
        currentText === 'Ubicación guardada' ||
        isStreetOrMicroZoneLabel(currentText);
      if (!needsUpgrade) continue;

      const coordKey = `${Number(loc.lat).toFixed(4)},${Number(loc.lng).toFixed(4)}`;
      if (upgradedLocationCoordKeys.has(coordKey) && geocodedLookups >= maxGeocodeLookupsPerBoot) {
        continue;
      }
      if (!upgradedLocationCoordKeys.has(coordKey)) {
        if (geocodedLookups >= maxGeocodeLookupsPerBoot) continue;
        upgradedLocationCoordKeys.add(coordKey);
        geocodedLookups++;
      }

      try {
        const geocoded = await reverseGeocodeCoords(loc.lat, loc.lng);
        if (geocoded?.formatted_address) {
          const upgraded = normalizeSavedLocationItem({
            ...loc,
            label: geocoded.formatted_address,
            short_address: geocoded.short_address || geocoded.formatted_address,
            full_address: geocoded.formatted_address,
            formatted_address: geocoded.formatted_address,
          });
          if (
            hasSavedLocationChanged(loc, upgraded) &&
            (!isStreetOrMicroZoneLabel(upgraded.full_address) || isCoordOnlyLabel(currentText) || currentText === 'Ubicación guardada')
          ) {
            nextLocs[i] = upgraded;
            customerChanged = true;
          }
        }
      } catch {
        // ignore geocode failures
      }
      await sleep(1100);
    }

    if (customerChanged) {
      customerLocationsMap.set(cid, nextLocs);
      fileNeedsSave = true;
      try {
        await runWithDbPriority('low', () =>
          prisma.$executeRawUnsafe(
            'UPDATE "Customer" SET "saved_locations" = $1::jsonb WHERE id = $2',
            JSON.stringify(nextLocs),
            cid
          )
        );
        updatedCustomerCount++;
      } catch {
        // ignore non-critical background write errors
      }
      await sleep(120);
    }
  }

  // Phase 3: Backfill customers who have past delivery orders with coordinates but empty saved_locations
  try {
    const missingCustomerRows: Array<{ customer_id: string }> = await runWithDbPriority('low', () =>
      prisma.$queryRawUnsafe(`
        SELECT DISTINCT o.customer_id
        FROM "Order" o
        INNER JOIN "Customer" c ON c.id = o.customer_id
        WHERE o.customer_id IS NOT NULL
          AND o.order_type = 'delivery'
          AND o.is_quote = false
          AND o.status NOT IN ('cancelado', 'sin_pagar')
          AND (o.lat IS NOT NULL AND o.lng IS NOT NULL)
          AND (c.saved_locations IS NULL OR jsonb_typeof(c.saved_locations) != 'array' OR jsonb_array_length(c.saved_locations) = 0)
        LIMIT 80
      `)
    );
    if (Array.isArray(missingCustomerRows) && missingCustomerRows.length > 0) {
      for (const row of missingCustomerRows) {
        if (!row?.customer_id) continue;
        if (getCustomerSavedLocations(row.customer_id).length > 0) continue;
        try {
          const locs = await runWithDbPriority('low', () => backfillCustomerLocationsFromOrders(row.customer_id));
          if (locs.length > 0) {
            updatedCustomerCount++;
            fileNeedsSave = true;
          }
        } catch {
          // ignore non-critical backfill errors
        }
        await sleep(250);
      }
    }
  } catch {
    // ignore if raw SQL not supported
  }

  if (fileNeedsSave || initiallyChangedCustomerIds.length > 0) {
    persistCustomerLocationsToFile();
  }
  if (updatedCustomerCount > 0) {
    console.log(`[CustomerLocations] Migración automática completada: ${updatedCustomerCount} clientes actualizados con nombres por zona.`);
  }
}

export async function initCustomerLocationsStore() {
  let fileChanged = false;

  // 1. Load from local file backup first (0ms synchronous)
  if (fs.existsSync(CUSTOMER_LOCATIONS_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(CUSTOMER_LOCATIONS_FILE, 'utf-8'));
      if (raw && typeof raw === 'object') {
        for (const [cid, list] of Object.entries(raw)) {
          if (Array.isArray(list) && list.length > 0) {
            const normalizedList = list
              .filter((l) => l && typeof l === 'object' && l.lat != null && l.lng != null)
              .map(normalizeSavedLocationItem);
            if (normalizedList.length > 0) {
              if (normalizedList.some((n, idx) => hasSavedLocationChanged(list[idx], n))) {
                fileChanged = true;
              }
              customerLocationsMap.set(cid, normalizedList);
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. Ensure column exists in PostgreSQL, hydrate & normalize any DB-saved locations
  const dbChangedCustomerIds: string[] = [];
  try {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "saved_locations" JSONB DEFAULT \'[]\'::jsonb'
    );
    const rows: any[] = await prisma.$queryRawUnsafe(
      'SELECT id, saved_locations FROM "Customer" WHERE saved_locations IS NOT NULL'
    );
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row?.id) continue;
        let parsed: any[] = [];
        if (Array.isArray(row.saved_locations)) {
          parsed = row.saved_locations;
        } else if (typeof row.saved_locations === 'string') {
          try {
            parsed = JSON.parse(row.saved_locations);
          } catch {}
        }
        if (Array.isArray(parsed) && parsed.length > 0) {
          const validParsed = parsed.filter((l) => l && typeof l === 'object' && l.lat != null && l.lng != null);
          if (validParsed.length > 0) {
            const normalizedList = validParsed.map(normalizeSavedLocationItem);
            const changed =
              normalizedList.length !== parsed.length ||
              normalizedList.some((n, idx) => hasSavedLocationChanged(validParsed[idx], n));
            if (changed) {
              dbChangedCustomerIds.push(String(row.id));
              fileChanged = true;
            }
            customerLocationsMap.set(String(row.id), normalizedList);
          }
        }
      }
    }
  } catch {
    // Fallback active if raw SQL not supported
  }

  if (fileChanged) {
    persistCustomerLocationsToFile();
  }

  if (customerLocationsMap.size > 0) {
    void (async () => {
      await migrateExistingOrderLocationsInBackground();
      await migrateExistingCustomerLocationsInBackground(dbChangedCustomerIds);
    })();
  } else {
    void migrateExistingOrderLocationsInBackground();
  }
}

let orderLocationsMigrationStarted = false;

async function migrateExistingOrderLocationsInBackground() {
  if (orderLocationsMigrationStarted) return;
  orderLocationsMigrationStarted = true;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let updatedOrderCount = 0;

  try {
    const rows: Array<{
      id: string;
      delivery_address: string | null;
      quote_description: string | null;
      lat: number | null;
      lng: number | null;
    }> = await runWithDbPriority('low', () =>
      prisma.$queryRawUnsafe(`
        SELECT id, delivery_address, quote_description, lat, lng
        FROM "Order"
        WHERE order_type = 'delivery'
        ORDER BY created_at DESC
        LIMIT 1200
      `)
    );

    if (!Array.isArray(rows) || rows.length === 0) return;

    for (const row of rows) {
      if (!row?.id) continue;
      const currentAddr = String(row.delivery_address || '').trim();
      const qd = String(row.quote_description || '');

      const cleaned = resolveCleanOrderLocation(
        currentAddr,
        qd,
        typeof row.lat === 'number' ? row.lat : row.lat != null ? Number(row.lat) : null,
        typeof row.lng === 'number' ? row.lng : row.lng != null ? Number(row.lng) : null
      );

      if (cleaned.isManualRef) {
        continue;
      }

      let nextAddr = cleaned.normalizedDeliveryAddress;

      // Fallback reverse geocode only if coordinates exist outside known Aragua zones and no label resolved yet
      if (!cleaned.displayRef && row.lat != null && row.lng != null) {
        const nLat = Number(row.lat);
        const nLng = Number(row.lng);
        if (!isNaN(nLat) && !isNaN(nLng)) {
          await sleep(320);
          try {
            const geocoded = await reverseGeocodeCoords(nLat, nLng);
            if (geocoded?.formatted_address) {
              nextAddr = `${geocoded.formatted_address} (${buildCanonicalMapsUrl(nLat, nLng)})`;
            }
          } catch {
            // ignore transient geocoding failure
          }
        }
      }

      if (nextAddr && nextAddr !== currentAddr) {
        try {
          await runWithDbPriority('low', () =>
            prisma.$executeRawUnsafe(
              'UPDATE "Order" SET "delivery_address" = $1 WHERE id = $2',
              nextAddr,
              row.id
            )
          );
          updatedOrderCount++;
        } catch {
          // ignore non-critical background write error
        }
        await sleep(55);
      }
    }

    if (updatedOrderCount > 0) {
      console.log(`[OrderLocations] Migración automática completada: ${updatedOrderCount} pedidos actualizados con nombres limpios por zona.`);
      broadcastEvent('orders_changed', { action: 'locations_normalized' });
    }
  } catch {
    // ignore if raw SQL unavailable in memory fallback mode
  }
}

async function buildCleanDeliveryAddressForStorage(
  rawAddress: string,
  quoteDesc: string | null | undefined,
  coords: [number, number] | null,
  clientFormattedAddress?: string | null,
  clientShortAddress?: string | null
): Promise<string> {
  const trimmed = (rawAddress || '').trim();
  if (!coords) {
    if (!trimmed) return '';
    const cleanedNoCoords = resolveCleanOrderLocation(trimmed, quoteDesc, null, null);
    return cleanedNoCoords.isManualRef ? trimmed : (cleanedNoCoords.displayRef || trimmed);
  }

  const resolved = resolveCleanOrderLocation(trimmed, quoteDesc, coords[0], coords[1]);
  if (resolved.isManualRef) {
    return resolved.normalizedDeliveryAddress;
  }

  await ensureAddressSectorsLoaded();

  const urlPlaceName = extractPlaceNameFromGoogleUrl(trimmed);
  const clientPublicName =
    [clientFormattedAddress, clientShortAddress, urlPlaceName].find((candidate) => isPublicInstitutionName(candidate)) || '';
  const matchedPublicOrg = resolvePublicInstitutionForCoords(coords[0], coords[1]);
  if (clientPublicName || matchedPublicOrg?.name) {
    const orgName = clientPublicName
      ? cleanFormattedAddress(clientPublicName) || clientPublicName.trim()
      : matchedPublicOrg!.name.trim();
    return `${orgName} (${buildCanonicalMapsUrl(coords[0], coords[1])})`;
  }

  const matchedSector = resolveAddressSectorForCoords(coords[0], coords[1]);
  if (matchedSector?.name) {
    return `${matchedSector.name.trim()} (${buildCanonicalMapsUrl(coords[0], coords[1])})`;
  }

  const rawWithoutUrl = trimmed.replace(/https?:\/\/[^\s)"'<>]+/gi, '').replace(/[()]/g, '').trim();
  let label = resolved.displayRef;
  if ((!label || (clientFormattedAddress && isLandmarkName(clientFormattedAddress)) || (clientFormattedAddress && hasGoogleMapsServerKey())) && (clientFormattedAddress || clientShortAddress)) {
    const cleanedClient = resolveCleanOrderLocation(
      clientFormattedAddress || clientShortAddress || '',
      null,
      coords[0],
      coords[1]
    );
    if (cleanedClient.displayRef) {
      label = cleanedClient.displayRef;
    }
  }
  const hasExplicitCleanClientLabel = Boolean(
    clientFormattedAddress &&
    !isStreetOrMicroZoneLabel(clientFormattedAddress) &&
    !/^Sin direcci[oó]n detectada$/i.test(clientFormattedAddress.trim())
  );
  if (
    !label ||
    isStreetOrMicroZoneLabel(label) ||
    /^Sin direcci[oó]n detectada$/i.test(label) ||
    (hasGoogleMapsServerKey() && !hasExplicitCleanClientLabel && !isLandmarkName(label)) ||
    (hasGoogleMapsServerKey() && !rawWithoutUrl && !clientFormattedAddress)
  ) {
    try {
      const geocoded = await reverseGeocodeCoords(coords[0], coords[1]);
      if (geocoded?.formatted_address) {
        label = geocoded.formatted_address;
      }
    } catch {
      // ignore non-fatal reverse geocode failure
    }
  }

  const canonicalUrl = buildCanonicalMapsUrl(coords[0], coords[1]);
  return label ? `${label} (${canonicalUrl})` : canonicalUrl;
}

export function getCustomerSavedLocations(customerId?: string | null): SavedCustomerLocation[] {
  if (!customerId) return [];
  const list = customerLocationsMap.get(String(customerId)) || [];
  return list.map(normalizeSavedLocationItem);
}

export async function saveCustomerDeliveryLocation(
  customerId?: string | null,
  lat?: number | null,
  lng?: number | null,
  rawAddress?: string | null,
  preResolvedFullAddress?: string | null,
  preResolvedShortAddress?: string | null
): Promise<SavedCustomerLocation[]> {
  if (!customerId || lat == null || lng == null || isNaN(Number(lat)) || isNaN(Number(lng))) {
    return getCustomerSavedLocations(customerId);
  }
  const cid = String(customerId);
  const cleanLat = Math.round(Number(lat) * 1e6) / 1e6;
  const cleanLng = Math.round(Number(lng) * 1e6) / 1e6;
  const canonicalUrl = buildCanonicalMapsUrl(cleanLat, cleanLng);

  await ensureAddressSectorsLoaded();

  const matchedPublicOrg = resolvePublicInstitutionForCoords(cleanLat, cleanLng);
  if (isPublicInstitutionName(preResolvedFullAddress) || matchedPublicOrg?.name) {
    const orgName = isPublicInstitutionName(preResolvedFullAddress)
      ? cleanFormattedAddress(preResolvedFullAddress) || String(preResolvedFullAddress).trim()
      : matchedPublicOrg!.name.trim();
    preResolvedFullAddress = orgName;
    preResolvedShortAddress = orgName.length > 48 ? `${orgName.slice(0, 45).trim()}...` : orgName;
  } else {
    const matchedSector = resolveAddressSectorForCoords(cleanLat, cleanLng);
    if (matchedSector?.name) {
      const sectorName = matchedSector.name.trim();
      preResolvedFullAddress = sectorName;
      preResolvedShortAddress = sectorName.length > 48 ? `${sectorName.slice(0, 45).trim()}...` : sectorName;
    }
  }

  let fullAddr = cleanFormattedAddress(preResolvedFullAddress);
  let shortAddr = abbreviateAddressTerms((preResolvedShortAddress || '').trim());

  const needsGoogleUpgrade =
    !fullAddr ||
    !shortAddr ||
    isCoordOnlyLabel(fullAddr) ||
    isStreetOrMicroZoneLabel(fullAddr) ||
    /^Sin direcci[oó]n detectada$/i.test(fullAddr);
  if (needsGoogleUpgrade) {
    const geocoded = await reverseGeocodeCoords(cleanLat, cleanLng);
    if (geocoded?.formatted_address) {
      if (!fullAddr || isCoordOnlyLabel(fullAddr) || isStreetOrMicroZoneLabel(fullAddr) || /^Sin direcci[oó]n detectada$/i.test(fullAddr)) {
        fullAddr = geocoded.formatted_address;
      }
      if (!shortAddr || isCoordOnlyLabel(shortAddr) || isStreetOrMicroZoneLabel(shortAddr)) {
        shortAddr = geocoded.short_address;
      }
    }
  }

  // Extract any written reference note from rawAddress if Geocoding wasn't available
  if (!shortAddr && rawAddress) {
    const withoutUrls = abbreviateAddressTerms(
      String(rawAddress)
        .replace(/https?:\/\/[^\s)"'<>]+/gi, '')
        .replace(/\(\s*\)/g, '')
        .replace(/Ubicación GPS fijada en mapa/gi, '')
        .trim()
    );
    if (withoutUrls.length >= 3 && !isCoordOnlyLabel(withoutUrls)) {
      shortAddr = withoutUrls.slice(0, 48);
      if (!fullAddr) fullAddr = withoutUrls;
    }
  }

  if (!shortAddr) {
    shortAddr = fullAddr ? buildShortAddressFromText(fullAddr) : 'Ubicación guardada';
  }
  if (!fullAddr) {
    fullAddr = shortAddr;
  }

  const existing = [...getCustomerSavedLocations(cid)];
  const nowIso = new Date().toISOString();

  // Check if customer already has a location within ~35m (0.00035 deg)
  const matchIdx = existing.findIndex(
    (loc) =>
      loc &&
      typeof loc.lat === 'number' &&
      typeof loc.lng === 'number' &&
      Math.abs(loc.lat - cleanLat) < 0.00035 &&
      Math.abs(loc.lng - cleanLng) < 0.00035
  );

  let updatedEntry: SavedCustomerLocation;
  if (matchIdx !== -1) {
    const prev = existing[matchIdx];
    existing.splice(matchIdx, 1);
    const resolvedFull = fullAddr && fullAddr !== 'Ubicación guardada' ? fullAddr : (prev.full_address || fullAddr);
    updatedEntry = normalizeSavedLocationItem({
      ...prev,
      url: canonicalUrl,
      maps_url: canonicalUrl,
      lat: cleanLat,
      lng: cleanLng,
      label: resolvedFull,
      short_address: shortAddr,
      full_address: resolvedFull,
      formatted_address: resolvedFull,
      used_count: (prev.used_count || 1) + 1,
      last_used_at: nowIso,
    });
  } else {
    updatedEntry = normalizeSavedLocationItem({
      id: `loc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: canonicalUrl,
      maps_url: canonicalUrl,
      lat: cleanLat,
      lng: cleanLng,
      label: fullAddr,
      short_address: shortAddr,
      full_address: fullAddr,
      formatted_address: fullAddr,
      used_count: 1,
      last_used_at: nowIso,
    });
  }

  const nextList = [updatedEntry, ...existing].slice(0, 8);
  customerLocationsMap.set(cid, nextList);
  persistCustomerLocationsToFile();

  try {
    await prisma.$executeRawUnsafe(
      'UPDATE "Customer" SET "saved_locations" = $1::jsonb WHERE id = $2',
      JSON.stringify(nextList),
      cid
    );
  } catch {
    // ignore if raw SQL fails
  }

  return nextList;
}

async function backfillCustomerLocationsFromOrders(customerId: string): Promise<SavedCustomerLocation[]> {
  const existing = getCustomerSavedLocations(customerId);
  if (existing.length > 0) {
    // Check if any existing saved location is missing a human-readable zone name or still shows a street/micro-barrio and upgrade it
    let upgraded = false;
    for (let i = 0; i < existing.length; i++) {
      const loc = existing[i];
      const currentText = loc.full_address || loc.label || loc.short_address || '';
      const coordKey =
        typeof loc.lat === 'number' && typeof loc.lng === 'number'
          ? `${Number(loc.lat).toFixed(4)},${Number(loc.lng).toFixed(4)}`
          : '';
      const needsLookup =
        isCoordOnlyLabel(currentText) ||
        currentText === 'Ubicación guardada' ||
        (isStreetOrMicroZoneLabel(currentText) && coordKey && !upgradedLocationCoordKeys.has(coordKey));
      if (needsLookup && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
        if (coordKey) upgradedLocationCoordKeys.add(coordKey);
        const geocoded = await reverseGeocodeCoords(loc.lat, loc.lng);
        if (geocoded?.formatted_address) {
          const nextItem = normalizeSavedLocationItem({
            ...loc,
            full_address: geocoded.formatted_address,
            formatted_address: geocoded.formatted_address,
            label: geocoded.formatted_address,
            short_address: geocoded.short_address || geocoded.formatted_address,
          });
          if (hasSavedLocationChanged(loc, nextItem)) {
            existing[i] = nextItem;
            upgraded = true;
          }
        }
      }
    }
    if (upgraded) {
      customerLocationsMap.set(String(customerId), existing);
      persistCustomerLocationsToFile();
      try {
        await prisma.$executeRawUnsafe(
          'UPDATE "Customer" SET "saved_locations" = $1::jsonb WHERE id = $2',
          JSON.stringify(existing),
          String(customerId)
        );
      } catch {}
    }
    return existing;
  }
  if (backfilledCustomersSet.has(customerId)) {
    return existing;
  }
  backfilledCustomersSet.add(customerId);

  try {
    const pastOrders = await prisma.order.findMany({
      where: {
        customer_id: customerId,
        order_type: 'delivery',
        is_quote: false,
        status: { notIn: ['cancelado', 'sin_pagar'] },
      },
      orderBy: { created_at: 'asc' },
      take: 10,
    });

    for (const ord of pastOrders) {
      let oLat = typeof ord.lat === 'number' ? ord.lat : null;
      let oLng = typeof ord.lng === 'number' ? ord.lng : null;
      if ((oLat == null || oLng == null) && ord.delivery_address) {
        const parsed = parseCoordsFromUrl(ord.delivery_address);
        if (parsed) [oLat, oLng] = parsed;
      }
      if (oLat != null && oLng != null) {
        await saveCustomerDeliveryLocation(customerId, oLat, oLng, ord.delivery_address);
      }
    }
  } catch (err) {
    console.warn('[CustomerLocations] Error backfilling from orders:', err);
  }

  return getCustomerSavedLocations(customerId);
}

app.get('/api/customers', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const q = req.query.q as string;
    const missingGender = req.query.missing_gender === 'true';
    let limit = parseInt((req.query.limit as string) || (missingGender ? '500' : '50'), 10);
    limit = Math.max(1, Math.min(limit, 1000));

    const allCustomers = await prisma.customer.findMany();
    void detectAndSyncExternalCustomers(allCustomers);

    const deliveredOrders = await prisma.order.findMany({
      where: { status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] }, is_quote: false },
      select: { customer_id: true, customer_phone: true },
    });

    const phoneMap = new Map<string, string>();
    allCustomers.forEach((c) => {
      const pDigits = (c.phone || '').replace(/[^0-9]/g, '');
      if (pDigits.length >= 7) {
        phoneMap.set(pDigits.slice(-10), c.id);
      }
    });

    const countsMap = new Map<string, number>();
    deliveredOrders.forEach((o) => {
      let cId = o.customer_id;
      if (!cId && o.customer_phone) {
        const oDigits = o.customer_phone.replace(/[^0-9]/g, '');
        if (oDigits.length >= 7) cId = phoneMap.get(oDigits.slice(-10)) || null;
      }
      if (cId) {
        countsMap.set(cId, (countsMap.get(cId) || 0) + 1);
      }
    });

    let list = allCustomers.map((c) => ({
      ...formatCustomer(c),
      order_count: countsMap.get(c.id) || 0,
      saved_locations: getCustomerSavedLocations(c.id),
    }));

    if (missingGender) {
      list = list.filter((c) => !c.gender || (c.gender !== 'M' && c.gender !== 'F'));
    }

    if (q) {
      const qNormalized = normalizeText(q).trim();
      const tokens = qNormalized.split(/\s+/).filter(Boolean);
      const digits = q.replace(/[^0-9]/g, '');

      list = list.filter((c) => {
        const nameNorm = normalizeText(c.name);
        const phoneNorm = normalizeText(c.phone || '');
        const phoneDigits = (c.phone || '').replace(/[^0-9]/g, '');
        const numStr = c.customer_number != null ? String(c.customer_number) : '';

        const matchesTokens = tokens.length > 0 && tokens.every(
          (tok) => {
            const rawTok = tok.replace(/^#/, '');
            return (
              nameNorm.includes(tok) ||
              phoneNorm.includes(tok) ||
              (numStr && (numStr === rawTok || numStr.includes(rawTok)))
            );
          }
        );
        const matchesDigits = !!(digits && (phoneDigits.includes(digits) || (numStr && numStr.includes(digits))));

        return matchesTokens || matchesDigits;
      });
    }

    // Sort by order_count desc (most delivered orders to least), then created_at desc
    list.sort((a, b) => (b.order_count - a.order_count) || (new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()));

    const out = list.slice(0, limit);

    res.json(out);
  } catch (err: any) {
    console.error('Error getting customers:', err);
    res.status(500).json({ detail: 'Error al obtener clientes' });
  }
});

app.post('/api/customers', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { name, phone, gender } = req.body || {};
    if (!name || !phone) {
      res.status(400).json({ detail: 'Nombre y teléfono requeridos' });
      return;
    }
    const norm = phone.replace(/[^0-9]/g, '');
    if (norm) {
      const allCustomers = await prisma.customer.findMany({ select: { id: true, name: true, phone: true } });
      const existing = allCustomers.find((c) => c.phone && c.phone.replace(/[^0-9]/g, '') === norm);
      if (existing) {
        res.status(409).json({ detail: `Ese contacto ya existe como "${existing.name}"` });
        return;
      }
    }
    const nextNumber = await getNextCustomerNumber();
    const newCustomer = await prisma.customer.create({
      data: {
        id: uuidv4(),
        customer_number: nextNumber,
        name: name.trim(),
        phone,
        gender: gender || null,
        order_count: 0,
      },
    });
    broadcastEvent('customers_changed');
    void syncCustomerToGoogleContacts(
      {
        id: newCustomer.id,
        name: newCustomer.name,
        phone: newCustomer.phone,
        customer_number: newCustomer.customer_number,
        gender: newCustomer.gender,
      },
      'manual'
    );
    res.json(formatCustomer(newCustomer));
  } catch (err: any) {
    console.error('Error creating customer:', err);
    res.status(500).json({ detail: 'Error al crear cliente' });
  }
});

app.put('/api/customers/bulk-gender', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const customers = req.body?.customers;
    if (!Array.isArray(customers)) {
      res.status(400).json({ detail: 'Formato de clientes inválido' });
      return;
    }

    for (const c of customers) {
      if (c.id) {
        const genderVal = c.gender === 'M' || c.gender === 'F' ? c.gender : null;
        await prisma.customer.update({
          where: { id: c.id },
          data: { gender: genderVal },
        }).catch(() => {});

        await prisma.order.updateMany({
          where: { customer_id: c.id },
          data: { customer_gender: genderVal },
        }).catch(() => {});
      }
    }

    broadcastEvent('customers_changed');
    broadcastEvent('orders_changed');
    res.json({ ok: true });
  } catch (err: any) {
    console.error('Error in bulk customer gender update:', err);
    res.status(500).json({ detail: 'Error al actualizar géneros de clientes' });
  }
});

app.put('/api/customers/:customer_id', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { customer_id } = req.params;
    const existing = await prisma.customer.findUnique({ where: { id: customer_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Cliente no encontrado' });
      return;
    }
    const { name, phone, gender } = req.body || {};
    const updated = await prisma.customer.update({
      where: { id: customer_id },
      data: {
        ...(name !== undefined && { name }),
        ...(phone !== undefined && { phone }),
        ...(gender !== undefined && { gender }),
      },
    });

    // Propagate to open orders
    const updateOrdersData: any = {};
    if (name !== undefined) updateOrdersData.customer_name = name;
    if (phone !== undefined) updateOrdersData.customer_phone = phone;
    if (gender !== undefined) updateOrdersData.customer_gender = gender;

    if (Object.keys(updateOrdersData).length > 0) {
      await prisma.order.updateMany({
        where: {
          customer_id,
          status: { in: ['sin_pagar', 'pendiente', 'en_camino', 'cotizacion'] },
        },
        data: updateOrdersData,
      });
    }

    broadcastEvent('customers_changed');
    if (name !== undefined || phone !== undefined) {
      void syncCustomerToGoogleContacts(
        {
          id: updated.id,
          name: updated.name,
          phone: updated.phone,
          old_name: existing.name,
          old_phone: existing.phone,
          customer_number: updated.customer_number,
          gender: updated.gender,
        },
        'manual_update'
      );
    }
    res.json(formatCustomer(updated));
  } catch (err: any) {
    console.error('Error updating customer:', err);
    res.status(500).json({ detail: 'Error al actualizar cliente' });
  }
});

app.delete('/api/customers/:customer_id', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { customer_id } = req.params;
    const existing = await prisma.customer.findUnique({ where: { id: customer_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Cliente no encontrado' });
      return;
    }
    await prisma.customer.delete({ where: { id: customer_id } });
    await prisma.order.deleteMany({ where: { customer_id } });
    broadcastEvent('customers_changed');
    broadcastEvent('orders_changed');
    res.json({ message: 'Cliente eliminado' });
  } catch (err: any) {
    console.error('Error deleting customer:', err);
    res.status(500).json({ detail: 'Error al eliminar cliente' });
  }
});

app.get('/api/customers/:customer_id', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { customer_id } = req.params;
    const customer = await prisma.customer.findUnique({ where: { id: customer_id } });
    if (!customer) {
      res.status(404).json({ detail: 'Cliente no encontrado' });
      return;
    }
    const locs = await backfillCustomerLocationsFromOrders(customer_id);
    res.json({
      ...formatCustomer(customer),
      saved_locations: locs,
    });
  } catch (err: any) {
    console.error('Error getting customer detail:', err);
    res.status(500).json({ detail: 'Error al obtener cliente' });
  }
});

app.get('/api/customers/:customer_id/locations', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { customer_id } = req.params;
    const locs = await backfillCustomerLocationsFromOrders(customer_id);
    res.json({ saved_locations: locs });
  } catch (err: any) {
    console.error('Error getting customer locations:', err);
    res.status(500).json({ detail: 'Error al obtener ubicaciones del cliente' });
  }
});

app.get('/api/customers/:customer_id/orders', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { customer_id } = req.params;
    const customer = await prisma.customer.findUnique({ where: { id: customer_id } });
    if (!customer) {
      res.status(404).json({ detail: 'Cliente no encontrado' });
      return;
    }

    const normPhone = (customer.phone || '').replace(/[^0-9]/g, '');
    const phoneDigits = normPhone.length >= 7 ? normPhone.slice(-10) : '';

    // Strictly query by customer_id! Do NOT match by name to prevent mixing customers with the same name.
    const OR_conditions: any[] = [{ customer_id }];
    if (phoneDigits) {
      OR_conditions.push({ customer_id: null, customer_phone: { contains: phoneDigits } });
    }

    const orders = await prisma.order.findMany({
      where: {
        OR: OR_conditions,
      },
      include: { items: true },
      orderBy: { created_at: 'desc' },
    });
    res.json(orders.map(formatOrder));
  } catch (err: any) {
    console.error('Error getting customer orders:', err);
    res.status(500).json({ detail: 'Error al obtener pedidos del cliente' });
  }
});

async function resequenceCustomerNumbersByFirstOrder(): Promise<{
  totalCustomers: number;
  withOrdersCount: number;
  withoutOrdersCount: number;
  updatedCount: number;
  firstTen: Array<{ customer_number: number; name: string; first_order_at: string | null }>;
  lastFive: Array<{ customer_number: number; name: string; first_order_at: string | null }>;
}> {
  const allCustomers = await prisma.customer.findMany({
    select: {
      id: true,
      name: true,
      phone: true,
      customer_number: true,
      created_at: true,
    },
  });

  const phoneMap = new Map<string, string>();
  const validCustomerIds = new Set<string>();
  for (const c of allCustomers) {
    validCustomerIds.add(c.id);
    const digits = String(c.phone || '').replace(/[^0-9]/g, '');
    if (digits.length >= 7) {
      const last10 = digits.slice(-10);
      if (!phoneMap.has(last10)) {
        phoneMap.set(last10, c.id);
      }
    }
  }

  const allOrders = await prisma.order.findMany({
    where: {
      is_quote: false,
      status: { notIn: ['cotizacion'] },
    },
    select: {
      customer_id: true,
      customer_phone: true,
      created_at: true,
    },
  });

  const firstOrderByCustomer = new Map<string, number>();
  for (const ord of allOrders) {
    const ts = ord.created_at ? new Date(ord.created_at).getTime() : NaN;
    if (isNaN(ts)) continue;
    let cId = ord.customer_id && validCustomerIds.has(ord.customer_id) ? ord.customer_id : null;
    if (!cId && ord.customer_phone) {
      const oDigits = String(ord.customer_phone).replace(/[^0-9]/g, '');
      if (oDigits.length >= 7) {
        cId = phoneMap.get(oDigits.slice(-10)) || null;
      }
    }
    if (!cId) continue;
    const prev = firstOrderByCustomer.get(cId);
    if (prev == null || ts < prev) {
      firstOrderByCustomer.set(cId, ts);
    }
  }

  const ranked = allCustomers.map((c: any) => ({
    id: String(c.id),
    name: String(c.name || ''),
    oldNum: c.customer_number != null ? Number(c.customer_number) : null,
    firstOrderTs: firstOrderByCustomer.get(c.id) ?? null,
    createdTs: c.created_at ? new Date(c.created_at).getTime() : 0,
  }));

  ranked.sort((a, b) => {
    const aHas = a.firstOrderTs != null;
    const bHas = b.firstOrderTs != null;
    if (aHas !== bHas) return aHas ? -1 : 1; // Customers with orders first, without orders last
    if (aHas && bHas && a.firstOrderTs !== b.firstOrderTs) {
      return (a.firstOrderTs as number) - (b.firstOrderTs as number);
    }
    if (a.createdTs !== b.createdTs) return a.createdTs - b.createdTs;
    return a.id.localeCompare(b.id);
  });

  const assignments = ranked.map((c, idx) => ({
    id: c.id,
    num: idx + 1,
  }));

  const changedCount = ranked.filter((c, idx) => c.oldNum !== idx + 1).length;

  try {
    await prisma.$transaction(async (tx: any) => {
      await tx.$executeRawUnsafe('UPDATE "Customer" SET "customer_number" = NULL');
      await tx.$executeRawUnsafe(
        `UPDATE "Customer" AS c
         SET "customer_number" = x.num
         FROM jsonb_to_recordset($1::jsonb) AS x(id text, num integer)
         WHERE c.id = x.id`,
        JSON.stringify(assignments)
      );
    });
  } catch (rawErr) {
    // Fallback for local memory store mode when PostgreSQL is unavailable
    for (const a of assignments) {
      await prisma.customer.update({
        where: { id: a.id },
        data: { customer_number: null },
      });
    }
    for (const a of assignments) {
      await prisma.customer.update({
        where: { id: a.id },
        data: { customer_number: a.num },
      });
    }
  }

  broadcastEvent('customers_changed');

  const withOrdersCount = ranked.filter((c) => c.firstOrderTs != null).length;
  const withoutOrdersCount = ranked.length - withOrdersCount;

  return {
    totalCustomers: ranked.length,
    withOrdersCount,
    withoutOrdersCount,
    updatedCount: changedCount,
    firstTen: ranked.slice(0, 10).map((c, i) => ({
      customer_number: i + 1,
      name: c.name,
      first_order_at: c.firstOrderTs != null ? new Date(c.firstOrderTs).toISOString() : null,
    })),
    lastFive: ranked.slice(-5).map((c, i) => ({
      customer_number: ranked.length - Math.min(5, ranked.length) + i + 1,
      name: c.name,
      first_order_at: c.firstOrderTs != null ? new Date(c.firstOrderTs).toISOString() : null,
    })),
  };
}

app.post('/api/customers/resequence-numbers', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    const result = await resequenceCustomerNumbersByFirstOrder();
    res.json({ ok: true, ...result });
  } catch (err: any) {
    console.error('Error resequencing customer numbers:', err);
    res.status(500).json({ detail: 'Error al reordenar los números de clientes' });
  }
});

// ── 4. FLAVOR ROUTES ──

app.get('/api/flavors', authMiddleware, async (req: Request, res: Response) => {
  try {
    const list = await prisma.flavor.findMany({
      orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
    });
    res.json(list.map(formatFlavor));
  } catch (err: any) {
    console.error('Error getting flavors:', err);
    res.status(500).json({ detail: 'Error al obtener sabores' });
  }
});

app.post('/api/flavors', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { name, price_usd, available, stock, stock_unlimited, image, description } = req.body || {};
    if (!name || price_usd === undefined) {
      res.status(400).json({ detail: 'Nombre y precio USD requeridos' });
      return;
    }
    const newFlavorId = uuidv4();
    const uploadedFlavorImg = image
      ? await uploadBase64ToSupabaseStorage(image, 'flavors', `flavor-${newFlavorId}`)
      : null;
    const newFlavor = await prisma.flavor.create({
      data: {
        id: newFlavorId,
        name,
        price_usd: parseFloat(price_usd),
        available: available ?? true,
        stock: parseInt(stock || '0', 10),
        stock_unlimited: Boolean(stock_unlimited),
        image: uploadedFlavorImg || null,
        description: description || null,
      },
    });
    broadcastEvent('flavors_changed');
    void syncHistoricalOrderItemFlavorNames();
    res.json(formatFlavor(newFlavor));
  } catch (err: any) {
    console.error('Error creating flavor:', err);
    res.status(err?.statusCode === 503 ? 503 : 500).json({ detail: err?.statusCode === 503 ? err.message : 'Error al crear sabor' });
  }
});

app.post('/api/flavors/reorder', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const order = req.body?.order;
    if (!Array.isArray(order)) {
      res.status(400).json({ detail: 'order debe ser una lista de ids' });
      return;
    }
    for (let idx = 0; idx < order.length; idx++) {
      const fid = order[idx];
      await prisma.flavor.updateMany({
        where: { id: fid },
        data: { sort_order: idx },
      });
    }
    broadcastEvent('flavors_changed');
    res.json({ message: 'Orden actualizado', count: order.length });
  } catch (err: any) {
    console.error('Error reordering flavors:', err);
    res.status(500).json({ detail: 'Error al reordenar sabores' });
  }
});

app.put('/api/flavors/:flavor_id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { flavor_id } = req.params;
    const existing = await prisma.flavor.findUnique({ where: { id: flavor_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Sabor no encontrado' });
      return;
    }
    const { name, price_usd, available, stock, stock_unlimited, image, description } = req.body || {};
    const uploadedFlavorImg =
      image !== undefined
        ? (image ? await uploadBase64ToSupabaseStorage(image, 'flavors', `flavor-${flavor_id}`) : null)
        : undefined;
    const updated = await prisma.flavor.update({
      where: { id: flavor_id },
      data: {
        ...(name !== undefined && { name }),
        ...(price_usd !== undefined && { price_usd: parseFloat(price_usd) }),
        ...(available !== undefined && { available: Boolean(available) }),
        ...(stock !== undefined && { stock: parseInt(stock, 10) }),
        ...(stock_unlimited !== undefined && { stock_unlimited: Boolean(stock_unlimited) }),
        ...(uploadedFlavorImg !== undefined && { image: uploadedFlavorImg }),
        ...(description !== undefined && { description }),
      },
    });
    broadcastEvent('flavors_changed');
    void syncHistoricalOrderItemFlavorNames();
    res.json(formatFlavor(updated));
  } catch (err: any) {
    console.error('Error updating flavor:', err);
    res.status(err?.statusCode === 503 ? 503 : 500).json({ detail: err?.statusCode === 503 ? err.message : 'Error al actualizar sabor' });
  }
});

app.delete('/api/flavors/:flavor_id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { flavor_id } = req.params;
    const existing = await prisma.flavor.findUnique({ where: { id: flavor_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Sabor no encontrado' });
      return;
    }
    await prisma.flavor.delete({ where: { id: flavor_id } });
    broadcastEvent('flavors_changed');
    res.json({ message: 'Sabor eliminado' });
  } catch (err: any) {
    console.error('Error deleting flavor:', err);
    res.status(500).json({ detail: 'Error al eliminar sabor' });
  }
});

app.post('/api/flavors/:flavor_id/stock-movement', requireRoles('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const { flavor_id } = req.params;
    const flavor = await prisma.flavor.findUnique({ where: { id: flavor_id } });
    if (!flavor) {
      res.status(404).json({ detail: 'Sabor no encontrado' });
      return;
    }
    const delta = parseInt(req.body?.delta || '0', 10);
    const description = (req.body?.description || '').trim();
    if (delta === 0) {
      res.status(400).json({ detail: 'Cantidad debe ser distinta de 0' });
      return;
    }
    const newStock = Math.max(0, (flavor.stock || 0) + delta);
    await prisma.flavor.update({
      where: { id: flavor_id },
      data: { stock: newStock },
    });

    const user = req.user!;
    const movement = await prisma.stockMovement.create({
      data: {
        id: uuidv4(),
        flavor_id,
        flavor_name: flavor.name,
        delta,
        new_stock: newStock,
        description,
        user_id: user.user_id,
        user_name: user.name,
      },
    });

    broadcastEvent('flavors_changed');

    res.json({
      id: movement.id,
      flavor_id: movement.flavor_id,
      flavor_name: movement.flavor_name,
      delta: movement.delta,
      new_stock: movement.new_stock,
      description: movement.description,
      user_id: movement.user_id,
      user_name: movement.user_name,
      created_at: movement.created_at.toISOString(),
    });
  } catch (err: any) {
    console.error('Error in stock movement:', err);
    res.status(err?.statusCode === 503 ? 503 : 500).json({ detail: err?.statusCode === 503 ? err.message : 'Error al registrar movimiento de stock' });
  }
});

app.get('/api/flavors/:flavor_id/stock-movements', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { flavor_id } = req.params;
    const list = await prisma.stockMovement.findMany({
      where: { flavor_id },
      orderBy: { created_at: 'desc' },
    });
    res.json(
      list.map((m) => ({
        ...m,
        created_at: m.created_at.toISOString(),
      }))
    );
  } catch (err: any) {
    console.error('Error getting stock movements:', err);
    res.status(500).json({ detail: 'Error al obtener movimientos' });
  }
});

// ── INVENTORY & PRODUCTION RULES API ──

// Helper: process inventory deductions when stock is added to a flavor
async function processInventoryDeductionsForStockAdd(flavorName: string, size: string, qtyAdded: number) {
  if (qtyAdded <= 0) return;
  try {
    const rules = await prisma.inventoryDeductionRule.findMany({
      where: {
        trigger_type: 'stock',
        is_active: true,
      },
      include: { inventory_item: true },
    });

    const matchingRules = rules.filter((r) => {
      const ps = (r.product_size || 'todos').toLowerCase().trim();
      const targetSize = (size || '').toLowerCase().trim();
      const targetFlavor = (flavorName || '').toLowerCase().trim();
      return (
        ps === 'todos' ||
        ps === 'todos con stock' ||
        ps === 'todos los sabores con stock' ||
        ps === targetSize ||
        ps === targetFlavor ||
        (targetFlavor && ps.includes(targetFlavor)) ||
        (targetFlavor && targetFlavor.includes(ps))
      );
    });

    for (const rule of matchingRules) {
      const deductQty = rule.quantity_deduct * qtyAdded;
      if (deductQty <= 0) continue;

      const item = rule.inventory_item;
      const prevStock = item.stock;
      const newStock = Math.max(0, prevStock - deductQty);

      await prisma.inventoryItem.update({
        where: { id: item.id },
        data: { stock: newStock },
      });

      await prisma.inventoryMovement.create({
        data: {
          inventory_item_id: item.id,
          type: 'salida',
          quantity: -deductQty,
          previous_stock: prevStock,
          new_stock: newStock,
          reason: `Producción Stock: +${qtyAdded} ${flavorName} (${size})`,
        },
      });
    }
  } catch (err) {
    console.error('Error processing stock inventory deduction:', err);
  }
}

// Helper: process inventory deductions when an order is created
async function processInventoryDeductionsForSale(items: any[], orderRef: string) {
  if (!items || !Array.isArray(items) || items.length === 0) return;
  try {
    const rules = await prisma.inventoryDeductionRule.findMany({
      where: {
        trigger_type: 'sale',
        is_active: true,
      },
      include: { inventory_item: true },
    });

    if (rules.length === 0) return;

    for (const item of items) {
      const itemSize = (item.size || item.portion || 'Individual').toLowerCase();
      const itemQty = Number(item.quantity || 1);
      if (itemQty <= 0) continue;

      const itemFlavor = (item.flavor_name || item.name || '').toLowerCase().trim();
      const matchingRules = rules.filter((r) => {
        const ps = (r.product_size || 'todos').toLowerCase().trim();
        return (
          ps === 'todos' ||
          ps === 'todos con stock' ||
          ps === 'todos los sabores con stock' ||
          ps === itemSize ||
          ps === itemFlavor ||
          (itemFlavor && ps.includes(itemFlavor)) ||
          (itemFlavor && itemFlavor.includes(ps))
        );
      });

      for (const rule of matchingRules) {
        const deductQty = rule.quantity_deduct * itemQty;
        if (deductQty <= 0) continue;

        const invItem = rule.inventory_item;
        const prevStock = invItem.stock;
        const newStock = Math.max(0, prevStock - deductQty);

        await prisma.inventoryItem.update({
          where: { id: invItem.id },
          data: { stock: newStock },
        });

        await prisma.inventoryMovement.create({
          data: {
            inventory_item_id: invItem.id,
            type: 'salida',
            quantity: -deductQty,
            previous_stock: prevStock,
            new_stock: newStock,
            reason: `Venta Pedido ${orderRef}: ${itemQty}x ${item.flavor_name || item.name || 'Producto'} (${item.size || 'Individual'})`,
          },
        });
      }
    }
  } catch (err) {
    console.error('Error processing sale inventory deduction:', err);
  }
}

// GET /api/inventory - Get list of inventory items
app.get('/api/inventory', requireRoles('admin', 'vendedor', 'operador'), async (req: Request, res: Response) => {
  try {
    const items = await prisma.inventoryItem.findMany({
      include: {
        rules: true,
        movements: {
          take: 5,
          orderBy: { created_at: 'desc' },
        },
      },
      orderBy: { name: 'asc' },
    });
    res.json(items);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al obtener inventario' });
  }
});

// POST /api/inventory - Create inventory item
app.post('/api/inventory', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const {
      name,
      category,
      unit,
      stock,
      min_stock,
      cost_per_unit,
      notes,
      deduction_type,
      sale_trigger_type,
      sale_qty_deduct,
      formula_ingredient_name,
      conversion_factor,
      rules,
    } = req.body;
    if (!name) return res.status(400).json({ detail: 'El nombre es obligatorio' });

    const item = await prisma.inventoryItem.create({
      data: {
        name: name.trim(),
        category: category || 'materia_prima',
        unit: unit || 'unidades',
        stock: Number(stock || 0),
        min_stock: Number(min_stock || 0),
        cost_per_unit: Number(cost_per_unit || 0),
        notes: notes ? notes.trim() : null,
        deduction_type: deduction_type || 'manual',
        sale_trigger_type: sale_trigger_type || 'per_portion',
        sale_qty_deduct: Number(sale_qty_deduct || 1),
        formula_ingredient_name: formula_ingredient_name ? formula_ingredient_name.trim() : null,
        conversion_factor: Number(conversion_factor || 1),
      },
    });

    if (Number(stock) > 0) {
      await prisma.inventoryMovement.create({
        data: {
          inventory_item_id: item.id,
          type: 'entrada',
          quantity: Number(stock),
          previous_stock: 0,
          new_stock: Number(stock),
          reason: 'Inventario Inicial',
        },
      });
    }

    if (rules && Array.isArray(rules)) {
      for (const r of rules) {
        if (r.quantity_deduct > 0) {
          await prisma.inventoryDeductionRule.create({
            data: {
              inventory_item_id: item.id,
              trigger_type: r.trigger_type || 'stock',
              product_size: r.product_size || 'todos',
              quantity_deduct: Number(r.quantity_deduct),
              is_active: r.is_active !== undefined ? r.is_active : true,
              notes: r.notes || null,
            },
          });
        }
      }
    }

    const result = await prisma.inventoryItem.findUnique({
      where: { id: item.id },
      include: { rules: true, movements: true },
    });

    broadcastEvent('inventory_changed', { action: 'create', id: item.id });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al crear item de inventario' });
  }
});

// PUT /api/inventory/:id - Update inventory item
app.put('/api/inventory/:id', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      name,
      category,
      unit,
      stock,
      min_stock,
      cost_per_unit,
      notes,
      deduction_type,
      sale_trigger_type,
      sale_qty_deduct,
      formula_ingredient_name,
      conversion_factor,
    } = req.body;

    const existing = await prisma.inventoryItem.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ detail: 'Item no encontrado' });

    const updated = await prisma.inventoryItem.update({
      where: { id },
      data: {
        name: name ? name.trim() : existing.name,
        category: category || existing.category,
        unit: unit || existing.unit,
        stock: stock !== undefined ? Number(stock) : existing.stock,
        min_stock: min_stock !== undefined ? Number(min_stock) : existing.min_stock,
        cost_per_unit: cost_per_unit !== undefined ? Number(cost_per_unit) : existing.cost_per_unit,
        notes: notes !== undefined ? (notes ? notes.trim() : null) : existing.notes,
        deduction_type: deduction_type !== undefined ? deduction_type : existing.deduction_type,
        sale_trigger_type: sale_trigger_type !== undefined ? sale_trigger_type : existing.sale_trigger_type,
        sale_qty_deduct: sale_qty_deduct !== undefined ? Number(sale_qty_deduct) : existing.sale_qty_deduct,
        formula_ingredient_name: formula_ingredient_name !== undefined ? (formula_ingredient_name ? formula_ingredient_name.trim() : null) : existing.formula_ingredient_name,
        conversion_factor: conversion_factor !== undefined ? Number(conversion_factor) : existing.conversion_factor,
      },
      include: { rules: true },
    });

    broadcastEvent('inventory_changed', { action: 'update', id });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al actualizar inventario' });
  }
});

// DELETE /api/inventory/:id - Delete inventory item
app.delete('/api/inventory/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.inventoryItem.delete({ where: { id } });
    broadcastEvent('inventory_changed', { action: 'delete', id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al eliminar item' });
  }
});

// POST /api/inventory/:id/adjust - Manual stock adjustment
app.post('/api/inventory/:id/adjust', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { type, quantity, reason } = req.body; // type: "entrada" | "salida" | "ajuste" | "desperdicio"

    const item = await prisma.inventoryItem.findUnique({ where: { id } });
    if (!item) return res.status(404).json({ detail: 'Item no encontrado' });

    const qty = Number(quantity);
    if (isNaN(qty) || qty === 0) return res.status(400).json({ detail: 'Cantidad inválida' });

    let newStock = item.stock;
    if (type === 'entrada') {
      newStock += Math.abs(qty);
    } else if (type === 'salida' || type === 'desperdicio') {
      newStock = Math.max(0, item.stock - Math.abs(qty));
    } else if (type === 'ajuste') {
      newStock = Math.max(0, qty);
    }

    const delta = newStock - item.stock;

    const updated = await prisma.inventoryItem.update({
      where: { id },
      data: { stock: newStock },
      include: { rules: true },
    });

    await prisma.inventoryMovement.create({
      data: {
        inventory_item_id: id,
        type: type || 'ajuste',
        quantity: delta,
        previous_stock: item.stock,
        new_stock: newStock,
        reason: reason ? reason.trim() : `Ajuste manual (${type})`,
      },
    });

    broadcastEvent('inventory_changed', { action: 'adjust', id });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al ajustar stock' });
  }
});

// GET /api/inventory/rules - Get all deduction rules
app.get('/api/inventory/rules', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const rules = await prisma.inventoryDeductionRule.findMany({
      include: { inventory_item: true },
      orderBy: { created_at: 'desc' },
    });
    res.json(rules);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al obtener reglas' });
  }
});

// POST /api/inventory/rules - Create/Update deduction rule
app.post('/api/inventory/rules', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { inventory_item_id, trigger_type, product_size, quantity_deduct, notes, is_active } = req.body;
    if (!inventory_item_id) return res.status(400).json({ detail: 'Item de inventario requerido' });

    const rule = await prisma.inventoryDeductionRule.create({
      data: {
        inventory_item_id,
        trigger_type: trigger_type || 'stock',
        product_size: product_size || 'todos',
        quantity_deduct: Number(quantity_deduct || 1),
        notes: notes ? notes.trim() : null,
        is_active: is_active !== undefined ? is_active : true,
      },
      include: { inventory_item: true },
    });

    broadcastEvent('inventory_changed', { action: 'rule_save' });
    res.status(201).json(rule);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al crear regla' });
  }
});

// DELETE /api/inventory/rules/:id - Delete deduction rule
app.delete('/api/inventory/rules/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.inventoryDeductionRule.delete({ where: { id } });
    broadcastEvent('inventory_changed', { action: 'rule_delete', id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al eliminar regla' });
  }
});

// GET /api/inventory/movements - Movement logs
app.get('/api/inventory/movements', requireRoles('admin', 'vendedor', 'operador'), async (req: Request, res: Response) => {
  try {
    const movements = await prisma.inventoryMovement.findMany({
      include: { inventory_item: true },
      orderBy: { created_at: 'desc' },
      take: 100,
    });
    res.json(movements);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al obtener movimientos de inventario' });
  }
});

// ── DAILY SALES CLOSE & PRODUCTION ENGINE ──

let lastDailySalesCloseDate = '';

export async function executeDailySalesClose(targetDateStr?: string, closedBy: string = 'Automático (10:00 PM Caracas)') {
  try {
    const veTime = getVeDateTimeParts();
    const dateStr = targetDateStr || veTime.dateStr;

    // Retrieve all non-cancelled approved orders
    const allOrders = await prisma.order.findMany({
      where: {
        is_quote: false,
        status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] },
      },
      include: { items: true },
    });

    // Filter orders belonging to target date in Caracas time
    const ordersToday = allOrders.filter((o) => getVeDateTimeParts(o.created_at).dateStr === dateStr);

    const totalOrders = ordersToday.length;
    let totalPortions = 0;
    const portionsBySize: Record<string, number> = {};
    const portionsByFlavor: Record<string, number> = {};

    for (const ord of ordersToday) {
      for (const item of ord.items) {
        const qty = Number(item.quantity || 1);
        totalPortions += qty;
        const size = (item.size || 'Individual').toLowerCase().trim();
        portionsBySize[size] = (portionsBySize[size] || 0) + qty;
        const flavorName = (item.flavor_name || item.name || '').toLowerCase().trim();
        if (flavorName) {
          portionsByFlavor[flavorName] = (portionsByFlavor[flavorName] || 0) + qty;
        }
      }
    }

    // Find all inventory items marked for sale deduction
    const saleItems = await prisma.inventoryItem.findMany({
      where: {
        OR: [
          { deduction_type: 'venta' },
          { rules: { some: { trigger_type: 'sale', is_active: true } } },
        ],
      },
      include: { rules: true },
    });

    const insumosDeducted: Array<{
      item_id: string;
      item_name: string;
      quantity_deducted: number;
      unit: string;
      previous_stock: number;
      new_stock: number;
      reason: string;
    }> = [];

    for (const invItem of saleItems) {
      let qtyToDeduct = 0;

      if (invItem.deduction_type === 'venta') {
        if (invItem.sale_trigger_type === 'per_order') {
          qtyToDeduct += (invItem.sale_qty_deduct || 1) * totalOrders;
        } else {
          // 'per_portion'
          qtyToDeduct += (invItem.sale_qty_deduct || 1) * totalPortions;
        }
      }

      // Also process specific rules if present
      const saleRules = (invItem.rules || []).filter((r) => r.trigger_type === 'sale' && r.is_active);
      for (const rule of saleRules) {
        const ps = (rule.product_size || 'todos').toLowerCase().trim();
        if (ps === 'todos' || ps === 'todas las porciones') {
          qtyToDeduct += rule.quantity_deduct * totalPortions;
        } else if (portionsBySize[ps]) {
          qtyToDeduct += rule.quantity_deduct * portionsBySize[ps];
        } else if (portionsByFlavor[ps]) {
          qtyToDeduct += rule.quantity_deduct * portionsByFlavor[ps];
        }
      }

      if (qtyToDeduct > 0) {
        const prevStock = invItem.stock;
        const newStock = Math.max(0, prevStock - qtyToDeduct);

        await prisma.inventoryItem.update({
          where: { id: invItem.id },
          data: { stock: newStock },
        });

        await prisma.inventoryMovement.create({
          data: {
            inventory_item_id: invItem.id,
            type: 'salida',
            quantity: -qtyToDeduct,
            previous_stock: prevStock,
            new_stock: newStock,
            reason: `Cierre de Ventas 10:00 PM (${dateStr}): ${qtyToDeduct} ${invItem.unit} (${totalPortions} porciones, ${totalOrders} pedidos)`,
          },
        });

        insumosDeducted.push({
          item_id: invItem.id,
          item_name: invItem.name,
          quantity_deducted: Number(qtyToDeduct.toFixed(2)),
          unit: invItem.unit,
          previous_stock: prevStock,
          new_stock: newStock,
          reason: `${totalPortions} porciones vendidas / ${totalOrders} pedidos`,
        });
      }
    }

    const closeRecord = await prisma.dailySalesClose.upsert({
      where: { date: dateStr },
      create: {
        date: dateStr,
        total_orders: totalOrders,
        total_portions: totalPortions,
        insumos_deducted: insumosDeducted,
        closed_by: closedBy,
      },
      update: {
        total_orders: totalOrders,
        total_portions: totalPortions,
        insumos_deducted: insumosDeducted,
        closed_at: new Date(),
        closed_by: closedBy,
      },
    });

    broadcastEvent('inventory_changed', { action: 'daily_sales_close', date: dateStr });
    console.log(`[DAILY SALES CLOSE] Cierre exitoso para ${dateStr}: ${totalPortions} porciones, ${totalOrders} pedidos, ${insumosDeducted.length} insumos descontados.`);
    lastDailySalesCloseDate = dateStr;

    return {
      success: true,
      close: closeRecord,
      total_orders: totalOrders,
      total_portions: totalPortions,
      insumos_deducted: insumosDeducted,
    };
  } catch (err: any) {
    console.error('[DAILY SALES CLOSE ERROR] Falló al cerrar ventas del día:', err);
    throw err;
  }
}

// Scheduled check for 10:00 PM daily close (Caracas time)
export async function runDailySalesCloseScheduler() {
  try {
    const veTime = getVeDateTimeParts();
    const caracasDayStr = veTime.dateStr;
    const hour = veTime.hour;

    // 22 is 10:00 PM in 24-hour format
    if (hour === 22 && lastDailySalesCloseDate !== caracasDayStr) {
      console.log(`[DAILY SALES CLOSE SCHEDULER] Son las 10:00 PM en Caracas (${caracasDayStr}). Ejecutando cierre de ventas...`);
      await executeDailySalesClose(caracasDayStr, 'Automático (10:00 PM Caracas)');
    }
  } catch (err: any) {
    console.error('[DAILY SALES CLOSE SCHEDULER ERROR]:', err);
  }
}

// Descuento diario de insumos desactivado (solo se mantiene Stock de Porciones)

// GET /api/inventory/daily-sales-preview - Preview today's sales and pending insumo deductions
app.get('/api/inventory/daily-sales-preview', requireRoles('admin', 'vendedor', 'operador'), async (req: Request, res: Response) => {
  try {
    const veTime = getVeDateTimeParts();
    const dateStr = (req.query.date as string) || veTime.dateStr;

    const allOrders = await prisma.order.findMany({
      where: {
        is_quote: false,
        status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] },
      },
      include: { items: true },
    });

    const ordersToday = allOrders.filter((o) => getVeDateTimeParts(o.created_at).dateStr === dateStr);

    const totalOrders = ordersToday.length;
    let totalPortions = 0;
    const portionsBySize: Record<string, number> = {};
    const portionsByFlavor: Record<string, number> = {};

    for (const ord of ordersToday) {
      for (const item of ord.items) {
        const qty = Number(item.quantity || 1);
        totalPortions += qty;
        const size = (item.size || 'Individual').toLowerCase().trim();
        portionsBySize[size] = (portionsBySize[size] || 0) + qty;
        const flavorName = (item.flavor_name || item.name || '').toLowerCase().trim();
        if (flavorName) {
          portionsByFlavor[flavorName] = (portionsByFlavor[flavorName] || 0) + qty;
        }
      }
    }

    const saleItems = await prisma.inventoryItem.findMany({
      where: {
        OR: [
          { deduction_type: 'venta' },
          { rules: { some: { trigger_type: 'sale', is_active: true } } },
        ],
      },
      include: { rules: true },
    });

    const projectedDeductions = saleItems.map((invItem) => {
      let qtyToDeduct = 0;
      if (invItem.deduction_type === 'venta') {
        if (invItem.sale_trigger_type === 'per_order') {
          qtyToDeduct += (invItem.sale_qty_deduct || 1) * totalOrders;
        } else {
          qtyToDeduct += (invItem.sale_qty_deduct || 1) * totalPortions;
        }
      }

      const saleRules = (invItem.rules || []).filter((r) => r.trigger_type === 'sale' && r.is_active);
      for (const rule of saleRules) {
        const ps = (rule.product_size || 'todos').toLowerCase().trim();
        if (ps === 'todos' || ps === 'todas las porciones') {
          qtyToDeduct += rule.quantity_deduct * totalPortions;
        } else if (portionsBySize[ps]) {
          qtyToDeduct += rule.quantity_deduct * portionsBySize[ps];
        } else if (portionsByFlavor[ps]) {
          qtyToDeduct += rule.quantity_deduct * portionsByFlavor[ps];
        }
      }

      return {
        item_id: invItem.id,
        item_name: invItem.name,
        category: invItem.category,
        unit: invItem.unit,
        current_stock: invItem.stock,
        quantity_to_deduct: Number(qtyToDeduct.toFixed(2)),
        projected_stock: Math.max(0, invItem.stock - qtyToDeduct),
        trigger: invItem.sale_trigger_type === 'per_order' ? 'Por pedido' : 'Por porción',
      };
    });

    const existingClose = await prisma.dailySalesClose.findUnique({
      where: { date: dateStr },
    });

    res.json({
      date: dateStr,
      total_orders: totalOrders,
      total_portions: totalPortions,
      portions_by_size: portionsBySize,
      is_closed: !!existingClose,
      closed_at: existingClose?.closed_at || null,
      closed_by: existingClose?.closed_by || null,
      projected_deductions: projectedDeductions,
    });
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al obtener resumen de ventas del día' });
  }
});

// POST /api/inventory/daily-sales-close - Trigger daily sales close manually
app.post('/api/inventory/daily-sales-close', requireRoles('admin', 'vendedor', 'operador'), async (req: AuthRequest, res: Response) => {
  try {
    const { date } = req.body;
    const closedBy = req.user?.name || req.user?.username || 'Admin / Operador';
    const result = await executeDailySalesClose(date, closedBy);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al ejecutar cierre de ventas del día' });
  }
});

// GET /api/production/daily - History of daily productions
app.get('/api/production/daily', requireRoles('admin', 'vendedor', 'operador'), async (req: Request, res: Response) => {
  try {
    const logs = await prisma.dailyProduction.findMany({
      orderBy: { created_at: 'desc' },
      take: 60,
    });
    res.json(logs);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al obtener historial de producciones' });
  }
});

// POST /api/production/daily - Register daily production (kilos of cheese & finished products yield)
app.post('/api/production/daily', requireRoles('admin', 'operador', 'vendedor'), async (req: AuthRequest, res: Response) => {
  try {
    const { preparations, products, notes } = req.body;
    // preparations: [{ flavor: "Clásico", cheese_kg: 2.5 }, { flavor: "Chocolate denso", cheese_kg: 4.0 }]
    // products: [{ flavor_id: "...", flavor_name: "Clásico IND", quantity: 4 }, ...]
    const operatorName = req.user?.name || req.user?.username || 'Operador';
    const veTime = getVeDateTimeParts();
    const todayStr = veTime.dateStr;

    if (!preparations || !Array.isArray(preparations) || preparations.length === 0) {
      return res.status(400).json({ detail: 'Debes indicar al menos una preparación en kilos de queso' });
    }

    const prepSummary = preparations.map((p) => `${p.cheese_kg}kg ${p.flavor}`).join(', ');
    const deductionsApplied: any[] = [];

    // Increment Stock of finished products
    const stockAdded: Array<{ flavor_id: string; flavor_name: string; quantity: number }> = [];
    if (products && Array.isArray(products)) {
      for (const prod of products) {
        const qty = Number(prod.quantity || 0);
        if (qty > 0 && prod.flavor_id) {
          const flavor = await prisma.flavor.findUnique({ where: { id: prod.flavor_id } });
          if (flavor) {
            const newFlavorStock = (flavor.stock || 0) + qty;
            await prisma.flavor.update({
              where: { id: prod.flavor_id },
              data: { stock: newFlavorStock },
            });

            await prisma.flavorStockMovement.create({
              data: {
                flavor_id: prod.flavor_id,
                type: 'entrada',
                quantity: qty,
                previous_stock: flavor.stock || 0,
                new_stock: newFlavorStock,
                reason: `Producción del día (${prepSummary})`,
                created_by_name: operatorName,
              },
            });

            stockAdded.push({
              flavor_id: prod.flavor_id,
              flavor_name: flavor.name,
              quantity: qty,
            });
          }
        }
      }
    }

    // Create DailyProduction log
    const dailyProd = await prisma.dailyProduction.create({
      data: {
        date: todayStr,
        operator_name: operatorName,
        preparations,
        products_yield: stockAdded,
        deductions_applied: deductionsApplied,
        notes: notes ? notes.trim() : null,
      },
    });

    // Broadcast real-time events
    broadcastEvent('flavors_changed');
    broadcastEvent('production_changed', { action: 'create', id: dailyProd.id });

    res.status(201).json({
      success: true,
      daily_production: dailyProd,
      stock_added: stockAdded,
      deductions_applied: deductionsApplied,
    });
  } catch (err: any) {
    console.error('Error in daily production:', err);
    res.status(500).json({ detail: err.message || 'Error al registrar producción del día' });
  }
});

// ── RECIPES API ──

// GET /api/recipes - Get all recipes with ingredients
app.get('/api/recipes', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const recipes = await prisma.recipe.findMany({
      include: {
        ingredients: {
          include: {
            inventory_item: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });
    res.json(recipes);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al obtener recetas' });
  }
});

// POST /api/recipes - Create a recipe
app.post('/api/recipes', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { name, flavor_id, flavor_name, yield_qty, yield_unit, notes, instructions, ingredients } = req.body;
    if (!name) return res.status(400).json({ detail: 'El nombre de la receta es obligatorio' });

    const recipe = await prisma.recipe.create({
      data: {
        name: name.trim(),
        flavor_id: flavor_id || null,
        flavor_name: flavor_name || null,
        yield_qty: Number(yield_qty) > 0 ? Number(yield_qty) : 1,
        yield_unit: yield_unit || 'porciones',
        notes: notes ? notes.trim() : null,
        instructions: instructions ? instructions.trim() : null,
      },
    });

    if (ingredients && Array.isArray(ingredients)) {
      for (const ing of ingredients) {
        if (ing.inventory_item_id && Number(ing.quantity) > 0) {
          await prisma.recipeIngredient.create({
            data: {
              recipe_id: recipe.id,
              inventory_item_id: ing.inventory_item_id,
              quantity: Number(ing.quantity),
              unit: ing.unit || null,
              notes: ing.notes || null,
            },
          });
        }
      }
    }

    const result = await prisma.recipe.findUnique({
      where: { id: recipe.id },
      include: {
        ingredients: {
          include: { inventory_item: true },
        },
      },
    });

    broadcastEvent('recipes_changed', { action: 'create', id: recipe.id });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al crear receta' });
  }
});

// PUT /api/recipes/:id - Update recipe
app.put('/api/recipes/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, flavor_id, flavor_name, yield_qty, yield_unit, notes, instructions, ingredients } = req.body;

    await prisma.recipe.update({
      where: { id },
      data: {
        name: name ? name.trim() : undefined,
        flavor_id: flavor_id !== undefined ? flavor_id : undefined,
        flavor_name: flavor_name !== undefined ? flavor_name : undefined,
        yield_qty: yield_qty ? Number(yield_qty) : undefined,
        yield_unit: yield_unit || undefined,
        notes: notes !== undefined ? (notes ? notes.trim() : null) : undefined,
        instructions: instructions !== undefined ? (instructions ? instructions.trim() : null) : undefined,
      },
    });

    if (ingredients && Array.isArray(ingredients)) {
      await prisma.recipeIngredient.deleteMany({ where: { recipe_id: id } });
      for (const ing of ingredients) {
        if (ing.inventory_item_id && Number(ing.quantity) > 0) {
          await prisma.recipeIngredient.create({
            data: {
              recipe_id: id,
              inventory_item_id: ing.inventory_item_id,
              quantity: Number(ing.quantity),
              unit: ing.unit || null,
              notes: ing.notes || null,
            },
          });
        }
      }
    }

    const result = await prisma.recipe.findUnique({
      where: { id },
      include: {
        ingredients: {
          include: { inventory_item: true },
        },
      },
    });

    broadcastEvent('recipes_changed', { action: 'update', id });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al actualizar receta' });
  }
});

// DELETE /api/recipes/:id - Delete recipe
app.delete('/api/recipes/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.recipe.delete({ where: { id } });
    broadcastEvent('recipes_changed', { action: 'delete', id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al eliminar receta' });
  }
});

// ── PRODUCTION FORMULAS / RECETARIO API ──

const DEFAULT_PRODUCTION_FORMULAS = [
  {
    id: 'crema-mascarpone',
    name: 'Crema de mascarpone',
    flavors: ['Todos'],
    ingredients: [
      { id: '1', name: 'Yemas', amount_per_kg: 14.0, unit: 'uds', is_text: false },
      { id: '2', name: 'Queso mascarpone', amount_per_kg: 1.0, unit: 'kg', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 215.0, unit: 'gr', is_text: false },
      { id: '4', name: 'Crema de leche', amount_per_kg: 500.0, unit: 'ml', is_text: false },
      { id: '5', name: 'Leche líquida', amount_per_kg: 120.0, unit: 'ml', is_text: false },
    ],
    sort_order: 1,
  },
  {
    id: 'soletillas',
    name: 'Soletillas',
    flavors: ['Todos'],
    ingredients: [
      { id: '1', name: 'Huevos', amount_per_kg: 2.0, unit: 'uds', is_text: false },
      { id: '2', name: 'Claras', amount_per_kg: 14.0, unit: 'uds', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 290.0, unit: 'gr', is_text: false },
      { id: '4', name: 'Vainilla', amount_per_kg: 6.0, unit: 'ml', is_text: false },
      { id: '5', name: 'Azúcar glass', amount_per_kg: 0, unit: 'a medida', is_text: true, text_value: 'a medida' },
      { id: '6', name: 'Harina', amount_per_kg: 200.0, unit: 'gr', is_text: false },
      { id: '7', name: 'Maicena', amount_per_kg: 60.0, unit: 'gr', is_text: false },
      { id: '8', name: 'Crémor tártaro', amount_per_kg: 2.25, unit: 'gr', is_text: false },
    ],
    sort_order: 2,
  },
  {
    id: 'almibar-cafe',
    name: 'Almíbar de café',
    flavors: ['Clásico'],
    ingredients: [
      { id: '1', name: 'Café', amount_per_kg: 1120.0, unit: 'ml', is_text: false },
      { id: '2', name: 'Ron', amount_per_kg: 100.0, unit: 'ml', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 150.0, unit: 'gr', is_text: false },
    ],
    sort_order: 3,
  },
  {
    id: 'almibar-chocolate',
    name: 'Almíbar de Chocolate',
    flavors: ['Cacao'],
    ingredients: [
      { id: '1', name: 'Agua', amount_per_kg: 1000.0, unit: 'ml', is_text: false },
      { id: '2', name: 'Cacao', amount_per_kg: 70.0, unit: 'gr', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 80.0, unit: 'gr', is_text: false },
      { id: '4', name: 'Ron', amount_per_kg: 100.0, unit: 'ml', is_text: false },
      { id: '5', name: 'Sal', amount_per_kg: 0, unit: 'pizca', is_text: true, text_value: 'Pizca' },
    ],
    sort_order: 4,
  },
];

// GET /api/formulas - Get all formulas (accessible to authenticated users)
app.get('/api/formulas', authMiddleware, async (req: Request, res: Response) => {
  try {
    let formulas = await prisma.productionFormula.findMany({
      orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
    });

    if (formulas.length === 0) {
      for (const def of DEFAULT_PRODUCTION_FORMULAS) {
        await prisma.productionFormula.create({
          data: {
            id: def.id,
            name: def.name,
            flavors: def.flavors,
            ingredients: def.ingredients,
            sort_order: def.sort_order,
          },
        });
      }
      formulas = await prisma.productionFormula.findMany({
        orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
      });
    }

    res.json(formulas);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al obtener fórmulas' });
  }
});

// POST /api/formulas - Create a formula (ADMIN ONLY)
app.post('/api/formulas', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id, name, flavors, ingredients, sort_order } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ detail: 'El nombre del elemento es obligatorio' });
    }

    const cleanFlavors = Array.isArray(flavors) && flavors.length > 0 ? flavors : ['Todos'];
    const cleanIngredients = Array.isArray(ingredients) ? ingredients : [];

    const created = await prisma.productionFormula.create({
      data: {
        id: id || uuidv4(),
        name: name.trim(),
        flavors: cleanFlavors,
        ingredients: cleanIngredients,
        sort_order: typeof sort_order === 'number' ? sort_order : 0,
      },
    });

    broadcastEvent('formulas_changed', { action: 'create', id: created.id });
    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al crear elemento de fórmula' });
  }
});

// PUT /api/formulas/:id - Update formula (ADMIN ONLY)
app.put('/api/formulas/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, flavors, ingredients, sort_order } = req.body;

    const existing = await prisma.productionFormula.findUnique({ where: { id } });
    const cleanFlavors = Array.isArray(flavors) && flavors.length > 0 ? flavors : ['Todos'];
    const cleanIngredients = Array.isArray(ingredients) ? ingredients : [];

    if (!existing) {
      const upserted = await prisma.productionFormula.upsert({
        where: { id },
        create: {
          id,
          name: name ? name.trim() : 'Elemento',
          flavors: cleanFlavors,
          ingredients: cleanIngredients,
          sort_order: typeof sort_order === 'number' ? sort_order : 0,
        },
        update: {
          name: name ? name.trim() : undefined,
          flavors: flavors !== undefined ? cleanFlavors : undefined,
          ingredients: ingredients !== undefined ? cleanIngredients : undefined,
          sort_order: typeof sort_order === 'number' ? sort_order : undefined,
        },
      });
      broadcastEvent('formulas_changed', { action: 'update', id });
      return res.json(upserted);
    }

    const updated = await prisma.productionFormula.update({
      where: { id },
      data: {
        name: name ? name.trim() : undefined,
        flavors: flavors !== undefined ? cleanFlavors : undefined,
        ingredients: ingredients !== undefined ? cleanIngredients : undefined,
        sort_order: typeof sort_order === 'number' ? sort_order : undefined,
      },
    });

    broadcastEvent('formulas_changed', { action: 'update', id });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al actualizar elemento de fórmula' });
  }
});

// DELETE /api/formulas/:id - Delete formula (ADMIN ONLY)
app.delete('/api/formulas/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.productionFormula.delete({ where: { id } });
    broadcastEvent('formulas_changed', { action: 'delete', id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al eliminar elemento de fórmula' });
  }
});

// POST /api/formulas/reset-defaults - Restore defaults (ADMIN ONLY)
app.post('/api/formulas/reset-defaults', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await prisma.productionFormula.deleteMany({});
    for (const def of DEFAULT_PRODUCTION_FORMULAS) {
      await prisma.productionFormula.create({
        data: {
          id: def.id,
          name: def.name,
          flavors: def.flavors,
          ingredients: def.ingredients,
          sort_order: def.sort_order,
        },
      });
    }
    const fresh = await prisma.productionFormula.findMany({
      orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
    });
    broadcastEvent('formulas_changed', { action: 'reset' });
    res.json(fresh);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al restaurar fórmulas predeterminadas' });
  }
});

// POST /api/formulas/bulk-sync - Sync local formulas to server (ADMIN ONLY)
app.post('/api/formulas/bulk-sync', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { formulas } = req.body;
    if (!Array.isArray(formulas) || formulas.length === 0) {
      return res.status(400).json({ detail: 'Lista de fórmulas inválida' });
    }
    await prisma.productionFormula.deleteMany({});
    for (let i = 0; i < formulas.length; i++) {
      const f = formulas[i];
      await prisma.productionFormula.create({
        data: {
          id: f.id || uuidv4(),
          name: f.name || 'Sin nombre',
          flavors: Array.isArray(f.flavors) ? f.flavors : ['Todos'],
          ingredients: Array.isArray(f.ingredients) ? f.ingredients : [],
          sort_order: i + 1,
        },
      });
    }
    const result = await prisma.productionFormula.findMany({
      orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
    });
    broadcastEvent('formulas_changed', { action: 'bulk_sync' });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ detail: err.message || 'Error al sincronizar fórmulas' });
  }
});

// ── 5. ORDERS & QUOTES ──

// Real-time customer viewer GPS tracking store (in-memory, zero DB queries)
// Key: order_id -> Map<viewer_id, { viewer_id, order_id, lat, lng, updated_at }>
const activeOrderViewerLocations = new Map<string, Map<string, {
  viewer_id: string;
  order_id: string;
  lat: number;
  lng: number;
  accuracy?: number | null;
  updated_at: string;
}>>();

const VIEWER_LOC_TTL_MS = 25 * 60 * 1000; // 25 minutes TTL (se muestra gris tras 4 min sin actualizar)

function getActiveViewerLocationsForOrder(orderId: string) {
  const map = activeOrderViewerLocations.get(orderId);
  if (!map || map.size === 0) return [];
  const nowMs = Date.now();
  const result: Array<{ viewer_id: string; order_id: string; lat: number; lng: number; accuracy?: number | null; updated_at: string }> = [];
  for (const [vid, entry] of map.entries()) {
    const t = new Date(entry.updated_at).getTime();
    if (isNaN(t) || nowMs - t > VIEWER_LOC_TTL_MS) {
      map.delete(vid);
    } else {
      result.push(entry);
    }
  }
  if (map.size === 0) activeOrderViewerLocations.delete(orderId);
  return result;
}

app.get('/api/orders', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const { status, date_from, date_to, all, limit } = req.query as Record<string, string>;

    const where: any = {};

    if (user.role === 'delivery') {
      where.delivery_id = user.user_id;
      where.status = { notIn: ['sin_pagar', 'cotizacion'] };
    } else {
      where.is_quote = false;
    }

    if (status) {
      if (status.includes(',')) {
        where.status = { in: status.split(',').filter(Boolean) };
      } else {
        where.status = status;
      }
    }

    if (date_from || date_to) {
      where.created_at = {};
      if (date_from) {
        where.created_at.gte = getVeStartAndEndUtc(date_from).startUtc;
      }
      if (date_to) {
        where.created_at.lte = getVeStartAndEndUtc(date_to).endUtc;
      }
    } else if (all !== 'true') {
      // High-performance operational mode:
      // Keep ALL active uncompleted orders (pendiente, en_camino, sin_pagar) from any date
      // PLUS all orders from the current week in progress (Monday 00:00:00 VE time to now) + future scheduled orders
      const mondayStr = getVeMondayStr();
      const mondayStartUtc = getVeStartAndEndUtc(mondayStr).startUtc;

      const pendingStatuses = ['pendiente', 'en_camino', 'sin_pagar'];
      const isExplicitPending = where.status && (
        (typeof where.status === 'string' && pendingStatuses.includes(where.status)) ||
        (where.status.in && where.status.in.every((s: string) => pendingStatuses.includes(s)))
      );

      if (!isExplicitPending) {
        if (where.status) {
          where.OR = [
            { created_at: { gte: mondayStartUtc } },
            { scheduled_for: { gte: mondayStr } }
          ];
        } else {
          where.OR = [
            { status: { in: pendingStatuses } },
            { created_at: { gte: mondayStartUtc } },
            { scheduled_for: { gte: mondayStr } }
          ];
        }
      }
    }

    const takeLimit = limit ? Math.min(parseInt(limit, 10), 1000) : (all === 'true' ? undefined : 350);

    const orders = await prisma.order.findMany({
      where,
      include: { items: true },
      orderBy: { created_at: 'desc' },
      take: takeLimit,
    });

    const filtered = orders.map(formatOrder);

    // Attach delivery_photo_url efficiently
    const deliveries = await prisma.user.findMany({
      where: { role: 'delivery' },
      select: { id: true, photo_data_url: true }
    });
    const photoMap = new Map<string, string | null>();
    deliveries.forEach((u) => {
      photoMap.set(u.id, u.photo_data_url || null);
    });

    let out = filtered.map((o) => ({
      ...o,
      delivery_photo_url: o.delivery_id ? photoMap.get(o.delivery_id) || null : null,
      viewer_locations: ['pendiente', 'en_camino'].includes(o.status)
        ? getActiveViewerLocationsForOrder(o.id)
        : [],
    }));

    out = await enrichSinPagarOrdersWithMatchedCustomers(out);

    if (user.role === 'delivery' || user.role === 'repartidor') {
      const pct = await getDeliveryDriverPct();
      const factor = pct / 100;
      out = out.map(o => ({
        ...o,
        delivery_fee: Math.round((o.delivery_fee || 0) * factor * 100) / 100,
      }));
    }

    res.json(out);
  } catch (err: any) {
    console.error('Error getting orders:', err);
    res.status(500).json({ detail: 'Error al obtener pedidos' });
  }
});

app.get('/api/orders/available', requireRoles('delivery'), async (req: Request, res: Response) => {
  try {
    const available = await prisma.order.findMany({
      where: {
        order_type: 'delivery',
        status: { in: ['pendiente', 'en_camino'] },
        delivery_id: null,
        is_quote: false,
      },
      include: { items: true },
      orderBy: { created_at: 'asc' },
    });

    const pct = await getDeliveryDriverPct();
    const factor = pct / 100;
    const formatted = available.map(formatOrder).map(o => ({
      ...o,
      delivery_fee: Math.round((o.delivery_fee || 0) * factor * 100) / 100,
      viewer_locations: getActiveViewerLocationsForOrder(o.id),
    }));

    res.json(formatted);
  } catch (err: any) {
    console.error('Error getting available orders:', err);
    res.status(500).json({ detail: 'Error al obtener pedidos disponibles' });
  }
});

// Helper: Calculate distance in meters between two geographical coordinates (Haversine formula)
function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Earth's radius in meters
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

let cachedCentralPoint = { lat: 10.2469, lng: -67.5958 };
let cachedCentralTime = 0;
async function getCachedCentralPoint() {
  const now = Date.now();
  if (now - cachedCentralTime > 60000) {
    try {
      const s = await getLightAppSettings();
      if (s) {
        cachedCentralPoint = {
          lat: s.central_point_lat || 10.2469,
          lng: s.central_point_lng || -67.5958,
        };
      }
      cachedCentralTime = now;
    } catch (e) {}
  }
  return cachedCentralPoint;
}

// Global master switch for driver real-time GPS tracking (cached to bypass DB on every ping)
let cachedTrackingEnabled = true;
let cachedTrackingTime = 0;
export async function getCachedTrackingEnabled(): Promise<boolean> {
  const now = Date.now();
  if (now - cachedTrackingTime > 20000) {
    try {
      const s = await getLightAppSettings();
      if (s && s.tracking_enabled !== null && s.tracking_enabled !== undefined) {
        cachedTrackingEnabled = Boolean(s.tracking_enabled);
      }
      cachedTrackingTime = now;
    } catch (e) {}
  }
  return cachedTrackingEnabled;
}
export function setCachedTrackingEnabled(enabled: boolean) {
  cachedTrackingEnabled = enabled;
  cachedTrackingTime = Date.now();
}

// ── AUTOMATIC GPS TRACKING SCHEDULER (Venezuela Time America/Caracas UTC-4) ──
// Auto ON at 10:00 AM (10:00) VET, Auto OFF at 7:15 PM (19:15) VET.
// Manual override by administrator allowed at any time.

let lastAutoTrackingOnDate = '';
let lastAutoTrackingOffDate = '';
let trackingScheduleInitialized = false;

export function recordManualTrackingOverride(enabled: boolean) {
  const ve = getVeDateTimeParts();
  const caracasDayStr = ve.dateStr;
  const currentMinutes = ve.hour * 60 + ve.minute;
  const startMinutes = 10 * 60; // 10:00
  const endMinutes = 19 * 60 + 15; // 19:15

  // If manual OFF is set during business hours, suppress auto-on for today
  if (!enabled && currentMinutes >= startMinutes && currentMinutes < endMinutes) {
    lastAutoTrackingOnDate = caracasDayStr;
  }
  // If manual ON is set outside business hours, suppress auto-off for tonight
  if (enabled && (currentMinutes >= endMinutes || currentMinutes < startMinutes)) {
    lastAutoTrackingOffDate = caracasDayStr;
  }
}

export async function runTrackingScheduleCheck(forceCheck: boolean = false) {
  try {
    const ve = getVeDateTimeParts();
    const caracasDayStr = ve.dateStr;
    const currentMinutes = ve.hour * 60 + ve.minute;

    // Fast in-memory boundary gate: avoid querying DB if already processed today or outside transition times
    if (trackingScheduleInitialized && !forceCheck) {
      const isStartDayPending = lastAutoTrackingOnDate !== caracasDayStr;
      const isEndDayPending = lastAutoTrackingOffDate !== caracasDayStr;
      if (!isStartDayPending && !isEndDayPending) {
        return;
      }
      const nearStart = Math.abs(currentMinutes - 600) <= 5;
      const nearEnd = Math.abs(currentMinutes - 1155) <= 5;
      if (!nearStart && !nearEnd) {
        return;
      }
    }

    const s = await getLightAppSettings();
    if (!s) return;

    const autoScheduleEnabled = s.tracking_auto_schedule ?? true;
    if (!autoScheduleEnabled && !forceCheck) return;

    // Default: 10:00 (10:00 AM) to 19:15 (7:15 PM) Venezuela Time
    const startTimeStr = s.tracking_auto_start || '10:00';
    const endTimeStr = s.tracking_auto_end || '19:15';

    const [startH, startM] = startTimeStr.split(':').map((n: string) => parseInt(n, 10));
    const [endH, endM] = endTimeStr.split(':').map((n: string) => parseInt(n, 10));
    const startMinutes = (isNaN(startH) ? 10 : startH) * 60 + (isNaN(startM) ? 0 : startM);
    const endMinutes = (isNaN(endH) ? 19 : endH) * 60 + (isNaN(endM) ? 15 : endM);

    const isInWindow = currentMinutes >= startMinutes && currentMinutes < endMinutes;

    // First run after server boot: initialize flags to avoid immediate state flips
    if (!trackingScheduleInitialized) {
      trackingScheduleInitialized = true;
      if (isInWindow) {
        lastAutoTrackingOnDate = caracasDayStr;
      } else {
        lastAutoTrackingOffDate = caracasDayStr;
      }
      return;
    }

    // 1. Turn ON at 10:00 AM (10:00 VET)
    if (isInWindow) {
      if (lastAutoTrackingOnDate !== caracasDayStr) {
        lastAutoTrackingOnDate = caracasDayStr;
        if (!s.tracking_enabled) {
          console.log(`[TRACKING SCHEDULER] 10:00 AM VET (${ve.timeStr} Caracas). Encendiendo rastreo GPS automáticamente...`);
          await prisma.appSettings.update({
            where: { key: 'app_settings' },
            data: { tracking_enabled: true },
          });
          setCachedTrackingEnabled(true);
          broadcastEvent('settings_changed');
        }
      }
    } else {
      // 2. Turn OFF at 7:15 PM (19:15 VET)
      if (currentMinutes >= endMinutes && lastAutoTrackingOffDate !== caracasDayStr) {
        lastAutoTrackingOffDate = caracasDayStr;
        if (s.tracking_enabled) {
          console.log(`[TRACKING SCHEDULER] 7:15 PM VET (${ve.timeStr} Caracas). Apagando rastreo GPS automáticamente...`);
          await prisma.appSettings.update({
            where: { key: 'app_settings' },
            data: { tracking_enabled: false },
          });
          setCachedTrackingEnabled(false);
          broadcastEvent('settings_changed');
        }
      }
    }
  } catch (err: any) {
    console.error('[TRACKING SCHEDULER ERROR]:', err);
  }
}

// Programación exacta para los límites de horario de rastreo (10:00 AM y 7:15 PM VET, cero polling cada minuto)
let trackingScheduleTimer: NodeJS.Timeout | null = null;
async function scheduleNextTrackingBoundary() {
  if (trackingScheduleTimer) clearTimeout(trackingScheduleTimer);
  await runWithDbPriority('low', () => runTrackingScheduleCheck(false));
  let startH = 10, startM = 0, endH = 19, endM = 15;
  try {
    const s = await runWithDbPriority('low', () => getLightAppSettings());
    if (s?.tracking_auto_start) {
      const [sh, sm] = s.tracking_auto_start.split(':').map((n: string) => parseInt(n, 10));
      if (!isNaN(sh)) startH = sh;
      if (!isNaN(sm)) startM = sm;
    }
    if (s?.tracking_auto_end) {
      const [eh, em] = s.tracking_auto_end.split(':').map((n: string) => parseInt(n, 10));
      if (!isNaN(eh)) endH = eh;
      if (!isNaN(em)) endM = em;
    }
  } catch {}
  const nextStartMs = msUntilNextCaracasTime(startH, startM);
  const nextEndMs = msUntilNextCaracasTime(endH, endM);
  const nextBoundaryMs = Math.min(nextStartMs, nextEndMs);
  trackingScheduleTimer = setTimeout(() => {
    scheduleNextTrackingBoundary();
  }, nextBoundaryMs);
  if (typeof trackingScheduleTimer.unref === 'function') trackingScheduleTimer.unref();
}

// Map tracking last DB write timestamp and position per driver for jitter reduction & store rest mode
const driverGpsThrottleMap = new Map<string, {
  lat: number;
  lng: number;
  lastDbWrite: number;
  inStore: boolean;
}>();

// Real-time driver GPS tracking store
const activeDriverLocations = new Map<string, {
  driver_id: string;
  driver_name: string;
  lat: number;
  lng: number;
  heading: number;
  speed: number;
  order_id?: string;
  updated_at: string;
}>();

app.post('/api/delivery/location', requireRoles('delivery', 'admin'), async (req: AuthRequest, res: Response) => {
  try {
    const isTrackingActive = await getCachedTrackingEnabled();
    if (!isTrackingActive) {
      res.json({ status: 'ok', tracking_enabled: false, message: 'Rastreo GPS pausado por administración' });
      return;
    }
    const user = req.user!;
    const { lat, lng, heading = 0, speed = 0, order_id } = req.body || {};

    if (typeof lat !== 'number' || typeof lng !== 'number') {
      res.status(400).json({ detail: 'Coordenadas lat y lng requeridas' });
      return;
    }

    const now = new Date();
    const nowMs = Date.now();

    // Check distance to store central point
    const central = await getCachedCentralPoint();
    const distFromStore = calculateDistanceMeters(central.lat, central.lng, lat, lng);
    const isCurrentlyInStore = distFromStore < 60; // Inside store zone (< 60 meters)

    const prevTracking = driverGpsThrottleMap.get(user.user_id);
    let shouldWriteToDb = true;

    if (prevTracking) {
      const distMoved = calculateDistanceMeters(prevTracking.lat, prevTracking.lng, lat, lng);
      const timeSinceDb = nowMs - prevTracking.lastDbWrite;

      // Store Rest Mode
      if (isCurrentlyInStore && prevTracking.inStore) {
        if (distMoved < 25 && timeSinceDb < 90000) {
          shouldWriteToDb = false;
        }
      } else if (!isCurrentlyInStore) {
        // En ruta: evita saturar PG en horas pico (la posición en vivo sigue al instante por memoria/SSE)
        if ((timeSinceDb < 15000 && distMoved < 120) || (distMoved < 15 && timeSinceDb < 45000)) {
          shouldWriteToDb = false;
        }
      }
    }

    if (shouldWriteToDb) {
      try {
        await runWithDbPriority('low', () =>
          prisma.user.update({
            where: { id: user.user_id },
            data: {
              location_lat: lat,
              location_lng: lng,
              location_updated_at: now,
            },
          })
        );
      } catch (e) {}

      driverGpsThrottleMap.set(user.user_id, {
        lat,
        lng,
        lastDbWrite: nowMs,
        inStore: isCurrentlyInStore,
      });
    }

    const locData = {
      driver_id: user.user_id,
      driver_name: user.username || user.name || 'Repartidor',
      lat,
      lng,
      heading: parseFloat(heading || 0),
      speed: parseFloat(speed || 0),
      order_id: order_id || undefined,
      updated_at: now.toISOString(),
    };

    activeDriverLocations.set(user.user_id, locData);
    if (order_id) {
      activeDriverLocations.set(`order_${order_id}`, locData);
    }

    // Broadcast real-time location update (lightweight payload without base64 photo)
    broadcastEvent('location_update', {
      driver_id: user.user_id,
      delivery_id: user.user_id,
      name: user.name || user.username || 'Repartidor',
      username: user.username,
      color: (user as any).color || null,
      lat,
      lng,
      speed: parseFloat(speed || 0),
      bearing: parseFloat(heading || 0),
      heading: parseFloat(heading || 0),
      updated_at: now.toISOString(),
    });

    res.json({ status: 'ok', location: locData });
  } catch (err: any) {
    console.error('Error posting driver location:', err);
    res.status(500).json({ detail: 'Error al actualizar ubicación' });
  }
});

app.get('/api/delivery/location/:order_id', requireRoles('admin', 'vendedor', 'delivery'), async (req: Request, res: Response) => {
  try {
    const { order_id } = req.params;
    let loc = activeDriverLocations.get(`order_${order_id}`) || null;
    if (!loc) {
      const order = await prisma.order.findUnique({ where: { id: order_id } });
      if (order?.delivery_id) {
        loc = activeDriverLocations.get(order.delivery_id) || null;
        if (!loc) {
          const driver = await prisma.user.findUnique({ where: { id: order.delivery_id } });
          if (driver && driver.location_lat != null && driver.location_lng != null) {
            loc = {
              driver_id: driver.id,
              driver_name: driver.name || driver.username || 'Repartidor',
              lat: driver.location_lat,
              lng: driver.location_lng,
              heading: 0,
              speed: 0,
              updated_at: driver.location_updated_at ? driver.location_updated_at.toISOString() : new Date().toISOString(),
            };
          }
        }
      }
    }
    res.json({ location: loc });
  } catch (err: any) {
    res.status(500).json({ detail: 'Error al consultar ubicación' });
  }
});

app.post('/api/orders/:order_id/take', requireRoles('delivery'), async (req: AuthRequest, res: Response) => {
  try {
    const { order_id } = req.params;
    const user = req.user!;
    const order = await prisma.order.findUnique({ where: { id: order_id } });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }
    if (order.wait_for_notice) {
      res.status(400).json({ detail: 'Este pedido tiene "esperar aviso" activo y no se puede tomar aún' });
      return;
    }
    if (order.delivery_id) {
      res.status(409).json({ detail: 'Pedido ya tomado por otro repartidor' });
      return;
    }
    await prisma.order.update({
      where: { id: order_id },
      data: {
        delivery_id: user.user_id,
        delivery_name: user.name,
      },
    });
    broadcastEvent('orders_changed', { order_id, action: 'take' });
    res.json({ message: 'Pedido tomado', order_id });
  } catch (err: any) {
    console.error('Error taking order:', err);
    res.status(500).json({ detail: 'Error al tomar pedido' });
  }
});

app.get('/api/quotes', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const quotes = await prisma.order.findMany({
      where: { is_quote: true, status: 'cotizacion' },
      include: { items: true },
      orderBy: { created_at: 'desc' },
    });
    res.json(quotes.map(formatOrder));
  } catch (err: any) {
    console.error('Error getting quotes:', err);
    res.status(500).json({ detail: 'Error al obtener cotizaciones' });
  }
});

app.put('/api/quotes/:quote_id', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { quote_id } = req.params;
    const quote = await prisma.order.findFirst({
      where: {
        id: quote_id,
        OR: [
          { is_quote: true },
          { status: 'cotizacion' },
        ],
      },
      include: { items: true },
    });

    if (!quote) {
      res.status(404).json({ detail: 'Cotización no encontrada' });
      return;
    }

    const data = req.body || {};
    const items: Array<{ flavor_id: string; flavor_name: string; quantity: number; price_usd: number }> = data.items || [];
    if (items.length === 0) {
      res.status(400).json({ detail: 'La cotización debe tener al menos un sabor' });
      return;
    }

    let customer: any = null;
    if (data.customer_id) {
      customer = await prisma.customer.findUnique({ where: { id: data.customer_id } });
    }

    const orderType = data.order_type || 'delivery';
    const isDelivery = orderType === 'delivery';
    const fee = isDelivery ? (parseFloat(data.delivery_fee) || 0) : 0;
    const itemsTotal = items.reduce((sum, i) => sum + i.quantity * i.price_usd, 0);
    const totalUsd = Math.round((itemsTotal + fee) * 100) / 100;

    let addressToStore = isDelivery ? (data.delivery_address || '') : '';
    let coords: [number, number] | null = null;
    if (isDelivery) {
      if (typeof data.lat === 'number' && typeof data.lng === 'number') {
        coords = [data.lat, data.lng];
      } else if (data.delivery_address) {
        const resolved = await resolveCoordsFromUrl(data.delivery_address);
        if (resolved) coords = resolved.coords;
      }
      if (coords) {
        addressToStore = await buildCleanDeliveryAddressForStorage(
          addressToStore,
          data.quote_description,
          coords,
          data.formatted_address,
          data.short_address
        );
      }
    }

    // Replace items
    await prisma.orderItem.deleteMany({ where: { order_id: quote.id } });

    const updated = await prisma.order.update({
      where: { id: quote.id },
      data: {
        customer_id: customer ? customer.id : null,
        customer_name: customer ? customer.name : (orderType === 'tienda' ? 'Venta en Tienda' : '(Cotización sin cliente)'),
        customer_phone: customer ? customer.phone : (orderType === 'tienda' ? 'N/A' : ''),
        customer_gender: customer ? customer.gender || null : null,
        order_type: orderType,
        delivery_address: addressToStore,
        lat: coords ? coords[0] : null,
        lng: coords ? coords[1] : null,
        delivery_fee: fee,
        status: 'cotizacion',
        is_quote: true,
        quote_description: data.quote_description ? (data.quote_description || '').trim() : null,
        scheduled_for: data.scheduled_for || null,
        wait_for_notice: isDelivery ? Boolean(data.wait_for_notice) : false,
        total_usd: totalUsd,
        items_total: itemsTotal,
        notes: data.notes || '',
        velitas: Boolean(data.velitas),
        receiver_name: data.receiver_name ? data.receiver_name.trim() : null,
        receiver_phone: data.receiver_phone ? data.receiver_phone.trim() : null,
        updated_at: new Date(),
        items: {
          create: items.map((i) => ({
            id: uuidv4(),
            flavor_id: i.flavor_id,
            flavor_name: i.flavor_name,
            quantity: i.quantity,
            price_usd: i.price_usd,
          })),
        },
      },
      include: { items: true },
    });

    const formatted = formatOrder(updated);
    broadcastEvent('orders_changed', { quote_id: quote.id, order: formatted, action: 'update_quote' });
    res.json(formatted);
  } catch (err: any) {
    console.error('Error updating quote:', err);
    res.status(500).json({ detail: 'Error al actualizar cotización' });
  }
});

app.patch('/api/quotes/:quote_id', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  // Alias to PUT
  const putHandler = (app._router.stack.find((layer: any) => layer.route && layer.route.path === '/api/quotes/:quote_id' && layer.route.methods.put));
  if (putHandler) {
    return putHandler.handle(req, res);
  }
  res.status(404).json({ detail: 'Route not found' });
});

app.delete('/api/quotes/:quote_id', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { quote_id } = req.params;
    const quote = await prisma.order.findFirst({
      where: {
        id: quote_id,
        OR: [
          { is_quote: true },
          { status: 'cotizacion' },
        ],
      },
      include: { items: true },
    });

    if (quote) {
      await prisma.orderItem.deleteMany({
        where: { order_id: quote.id },
      });
      await prisma.order.delete({
        where: { id: quote.id },
      });
    } else {
      await prisma.orderItem.deleteMany({ where: { order_id: quote_id } });
      await prisma.order.deleteMany({ where: { id: quote_id } });
    }

    broadcastEvent('orders_changed', { quote_id, action: 'delete_quote' });
    res.json({ message: 'Cotización eliminada', quote_id });
  } catch (err: any) {
    console.error('Error deleting quote:', err);
    res.status(500).json({ detail: 'Error al eliminar cotización' });
  }
});

app.post('/api/quotes/:quote_id/convert', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { quote_id } = req.params;
    const customer_id = req.body?.customer_id;
    if (!customer_id) {
      res.status(400).json({ detail: 'customer_id requerido' });
      return;
    }
    const quote = await prisma.order.findFirst({
      where: { id: quote_id, is_quote: true },
      include: { items: true },
    });
    if (!quote) {
      res.status(404).json({ detail: 'Cotización no encontrada' });
      return;
    }
    const customer = await prisma.customer.findUnique({ where: { id: customer_id } });
    if (!customer) {
      res.status(404).json({ detail: 'Cliente no encontrado' });
      return;
    }

    // Deduct flavor stock only if the quote is not scheduled for a future calendar day
    if (!isScheduledForFutureVeDay(quote.scheduled_for)) {
      for (const item of quote.items) {
        const f = await prisma.flavor.findUnique({ where: { id: item.flavor_id } });
        if (f && !f.stock_unlimited && f.stock >= item.quantity) {
          await prisma.flavor.update({
            where: { id: item.flavor_id },
            data: { stock: f.stock - item.quantity },
          });
        }
      }
    }

    const now = new Date();
    const updatedQuote = await prisma.order.update({
      where: { id: quote_id },
      data: {
        customer_id,
        customer_name: customer.name,
        customer_phone: customer.phone || '',
        customer_gender: customer.gender || null,
        is_quote: false,
        status: 'pendiente',
        paid_at: now,
      },
      include: { items: true },
    });

    const currentUserId = (req as AuthRequest).user?.user_id;
    const staffUsers = await prisma.user.findMany({
      where: { role: { in: ['admin', 'vendedor', 'operador'] }, ...(currentUserId ? { NOT: { id: currentUserId } } : {}) },
    });
    for (const adm of staffUsers) {
      await prisma.notification.create({
        data: {
          id: uuidv4(),
          user_id: adm.id,
          type: 'new_sale',
          order_id: quote_id,
          message: `Cotización retomada: ${updatedQuote.order_number} - ${customer.name} - $${updatedQuote.total_usd.toFixed(2)}`,
        },
      });
    }

    const formattedConverted = formatOrder(updatedQuote);
    broadcastEvent('orders_changed', {
      order_id: quote_id,
      order: formattedConverted,
      scheduled_for: updatedQuote.scheduled_for || null,
      is_future_scheduled: isScheduledForFutureVeDay(updatedQuote.scheduled_for),
      action: 'convert_quote',
    });
    broadcastEvent('notifications_changed');
    broadcastEvent('flavors_changed');

    res.json(formattedConverted);
  } catch (err: any) {
    console.error('Error converting quote:', err);
    res.status(500).json({ detail: 'Error al convertir cotización' });
  }
});

app.post('/api/orders', requireRoles('admin', 'vendedor'), async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const data = req.body || {};
    let customer: any = null;

    if (data.customer_id) {
      if (typeof data.customer_id === 'string' && !data.customer_id.startsWith('temp_')) {
        customer = await prisma.customer.findUnique({ where: { id: data.customer_id } });
      }
      if (!customer && !data.is_quote && data.order_type !== 'tienda') {
        res.status(400).json({ detail: 'El cliente seleccionado no existe o no fue encontrado en la base de datos. Por favor selecciónalo nuevamente o regístralo con "+ Nuevo".' });
        return;
      }
    } else if (!data.is_quote && data.order_type !== 'tienda') {
      res.status(400).json({ detail: 'Debes seleccionar un cliente registrado (o presionar "+ Nuevo" para registrarlo) antes de crear el pedido.' });
      return;
    }

    const orderType = ['pickup', 'tienda'].includes(data.order_type) ? data.order_type : 'delivery';
    const isDelivery = orderType === 'delivery';
    const items: any[] = data.items || [];
    const itemsTotal = items.reduce((sum, i) => sum + (i.quantity || 0) * (i.price_usd || 0), 0);
    const fee = isDelivery ? Math.round(parseFloat(data.delivery_fee || 0) * 10) / 10 : 0;
    const totalUsd = Math.round((itemsTotal + fee) * 100) / 100;
    const orderId = uuidv4();

    let addressToStore = isDelivery ? (data.delivery_address || '') : '';
    let coords: [number, number] | null = null;
    if (isDelivery) {
      if (typeof data.lat === 'number' && typeof data.lng === 'number') {
        coords = [data.lat, data.lng];
      } else if (data.delivery_address) {
        const resolved = await resolveCoordsFromUrl(data.delivery_address);
        if (resolved) coords = resolved.coords;
      }
      if (coords) {
        addressToStore = await buildCleanDeliveryAddressForStorage(
          addressToStore,
          data.quote_description,
          coords,
          data.formatted_address,
          data.short_address
        );
      }
    }

    const now = new Date();
    const isTiendaAutoDeliver = !data.is_quote && orderType === 'tienda';
    const orderNumberPrefix = data.is_quote ? 'COT' : 'PED';

    const finalCustomerId = customer ? customer.id : null;
    const finalCustomerName = customer ? customer.name : (orderType === 'tienda' ? 'Venta en Tienda' : '(Cotización sin cliente)');
    const finalCustomerPhone = customer ? customer.phone : (orderType === 'tienda' ? 'N/A' : '');
    const finalCustomerGender = customer ? customer.gender || null : null;

    const newOrder = await prisma.order.create({
      data: {
        id: orderId,
        order_number: `${orderNumberPrefix}-${orderId.substring(0, 8).toUpperCase()}`,
        customer_id: finalCustomerId,
        customer_name: finalCustomerName,
        customer_phone: finalCustomerPhone,
        customer_gender: finalCustomerGender,
        order_type: orderType,
        delivery_address: addressToStore,
        lat: coords ? coords[0] : null,
        lng: coords ? coords[1] : null,
        delivery_id: null,
        delivery_name: orderType === 'pickup' ? 'Pickup en tienda' : (orderType === 'tienda' ? 'Venta en tienda' : null),
        delivery_fee: fee,
        status: data.is_quote ? 'cotizacion' : (isTiendaAutoDeliver ? 'entregado' : 'pendiente'),
        delivered_at: isTiendaAutoDeliver ? now : null,
        is_quote: Boolean(data.is_quote),
        quote_description: data.is_quote ? (data.quote_description || '').trim() : null,
        scheduled_for: data.scheduled_for || null,
        wait_for_notice: orderType === 'delivery' ? Boolean(data.wait_for_notice) : false,
        total_usd: totalUsd,
        items_total: itemsTotal,
        notes: data.notes || '',
        velitas: Boolean(data.velitas),
        receiver_name: data.receiver_name ? data.receiver_name.trim() : null,
        receiver_phone: data.receiver_phone ? data.receiver_phone.trim() : null,
        created_by: user.user_id,
        created_by_name: user.name,
        paid_at: data.is_quote ? null : now,
        items: {
          create: items.map((i) => ({
            id: uuidv4(),
            flavor_id: i.flavor_id,
            flavor_name: i.flavor_name,
            quantity: i.quantity,
            price_usd: i.price_usd,
          })),
        },
      },
      include: { items: true },
    });

    if (data.convert_from_quote_id) {
      try {
        await prisma.orderItem.deleteMany({ where: { order_id: data.convert_from_quote_id } });
        await prisma.order.deleteMany({ where: { id: data.convert_from_quote_id } });
        broadcastEvent('orders_changed', { quote_id: data.convert_from_quote_id, action: 'delete_quote' });
      } catch (e) {
        console.warn('Error deleting converted quote:', e);
      }
    }

    if (!data.is_quote) {
      try {
        // Deduct stock only if the order is not scheduled for a future calendar day
        if (!isScheduledForFutureVeDay(data.scheduled_for)) {
          for (const item of items) {
            const flavor = await prisma.flavor.findUnique({ where: { id: item.flavor_id } });
            if (flavor && !flavor.stock_unlimited && flavor.stock >= item.quantity) {
              await prisma.flavor.update({
                where: { id: item.flavor_id },
                data: { stock: flavor.stock - item.quantity },
              });
            }
          }
        }

        // Los insumos de venta (cucharitas, bolsas, servilletas) se descuentan automáticamente en el cierre diario de las 10:00 PM
        // await processInventoryDeductionsForSale(items, newOrder.order_number);

        // Notify admins, vendors & operators
        const staff = await prisma.user.findMany({
          where: { role: { in: ['admin', 'vendedor', 'operador'] }, NOT: { id: user.user_id } },
        });
        for (const u of staff) {
          await prisma.notification.create({
            data: {
              id: uuidv4(),
              user_id: u.id,
              type: 'order_paid',
              order_id: orderId,
              message: `Pedido #${newOrder.order_number} pagado`,
            },
          });
        }

        // Notify delivery staff
        if (isDelivery) {
          const deliveries = await prisma.user.findMany({ where: { role: 'delivery' } });
          for (const u of deliveries) {
            await prisma.notification.create({
              data: {
                id: uuidv4(),
                user_id: u.id,
                type: 'order_available_for_delivery',
                order_id: orderId,
                message: `Pedido #${newOrder.order_number} disponible`,
              },
            });
          }
        }

        // Save delivery location to the customer profile for future orders
        if (isDelivery && finalCustomerId && coords) {
          await saveCustomerDeliveryLocation(
            finalCustomerId,
            coords[0],
            coords[1],
            addressToStore,
            data.formatted_address,
            data.short_address
          );
          broadcastEvent('customers_changed');
        }
      } catch (postProcErr) {
        console.warn('Non-fatal error in order post-processing notifications/deductions:', postProcErr);
      }
    }

    const formattedOrder = formatOrder(newOrder);
    broadcastEvent('orders_changed', {
      order_id: orderId,
      order: formattedOrder,
      is_future_scheduled: isScheduledForFutureVeDay(newOrder.scheduled_for),
      action: 'create',
    });
    broadcastEvent('notifications_changed');
    if (!data.is_quote) broadcastEvent('flavors_changed');

    res.json(formattedOrder);
  } catch (err: any) {
    console.error('Error creating order:', err);
    res.status(err?.statusCode === 503 ? 503 : 500).json({ detail: err?.statusCode === 503 ? err.message : 'Error al crear pedido' });
  }
});

app.patch('/api/orders/:order_id', requireRoles('admin', 'vendedor', 'operador'), async (req: Request, res: Response) => {
  try {
    const { order_id } = req.params;
    const order = await prisma.order.findUnique({ where: { id: order_id }, include: { items: true } });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }
    const data = req.body || {};
    const updateData: any = {};

    let effectiveItemsTotal = order.items_total;
    let stockChanged = false;

    const nextScheduledFor = data.scheduled_for !== undefined ? data.scheduled_for : order.scheduled_for;
    const oldConsumedStock =
      !isScheduledForFutureVeDay(order.scheduled_for, order.paid_at || order.created_at) &&
      !isScheduledForFutureVeDay(order.scheduled_for);
    const newConsumedStock = !isScheduledForFutureVeDay(nextScheduledFor);

    // Support editing order items (adding/removing portions) or shifting schedule between today and a future day
    if (Array.isArray(data.items) || oldConsumedStock !== newConsumedStock) {
      const sourceItems = Array.isArray(data.items) ? data.items : (order.items || []);
      const validItems = sourceItems
        .map((it: any) => ({
          flavor_id: String(it.flavor_id || it.id || ''),
          flavor_name: String(it.flavor_name || it.name || 'Sabor'),
          quantity: Math.max(0, parseInt(String(it.quantity || 0), 10)),
          price_usd: Number(it.price_usd || 0),
        }))
        .filter((it: any) => it.flavor_id && it.quantity > 0);

      if (validItems.length === 0) {
        res.status(400).json({ detail: 'El pedido debe tener al menos una porción' });
        return;
      }

      const oldQtyMap = new Map<string, number>();
      for (const oldIt of order.items || []) {
        oldQtyMap.set(oldIt.flavor_id, (oldQtyMap.get(oldIt.flavor_id) || 0) + Number(oldIt.quantity || 0));
      }

      const newQtyMap = new Map<string, number>();
      for (const newIt of validItems) {
        newQtyMap.set(newIt.flavor_id, (newQtyMap.get(newIt.flavor_id) || 0) + newIt.quantity);
      }

      const allFlavorIds = new Set<string>([...oldQtyMap.keys(), ...newQtyMap.keys()]);

      // Check and adjust stock if this is an active (non-quote, non-cancelled) order
      if (!order.is_quote && order.status !== 'cancelado') {
        const flavorRecords = new Map<string, any>();
        for (const fid of allFlavorIds) {
          const fl = await prisma.flavor.findUnique({ where: { id: fid } });
          if (fl) flavorRecords.set(fid, fl);
        }

        // First validate stock availability for any increase against today's stock
        for (const fid of allFlavorIds) {
          const oldQ = oldConsumedStock ? (oldQtyMap.get(fid) || 0) : 0;
          const newQ = newConsumedStock ? (newQtyMap.get(fid) || 0) : 0;
          const delta = newQ - oldQ; // > 0 means taking more from today's stock
          if (delta > 0) {
            const fl = flavorRecords.get(fid);
            if (fl && !fl.stock_unlimited && (fl.stock || 0) < delta) {
              res.status(400).json({
                detail: `Stock insuficiente para ${fl.name}: intentas agregar ${delta} más y quedan ${fl.stock || 0} disponibles para hoy`,
              });
              return;
            }
          }
        }

        // Apply stock deltas
        for (const fid of allFlavorIds) {
          const oldQ = oldConsumedStock ? (oldQtyMap.get(fid) || 0) : 0;
          const newQ = newConsumedStock ? (newQtyMap.get(fid) || 0) : 0;
          const delta = newQ - oldQ;
          if (delta !== 0) {
            const fl = flavorRecords.get(fid);
            if (fl && !fl.stock_unlimited) {
              await prisma.flavor.update({
                where: { id: fid },
                data: { stock: Math.max(0, (fl.stock || 0) - delta) },
              });
              stockChanged = true;
            }
          }
        }
      }

      if (Array.isArray(data.items)) {
        effectiveItemsTotal =
          Math.round(validItems.reduce((sum: number, it: any) => sum + it.price_usd * it.quantity, 0) * 100) / 100;
        updateData.items_total = effectiveItemsTotal;

        await prisma.orderItem.deleteMany({ where: { order_id } });
        updateData.items = {
          create: validItems.map((it: any) => ({
            id: uuidv4(),
            flavor_id: it.flavor_id,
            flavor_name: it.flavor_name,
            quantity: it.quantity,
            price_usd: it.price_usd,
          })),
        };
      }
    }

    const newOrderType = data.order_type !== undefined ? data.order_type : order.order_type;
    updateData.order_type = newOrderType;

    if (newOrderType === 'pickup' || newOrderType === 'tienda') {
      updateData.delivery_fee = 0;
      updateData.delivery_id = null;
      updateData.delivery_name = newOrderType === 'pickup' ? 'Pickup en tienda' : 'Venta en tienda';
      updateData.lat = null;
      updateData.lng = null;
      updateData.total_usd = Math.round(effectiveItemsTotal * 100) / 100;
      if (data.delivery_address !== undefined) updateData.delivery_address = '';
    } else {
      let resolvedCoords: [number, number] | null = null;
      if (typeof data.lat === 'number' && typeof data.lng === 'number') {
        resolvedCoords = [data.lat, data.lng];
      } else if (data.delivery_address) {
        const resolved = await resolveCoordsFromUrl(data.delivery_address);
        if (resolved) resolvedCoords = resolved.coords;
      }
      if (resolvedCoords) {
        updateData.lat = resolvedCoords[0];
        updateData.lng = resolvedCoords[1];
      }
      if (data.delivery_address !== undefined) {
        const coordsForAddr: [number, number] | null =
          resolvedCoords ||
          (typeof order.lat === 'number' && typeof order.lng === 'number' ? [order.lat, order.lng] : null);
        updateData.delivery_address = coordsForAddr
          ? await buildCleanDeliveryAddressForStorage(
              data.delivery_address,
              order.quote_description,
              coordsForAddr,
              data.formatted_address,
              data.short_address
            )
          : data.delivery_address;
      }

      const rawFee = data.delivery_fee !== undefined ? parseFloat(data.delivery_fee || 0) : order.delivery_fee;
      const fee = Math.round(rawFee * 10) / 10;
      updateData.delivery_fee = fee;
      updateData.total_usd = Math.round((effectiveItemsTotal + fee) * 100) / 100;
    }

    if (data.scheduled_for !== undefined) updateData.scheduled_for = data.scheduled_for;
    const finalOrderType = data.order_type !== undefined ? data.order_type : order.order_type;
    if (finalOrderType !== 'delivery') {
      updateData.wait_for_notice = false;
    } else if (data.wait_for_notice !== undefined) {
      updateData.wait_for_notice = Boolean(data.wait_for_notice);
    }
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.receiver_name !== undefined) {
      updateData.receiver_name = data.receiver_name ? String(data.receiver_name).trim() : null;
    }
    if (data.receiver_phone !== undefined) {
      updateData.receiver_phone = data.receiver_phone ? String(data.receiver_phone).trim() : null;
    }

    if (data.customer_id && data.customer_id !== order.customer_id) {
      const cust = await prisma.customer.findUnique({ where: { id: data.customer_id } });
      if (cust) {
        updateData.customer_id = cust.id;
        updateData.customer_name = cust.name;
        updateData.customer_phone = cust.phone;
        updateData.customer_gender = cust.gender || null;
      }
    }

    const updated = await prisma.order.update({
      where: { id: order_id },
      data: updateData,
      include: { items: true },
    });

    if (
      !updated.is_quote &&
      updated.order_type === 'delivery' &&
      updated.customer_id &&
      typeof updated.lat === 'number' &&
      typeof updated.lng === 'number'
    ) {
      await saveCustomerDeliveryLocation(
        updated.customer_id,
        updated.lat,
        updated.lng,
        updated.delivery_address,
        data.formatted_address,
        data.short_address
      ).catch(() => {});
      broadcastEvent('customers_changed');
    }

    const formatted = formatOrder(updated);
    broadcastEvent('orders_changed', { order_id, order: formatted, action: 'update' });
    if (stockChanged) {
      broadcastEvent('flavors_changed');
    }
    res.json(formatted);
  } catch (err: any) {
    console.error('Error updating order:', err);
    res.status(500).json({ detail: 'Error al actualizar pedido' });
  }
});

app.patch('/api/orders/:order_id/toggle-wait-notice', requireRoles('admin', 'vendedor', 'delivery'), async (req: Request, res: Response) => {
  try {
    const { order_id } = req.params;
    const order = await prisma.order.findUnique({ where: { id: order_id }, include: { items: true } });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }
    if (order.order_type !== 'delivery') {
      res.status(400).json({ detail: 'Esperar aviso solo aplica para pedidos de delivery' });
      return;
    }
    const nextState = req.body?.wait_for_notice !== undefined ? Boolean(req.body.wait_for_notice) : !order.wait_for_notice;
    const updated = await prisma.order.update({
      where: { id: order_id },
      data: { wait_for_notice: nextState },
      include: { items: true },
    });
    broadcastEvent('orders_changed', { order_id, action: 'toggle_wait' });
    res.json(formatOrder(updated));
  } catch (err: any) {
    console.error('Error toggling wait notice:', err);
    res.status(500).json({ detail: 'Error al cambiar estado de esperar aviso' });
  }
});

app.patch('/api/orders/:order_id/prepared', requireRoles('admin', 'vendedor'), async (req: AuthRequest, res: Response) => {
  try {
    const { order_id } = req.params;
    const user = req.user!;
    const order = await prisma.order.findUnique({ where: { id: order_id } });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }
    const prepared = Boolean(req.body?.prepared);
    const now = new Date();

    const updated = await prisma.order.update({
      where: { id: order_id },
      data: {
        prepared,
        prepared_at: prepared ? now : null,
        prepared_by_name: prepared ? user.name : null,
      },
      include: { items: true },
    });

    broadcastEvent('orders_changed', { order_id, action: 'prepared' });
    res.json(formatOrder(updated));
  } catch (err: any) {
    console.error('Error updating prepared status:', err);
    res.status(500).json({ detail: 'Error al actualizar estado preparado' });
  }
});

app.post('/api/orders/:order_id/assign-delivery', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { order_id } = req.params;
    const delivery_id = req.body?.delivery_id;
    if (!delivery_id) {
      res.status(400).json({ detail: 'delivery_id requerido' });
      return;
    }
    const order = await prisma.order.findUnique({ where: { id: order_id } });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }
    if (order.order_type === 'pickup') {
      res.status(400).json({ detail: 'Pickups no se asignan a delivery' });
      return;
    }
    const deliveryUser = await prisma.user.findFirst({
      where: { id: delivery_id, role: 'delivery' },
    });
    if (!deliveryUser) {
      res.status(404).json({ detail: 'Delivery no encontrado' });
      return;
    }

    const updateData: any = {
      delivery_id,
      delivery_name: deliveryUser.name,
    };
    if (order.status === 'en_camino') {
      updateData.status = 'pendiente';
    }

    await prisma.order.update({
      where: { id: order_id },
      data: updateData,
    });

    await prisma.notification.create({
      data: {
        id: uuidv4(),
        user_id: delivery_id,
        type: 'new_order',
        order_id,
        message: `Pedido #${order.order_number} asignado`,
      },
    });

    broadcastEvent('orders_changed', { order_id, action: 'assign' });
    broadcastEvent('notifications_changed');
    res.json({ ok: true });
  } catch (err: any) {
    console.error('Error assigning delivery:', err);
    res.status(500).json({ detail: 'Error al asignar repartidor' });
  }
});

app.post('/api/orders/:order_id/unassign-delivery', requireRoles('admin', 'vendedor', 'delivery'), async (req: AuthRequest, res: Response) => {
  try {
    const { order_id } = req.params;
    const user = req.user!;
    const order = await prisma.order.findUnique({ where: { id: order_id } });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }
    if (user.role === 'delivery' && order.delivery_id !== user.user_id) {
      res.status(403).json({ detail: 'Solo puedes liberar tus propios pedidos' });
      return;
    }

    const newStatus = order.status === 'en_camino' ? 'pendiente' : order.status;
    const nextQuoteDesc =
      order.status === 'en_camino'
        ? clearOrderEnCaminoTimestamp(order_id, order.quote_description)
        : order.quote_description;

    await prisma.order.update({
      where: { id: order_id },
      data: {
        delivery_id: null,
        delivery_name: null,
        status: newStatus,
        quote_description: nextQuoteDesc,
      },
    });

    const otherUsers = await prisma.user.findMany({ where: { NOT: { id: user.user_id } } });
    for (const u of otherUsers) {
      await prisma.notification.create({
        data: {
          id: uuidv4(),
          user_id: u.id,
          type: 'order_released',
          order_id,
          message: `Pedido #${order.order_number} liberado`,
        },
      });
    }

    broadcastEvent('orders_changed', { order_id, action: 'unassign' });
    broadcastEvent('notifications_changed');
    res.json({ message: 'Pedido liberado a Disponibles', order_id });
  } catch (err: any) {
    console.error('Error unassigning delivery:', err);
    res.status(500).json({ detail: 'Error al liberar pedido' });
  }
});

app.delete('/api/orders/:order_id', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { order_id } = req.params;
    const order = await prisma.order.findUnique({
      where: { id: order_id },
      include: { items: true },
    });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }

    const orderConsumedStock =
      !isScheduledForFutureVeDay(order.scheduled_for, order.paid_at || order.created_at) &&
      !isScheduledForFutureVeDay(order.scheduled_for);

    if (!order.is_quote && !['cotizacion', 'cancelado'].includes(order.status) && orderConsumedStock) {
      // Restore flavor stock only if it had deducted from today's stock
      for (const item of order.items) {
        const f = await prisma.flavor.findUnique({ where: { id: item.flavor_id } });
        if (f && !f.stock_unlimited) {
          await prisma.flavor.update({
            where: { id: item.flavor_id },
            data: { stock: f.stock + item.quantity },
          });
        }
      }
    }

    await prisma.orderItem.deleteMany({ where: { order_id } });
    await prisma.order.delete({ where: { id: order_id } });
    activeOrderViewerLocations.delete(order_id);
    broadcastEvent('orders_changed', { order_id, action: 'delete' });
    broadcastEvent('flavors_changed');
    res.json({ message: 'Pedido eliminado', order_id });
  } catch (err: any) {
    console.error('Error deleting order:', err);
    res.status(500).json({ detail: 'Error al eliminar pedido' });
  }
});

app.patch('/api/orders/:order_id/status', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { order_id } = req.params;
    const user = req.user!;
    const newStatus = req.body?.status;
    const selectedGender = req.body?.gender === 'M' || req.body?.gender === 'F' ? req.body.gender : null;
    const customerMode = req.body?.customer_mode === 'new' ? 'new' : req.body?.customer_mode === 'recurring' ? 'recurring' : null;
    const requestedCustomerId = typeof req.body?.customer_id === 'string' && req.body.customer_id.trim() ? req.body.customer_id.trim() : null;
    const customNameFromBody = typeof req.body?.customer_name === 'string' && req.body.customer_name.trim() ? req.body.customer_name.trim() : null;
    const order = await prisma.order.findUnique({ where: { id: order_id }, include: { items: true } });
    if (!order) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }
    if (user.role === 'delivery') {
      if (!['en_camino', 'entregado', 'pendiente'].includes(newStatus)) {
        res.status(403).json({ detail: 'Sin permisos para este estado' });
        return;
      }
      if (order.delivery_id !== user.user_id) {
        res.status(403).json({ detail: 'No es tu pedido asignado' });
        return;
      }
    }

    const oldStatus = order.status;
    const now = new Date();
    const updateData: any = { status: newStatus };
    let customerChanged = false;
    let flavorsChanged = false;

    if (['sin_pagar', 'cotizacion'].includes(oldStatus) && !['sin_pagar', 'cotizacion', 'cancelado'].includes(newStatus)) {
      if (!order.paid_at) {
        updateData.paid_at = now;
      }

      // When approving an online order (sin_pagar -> pendiente), resolve customer contact card:
      // - If customerMode === 'new', explicitly create a brand new customer with the order's input name & phone.
      // - Otherwise (customerMode === 'recurring' or default), if recurring customer exists by id or phone, assign to them and take their saved name.
      if (oldStatus === 'sin_pagar') {
        const qd = String(order.quote_description || '');
        const mInputName = qd.match(/INPUT_NAME:([^|]*)/);
        const inputNameFromQd = mInputName && mInputName[1] ? mInputName[1].trim() : null;
        const effectiveNewName = customNameFromBody || inputNameFromQd || order.customer_name || 'Cliente';

        let matchedCustomer: any = null;
        if (customerMode !== 'new') {
          if (requestedCustomerId) {
            matchedCustomer = await prisma.customer.findUnique({ where: { id: requestedCustomerId } });
          }
          if (!matchedCustomer) {
            matchedCustomer = await findExistingCustomerByPhone(order.customer_phone || '');
          }
          if (!matchedCustomer && order.customer_id) {
            matchedCustomer = await prisma.customer.findUnique({ where: { id: order.customer_id } });
          }
        }

        if (matchedCustomer && customerMode !== 'new') {
          const updatedGender = selectedGender || matchedCustomer.gender || order.customer_gender || null;
          await prisma.customer.update({
            where: { id: matchedCustomer.id },
            data: {
              order_count: (matchedCustomer.order_count || 0) + 1,
              ...(selectedGender && !matchedCustomer.gender ? { gender: selectedGender } : {}),
            },
          }).catch(() => {});

          updateData.customer_id = matchedCustomer.id;
          updateData.customer_name = matchedCustomer.name;
          updateData.customer_phone = matchedCustomer.phone || order.customer_phone;
          updateData.customer_gender = updatedGender;
          customerChanged = true;
        } else if (effectiveNewName && order.customer_phone) {
          const { canonicalPhone } = normalizeVePhone(order.customer_phone || '');
          const nextNum = await getNextCustomerNumber();
          const rawName = effectiveNewName.trim();
          const capitalizedName = rawName ? rawName.charAt(0).toUpperCase() + rawName.slice(1) : 'Cliente';
          const newCust = await prisma.customer.create({
            data: {
              id: uuidv4(),
              customer_number: nextNum,
              name: capitalizedName,
              phone: canonicalPhone || order.customer_phone || '',
              gender: selectedGender || order.customer_gender || null,
              order_count: 1,
            },
          });
          updateData.customer_id = newCust.id;
          updateData.customer_name = newCust.name;
          updateData.customer_phone = newCust.phone;
          updateData.customer_gender = newCust.gender;
          customerChanged = true;
          void syncCustomerToGoogleContacts(
            {
              id: newCust.id,
              name: newCust.name,
              phone: newCust.phone,
              customer_number: newCust.customer_number,
              gender: newCust.gender,
            },
            'web_approval'
          );
        }

        const resolvedCustId = updateData.customer_id || order.customer_id;
        if (resolvedCustId && order.order_type === 'delivery' && typeof order.lat === 'number' && typeof order.lng === 'number') {
          await saveCustomerDeliveryLocation(
            resolvedCustId,
            order.lat,
            order.lng,
            order.delivery_address
          ).catch(() => {});
          customerChanged = true;
        }
      }
    }

    // If order is being cancelled and was not previously cancelled, restore flavor stock (only if it wasn't a future-day order)
    const orderConsumedStockOnCancel =
      !isScheduledForFutureVeDay(order.scheduled_for, order.paid_at || order.created_at) &&
      !isScheduledForFutureVeDay(order.scheduled_for);

    if (newStatus === 'cancelado' && oldStatus !== 'cancelado' && !order.is_quote && orderConsumedStockOnCancel) {
      for (const item of order.items || []) {
        const f = await prisma.flavor.findUnique({ where: { id: item.flavor_id } });
        if (f && !f.stock_unlimited) {
          await prisma.flavor.update({
            where: { id: item.flavor_id },
            data: { stock: f.stock + item.quantity },
          });
          flavorsChanged = true;
        }
      }
    }

    // When an unapproved web order (sin_pagar) is rejected, only delete the order itself.
    // New customers are only created in the Customer table upon approval, and existing customers must never be deleted.
    if (oldStatus === 'sin_pagar' && newStatus === 'cancelado') {
      activeOrderViewerLocations.delete(order_id);
      await prisma.orderItem.deleteMany({ where: { order_id } }).catch(() => {});
      await prisma.notification.deleteMany({ where: { order_id } }).catch(() => {});
      await prisma.order.delete({ where: { id: order_id } });

      broadcastEvent('orders_changed', {
        order_id,
        action: 'delete',
        previous_status: oldStatus,
        status: 'cancelado',
        deleted: true,
      });
      if (flavorsChanged) {
        broadcastEvent('flavors_changed');
      }
      broadcastEvent('notifications_changed');
      res.json({
        message: 'Pedido web rechazado y eliminado',
        status: 'cancelado',
        deleted: true,
        order_id,
      });
      return;
    }

    if (newStatus === 'entregado' || newStatus === 'cancelado') {
      activeOrderViewerLocations.delete(order_id);
    }

    if (newStatus === 'entregado' && oldStatus !== 'entregado') {
      updateData.delivered_at = now;
      updateData.route_polyline = null;

      const adminVendors = await prisma.user.findMany({ where: { role: { in: ['admin', 'vendedor', 'operador'] } } });
      for (const u of adminVendors) {
        if (u.id !== user.user_id) {
          await prisma.notification.create({
            data: {
              id: uuidv4(),
              user_id: u.id,
              type: 'order_delivered',
              order_id,
              message: `Pedido #${order.order_number} entregado`,
            },
          });
        }
      }
    }
    if (oldStatus === 'entregado' && newStatus !== 'entregado') {
      updateData.delivered_at = null;

      const adminVendors = await prisma.user.findMany({ where: { role: { in: ['admin', 'vendedor', 'operador'] } } });
      for (const u of adminVendors) {
        if (u.id !== user.user_id) {
          await prisma.notification.create({
            data: {
              id: uuidv4(),
              user_id: u.id,
              type: 'order_reverted',
              order_id,
              message: `Pedido #${order.order_number} revertido`,
            },
          });
        }
      }
    }

    if (newStatus === 'en_camino' && oldStatus !== 'en_camino') {
      updateData.quote_description = recordOrderEnCaminoTimestamp(
        order_id,
        order.quote_description,
        now.getTime()
      );
    } else if (oldStatus === 'en_camino' && newStatus !== 'en_camino') {
      updateData.quote_description = clearOrderEnCaminoTimestamp(
        order_id,
        order.quote_description
      );
    }

    if (
      newStatus === 'en_camino' &&
      oldStatus !== 'en_camino' &&
      order.order_type !== 'pickup' &&
      order.lat != null &&
      order.lng != null &&
      !order.route_polyline
    ) {
      const deliveryUser = await prisma.user.findUnique({ where: { id: user.user_id } });
      if (deliveryUser?.location_lat != null && deliveryUser?.location_lng != null) {
        const poly = await fetchDirectionsPolyline(
          deliveryUser.location_lat,
          deliveryUser.location_lng,
          order.lat,
          order.lng
        );
        if (poly) {
          updateData.route_polyline = poly;
          updateData.route_origin_lat = deliveryUser.location_lat;
          updateData.route_origin_lng = deliveryUser.location_lng;
        }
      }
    }

    const updatedOrder = await prisma.order.update({
      where: { id: order_id },
      data: updateData,
      include: { items: true },
    });

    // When an order in review ('sin_pagar') is approved to 'pendiente', notify staff & delivery drivers just like a normal order
    if (oldStatus === 'sin_pagar' && newStatus === 'pendiente') {
      recordsCache = null;
      try {
        const staffToNotify = await prisma.user.findMany({
          where: { role: { in: ['admin', 'vendedor', 'operador'] }, NOT: { id: user.user_id } },
        });
        for (const u of staffToNotify) {
          await prisma.notification.create({
            data: {
              id: uuidv4(),
              user_id: u.id,
              type: 'order_paid',
              order_id: updatedOrder.id,
              message: `Pedido #${updatedOrder.order_number} aprobado`,
            },
          });
        }

        if (updatedOrder.order_type === 'delivery') {
          const deliveries = await prisma.user.findMany({ where: { role: 'delivery' } });
          for (const u of deliveries) {
            await prisma.notification.create({
              data: {
                id: uuidv4(),
                user_id: u.id,
                type: 'order_available_for_delivery',
                order_id: updatedOrder.id,
                message: `Pedido #${updatedOrder.order_number} disponible`,
              },
            });
          }
        }
      } catch (notifErr) {
        console.warn('Non-fatal error notifying staff/delivery on approve:', notifErr);
      }
    }

    if (newStatus === 'entregado' || newStatus === 'cancelado') {
      activeOrderViewerLocations.delete(order_id);
    }

    const formattedUpdatedOrder = formatOrder(updatedOrder);

    broadcastEvent('orders_changed', {
      order_id,
      action: 'status_change',
      previous_status: oldStatus,
      status: newStatus,
      is_future_scheduled: isScheduledForFutureVeDay(updatedOrder.scheduled_for),
      order: {
        ...formattedUpdatedOrder,
        viewer_locations: ['pendiente', 'en_camino'].includes(newStatus)
          ? getActiveViewerLocationsForOrder(order_id)
          : [],
      },
      delivered_at: updateData.delivered_at,
      updated_at: updatedOrder.updated_at,
      route_polyline: updateData.route_polyline || updatedOrder.route_polyline,
      route_origin_lat: updateData.route_origin_lat || updatedOrder.route_origin_lat,
      route_origin_lng: updateData.route_origin_lng || updatedOrder.route_origin_lng,
    });
    if (customerChanged) {
      broadcastEvent('customers_changed');
    }
    if (flavorsChanged) {
      broadcastEvent('flavors_changed');
    }
    broadcastEvent('notifications_changed');
    res.json({ message: 'Estado actualizado', status: newStatus, order: formattedUpdatedOrder });
  } catch (err: any) {
    console.error('Error updating order status:', err);
    res.status(500).json({ detail: 'Error al actualizar estado de pedido' });
  }
});

app.get('/api/orders/heatmap', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const orders = await prisma.order.findMany({
      where: { status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] }, is_quote: false },
    });
    const points: any[] = [];
    orders.forEach((o) => {
      let lat = o.lat;
      let lng = o.lng;
      if (lat == null || lng == null) {
        const coords = parseCoordsFromUrl(o.delivery_address);
        if (coords) [lat, lng] = coords;
      }
      if (lat != null && lng != null) {
        points.push({ lat, lng, revenue: o.total_usd, count: 1 });
      }
    });
    res.json({ points, total: points.length });
  } catch (err: any) {
    console.error('Error getting heatmap:', err);
    res.status(500).json({ detail: 'Error al obtener datos de mapa de calor' });
  }
});

// ── 6. SETTINGS & PUBLIC ──

app.get('/api/settings', authMiddleware, async (req: Request, res: Response) => {
  try {
    const settings = await getLightAppSettings();
    const ve = getVeDateTimeParts();
    const currentMinutes = ve.hour * 60 + ve.minute;
    const autoSchedule = settings?.tracking_auto_schedule ?? true;
    const autoStart = settings?.tracking_auto_start || '10:00';
    const autoEnd = settings?.tracking_auto_end || '19:15';
    const [startH, startM] = autoStart.split(':').map((n: string) => parseInt(n, 10));
    const [endH, endM] = autoEnd.split(':').map((n: string) => parseInt(n, 10));
    const startMinutes = (isNaN(startH) ? 10 : startH) * 60 + (isNaN(startM) ? 0 : startM);
    const endMinutes = (isNaN(endH) ? 19 : endH) * 60 + (isNaN(endM) ? 15 : endM);
    const isInSchedule = currentMinutes >= startMinutes && currentMinutes < endMinutes;

    res.json(
      settings
        ? {
            key: settings.key,
            exchange_rate_ves: settings.exchange_rate_ves ?? 36.5,
            delivery_driver_pct: settings.delivery_driver_pct ?? 85.0,
            central_point_url: settings.central_point_url,
            central_point_lat: settings.central_point_lat,
            central_point_lng: settings.central_point_lng,
            logo_url: settings.logo_url || '/logo.svg',
            favicon_url: settings.favicon_url || '/isotipo.webp',
            font_family: settings.font_family || 'Playfair Display',
            primary_color: settings.primary_color || '#501122',
            secondary_color: settings.secondary_color || '#FBF7F0',
            app_title: settings.app_title || "Lubo's Tiramisú",
            app_subtitle: settings.app_subtitle || 'Gestión y Logística',
            tracking_enabled: settings.tracking_enabled ?? true,
            tracking_auto_schedule: autoSchedule,
            tracking_auto_start: autoStart,
            tracking_auto_end: autoEnd,
            tracking_in_schedule: isInSchedule,
            store_is_open: settings.store_is_open ?? true,
            store_closed_reason: settings.store_closed_reason || '',
            ve_current_time: ve.timeStr,
            updated_at: settings.updated_at ? settings.updated_at.toISOString() : undefined,
          }
        : {
            exchange_rate_ves: 36.5,
            delivery_driver_pct: 85.0,
            logo_url: '/logo.svg',
            favicon_url: '/isotipo.webp',
            font_family: 'Playfair Display',
            primary_color: '#501122',
            secondary_color: '#FBF7F0',
            app_title: "Lubo's Tiramisú",
            app_subtitle: 'Gestión y Logística',
            tracking_enabled: true,
            tracking_auto_schedule: true,
            tracking_auto_start: '10:00',
            tracking_auto_end: '19:15',
            tracking_in_schedule: isInSchedule,
            store_is_open: true,
            store_closed_reason: '',
            ve_current_time: ve.timeStr,
          }
    );
  } catch (err: any) {
    console.error('Error getting settings:', err);
    res.status(500).json({ detail: 'Error al obtener configuración' });
  }
});

app.put('/api/settings', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const {
      exchange_rate_ves,
      delivery_driver_pct,
      central_point_url,
      central_point_lat,
      central_point_lng,
      logo_url,
      favicon_url,
      font_family,
      primary_color,
      secondary_color,
      app_title,
      app_subtitle,
      tracking_enabled,
      tracking_auto_schedule,
      tracking_auto_start,
      tracking_auto_end,
      store_is_open,
      store_closed_reason,
    } = req.body || {};
    const updateData: any = {};

    if (store_is_open !== undefined) {
      updateData.store_is_open = store_is_open === true || store_is_open === 'true';
    }
    if (store_closed_reason !== undefined) {
      updateData.store_closed_reason = String(store_closed_reason || '').trim();
    }
    if (tracking_enabled !== undefined) {
      const boolVal = tracking_enabled === true || tracking_enabled === 'true';
      updateData.tracking_enabled = boolVal;
      setCachedTrackingEnabled(boolVal);
      recordManualTrackingOverride(boolVal);
    }
    if (tracking_auto_schedule !== undefined) {
      const boolVal = tracking_auto_schedule === true || tracking_auto_schedule === 'true';
      updateData.tracking_auto_schedule = boolVal;
    }
    if (tracking_auto_start !== undefined) {
      updateData.tracking_auto_start = String(tracking_auto_start).trim();
    }
    if (tracking_auto_end !== undefined) {
      updateData.tracking_auto_end = String(tracking_auto_end).trim();
    }
    if (exchange_rate_ves !== undefined) updateData.exchange_rate_ves = parseFloat(exchange_rate_ves);
    if (delivery_driver_pct !== undefined) updateData.delivery_driver_pct = parseFloat(delivery_driver_pct);
    if (logo_url !== undefined) {
      updateData.logo_url = logo_url
        ? await uploadBase64ToSupabaseStorage(logo_url, 'branding', 'logo')
        : logo_url;
    }
    if (favicon_url !== undefined) {
      updateData.favicon_url = favicon_url
        ? await uploadBase64ToSupabaseStorage(favicon_url, 'branding', 'favicon')
        : favicon_url;
    }
    if (font_family !== undefined) updateData.font_family = font_family;
    if (primary_color !== undefined) updateData.primary_color = primary_color;
    if (secondary_color !== undefined) updateData.secondary_color = secondary_color;
    if (app_title !== undefined) updateData.app_title = app_title;
    if (app_subtitle !== undefined) updateData.app_subtitle = app_subtitle;

    if (central_point_url !== undefined) {
      if (central_point_url === '') {
        updateData.central_point_url = null;
        updateData.central_point_lat = null;
        updateData.central_point_lng = null;
      } else {
        const resolved = await resolveCoordsFromUrl(central_point_url);
        if (resolved) {
          updateData.central_point_url = central_point_url;
          updateData.central_point_lat = resolved.coords[0];
          updateData.central_point_lng = resolved.coords[1];
        } else {
          res.status(400).json({ detail: 'No se pudieron extraer coordenadas del link' });
          return;
        }
      }
    } else if (central_point_lat !== undefined && central_point_lng !== undefined) {
      updateData.central_point_lat = central_point_lat;
      updateData.central_point_lng = central_point_lng;
    }

    const settings = await prisma.appSettings.upsert({
      where: { key: 'app_settings' },
      update: updateData,
      create: {
        key: 'app_settings',
        exchange_rate_ves: updateData.exchange_rate_ves ?? 36.5,
        delivery_driver_pct: updateData.delivery_driver_pct ?? 85.0,
        logo_url: updateData.logo_url ?? '/logo.svg',
        favicon_url: updateData.favicon_url ?? '/isotipo.webp',
        font_family: updateData.font_family ?? 'Playfair Display',
        primary_color: updateData.primary_color ?? '#501122',
        secondary_color: updateData.secondary_color ?? '#FBF7F0',
        app_title: updateData.app_title ?? "Lubo's Tiramisú",
        app_subtitle: updateData.app_subtitle ?? 'Gestión y Logística',
        tracking_enabled: updateData.tracking_enabled ?? true,
        tracking_auto_schedule: updateData.tracking_auto_schedule ?? true,
        tracking_auto_start: updateData.tracking_auto_start ?? '10:00',
        tracking_auto_end: updateData.tracking_auto_end ?? '19:15',
        store_is_open: updateData.store_is_open ?? true,
        store_closed_reason: updateData.store_closed_reason ?? '',
        ...updateData,
      },
    });

    broadcastEvent('settings_changed');

    const ve = getVeDateTimeParts();
    const currentMinutes = ve.hour * 60 + ve.minute;
    const autoSchedule = settings.tracking_auto_schedule ?? true;
    const autoStart = settings.tracking_auto_start || '10:00';
    const autoEnd = settings.tracking_auto_end || '19:15';
    const [startH, startM] = autoStart.split(':').map((n: string) => parseInt(n, 10));
    const [endH, endM] = autoEnd.split(':').map((n: string) => parseInt(n, 10));
    const startMinutes = (isNaN(startH) ? 10 : startH) * 60 + (isNaN(startM) ? 0 : startM);
    const endMinutes = (isNaN(endH) ? 19 : endH) * 60 + (isNaN(endM) ? 15 : endM);
    const isInSchedule = currentMinutes >= startMinutes && currentMinutes < endMinutes;

    res.json({
      key: settings.key,
      exchange_rate_ves: settings.exchange_rate_ves ?? 36.5,
      delivery_driver_pct: settings.delivery_driver_pct ?? 85.0,
      central_point_url: settings.central_point_url,
      central_point_lat: settings.central_point_lat,
      central_point_lng: settings.central_point_lng,
      logo_url: settings.logo_url || '/logo.svg',
      favicon_url: settings.favicon_url || '/isotipo.webp',
      font_family: settings.font_family || 'Playfair Display',
      primary_color: settings.primary_color || '#501122',
      secondary_color: settings.secondary_color || '#FBF7F0',
      app_title: settings.app_title || "Lubo's Tiramisú",
      app_subtitle: settings.app_subtitle || 'Gestión y Logística',
      tracking_enabled: settings.tracking_enabled ?? true,
      tracking_auto_schedule: autoSchedule,
      tracking_auto_start: autoStart,
      tracking_auto_end: autoEnd,
      tracking_in_schedule: isInSchedule,
      store_is_open: settings.store_is_open ?? true,
      store_closed_reason: settings.store_closed_reason || '',
      ve_current_time: ve.timeStr,
      updated_at: settings.updated_at ? settings.updated_at.toISOString() : undefined,
    });
  } catch (err: any) {
    console.error('Error updating settings:', err);
    res.status(500).json({ detail: 'Error al actualizar configuración' });
  }
});

// ── GOOGLE CONTACTS SYNC (Apps Script Web App) ──

app.get('/api/contacts-sync/config', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    const config = await getGoogleContactsSyncConfig();
    res.json(config);
  } catch (err: any) {
    console.error('Error getting contacts sync config:', err);
    res.status(500).json({ detail: 'Error al obtener configuración de Google Contactos' });
  }
});

app.put('/api/contacts-sync/config', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { enabled, webhook_url, secret_token, name_prefix, sync_on_web_approval, regenerate_secret } = req.body || {};
    const result = await updateGoogleContactsSyncConfig({
      enabled,
      webhook_url,
      secret_token,
      name_prefix,
      sync_on_web_approval,
      regenerate_secret: Boolean(regenerate_secret),
    });
    if (!result.ok) {
      res.status(400).json({ detail: result.error || 'Configuración inválida' });
      return;
    }
    res.json(result.config);
  } catch (err: any) {
    console.error('Error updating contacts sync config:', err);
    res.status(500).json({ detail: 'Error al guardar configuración de Google Contactos' });
  }
});

app.post('/api/contacts-sync/test', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { webhook_url, secret_token } = req.body || {};
    const result = await testGoogleContactsSync({
      webhook_url: webhook_url !== undefined ? String(webhook_url) : undefined,
      secret_token: secret_token !== undefined ? String(secret_token) : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ detail: result.error || 'No se pudo verificar el script', ...result });
      return;
    }
    res.json(result);
  } catch (err: any) {
    console.error('Error testing contacts sync:', err);
    res.status(500).json({ detail: 'Error al probar conexión con Google Contactos' });
  }
});

app.get('/api/contacts-sync/export', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const format = req.query.format === 'vcf' ? 'vcf' : 'csv';
    const exported = await buildGoogleContactsExport(format);
    res.setHeader('Content-Type', exported.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('X-Contacts-Count', String(exported.count));
    res.send(exported.content);
  } catch (err: any) {
    console.error('Error exporting Google Contacts:', err);
    res.status(500).json({ detail: 'Error al exportar base de datos de contactos' });
  }
});

app.get('/api/widget-settings', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const defaults = {
      msg_stock_1: 'Quedan 1',
      msg_stock_2: 'Quedan 2',
      msg_stock_3: 'Quedan 3',
      msg_stock_4: 'Quedan 4',
      msg_stock_5: 'Quedan 5',
      msg_out: 'Agotados',
    };
    const settings = await prisma.widgetSettings.findUnique({ where: { key: 'widget_settings' } });
    res.json({ ...defaults, ...(settings || {}) });
  } catch (err: any) {
    console.error('Error getting widget settings:', err);
    res.status(500).json({ detail: 'Error al obtener configuración de widget' });
  }
});

app.put('/api/widget-settings', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const settings = await prisma.widgetSettings.upsert({
      where: { key: 'widget_settings' },
      update: body,
      create: {
        key: 'widget_settings',
        ...body,
      },
    });
    const { key, updated_at, ...rest } = settings;
    res.json(rest);
  } catch (err: any) {
    console.error('Error updating widget settings:', err);
    res.status(500).json({ detail: 'Error al actualizar configuración de widget' });
  }
});

app.get('/api/public/widget-config', async (req: Request, res: Response) => {
  try {
    const defaults = {
      msg_stock_1: 'Quedan 1',
      msg_stock_2: 'Quedan 2',
      msg_stock_3: 'Quedan 3',
      msg_stock_4: 'Quedan 4',
      msg_stock_5: 'Quedan 5',
      msg_out: 'Agotados',
    };
    const settings = (await prisma.widgetSettings.findUnique({ where: { key: 'widget_settings' } })) || {};
    res.json({ ...defaults, ...settings });
  } catch (err: any) {
    console.error('Error getting public widget config:', err);
    res.status(500).json({ detail: 'Error al obtener configuración pública' });
  }
});

app.get('/api/public/stock', async (req: Request, res: Response) => {
  try {
    const flavors = await prisma.flavor.findMany({
      where: { available: true },
      orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
    });
    res.json(
      flavors.map((f) => ({
        id: f.id,
        name: f.name,
        stock: f.stock || 0,
        price_usd: f.price_usd || 0,
      }))
    );
  } catch (err: any) {
    console.error('Error getting public stock:', err);
    res.status(500).json({ detail: 'Error al obtener stock público' });
  }
});

// ── ONLINE STORE & PUBLIC ORDERING HELPERS ──

const receiptStore = new Map<string, {
  id: string;
  dataUrl: string;
  customerName?: string;
  amountUsd?: number;
  paymentMethod?: string;
  reference?: string;
  createdAt: string;
}>();

function getVenezuelaSchedule(settings?: any) {
  const now = new Date();
  const caracasFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Caracas',
    hour12: false,
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
  });
  const parts = caracasFormatter.formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const weekday = map.weekday;
  const hour = parseInt(map.hour || '0', 10);
  const minute = parseInt(map.minute || '0', 10);
  const timeVal = hour + minute / 60;

  // Si fue cerrado manualmente por administración (ej. hoy no vamos a trabajar):
  const isManuallyClosed = settings?.store_is_open === false;
  const closedReason = settings?.store_closed_reason || '';
  if (isManuallyClosed) {
    return {
      isOpen: false,
      isManuallyClosed: true,
      closedReason,
      statusText: closedReason ? `Cerrado hoy (${closedReason})` : 'Cerrado por hoy (hoy no vamos a trabajar)',
      scheduleDescription: 'Martes a Domingo: 10:00 AM a 7:00 PM',
      caracasTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      weekday,
    };
  }

  // Tuesday to Sunday, 10:00 AM (10:00) to 7:00 PM (19:00)
  const isWorkingDay = ['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].includes(weekday);
  const isOpenHours = timeVal >= 10.0 && timeVal < 19.0;
  const isOpen = isWorkingDay && isOpenHours;

  let statusText = '';
  if (isOpen) {
    statusText = 'Abierto hoy hasta las 7:00 PM';
  } else if (weekday === 'Mon') {
    statusText = 'Cerrado hoy lunes (abrimos mañana martes a las 10:00 AM)';
  } else if (timeVal < 10.0) {
    statusText = 'Cerrado por ahora (abrimos hoy a las 10:00 AM)';
  } else {
    statusText = weekday === 'Sun'
      ? 'Cerrado por hoy (abrimos el martes a las 10:00 AM)'
      : 'Cerrado por hoy (abrimos mañana a las 10:00 AM)';
  }

  return {
    isOpen,
    isManuallyClosed: false,
    closedReason: '',
    statusText,
    scheduleDescription: 'Martes a Domingo: 10:00 AM a 7:00 PM',
    caracasTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    weekday,
  };
}

const FLAVOR_DESCRIPTIONS: Record<string, string> = {
  'Clásico': 'El auténtico tiramisú italiano: bizcocho soletilla embebido en espresso recién extraído, crema mascarpone sedosa y cacao puro.',
  'Chocolate Denso': 'Para los amantes del chocolate: ganache de cacao venezolano oscuro, mascarpone artesanal y café suave.',
  'Pistacho Cream': 'Auténtica pasta de pistacho tostado de Sicilia, suave crema de mascarpone y textura crocante inconfundible.',
  'Nutella Crunch': 'Capas irresistibles de Nutella cremosa con crocante de avellanas tostadas y mascarpone artesanal.',
  'Frutos Rojos': 'Contraste fresco y delicioso de coulis artesanal de fresas, moras y frambuesas con mascarpone italiano.',
};

const DEFAULT_FLAVOR_GALLERIES: Record<string, string[]> = {
  'Clásico': [
    'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1586040140372-024f2b9ca044?w=800&auto=format&fit=crop&q=80',
  ],
  'Chocolate Denso': [
    'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=800&auto=format&fit=crop&q=80',
  ],
  'Pistacho Cream': [
    'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=800&auto=format&fit=crop&q=80',
  ],
  'Nutella Crunch': [
    'https://images.unsplash.com/photo-1541781774459-bb2af2f05b55?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1559620192-032c4bc4674e?w=800&auto=format&fit=crop&q=80',
  ],
  'Frutos Rojos': [
    'https://images.unsplash.com/photo-1563729784474-d77dbb933a9e?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1488477181946-6428a0291777?w=800&auto=format&fit=crop&q=80',
  ],
};

const SALES_WEB_CONFIG_FILE = path.join(process.cwd(), 'sales_web_config.json');

const DEFAULT_SALES_BANNERS = [
  {
    id: 'banner_1',
    title: 'Auténtico Tiramisú Italiano',
    description: 'Elaborado a diario en Maracay con mascarpone artesanal, espresso recién extraído y cacao venezolano puro.',
    image: 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=1200&auto=format&fit=crop&q=80',
    has_button: true,
    button_text: 'Ver Porciones',
    button_url: '#porciones',
    active: true,
  },
  {
    id: 'banner_2',
    title: 'Delivery Rápido en Maracay',
    description: 'Tu pedido llega fresco y listo para disfrutar, con cálculo de tarifa en vivo y seguimiento en tiempo real.',
    image: 'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=1200&auto=format&fit=crop&q=80',
    has_button: true,
    button_text: 'Hacer Pedido',
    button_url: '#porciones',
    active: true,
  },
  {
    id: 'banner_3',
    title: 'Momentos Especiales & Cumpleaños',
    description: '¿Es para un regalo o cumpleaños? Incluimos velitas de cortesía y notas dedicatorias sin costo adicional.',
    image: 'https://images.unsplash.com/photo-1541781774459-bb2af2f05b55?w=1200&auto=format&fit=crop&q=80',
    has_button: true,
    button_text: 'Pedir Ahora',
    button_url: '#porciones',
    active: true,
  },
];

const DEFAULT_ORDER_COMBINATIONS = [
  { id: 'combo_1', name: '1 Clásico MED', image: '', order_count: 1311, active: true },
  { id: 'combo_2', name: '1 Chocolate denso MED', image: '', order_count: 674, active: true },
  { id: 'combo_3', name: '1 Clásico IND', image: '', order_count: 583, active: true },
  { id: 'combo_4', name: '1 Chocolate denso IND', image: '', order_count: 286, active: true },
  { id: 'combo_5', name: '1 Chocolate denso IND + 1 Clásico IND', image: '', order_count: 151, active: true },
  { id: 'combo_6', name: '1 Chocolate denso MED + 1 Clásico MED', image: '', order_count: 127, active: true },
  { id: 'combo_7', name: '1 Clásico GRD', image: '', order_count: 113, active: true },
  { id: 'combo_8', name: '1 Clásico Mediano', image: '', order_count: 113, active: true },
  { id: 'combo_9', name: '1 Clásico Pequeño', image: '', order_count: 67, active: true },
  { id: 'combo_10', name: '1 Chocolate denso Mediano', image: '', order_count: 60, active: true },
  { id: 'combo_11', name: '1 Chocolate denso IND + 1 Clásico MED', image: '', order_count: 59, active: true },
  { id: 'combo_12', name: '2 Clásico MED', image: '', order_count: 59, active: true },
  { id: 'combo_13', name: '2 Clásico IND', image: '', order_count: 50, active: true },
  { id: 'combo_14', name: '1 Chocolate denso GRN', image: '', order_count: 48, active: true },
  { id: 'combo_15', name: '1 Chocolate denso Pequeño', image: '', order_count: 44, active: true },
  { id: 'combo_16', name: '1 Chocolate denso MED + 1 Clásico IND', image: '', order_count: 33, active: true },
  { id: 'combo_17', name: '2 Chocolate denso MED', image: '', order_count: 31, active: true },
  { id: 'combo_18', name: '1 Clásico IND + 1 Clásico MED', image: '', order_count: 31, active: true },
  { id: 'combo_19', name: '1 Chocolate denso Pequeño + 1 Clásico Pequeño', image: '', order_count: 19, active: true },
  { id: 'combo_20', name: '1 Clásico Grande', image: '', order_count: 11, active: true },
];

const DEFAULT_SOCIAL_SHARE = {
  title: "Lubo's Tiramisú | Auténtico Tiramisú Artesanal en Maracay",
  description: "Pide tu tiramisú artesanal favorito en Maracay con delivery rápido en tiempo real o pickup.",
  image: "https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=1200&auto=format&fit=crop&q=80",
  updated_at: 0,
};

let cachedSalesWebConfigMemory: { data: Record<string, any>; expiresAt: number } | null = null;

// ── CUSTOMER PAGE VISITS & FUNNEL COUNTER (Ultra-economical: in-memory O(1) + debounced DB/file flush) ──
interface PageVisitsEntry {
  sales: number;
  tracking: number;
  cart_started?: number;
  details_reached?: number;
  payment_reached?: number;
}
const PAGE_VISITS_FILE = path.join(process.cwd(), 'page_visits.json');
let pageVisitsMemory: Record<string, PageVisitsEntry> | null = null;
let pageVisitsLoadPromise: Promise<Record<string, PageVisitsEntry>> | null = null;
let pageVisitsFlushTimer: ReturnType<typeof setTimeout> | null = null;

async function ensurePageVisitsLoaded(): Promise<Record<string, PageVisitsEntry>> {
  if (pageVisitsMemory) return pageVisitsMemory;
  if (pageVisitsLoadPromise) return pageVisitsLoadPromise;

  pageVisitsLoadPromise = (async () => {
    const merged: Record<string, PageVisitsEntry> = {};

    // 1. Read local fallback file if present
    if (fs.existsSync(PAGE_VISITS_FILE)) {
      try {
        const raw = JSON.parse(fs.readFileSync(PAGE_VISITS_FILE, 'utf-8'));
        if (raw && typeof raw === 'object') {
          for (const [dateKey, val] of Object.entries(raw)) {
            if (val && typeof val === 'object') {
              merged[dateKey] = {
                sales: Math.max(0, Number((val as any).sales) || 0),
                tracking: Math.max(0, Number((val as any).tracking) || 0),
                cart_started: Math.max(0, Number((val as any).cart_started) || 0),
                payment_reached: Math.max(0, Number((val as any).payment_reached) || 0),
              };
            }
          }
        }
      } catch {}
    }

    // 2. Read from AppSettings row 'page_visits'
    try {
      const row = await prisma.appSettings.findUnique({
        where: { key: 'page_visits' },
        select: { sales_web_config: true },
      });
      const dbData = row?.sales_web_config;
      if (dbData && typeof dbData === 'object') {
        for (const [dateKey, val] of Object.entries(dbData as Record<string, any>)) {
          if (val && typeof val === 'object') {
            const cur = merged[dateKey] || { sales: 0, tracking: 0, cart_started: 0, payment_reached: 0 };
            merged[dateKey] = {
              sales: Math.max(cur.sales, Number(val.sales) || 0),
              tracking: Math.max(cur.tracking, Number(val.tracking) || 0),
              cart_started: Math.max(cur.cart_started || 0, Number(val.cart_started) || 0),
              payment_reached: Math.max(cur.payment_reached || 0, Number(val.payment_reached) || 0),
            };
          }
        }
      }
    } catch (err) {
      console.warn('[PageVisits] Fallback to local memory/file:', err);
    }

    pageVisitsMemory = merged;
    pageVisitsLoadPromise = null;
    return merged;
  })();

  return pageVisitsLoadPromise;
}

function schedulePageVisitsFlush() {
  if (pageVisitsFlushTimer) return;
  pageVisitsFlushTimer = setTimeout(async () => {
    pageVisitsFlushTimer = null;
    if (!pageVisitsMemory) return;
    const snapshot = { ...pageVisitsMemory };
    try {
      fs.writeFileSync(PAGE_VISITS_FILE, JSON.stringify(snapshot, null, 2), 'utf-8');
    } catch {}
    try {
      await runWithDbPriority('low', () =>
        prisma.appSettings.upsert({
          where: { key: 'page_visits' },
          update: { sales_web_config: snapshot },
          create: { key: 'page_visits', sales_web_config: snapshot },
        })
      );
    } catch (err) {
      console.warn('[PageVisits] Error flushing to DB:', err);
    }
  }, 15000);
}

async function recordCustomerPageVisit(pageType: 'sales' | 'tracking') {
  try {
    const store = await ensurePageVisitsLoaded();
    const todayStr = getVeTodayStr();
    const current = store[todayStr] || { sales: 0, tracking: 0, cart_started: 0, payment_reached: 0 };
    if (pageType === 'sales') {
      current.sales = (current.sales || 0) + 1;
    } else {
      current.tracking = (current.tracking || 0) + 1;
    }
    store[todayStr] = current;
    schedulePageVisitsFlush();
    broadcastEvent('page_visits_updated', {
      date: todayStr,
      sales: current.sales,
      tracking: current.tracking,
      cart_started: current.cart_started || 0,
      details_reached: current.details_reached || 0,
      payment_reached: current.payment_reached || 0,
      total: current.sales + current.tracking,
    });
  } catch (err) {
    console.warn('[PageVisits] Error recording visit:', err);
  }
}

async function recordCustomerWebEvent(event: 'cart_started' | 'details_reached' | 'payment_reached') {
  try {
    const store = await ensurePageVisitsLoaded();
    const todayStr = getVeTodayStr();
    const current = store[todayStr] || { sales: 0, tracking: 0, cart_started: 0, details_reached: 0, payment_reached: 0 };
    if (event === 'cart_started') {
      current.cart_started = (current.cart_started || 0) + 1;
    } else if (event === 'details_reached') {
      current.details_reached = (current.details_reached || 0) + 1;
    } else if (event === 'payment_reached') {
      current.payment_reached = (current.payment_reached || 0) + 1;
    }
    store[todayStr] = current;
    schedulePageVisitsFlush();
    broadcastEvent('page_visits_updated', {
      date: todayStr,
      sales: current.sales,
      tracking: current.tracking,
      cart_started: current.cart_started || 0,
      details_reached: current.details_reached || 0,
      payment_reached: current.payment_reached || 0,
      total: current.sales + current.tracking,
    });
  } catch (err) {
    console.warn('[PageVisits] Error recording web event:', err);
  }
}

async function getPageVisitsStats(startDateStr: string, endDateStr: string) {
  const store = await ensurePageVisitsLoaded();
  let sales_visits = 0;
  let tracking_visits = 0;
  let cart_started = 0;
  let details_reached = 0;
  let payment_reached = 0;
  const daily: Array<{
    date: string;
    sales_visits: number;
    tracking_visits: number;
    cart_started: number;
    details_reached: number;
    payment_reached: number;
    total_visits: number;
  }> = [];

  const validStart = startDateStr && !isNaN(new Date(`${startDateStr}T00:00:00.000Z`).getTime());
  const validEnd = endDateStr && !isNaN(new Date(`${endDateStr}T00:00:00.000Z`).getTime());

  if (validStart && validEnd) {
    const curDate = new Date(`${startDateStr}T00:00:00.000Z`);
    const endDate = new Date(`${endDateStr}T00:00:00.000Z`);
    while (curDate <= endDate) {
      const dStr = curDate.toISOString().substring(0, 10);
      const entry = store[dStr] || { sales: 0, tracking: 0, cart_started: 0, details_reached: 0, payment_reached: 0 };
      const s = Number(entry.sales) || 0;
      const t = Number(entry.tracking) || 0;
      const c = Number(entry.cart_started) || 0;
      const d = Number(entry.details_reached) || 0;
      const p = Number(entry.payment_reached) || 0;
      sales_visits += s;
      tracking_visits += t;
      cart_started += c;
      details_reached += d;
      payment_reached += p;
      daily.push({
        date: dStr,
        sales_visits: s,
        tracking_visits: t,
        cart_started: c,
        details_reached: d,
        payment_reached: p,
        total_visits: s + t,
      });
      curDate.setDate(curDate.getDate() + 1);
    }
  } else {
    const sortedDates = Object.keys(store).sort();
    for (const dStr of sortedDates) {
      if (startDateStr && dStr < startDateStr) continue;
      if (endDateStr && dStr > endDateStr) continue;
      const entry = store[dStr] || { sales: 0, tracking: 0, cart_started: 0, details_reached: 0, payment_reached: 0 };
      const s = Number(entry.sales) || 0;
      const t = Number(entry.tracking) || 0;
      const c = Number(entry.cart_started) || 0;
      const d = Number(entry.details_reached) || 0;
      const p = Number(entry.payment_reached) || 0;
      sales_visits += s;
      tracking_visits += t;
      cart_started += c;
      details_reached += d;
      payment_reached += p;
      daily.push({
        date: dStr,
        sales_visits: s,
        tracking_visits: t,
        cart_started: c,
        details_reached: d,
        payment_reached: p,
        total_visits: s + t,
      });
    }
  }

  return {
    sales_visits,
    tracking_visits,
    cart_started,
    details_reached,
    payment_reached,
    total_visits: sales_visits + tracking_visits,
    daily,
  };
}

function replaceCacaoDensoText(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text
    .replace(/CACAO\s+DENSO/g, 'CHOCOLATE DENSO')
    .replace(/Cacao\s+Denso/g, 'Chocolate Denso')
    .replace(/Cacao\s+denso/g, 'Chocolate denso')
    .replace(/cacao\s+denso/gi, 'Chocolate denso');
}

function sanitizeCacaoDensoInValue(val: any): { value: any; changed: boolean } {
  if (typeof val === 'string') {
    // Skip base64 data URLs and huge strings so regex never scans megabytes of image data
    if (val.length > 500 || val.startsWith('data:')) {
      return { value: val, changed: false };
    }
    if (/cacao\s+denso/i.test(val)) {
      const next = replaceCacaoDensoText(val);
      return { value: next, changed: next !== val };
    }
    return { value: val, changed: false };
  }
  if (Array.isArray(val)) {
    let anyChanged = false;
    const nextArr = val.map((item) => {
      const res = sanitizeCacaoDensoInValue(item);
      if (res.changed) anyChanged = true;
      return res.value;
    });
    return { value: anyChanged ? nextArr : val, changed: anyChanged };
  }
  if (val && typeof val === 'object') {
    let anyChanged = false;
    const nextObj: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      const nextKey = /cacao\s+denso/i.test(k) ? replaceCacaoDensoText(k) : k;
      if (nextKey !== k) anyChanged = true;
      const res = sanitizeCacaoDensoInValue(v);
      if (res.changed) anyChanged = true;
      nextObj[nextKey] = res.value;
    }
    return { value: anyChanged ? nextObj : val, changed: anyChanged };
  }
  return { value: val, changed: false };
}

let salesWebConfigInFlightPromise: Promise<Record<string, any>> | null = null;

async function getPersistedSalesWebConfig(): Promise<Record<string, any>> {
  const now = Date.now();
  if (cachedSalesWebConfigMemory && cachedSalesWebConfigMemory.expiresAt > now) {
    return cachedSalesWebConfigMemory.data;
  }
  if (salesWebConfigInFlightPromise) {
    return salesWebConfigInFlightPromise;
  }

  salesWebConfigInFlightPromise = (async () => {
    let resultConfig: Record<string, any> = {};
    try {
      const settings = await prisma.appSettings.findUnique({
        where: { key: 'app_settings' },
        select: { sales_web_config: true },
      });
      if (settings?.sales_web_config && typeof settings.sales_web_config === 'object' && Object.keys(settings.sales_web_config).length > 0) {
        resultConfig = settings.sales_web_config as Record<string, any>;
      }
    } catch (err) {
      console.warn('[SalesWebConfig] Fallback to file/memory:', err);
    }

    if (Object.keys(resultConfig).length === 0 && fs.existsSync(SALES_WEB_CONFIG_FILE)) {
      try {
        const data = JSON.parse(fs.readFileSync(SALES_WEB_CONFIG_FILE, 'utf-8'));
        if (data && typeof data === 'object') resultConfig = data;
      } catch {}
    }

    if (!Array.isArray(resultConfig.order_combinations) && !Array.isArray(resultConfig.combinations)) {
      resultConfig.order_combinations = DEFAULT_ORDER_COMBINATIONS;
      resultConfig.combinations = DEFAULT_ORDER_COMBINATIONS;
    }

    if (!resultConfig.social_share || typeof resultConfig.social_share !== 'object') {
      resultConfig.social_share = { ...DEFAULT_SOCIAL_SHARE };
    } else {
      resultConfig.social_share = {
        title: String(resultConfig.social_share.title || DEFAULT_SOCIAL_SHARE.title).trim(),
        description: String(resultConfig.social_share.description || DEFAULT_SOCIAL_SHARE.description).trim(),
        image: String(resultConfig.social_share.image ?? DEFAULT_SOCIAL_SHARE.image).trim(),
        updated_at: Number(resultConfig.social_share.updated_at || 0),
      };
    }

    const sanitized = sanitizeCacaoDensoInValue(resultConfig);
    if (sanitized.changed) {
      resultConfig = sanitized.value;
      void prisma.appSettings
        .upsert({
          where: { key: 'app_settings' },
          update: { sales_web_config: resultConfig },
          create: { key: 'app_settings', sales_web_config: resultConfig },
        })
        .catch(() => {});
      try {
        fs.writeFileSync(SALES_WEB_CONFIG_FILE, JSON.stringify(resultConfig, null, 2), 'utf-8');
      } catch {}
    }

    cachedSalesWebConfigMemory = { data: resultConfig, expiresAt: Date.now() + 1800000 };
    return resultConfig;
  })().finally(() => {
    salesWebConfigInFlightPromise = null;
  });

  return salesWebConfigInFlightPromise;
}

async function savePersistedSalesWebConfig(config: Record<string, any>): Promise<Record<string, any>> {
  const sanitized = sanitizeCacaoDensoInValue(config);
  const { value: uploadedConfig } = await uploadNestedBase64Images(
    sanitized.value,
    'sales-web',
    'web'
  );
  const finalConfig = uploadedConfig;
  // Mutate input reference so callers using `data` after awaiting receive the public URLs immediately
  if (config && typeof config === 'object') {
    for (const k of Object.keys(finalConfig)) {
      config[k] = finalConfig[k];
    }
  }
  publicStoreInfoCache = null;
  cachedSalesWebConfigMemory = { data: finalConfig, expiresAt: Date.now() + 1800000 };
  try {
    await prisma.appSettings.upsert({
      where: { key: 'app_settings' },
      update: { sales_web_config: finalConfig },
      create: { key: 'app_settings', sales_web_config: finalConfig },
    });
  } catch (err) {
    console.error('[SalesWebConfig] Error saving to PostgreSQL:', err);
  }

  try {
    fs.writeFileSync(SALES_WEB_CONFIG_FILE, JSON.stringify(finalConfig, null, 2), 'utf-8');
  } catch {}

  void syncHistoricalOrderItemFlavorNames();
  return finalConfig;
}

// ── CANONICAL INTERNAL VS CUSTOMER WEB FLAVOR NAME RESOLUTION (0 EXTRA DB QUERIES) ──
const flavorCanonicalCache: {
  byId: Map<string, string>;
  byNorm: Map<string, string>;
  webById: Map<string, string>;
  webByNorm: Map<string, string>;
} = {
  byId: new Map(),
  byNorm: new Map(),
  webById: new Map(),
  webByNorm: new Map(),
};

function normalizeFlavorKeyForMatch(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bcacao\s+denso\b/g, 'chocolate denso')
    .replace(/\b(tiramisu|porcion|postre)\b/g, ' ')
    .replace(/\bindividual\b/g, 'pequeno')
    .replace(/\bind\b/g, 'pequeno')
    .replace(/\bpeq\b/g, 'pequeno')
    .replace(/\bmed\b/g, 'mediano')
    .replace(/\b(grd|grn)\b/g, 'grande')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripRedundantTiramisuPrefix(rawName: string): string {
  const clean = (rawName || '').trim();
  if (!clean) return clean;
  if (/^tiramis[uú]\s+/i.test(clean)) {
    const stripped = clean.replace(/^tiramis[uú]\s+/i, '').trim();
    if (stripped.length > 0) {
      return stripped.charAt(0).toUpperCase() + stripped.slice(1);
    }
  }
  return clean;
}

function refreshFlavorCanonicalCache(
  flavorsList?: Array<{ id: string; name: string }>,
  salesConfig?: Record<string, any> | null
) {
  if (!Array.isArray(flavorsList) || flavorsList.length === 0) return;
  const cfgMap = salesConfig || cachedSalesWebConfigMemory?.data || {};
  flavorCanonicalCache.byId.clear();
  flavorCanonicalCache.byNorm.clear();
  flavorCanonicalCache.webById.clear();
  flavorCanonicalCache.webByNorm.clear();

  for (const f of flavorsList) {
    if (!f || !f.name) continue;
    const internalName = f.name.trim();
    const cfg = cfgMap[f.id] || cfgMap[f.name] || {};
    const webTitle = String(cfg.web_title || internalName).trim();

    if (f.id) {
      flavorCanonicalCache.byId.set(f.id, internalName);
      flavorCanonicalCache.webById.set(f.id, webTitle);
    }

    const normInternal = normalizeFlavorKeyForMatch(internalName);
    if (normInternal) {
      flavorCanonicalCache.byNorm.set(normInternal, internalName);
      flavorCanonicalCache.webByNorm.set(normInternal, webTitle);
    }

    const normWeb = normalizeFlavorKeyForMatch(webTitle);
    if (normWeb) {
      flavorCanonicalCache.byNorm.set(normWeb, internalName);
      flavorCanonicalCache.webByNorm.set(normWeb, webTitle);
    }

    // Also index exact lowercase strings
    flavorCanonicalCache.byNorm.set(internalName.toLowerCase(), internalName);
    flavorCanonicalCache.byNorm.set(webTitle.toLowerCase(), internalName);
    flavorCanonicalCache.webByNorm.set(internalName.toLowerCase(), webTitle);
    flavorCanonicalCache.webByNorm.set(webTitle.toLowerCase(), webTitle);
  }
}

function resolveInternalFlavorName(
  flavorId?: string | null,
  rawName?: string | null,
  flavorsList?: Array<{ id: string; name: string }>,
  salesConfig?: Record<string, any> | null
): string {
  if (flavorsList && flavorsList.length > 0) {
    refreshFlavorCanonicalCache(flavorsList, salesConfig);
  }

  if (flavorId) {
    const byId = flavorCanonicalCache.byId.get(flavorId);
    if (byId) return byId;
  }

  const cleanRaw = String(rawName || '').trim();
  if (cleanRaw) {
    const byExact = flavorCanonicalCache.byNorm.get(cleanRaw.toLowerCase());
    if (byExact) return byExact;

    const normKey = normalizeFlavorKeyForMatch(cleanRaw);
    if (normKey) {
      const byNorm = flavorCanonicalCache.byNorm.get(normKey);
      if (byNorm) return byNorm;
    }

    return stripRedundantTiramisuPrefix(cleanRaw);
  }

  return 'Sin sabor';
}

function resolveCustomerWebFlavorName(
  flavorId?: string | null,
  rawName?: string | null,
  flavorsList?: Array<{ id: string; name: string }>,
  salesConfig?: Record<string, any> | null
): string {
  if (flavorsList && flavorsList.length > 0) {
    refreshFlavorCanonicalCache(flavorsList, salesConfig);
  }

  if (flavorId) {
    const byId = flavorCanonicalCache.webById.get(flavorId);
    if (byId) return byId;
  }

  const cleanRaw = String(rawName || '').trim();
  if (cleanRaw) {
    const byExact = flavorCanonicalCache.webByNorm.get(cleanRaw.toLowerCase());
    if (byExact) return byExact;

    const normKey = normalizeFlavorKeyForMatch(cleanRaw);
    if (normKey) {
      const byNorm = flavorCanonicalCache.webByNorm.get(normKey);
      if (byNorm) return byNorm;
    }

    return cleanRaw;
  }

  return 'Tiramisú';
}

// Register canonicalizer so formatOrder() automatically unifies flavor names across the entire internal app
registerFlavorNameCanonicalizer((flavorId, flavorName) =>
  resolveInternalFlavorName(flavorId, flavorName)
);

async function migrateCacaoDensoToChocolateDensoInDb() {
  try {
    let anyDbChanged = false;

    // 1. Flavors table
    const allFlavors = await prisma.flavor.findMany({
      select: { id: true, name: true, description: true },
    });
    for (const fl of allFlavors) {
      const nextName = replaceCacaoDensoText(fl.name || '');
      const nextDesc = fl.description ? replaceCacaoDensoText(fl.description) : fl.description;
      if (nextName !== fl.name || nextDesc !== fl.description) {
        await prisma.flavor.update({
          where: { id: fl.id },
          data: { name: nextName, description: nextDesc },
        });
        anyDbChanged = true;
      }
    }

    // 2. StockMovement table
    const stockMovs = await prisma.stockMovement.findMany({
      where: {
        OR: [
          { flavor_name: { contains: 'cacao denso', mode: 'insensitive' } },
          { description: { contains: 'cacao denso', mode: 'insensitive' } },
        ],
      },
      select: { id: true, flavor_name: true, description: true },
    });
    for (const sm of stockMovs) {
      const nextFlavorName = replaceCacaoDensoText(sm.flavor_name || '');
      const nextDesc = replaceCacaoDensoText(sm.description || '');
      if (nextFlavorName !== sm.flavor_name || nextDesc !== sm.description) {
        await prisma.stockMovement.update({
          where: { id: sm.id },
          data: { flavor_name: nextFlavorName, description: nextDesc },
        });
        anyDbChanged = true;
      }
    }

    // 3. Recipe table
    const recipes = await prisma.recipe.findMany({
      where: {
        OR: [
          { name: { contains: 'cacao denso', mode: 'insensitive' } },
          { flavor_name: { contains: 'cacao denso', mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, flavor_name: true },
    });
    for (const r of recipes) {
      const nextName = replaceCacaoDensoText(r.name || '');
      const nextFlavorName = r.flavor_name ? replaceCacaoDensoText(r.flavor_name) : r.flavor_name;
      if (nextName !== r.name || nextFlavorName !== r.flavor_name) {
        await prisma.recipe.update({
          where: { id: r.id },
          data: { name: nextName, flavor_name: nextFlavorName },
        });
        anyDbChanged = true;
      }
    }

    // 4. ProductionFormula table
    const formulas = await prisma.productionFormula.findMany({
      select: { id: true, name: true, flavors: true },
    });
    for (const pf of formulas) {
      const nextName = replaceCacaoDensoText(pf.name || '');
      const sanitizedFlavors = sanitizeCacaoDensoInValue(pf.flavors);
      if (nextName !== pf.name || sanitizedFlavors.changed) {
        await prisma.productionFormula.update({
          where: { id: pf.id },
          data: { name: nextName, flavors: sanitizedFlavors.value },
        });
        anyDbChanged = true;
      }
    }

    // 5. DailyProduction table
    const dailyProds = await prisma.dailyProduction.findMany({
      select: { id: true, preparations: true, products_yield: true, notes: true },
    });
    for (const dp of dailyProds) {
      const sanPrep = sanitizeCacaoDensoInValue(dp.preparations);
      const sanYield = sanitizeCacaoDensoInValue(dp.products_yield);
      const nextNotes = dp.notes ? replaceCacaoDensoText(dp.notes) : dp.notes;
      if (sanPrep.changed || sanYield.changed || nextNotes !== dp.notes) {
        await prisma.dailyProduction.update({
          where: { id: dp.id },
          data: {
            preparations: sanPrep.value,
            products_yield: sanYield.value,
            notes: nextNotes,
          },
        });
        anyDbChanged = true;
      }
    }

    // 6. OrderItem direct fallback for any unlinked items containing "cacao denso"
    const cacaoOrderItems = await prisma.orderItem.findMany({
      where: { flavor_name: { contains: 'cacao denso', mode: 'insensitive' } },
      select: { flavor_name: true },
      distinct: ['flavor_name'],
    });
    for (const oi of cacaoOrderItems) {
      if (oi.flavor_name) {
        const nextName = replaceCacaoDensoText(oi.flavor_name);
        if (nextName !== oi.flavor_name) {
          await prisma.orderItem.updateMany({
            where: { flavor_name: oi.flavor_name },
            data: { flavor_name: nextName },
          });
          anyDbChanged = true;
        }
      }
    }

    if (anyDbChanged) {
      publicStoreInfoCache = null;
      recordsCache = null;
    }
  } catch (err) {
    console.warn('[CacaoDensoMigration] Non-fatal error migrating Cacao denso -> Chocolate denso:', err);
  }
}

async function syncHistoricalOrderItemFlavorNames() {
  return runWithDbPriority('low', async () => {
    try {
      await migrateCacaoDensoToChocolateDensoInDb();

      const [flavors, salesWebConfig] = await Promise.all([
        prisma.flavor.findMany({ select: { id: true, name: true } }),
        getPersistedSalesWebConfig(),
      ]);
      refreshFlavorCanonicalCache(flavors, salesWebConfig);

      // 1. Update any OrderItem linked by flavor_id whose flavor_name differs from the official internal flavor.name
      for (const f of flavors) {
        const internalName = (f.name || '').trim();
        if (!f.id || !internalName) continue;
        await prisma.orderItem.updateMany({
          where: {
            flavor_id: f.id,
            NOT: { flavor_name: internalName },
          },
          data: { flavor_name: internalName },
        });
      }

      // 2. Also check distinct flavor_name values in OrderItem that might use web_title or "Tiramisú ..." prefix
      const allItems = await prisma.orderItem.findMany({
        select: { flavor_id: true, flavor_name: true },
      });
      const distinctRawNames = new Set<string>();
      for (const it of allItems) {
        if (it.flavor_name) distinctRawNames.add(it.flavor_name);
      }
      for (const rName of distinctRawNames) {
        const canonical = resolveInternalFlavorName(null, rName, flavors, salesWebConfig);
        if (canonical && canonical !== 'Sin sabor' && canonical !== rName) {
          await prisma.orderItem.updateMany({
            where: { flavor_name: rName },
            data: { flavor_name: canonical },
          });
        }
      }
      publicStoreInfoCache = null;
      recordsCache = null;
    } catch (err) {
      console.warn('[FlavorCanonicalSync] Non-fatal error syncing order item flavor names:', err);
    }
  });
}

app.get('/api/sales-web/config', async (_req: Request, res: Response) => {
  try {
    const data = await getPersistedSalesWebConfig();
    const banners = Array.isArray(data.__banners)
      ? data.__banners
      : Array.isArray(data.banners)
      ? data.banners
      : [];
    const social_share = data.social_share || DEFAULT_SOCIAL_SHARE;
    const carousels = Array.isArray(data.carousels) ? data.carousels : [];
    return res.json({ success: true, config: data, banners, social_share, carousels });
  } catch (err: any) {
    res.json({ success: true, config: { __banners: [], social_share: DEFAULT_SOCIAL_SHARE, carousels: [] }, banners: [], social_share: DEFAULT_SOCIAL_SHARE, carousels: [] });
  }
});

app.put('/api/sales-web/config', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { config, banners, order_combinations, combinations, social_share, carousels } = req.body || {};
    if (typeof config === 'object' && config !== null) {
      const existingData = await getPersistedSalesWebConfig();
      const mergedConfig = { ...existingData, ...config };
      if (Array.isArray(banners)) {
        mergedConfig.__banners = banners;
        mergedConfig.banners = banners;
      } else if (!mergedConfig.__banners && existingData.__banners) {
        mergedConfig.__banners = existingData.__banners;
      }

      const combosToSave = Array.isArray(order_combinations)
        ? order_combinations
        : (Array.isArray(combinations) ? combinations : null);

      if (combosToSave) {
        mergedConfig.order_combinations = combosToSave;
        mergedConfig.combinations = combosToSave;
      }

      if (Array.isArray(carousels)) {
        mergedConfig.carousels = carousels;
      }

      if (social_share && typeof social_share === 'object') {
        mergedConfig.social_share = {
          title: String(social_share.title ?? existingData.social_share?.title ?? DEFAULT_SOCIAL_SHARE.title).trim(),
          description: String(social_share.description ?? existingData.social_share?.description ?? DEFAULT_SOCIAL_SHARE.description).trim(),
          image: String(social_share.image ?? existingData.social_share?.image ?? DEFAULT_SOCIAL_SHARE.image).trim(),
          updated_at: Date.now(),
        };
      }

      await savePersistedSalesWebConfig(mergedConfig);
      broadcastEvent('sales_web_updated', mergedConfig);
      res.json({
        success: true,
        config: mergedConfig,
        banners: mergedConfig.__banners || DEFAULT_SALES_BANNERS,
        combinations: mergedConfig.order_combinations || [],
        social_share: mergedConfig.social_share || DEFAULT_SOCIAL_SHARE,
        carousels: mergedConfig.carousels || [],
      });
    } else {
      res.status(400).json({ detail: 'Configuración inválida' });
    }
  } catch (err: any) {
    console.error('Error saving sales web config:', err);
    res.status(500).json({ detail: 'Error al guardar configuración de web de ventas' });
  }
});

app.put('/api/sales-web/carousels', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { carousels } = req.body || {};
    if (!Array.isArray(carousels)) {
      return res.status(400).json({ detail: 'Formato inválido: carousels debe ser una lista' });
    }
    const data = await getPersistedSalesWebConfig();
    data.carousels = carousels;
    await savePersistedSalesWebConfig(data);
    broadcastEvent('sales_web_updated', data);
    res.json({ success: true, carousels });
  } catch (err: any) {
    console.error('Error saving sales web carousels:', err);
    res.status(500).json({ detail: 'Error al guardar carruseles de la web de ventas' });
  }
});

app.put('/api/sales-web/social-share', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { title, description, image } = req.body || {};
    const existingData = await getPersistedSalesWebConfig();
    const updatedSocial = {
      title: String(title ?? existingData.social_share?.title ?? DEFAULT_SOCIAL_SHARE.title).trim() || DEFAULT_SOCIAL_SHARE.title,
      description: String(description ?? existingData.social_share?.description ?? DEFAULT_SOCIAL_SHARE.description).trim() || DEFAULT_SOCIAL_SHARE.description,
      image: String(image ?? existingData.social_share?.image ?? DEFAULT_SOCIAL_SHARE.image).trim(),
      updated_at: Date.now(),
    };
    existingData.social_share = updatedSocial;
    await savePersistedSalesWebConfig(existingData);
    broadcastEvent('sales_web_updated', existingData);
    res.json({ success: true, social_share: updatedSocial });
  } catch (err: any) {
    console.error('Error saving social share config:', err);
    res.status(500).json({ detail: 'Error al guardar configuración de compartir en redes sociales' });
  }
});

// Public OG Image endpoint so base64 uploaded images or external URLs work reliably on WhatsApp, Instagram, Facebook, X, Telegram
const servePublicOgImage = async (_req: Request, res: Response) => {
  try {
    const data = await getPersistedSalesWebConfig();
    const rawImg = String(
      data?.social_share?.image ||
      data?.__banners?.[0]?.image ||
      DEFAULT_SOCIAL_SHARE.image
    ).trim();

    if (rawImg.startsWith('data:image/')) {
      const matches = rawImg.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (matches && matches[1] && matches[2]) {
        const mimeType = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(buffer);
        return;
      }
    }

    if (rawImg.startsWith('http://') || rawImg.startsWith('https://')) {
      res.redirect(302, rawImg);
      return;
    }

    res.redirect(302, DEFAULT_SOCIAL_SHARE.image);
  } catch (err) {
    res.redirect(302, DEFAULT_SOCIAL_SHARE.image);
  }
};

app.get('/api/public/og-image.jpg', servePublicOgImage);
app.get('/api/public/og-image', servePublicOgImage);

// Dedicated Banners endpoints
app.get('/api/sales-web/banners', async (_req: Request, res: Response) => {
  try {
    const data = await getPersistedSalesWebConfig();
    const banners = data.__banners || data.banners || DEFAULT_SALES_BANNERS;
    res.json({ success: true, banners });
  } catch (err: any) {
    res.json({ success: true, banners: DEFAULT_SALES_BANNERS });
  }
});

app.put('/api/sales-web/banners', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { banners } = req.body || {};
    if (!Array.isArray(banners)) {
      res.status(400).json({ detail: 'Lista de banners inválida' });
      return;
    }
    const data = await getPersistedSalesWebConfig();
    data.__banners = banners;
    data.banners = banners;
    await savePersistedSalesWebConfig(data);
    broadcastEvent('sales_web_updated', data);
    res.json({ success: true, banners });
  } catch (err: any) {
    console.error('Error saving sales banners:', err);
    res.status(500).json({ detail: 'Error al guardar banners' });
  }
});

// Dedicated Combinations endpoints
app.get('/api/sales-web/combinations', async (_req: Request, res: Response) => {
  try {
    const data = await getPersistedSalesWebConfig();
    const combinations = data.order_combinations || data.combinations || [];
    res.json({ success: true, combinations });
  } catch (err: any) {
    res.json({ success: true, combinations: [] });
  }
});

app.put('/api/sales-web/combinations', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { combinations, order_combinations } = req.body || {};
    const combos = Array.isArray(combinations) ? combinations : (Array.isArray(order_combinations) ? order_combinations : null);
    if (!combos) {
      res.status(400).json({ detail: 'Lista de combinaciones inválida' });
      return;
    }
    const data = await getPersistedSalesWebConfig();
    data.order_combinations = combos;
    data.combinations = combos;
    await savePersistedSalesWebConfig(data);
    broadcastEvent('sales_web_updated', data);
    res.json({ success: true, combinations: combos });
  } catch (err: any) {
    console.error('Error saving combinations:', err);
    res.status(500).json({ detail: 'Error al guardar combinaciones: ' + (err.message || '') });
  }
});

// Individual combination update endpoint for instant atomic saving
app.put('/api/sales-web/combinations/:id', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updates = req.body || {};
    const data = await getPersistedSalesWebConfig();
    let combos = [...(data.order_combinations || data.combinations || [])];
    let found = false;
    combos = combos.map((c: any) => {
      if (c && c.id === id) {
        found = true;
        return { ...c, ...updates };
      }
      return c;
    });

    if (!found) {
      combos.unshift({ id, ...updates });
    }

    data.order_combinations = combos;
    data.combinations = combos;
    await savePersistedSalesWebConfig(data);
    broadcastEvent('sales_web_updated', data);
    res.json({ success: true, combination: combos.find((c: any) => c.id === id), combinations: combos });
  } catch (err: any) {
    console.error('Error updating single combination:', err);
    res.status(500).json({ detail: 'Error al actualizar combinación' });
  }
});

// Direct photo upload endpoint for combinations
app.post('/api/sales-web/upload-combination-photo', requireRoles('admin', 'operador'), async (req: Request, res: Response) => {
  try {
    const { combination_id, image, name, items } = req.body || {};
    if (!combination_id) {
      res.status(400).json({ detail: 'combination_id es requerido' });
      return;
    }
    if (typeof image !== 'string' || !image) {
      res.status(400).json({ detail: 'image es requerida' });
      return;
    }

    const data = await getPersistedSalesWebConfig();
    let combos = [...(data.order_combinations || data.combinations || [])];
    let found = false;
    combos = combos.map((c: any) => {
      if (c && c.id === combination_id) {
        found = true;
        return {
          ...c,
          image,
          ...(name !== undefined ? { name } : {}),
          ...(items && typeof items === 'object' ? { items } : {}),
        };
      }
      return c;
    });

    if (!found) {
      combos.unshift({
        id: combination_id,
        name: name || 'Nueva Combinación',
        ...(items && typeof items === 'object' ? { items } : {}),
        image,
        active: true,
      });
    }

    data.order_combinations = combos;
    data.combinations = combos;
    await savePersistedSalesWebConfig(data);
    broadcastEvent('sales_web_updated', data);

    const savedCombo = combos.find((c: any) => c.id === combination_id);
    res.json({ success: true, combination: savedCombo, combinations: combos });
  } catch (err: any) {
    console.error('Error uploading combination photo:', err);
    res.status(500).json({ detail: 'Error al guardar foto de la combinación' });
  }
});

// History combinations analysis endpoint
app.get('/api/sales-web/history-combinations', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    const [orders, flavors, salesWebConfig] = await Promise.all([
      prisma.order.findMany({ include: { items: true } }),
      prisma.flavor.findMany({ orderBy: [{ sort_order: 'asc' }, { name: 'asc' }] }),
      getPersistedSalesWebConfig(),
    ]);

    const norm = (s: string) =>
      (s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\b(tiramisu|porcion)\b/g, ' ')
        .replace(/\bind\b/g, 'pequeno')
        .replace(/\bmed\b/g, 'mediano')
        .replace(/\b(grd|grn)\b/g, 'grande')
        .replace(/[^a-z0-9]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const getWebTitle = (f: any) => {
      const cfg = salesWebConfig[f.id] || salesWebConfig[f.name] || {};
      return (cfg.web_title || f.name || 'Tiramisú').trim();
    };

    const resolveFlavor = (flavorId?: string, flavorName?: string) => {
      if (flavorId) {
        const byId = flavors.find((f) => f.id === flavorId);
        if (byId) return byId;
      }
      if (flavorName) {
        const targetNorm = norm(flavorName);
        const byNorm = flavors.find(
          (f) => norm(f.name) === targetNorm || norm(getWebTitle(f)) === targetNorm
        );
        if (byNorm) return byNorm;
      }
      return null;
    };

    const comboMap: Record<string, { name: string; count: number; itemsSummary: string; items: Record<string, number> }> = {};
    for (const o of orders) {
      if (!o.items || o.items.length === 0) continue;
      const itemsById: Record<string, number> = {};
      let allMatched = true;
      for (const it of o.items) {
        const qty = Number(it.quantity) || 1;
        if (qty <= 0) continue;
        const matchedFlavor = resolveFlavor(it.flavor_id, it.flavor_name);
        if (matchedFlavor) {
          itemsById[matchedFlavor.id] = (itemsById[matchedFlavor.id] || 0) + qty;
        } else {
          allMatched = false;
        }
      }

      if (!allMatched || Object.keys(itemsById).length === 0) continue;

      const keyParts = flavors
        .filter((f) => itemsById[f.id] > 0)
        .map((f) => `${itemsById[f.id]} ${getWebTitle(f)}`);
      const key = keyParts.join(' + ');
      if (!key) continue;

      if (!comboMap[key]) {
        comboMap[key] = { name: key, count: 0, itemsSummary: key, items: itemsById };
      }
      comboMap[key].count++;
    }
    const sorted = Object.values(comboMap).sort((a, b) => b.count - a.count);
    res.json({ success: true, totalOrders: orders.length, combinations: sorted });
  } catch (err: any) {
    console.error('Error analyzing history combinations:', err);
    res.status(500).json({ detail: 'Error al analizar combinaciones' });
  }
});

app.get('/api/public/banners', async (_req: Request, res: Response) => {
  try {
    const data = await getPersistedSalesWebConfig();
    const rawBanners = data.__banners || data.banners || [];
    const activeBanners = Array.isArray(rawBanners)
      ? rawBanners.filter((b: any) => b && b.active !== false)
      : [];
    res.json({ success: true, banners: activeBanners });
  } catch {
    res.json({ success: true, banners: [] });
  }
});

const MAX_SCHEDULED_DELIVERIES_PER_SLOT = 5;

function getVeSlotTime24(hour: number, minute: number): string {
  const slotMin = minute >= 30 ? '30' : '00';
  return `${String(hour).padStart(2, '0')}:${slotMin}`;
}

async function getScheduledDeliverySlotCounts(): Promise<Record<string, Record<string, number>>> {
  const todayStr = getVeTodayStr();
  const { startUtc } = getVeStartAndEndUtc(todayStr);
  const scheduledOrders = await prisma.order.findMany({
    where: {
      order_type: 'delivery',
      is_quote: false,
      status: { notIn: ['cancelado', 'cotizacion'] },
      scheduled_for: { gte: startUtc.toISOString() },
    },
    select: {
      scheduled_for: true,
    },
  });

  const counts: Record<string, Record<string, number>> = {};
  for (const o of scheduledOrders) {
    if (!o.scheduled_for) continue;
    const parts = getVeDateTimeParts(o.scheduled_for);
    const slot24 = getVeSlotTime24(parts.hour, parts.minute);
    if (!counts[parts.dateStr]) counts[parts.dateStr] = {};
    counts[parts.dateStr][slot24] = (counts[parts.dateStr][slot24] || 0) + 1;
  }
  return counts;
}

app.post('/api/public/web-event', async (req: Request, res: Response) => {
  try {
    let event = req.body?.event;
    if (!event && typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body);
        event = parsed.event;
      } catch {}
    }
    if (event === 'cart_started' || event === 'details_reached' || event === 'payment_reached') {
      void recordCustomerWebEvent(event);
    }
  } catch {}
  res.json({ ok: true });
});

app.get('/api/public/store-info', async (req: Request, res: Response) => {
  try {
    if (req.query.visit === '1') {
      void recordCustomerPageVisit('sales');
    }
    const now = Date.now();
    if (publicStoreInfoCache && publicStoreInfoCache.expiresAt > now) {
      res.json(publicStoreInfoCache.data);
      return;
    }

    await ensureDefaultFinancialAccounts();
    const [settings, salesWebConfig, bankLogos, flavors, accounts, scheduledDeliveryCounts] = await Promise.all([
      getLightAppSettings(),
      getPersistedSalesWebConfig(),
      getBankLogosMap(),
      prisma.flavor.findMany({
        where: { available: true },
        orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
      }),
      prisma.financialAccount.findMany({
        where: { is_active: true },
      }),
      getScheduledDeliverySlotCounts(),
    ]);

    const schedule = getVenezuelaSchedule(settings);
    refreshFlavorCanonicalCache(flavors, salesWebConfig);

    const exchangeRate = settings?.exchange_rate_ves || 36.5;
    const centralPoint = {
      lat: settings?.central_point_lat || 10.2469,
      lng: settings?.central_point_lng || -67.5958,
    };

    const enrichedFlavors = flavors
      .filter((f) => {
        const cfg = salesWebConfig[f.id] || salesWebConfig[f.name];
        if (cfg && cfg.visible_on_web === false) return false;
        return true;
      })
      .map((f) => {
        const cfg = salesWebConfig[f.id] || salesWebConfig[f.name] || {};
        const isUnlimited = !!f.stock_unlimited;
        const stock = f.stock || 0;
        const isLowStock = !isUnlimited && stock <= 3 && stock > 0;
        const isSoldOut = !isUnlimited && stock <= 0;

        const fallbackImages = DEFAULT_FLAVOR_GALLERIES[f.name] || (f.image ? [f.image] : ['https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800&auto=format&fit=crop&q=80']);
        const images = Array.isArray(cfg.web_images) && cfg.web_images.length > 0
          ? cfg.web_images
          : fallbackImages;

        return {
          id: f.id,
          name: cfg.web_title || f.name,
          raw_name: f.name,
          price_usd: f.price_usd,
          price_ves: Math.round(f.price_usd * exchangeRate),
          stock: isUnlimited ? null : stock,
          stock_unlimited: isUnlimited,
          is_low_stock: isLowStock,
          is_sold_out: isSoldOut,
          stock_badge: isUnlimited ? 'Bajo pedido' : (isLowStock ? `¡Últimas ${stock} unidades!` : (isSoldOut ? 'Agotado por hoy' : null)),
          description: cfg.web_description || f.description || FLAVOR_DESCRIPTIONS[f.name] || 'Delicioso tiramisú artesanal elaborado con ingredientes italianos de primera calidad.',
          highlight_text: cfg.web_highlight || cfg.highlight_text || null,
          web_highlight: cfg.web_highlight || cfg.highlight_text || null,
          image: images[0],
          images: images.length > 1 ? images : undefined,
          visible_on_web: cfg.visible_on_web !== false,
        };
      });

    const pagoMovilAcc = accounts.find((a) => a.type === 'banco_ves') || {
      bank_name: 'Banesco (0134)',
      account_number: '0412-4563406',
      holder_id: 'V-19876543',
      holder_name: "Lubo's Tiramisú C.A.",
    };

    const binanceAcc = accounts.find((a) => a.type === 'binance_usdt') || {
      bank_name: 'Binance Pay',
      account_number: '52189342',
      holder_id: 'jhonnylubo9@gmail.com',
      holder_name: 'Jhonny Lubo',
    };

    const rawBanners = salesWebConfig.__banners || salesWebConfig.banners || [];
    const activeBanners = Array.isArray(rawBanners)
      ? rawBanners.filter((b: any) => b && b.active !== false)
      : [];

    const orderCombinations = salesWebConfig.order_combinations || salesWebConfig.combinations || [];

    const payload = {
      schedule,
      store_is_open: settings?.store_is_open ?? true,
      store_closed_reason: settings?.store_closed_reason || '',
      exchange_rate_ves: exchangeRate,
      central_point: centralPoint,
      banners: activeBanners,
      carousels: Array.isArray(salesWebConfig.carousels) ? salesWebConfig.carousels : [],
      order_combinations: orderCombinations,
      social_share: salesWebConfig.social_share || DEFAULT_SOCIAL_SHARE,
      whatsapp_phone: '584124563406',
      whatsapp_display: '+58 412-4563406',
      flavors: enrichedFlavors,
      bank_logos: bankLogos,
      scheduled_delivery_counts: scheduledDeliveryCounts,
      max_scheduled_deliveries_per_slot: MAX_SCHEDULED_DELIVERIES_PER_SLOT,
      payment_methods: {
        pago_movil: {
          bank_name: pagoMovilAcc.bank_name || 'Banco Exterior (0115)',
          phone: pagoMovilAcc.account_number || '04122079909',
          id_number: pagoMovilAcc.holder_id || '26534588',
          holder: '',
        },
        binance: {
          pay_id: binanceAcc.account_number || '52189342',
          email: binanceAcc.holder_id || 'jhonnylubo9@gmail.com',
          holder: binanceAcc.holder_name || 'Jhonny Lubo',
          currency: 'USDT',
        },
      },
    };

    publicStoreInfoCache = { data: payload, expiresAt: now + 300000 };
    res.json(payload);
  } catch (err: any) {
    console.error('Error in /api/public/store-info:', err);
    res.status(500).json({ detail: 'Error al obtener información de la tienda' });
  }
});

app.post('/api/public/receipt', async (req: Request, res: Response) => {
  try {
    const { image, customer_name, payment_method, reference, amount_usd } = req.body || {};
    if (!image || typeof image !== 'string') {
      res.status(400).json({ detail: 'Imagen requerida en base64 o URL' });
      return;
    }
    const receiptId = 'rec_' + uuidv4().substring(0, 12);
    const storedImageUrl = (await uploadBase64ToSupabaseStorage(image, 'receipts', receiptId)) || image;
    const receiptData = {
      id: receiptId,
      dataUrl: storedImageUrl,
      customerName: customer_name || 'Cliente',
      amountUsd: typeof amount_usd === 'number' ? amount_usd : undefined,
      paymentMethod: payment_method || 'Pago Móvil',
      reference: reference || '',
      createdAt: new Date().toISOString(),
    };
    receiptStore.set(receiptId, receiptData);

    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.get('host') || 'localhost:3000';
    const receiptUrl = `${protocol}://${host}/api/public/receipts/${receiptId}`;

    res.json({
      success: true,
      receipt_id: receiptId,
      receipt_url: receiptUrl,
      public_image_url: storedImageUrl.startsWith('http') ? storedImageUrl : receiptUrl,
    });
  } catch (err: any) {
    console.error('Error uploading receipt:', err);
    res.status(500).json({ detail: 'Error al procesar comprobante' });
  }
});

app.get('/api/public/receipts/:id', async (req: Request, res: Response) => {
  try {
    const rec = receiptStore.get(req.params.id);
    if (!rec) {
      res.status(404).send(`
        <!DOCTYPE html>
        <html lang="es">
        <head><meta charset="UTF-8"><title>Comprobante no encontrado - Lubo's Tiramisú</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>body{font-family:sans-serif;text-align:center;padding:50px;background:#FAF7F2;color:#501122;}</style>
        </head>
        <body>
          <h2>Comprobante no encontrado o expirado</h2>
          <p>Verifique el enlace o consulte directamente con Lubo's Tiramisú.</p>
        </body>
        </html>
      `);
      return;
    }

    if (req.query.raw === 'true') {
      if (rec.dataUrl.startsWith('http://') || rec.dataUrl.startsWith('https://')) {
        res.redirect(302, rec.dataUrl);
        return;
      }
      const matches = rec.dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches && matches.length === 3) {
        const type = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        res.setHeader('Content-Type', type);
        res.send(buffer);
        return;
      }
    }

    res.send(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Comprobante de Pago - Lubo's Tiramisú</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #FAF7F2; color: #332427; display: flex; justify-content: center; align-items: center; min-height: 100vh; padding: 20px; }
          .card { background: #FFFFFF; border-radius: 24px; box-shadow: 0 10px 30px rgba(80,17,34,0.08); max-width: 480px; width: 100%; border: 1px solid rgba(80,17,34,0.1); overflow: hidden; }
          .header { background: #501122; color: white; padding: 20px; text-align: center; }
          .header h1 { font-size: 1.3rem; letter-spacing: -0.5px; font-weight: 700; margin-bottom: 4px; }
          .header p { font-size: 0.82rem; opacity: 0.85; }
          .meta { padding: 14px 20px; background: #F6EFE9; border-bottom: 1px solid rgba(80,17,34,0.08); display: flex; justify-content: space-between; font-size: 0.85rem; }
          .meta div strong { color: #501122; }
          .img-container { padding: 20px; text-align: center; background: #FAFAFA; }
          .img-container img { max-width: 100%; max-height: 70vh; border-radius: 14px; box-shadow: 0 4px 14px rgba(0,0,0,0.12); border: 1px solid #ECECEC; object-fit: contain; }
          .footer { padding: 16px 20px; text-align: center; background: white; border-top: 1px solid rgba(80,17,34,0.08); }
          .btn { display: inline-block; background: #25D366; color: white; text-decoration: none; padding: 10px 20px; border-radius: 50px; font-weight: 600; font-size: 0.88rem; box-shadow: 0 4px 12px rgba(37,211,102,0.3); }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <h1>Lubo's Tiramisú</h1>
            <p>Comprobante de Pago de Cliente</p>
          </div>
          <div class="meta">
            <div>Cliente: <strong>${rec.customerName || 'Cliente'}</strong></div>
            <div>Método: <strong>${rec.paymentMethod || 'Pago Móvil'}</strong></div>
          </div>
          <div class="img-container">
            <a href="${rec.dataUrl}" target="_blank" title="Clic para ampliar"><img src="${rec.dataUrl}" alt="Capture de pago"></a>
          </div>
          <div class="footer">
            <a class="btn" href="https://wa.me/584124563406?text=${encodeURIComponent('Hola, estoy consultando el comprobante de ' + (rec.customerName || 'mi pedido'))}" target="_blank">💬 Contactar a Lubo's en WhatsApp</a>
          </div>
        </div>
      </body>
      </html>
    `);
  } catch (err: any) {
    console.error('Error rendering receipt:', err);
    res.status(500).send('Error');
  }
});

function normalizeVePhone(rawPhone: string): { cleanPhone: string; last10: string; canonicalPhone: string } {
  const digits = (rawPhone || '').replace(/[^0-9]/g, '');
  let last10 = digits;
  if (digits.length === 13 && digits.startsWith('580')) {
    last10 = digits.slice(3);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    last10 = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('58')) {
    last10 = digits.slice(2);
  } else if (digits.length > 10) {
    last10 = digits.slice(-10);
  }
  const canonicalPhone = last10.length === 10 && /^4\d{9}$/.test(last10)
    ? `+58${last10}`
    : (rawPhone || '').trim();
  return { cleanPhone: digits, last10, canonicalPhone };
}

async function findExistingCustomerByPhone(rawPhone: string) {
  const { cleanPhone, last10 } = normalizeVePhone(rawPhone);
  if (!cleanPhone || cleanPhone.length < 7) return null;
  const searchKey = last10.length >= 7 ? last10.slice(-7) : cleanPhone;
  let candidates = await prisma.customer.findMany({
    where: {
      phone: { contains: searchKey },
    },
    orderBy: { created_at: 'asc' },
  });
  if (candidates.length === 0 && last10.length >= 4) {
    candidates = await prisma.customer.findMany({
      where: {
        phone: { contains: last10.slice(-4) },
      },
      orderBy: { created_at: 'asc' },
    });
  }
  const targetCompare = last10.length >= 10 ? last10.slice(-10) : cleanPhone;
  for (const c of candidates) {
    const cDigits = (c.phone || '').replace(/[^0-9]/g, '');
    if (!cDigits) continue;
    const cLast10 = cDigits.length >= 10 ? cDigits.slice(-10) : cDigits;
    if (cLast10 === targetCompare || cDigits === cleanPhone) {
      return c;
    }
  }
  return null;
}

async function enrichSinPagarOrdersWithMatchedCustomers(formattedOrders: any[]): Promise<any[]> {
  const sinPagar = formattedOrders.filter((o) => o && o.status === 'sin_pagar');
  if (sinPagar.length === 0) return formattedOrders;

  await Promise.all(
    sinPagar.map(async (uo) => {
      try {
        const qd = String(uo.quote_description || '');
        const mInputName = qd.match(/INPUT_NAME:([^|]*)/);
        const inputNameFromQd = mInputName && mInputName[1] ? mInputName[1].trim() : null;
        uo.input_customer_name = inputNameFromQd || uo.customer_name;

        let matched = await findExistingCustomerByPhone(uo.customer_phone || '');
        if (!matched && uo.customer_id) {
          matched = await prisma.customer.findUnique({ where: { id: uo.customer_id } });
        }
        if (matched) {
          const { last10 } = normalizeVePhone(uo.customer_phone || matched.phone || '');
          const dbOrdersCount = await prisma.order.count({
            where: {
              is_quote: false,
              status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] },
              OR: [
                { customer_id: matched.id },
                ...(last10.length >= 10 ? [{ customer_phone: { contains: last10 } }] : []),
              ],
            },
          });
          const prevOrdersCount = Math.max(matched.order_count || 0, dbOrdersCount, 1);
          uo.matched_customer = {
            id: matched.id,
            name: matched.name,
            phone: matched.phone,
            gender: matched.gender || null,
            order_count: prevOrdersCount,
          };
        } else {
          uo.matched_customer = null;
        }
      } catch {
        // non-fatal
      }
    })
  );

  return formattedOrders;
}

app.post('/api/public/online-order', async (req: Request, res: Response) => {
  try {
    const data = req.body || {};
    const {
      customer_name,
      customer_phone,
      order_type = 'delivery',
      delivery_address = '',
      lat,
      lng,
      delivery_fee = 0,
      items = [],
      notes = '',
      velitas = false,
      receiver_name = '',
      receiver_phone = '',
      payment_method = 'pago_movil',
      payment_bank = '',
      payment_reference = '',
      receipt_id = '',
      receipt_url = '',
      is_scheduled = false,
      scheduled_date = '',
      scheduled_time = '',
    } = data;

    if (!customer_name || !customer_name.trim()) {
      res.status(400).json({ detail: 'Nombre y apellido requeridos' });
      return;
    }
    if (!items || items.length === 0) {
      res.status(400).json({ detail: 'Debe agregar al menos un tiramisú al pedido' });
      return;
    }

    const cleanPhone = (customer_phone || '').replace(/[^0-9+]/g, '');
    const { cleanPhone: phoneDigits, last10, canonicalPhone } = normalizeVePhone(cleanPhone);
    if (!phoneDigits || phoneDigits.length < 8) {
      res.status(400).json({ detail: 'Número de teléfono celular válido requerido' });
      return;
    }

    // Find existing customer by phone without overwriting their saved contact name
    const existingCustomer = await findExistingCustomerByPhone(cleanPhone);
    const isNewCustomer = !existingCustomer;

    let prevOrdersCount = 0;
    if (existingCustomer) {
      const dbOrdersCount = await prisma.order.count({
        where: {
          is_quote: false,
          status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] },
          OR: [
            { customer_id: existingCustomer.id },
            ...(last10.length >= 10 ? [{ customer_phone: { contains: last10 } }] : []),
          ],
        },
      });
      prevOrdersCount = Math.max(existingCustomer.order_count || 0, dbOrdersCount, 1);
    }

    const rawInputName = customer_name.trim();
    const formattedInputName = rawInputName.charAt(0).toUpperCase() + rawInputName.slice(1);
    // Keep the customer's submitted name on the sin_pagar order so the review card can let staff choose between recurring or new
    const effectiveCustomerName = formattedInputName;
    const effectiveCustomerPhone = existingCustomer ? (existingCustomer.phone || canonicalPhone || cleanPhone) : (canonicalPhone || cleanPhone);

    const isDelivery = order_type === 'delivery';
    const itemsTotal = items.reduce((sum: number, i: any) => sum + (i.quantity || 0) * (i.price_usd || 0), 0);
    const parsedFee = parseFloat(String(delivery_fee || 0));
    // Todas las ubicaciones para delivery se cotizan sí o sí, mínimo 0.5$ (tramo 0 a 1 km)
    const fee = isDelivery ? (parsedFee > 0 ? Math.max(0.5, Math.round(parsedFee * 10) / 10) : 1.5) : 0;
    const totalUsd = Math.round((itemsTotal + fee) * 100) / 100;
    const orderId = uuidv4();
    const orderNumber = `WEB-${orderId.substring(0, 8).toUpperCase()}`;

    let parsedLat = isDelivery && lat != null && !isNaN(Number(lat)) ? Number(lat) : null;
    let parsedLng = isDelivery && lng != null && !isNaN(Number(lng)) ? Number(lng) : null;
    if (isDelivery && (parsedLat == null || parsedLng == null) && delivery_address) {
      const resolved = await resolveCoordsFromUrl(delivery_address);
      if (resolved) {
        [parsedLat, parsedLng] = resolved.coords;
      }
    }

    let addressToStore = isDelivery ? (delivery_address || '') : '';
    if (isDelivery && parsedLat != null && parsedLng != null) {
      const explicitWebRef = String(data.delivery_reference || '').trim();
      const tempQuoteDesc = explicitWebRef ? `DIR_REF:${explicitWebRef.replace(/\|/g, ' ')}` : null;
      addressToStore = await buildCleanDeliveryAddressForStorage(
        addressToStore,
        tempQuoteDesc,
        [parsedLat, parsedLng],
        data.formatted_address,
        data.short_address
      );

      const activeBlockedZones = await prisma.deliveryZone.findMany({
        where: { is_active: true, rule_type: 'blocked' },
      });
      for (const bz of activeBlockedZones) {
        const poly = Array.isArray(bz.polygon) ? (bz.polygon as any) : [];
        if (pointInPolygon(parsedLat, parsedLng, poly)) {
          res.status(400).json({
            detail: 'No llegamos hasta esa zona. Escríbanos al whatsapp para nosotros consultar si algún delivery llega.',
            blocked: true,
          });
          return;
        }
      }
    }

    const paymentLabel = payment_method === 'binance' ? 'Binance Pay' : 'Pago Móvil';

    // Parse scheduled order details
    let scheduledForIso: string | null = null;
    let scheduledHumanLabel: string | null = null;
    if (Boolean(is_scheduled) && scheduled_date && scheduled_time) {
      let time24 = '14:00';
      const timeMatch = String(scheduled_time).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
      if (timeMatch) {
        let h = parseInt(timeMatch[1], 10);
        const m = timeMatch[2];
        const ampm = (timeMatch[3] || '').toUpperCase();
        if (ampm === 'PM' && h < 12) h += 12;
        if (ampm === 'AM' && h === 12) h = 0;
        time24 = `${String(h).padStart(2, '0')}:${m}`;
      } else if (/^\d{2}:\d{2}$/.test(String(scheduled_time))) {
        time24 = String(scheduled_time);
      }
      try {
        scheduledForIso = new Date(`${scheduled_date}T${time24}:00-04:00`).toISOString();
        scheduledHumanLabel = `${scheduled_date} a las ${scheduled_time}`;
      } catch (e) {
        scheduledForIso = null;
      }
    }

    // Enforce max 5 scheduled delivery orders per time slot
    if (isDelivery && scheduledForIso) {
      const parts = getVeDateTimeParts(scheduledForIso);
      const slot24 = getVeSlotTime24(parts.hour, parts.minute);
      const currentCounts = await getScheduledDeliverySlotCounts();
      const slotCount = currentCounts[parts.dateStr]?.[slot24] || 0;
      if (slotCount >= MAX_SCHEDULED_DELIVERIES_PER_SLOT) {
        res.status(409).json({
          detail: `El horario de las ${scheduled_time} para el ${scheduled_date} ya alcanzó el máximo de ${MAX_SCHEDULED_DELIVERIES_PER_SLOT} deliverys programados. Por favor selecciona otro horario disponible.`,
          slot_full: true,
        });
        return;
      }
    }

    const cleanCustomerNotes = notes ? String(notes).trim() : '';

    // Extraer y limpiar punto de referencia de entrega
    const rawDeliveryRef = String(data.delivery_reference || delivery_address || '').trim();
    const cleanDeliveryRef = rawDeliveryRef
      .replace(/https?:\/\/[^\s)"'<>]+/gi, '')
      .replace(/[()]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const isCleanRefValid = Boolean(
      cleanDeliveryRef &&
      cleanDeliveryRef !== 'Ubicación GPS fijada en mapa' &&
      cleanDeliveryRef !== 'Delivery' &&
      cleanDeliveryRef !== 'Pickup en Tienda' &&
      !/^[-0-9., ]+$/.test(cleanDeliveryRef)
    );

    const safeInputName = formattedInputName.replace(/\|/g, ' ');
    const safeExistingName = existingCustomer ? String(existingCustomer.name || '').replace(/\|/g, ' ') : '';
    const quoteDesc = `ONLINE_ORDER|BANK:${payment_bank || ''}|REF:${payment_reference || ''}|STATUS:${isNewCustomer ? 'NEW_CUSTOMER' : 'EXISTING_CUSTOMER'}|PREV_ORDERS:${prevOrdersCount}|INPUT_NAME:${safeInputName}${existingCustomer ? `|EXISTING_ID:${existingCustomer.id}|EXISTING_NAME:${safeExistingName}` : ''}${isCleanRefValid ? `|DIR_REF:${cleanDeliveryRef.replace(/\|/g, ' ')}` : ''}${scheduledHumanLabel ? `|PROGRAMADO:${scheduledHumanLabel}` : ''}`;

    const [dbFlavors, salesWebConfig] = await Promise.all([
      prisma.flavor.findMany(),
      getPersistedSalesWebConfig(),
    ]);
    refreshFlavorCanonicalCache(dbFlavors, salesWebConfig);
    const dbFlavorById = new Map<string, any>(dbFlavors.map((f: any) => [f.id, f]));

    const newOrder = await prisma.order.create({
      data: {
        id: orderId,
        order_number: orderNumber,
        customer_id: existingCustomer ? existingCustomer.id : null,
        customer_name: effectiveCustomerName,
        customer_phone: effectiveCustomerPhone,
        customer_gender: existingCustomer ? (existingCustomer.gender || null) : null,
        order_type: isDelivery ? 'delivery' : 'pickup',
        delivery_address: addressToStore,
        lat: parsedLat,
        lng: parsedLng,
        delivery_id: null,
        delivery_name: isDelivery ? null : 'Pickup en tienda',
        delivery_fee: fee,
        status: 'sin_pagar', // Pedido en revisión (not visible in approved lists/maps until approved)
        quote_description: quoteDesc,
        is_quote: false,
        scheduled_for: scheduledForIso,
        wait_for_notice: false,
        total_usd: totalUsd,
        items_total: itemsTotal,
        notes: cleanCustomerNotes,
        velitas: Boolean(velitas),
        receiver_name: receiver_name ? receiver_name.trim() : null,
        receiver_phone: receiver_phone ? receiver_phone.trim() : null,
        created_by: 'public_online',
        created_by_name: 'Cliente Web (En Línea)',
        paid_at: null,
        items: {
          create: items.map((i: any) => ({
            id: uuidv4(),
            flavor_id: i.flavor_id,
            flavor_name: resolveInternalFlavorName(i.flavor_id, i.flavor_name, dbFlavors, salesWebConfig),
            quantity: i.quantity,
            price_usd: i.price_usd,
          })),
        },
      },
      include: { items: true },
    });

    // Deduct flavor stock using already-fetched flavors (only if not scheduled for a future day)
    if (!isScheduledForFutureVeDay(scheduledForIso)) {
      for (const item of items) {
        const flavor = dbFlavorById.get(item.flavor_id);
        if (flavor && !flavor.stock_unlimited) {
          await prisma.flavor.update({
            where: { id: item.flavor_id },
            data: { stock: Math.max(0, flavor.stock - item.quantity) },
          });
        }
      }
    }

    // Create notifications for all admins and vendors
    try {
      const staffUsers = await prisma.user.findMany({
        where: { role: { in: ['admin', 'vendedor', 'operador'] } },
      });
      for (const staff of staffUsers) {
        await prisma.notification.create({
          data: {
            id: uuidv4(),
            user_id: staff.id,
            type: 'online_order',
            order_id: newOrder.id,
            message: `Nuevo pedido online #${orderNumber} (${customer_name.trim()})${scheduledHumanLabel ? ` - Programado: ${scheduledHumanLabel}` : ''}`,
            read: false,
          },
        }).catch(() => {});
      }
      broadcastEvent('notifications_changed');
    } catch (notifErr) {
      console.warn('Error creating staff notifications for online order:', notifErr);
    }

    const formattedNewOrder: any = formatOrder(newOrder);
    formattedNewOrder.input_customer_name = formattedInputName;
    formattedNewOrder.matched_customer = existingCustomer
      ? {
          id: existingCustomer.id,
          name: existingCustomer.name,
          phone: existingCustomer.phone,
          gender: existingCustomer.gender || null,
          order_count: prevOrdersCount,
        }
      : null;

    // Broadcast SSE to all open dashboards
    broadcastEvent('flavors_changed');
    const isOnlineOrderFuture = isScheduledForFutureVeDay(scheduledForIso);
    broadcastEvent('orders_changed', {
      order_id: newOrder.id,
      action: 'create',
      is_online: true,
      is_future_scheduled: isOnlineOrderFuture,
      order: formattedNewOrder,
    });
    broadcastEvent('new_online_order', {
      order_id: newOrder.id,
      order_number: newOrder.order_number,
      customer_name: newOrder.customer_name,
      customer_phone: newOrder.customer_phone,
      total_usd: newOrder.total_usd,
      payment_bank: payment_bank || null,
      payment_reference: payment_reference || null,
      is_new_customer: isNewCustomer,
      is_scheduled: Boolean(is_scheduled),
      scheduled_for: scheduledForIso,
      is_future_scheduled: isOnlineOrderFuture,
    });

    // Build WhatsApp message text (preserve customer-facing web title for the customer's WhatsApp summary)
    const itemsSummary = items
      .map((i: any) => `• ${i.web_flavor_name || resolveCustomerWebFlavorName(i.flavor_id, i.flavor_name, dbFlavors, salesWebConfig)} x${i.quantity}`)
      .join('\n');
    const settings = await getLightAppSettings();
    const bcvRate = settings?.exchange_rate_ves || 36.5;
    const totalVes = Math.round(totalUsd * bcvRate);

    let waText = `¡Hola Lubo's! Mi nombre es ${customer_name.trim()}.\n`;
    waText += `Ya realicé mi pedido #${orderNumber} en línea.\n\n`;
    if (scheduledHumanLabel) {
      waText += `📅 *Pedido programado:* ${scheduledHumanLabel}\n\n`;
    }
    waText += `🍰 Sabores seleccionados:\n${itemsSummary}\n\n`;
    waText += `📍 Tipo: ${isDelivery ? 'Delivery' : 'Pickup en tienda'}\n`;
    if (isDelivery && delivery_address) {
      waText += `Dirección: ${delivery_address}\n`;
    }
    if (velitas) {
      waText += `🕯️ Velitas para cumpleaños: Sí\n`;
    }
    if (receiver_name) {
      waText += `🎁 Recibe: ${receiver_name} (${receiver_phone})\n`;
    }
    const cleanTotalUsd = totalUsd % 1 === 0 ? totalUsd : (totalUsd.toFixed(2).endsWith('0') ? totalUsd.toFixed(1) : totalUsd.toFixed(2));
    waText += `\n💰 Total: $${cleanTotalUsd} (${totalVes.toLocaleString('es-VE')} Bs)\n`;
    waText += `💳 Método: ${paymentLabel}\n`;
    if (payment_bank) {
      waText += `🏦 Banco emisor: ${payment_bank}\n`;
    }
    if (payment_reference) {
      waText += `🔢 Ref (últimos 4): ${payment_reference}\n`;
    }

    const officialPhone = '584124563406';
    const whatsappUrl = `https://wa.me/${officialPhone}?text=${encodeURIComponent(waText)}`;

    res.json({
      success: true,
      order: newOrder,
      order_number: orderNumber,
      order_id: newOrder.id,
      customer_name: customer_name.trim(),
      total_usd: totalUsd,
      total_ves: totalVes,
      whatsapp_url: whatsappUrl,
      whatsapp_message: waText,
      is_new_customer: isNewCustomer,
      existing_customer: existingCustomer,
      tracking_url: isDelivery ? `/rastreo/${newOrder.id}` : null,
    });
  } catch (err: any) {
    console.error('Error creating online order:', err);
    res.status(500).json({ detail: 'Error al crear pedido en línea: ' + (err.message || err) });
  }
});

// ── PÁGINA PÚBLICA DE RASTREO DE PEDIDO CON LINK ÚNICO (EXCLUSIVO PARA DELIVERY) ──
app.get('/api/public/orders/:order_id/tracking', async (req: Request, res: Response) => {
  try {
    const rawId = String(req.params.order_id || '').trim();
    if (!rawId) {
      res.json({ expired: true, redirect_to: '/lubos' });
      return;
    }

    let order = await prisma.order.findUnique({
      where: { id: rawId },
      include: { items: true },
    });

    if (!order) {
      order = await prisma.order.findFirst({
        where: { order_number: rawId },
        include: { items: true },
      });
    }

    if (!order || order.is_quote || order.status === 'cancelado' || order.order_type !== 'delivery') {
      res.json({ expired: true, redirect_to: '/lubos' });
      return;
    }

    const nowMs = Date.now();
    const ONE_HOUR_MS = 60 * 60 * 1000;
    const deliveredAtDate = order.delivered_at || (order.status === 'entregado' ? order.updated_at : null);
    const deliveredAtMs = deliveredAtDate ? new Date(deliveredAtDate).getTime() : null;

    // Si ya fue entregado hace 1 hora o más, el link queda inhabilitado y redirige a la página de ventas
    if (order.status === 'entregado' && deliveredAtMs && !isNaN(deliveredAtMs)) {
      if (nowMs - deliveredAtMs >= ONE_HOUR_MS) {
        res.json({ expired: true, redirect_to: '/lubos' });
        return;
      }
    }

    if (req.query.visit === '1') {
      void recordCustomerPageVisit('tracking');
    }

    const [central, settings] = await Promise.all([
      getCachedCentralPoint(),
      getLightAppSettings(),
    ]);

    // Enrich items with the exact cover image shown on the sales page (OnlineOrderPage)
    const flavorIds = (order.items || []).map((i: any) => i.flavor_id).filter(Boolean);
    const flavorMap = new Map<string, string | null>();
    try {
      const [salesWebConfig, flavors] = await Promise.all([
        getPersistedSalesWebConfig(),
        flavorIds.length > 0
          ? prisma.flavor.findMany({
              where: { id: { in: flavorIds } },
              select: { id: true, name: true, image: true },
            })
          : Promise.resolve([]),
      ]);

      for (const f of flavors) {
        const cfg = salesWebConfig[f.id] || salesWebConfig[f.name] || {};
        const fallbackImages =
          DEFAULT_FLAVOR_GALLERIES[f.name] ||
          (f.image ? [f.image] : ['https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800&auto=format&fit=crop&q=80']);
        const images =
          Array.isArray(cfg.web_images) && cfg.web_images.length > 0
            ? cfg.web_images
            : fallbackImages;
        flavorMap.set(f.id, images[0] || f.image || null);
      }

      // Also fallback by flavor_name if flavor_id was not matched
      for (const it of order.items || []) {
        if (it.flavor_id && flavorMap.get(it.flavor_id)) continue;
        const nameKey = String(it.flavor_name || '').trim();
        if (!nameKey) continue;
        const cfg = salesWebConfig[nameKey] || {};
        const fallbackImages =
          DEFAULT_FLAVOR_GALLERIES[nameKey] ||
          ['https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800&auto=format&fit=crop&q=80'];
        const images =
          Array.isArray(cfg.web_images) && cfg.web_images.length > 0
            ? cfg.web_images
            : fallbackImages;
        flavorMap.set(it.flavor_id || nameKey, images[0] || null);
      }
    } catch {}

    let driverData: any = null;
    if (order.delivery_id || order.delivery_name) {
      let driverUser = order.delivery_id
        ? await prisma.user.findUnique({
            where: { id: order.delivery_id },
            select: {
              id: true,
              name: true,
              username: true,
              photo_data_url: true,
              phone: true,
              color: true,
              location_lat: true,
              location_lng: true,
              location_updated_at: true,
            },
          })
        : null;

      if (!driverUser && order.delivery_name) {
        const cleanName = String(order.delivery_name).trim();
        if (cleanName) {
          driverUser = await prisma.user.findFirst({
            where: {
              OR: [
                { name: { equals: cleanName, mode: 'insensitive' } },
                { username: { equals: cleanName, mode: 'insensitive' } },
                { name: { contains: cleanName, mode: 'insensitive' } },
              ],
            },
            select: {
              id: true,
              name: true,
              username: true,
              photo_data_url: true,
              phone: true,
              color: true,
              location_lat: true,
              location_lng: true,
              location_updated_at: true,
            },
          });
        }
      }

      if (driverUser) {
        const memLoc = activeDriverLocations.get(driverUser.id) || activeDriverLocations.get(`order_${order.id}`);
        const dbTime = driverUser.location_updated_at ? driverUser.location_updated_at.getTime() : 0;
        const memTime = memLoc?.updated_at ? new Date(memLoc.updated_at).getTime() : 0;
        const useMem = Boolean(memLoc && memTime >= dbTime);

        const rawLat = useMem ? memLoc!.lat : driverUser.location_lat;
        const rawLng = useMem ? memLoc!.lng : driverUser.location_lng;
        const hasValidGps = typeof rawLat === 'number' && typeof rawLng === 'number' && !isNaN(rawLat) && !isNaN(rawLng);
        const lat = hasValidGps ? rawLat : central.lat;
        const lng = hasValidGps ? rawLng : central.lng;
        const updatedAt = useMem
          ? memLoc!.updated_at
          : driverUser.location_updated_at
          ? driverUser.location_updated_at.toISOString()
          : new Date().toISOString();

        driverData = {
          id: driverUser.id,
          name: driverUser.name || driverUser.username || order.delivery_name || 'Repartidor',
          photo_url: driverUser.photo_data_url || null,
          phone: driverUser.phone || null,
          color: driverUser.color || null,
          // Solo compartir coordenadas en tiempo real del repartidor cuando el estado sea "en_camino"
          // (Si aún no ha emitido GPS fuera de tienda, inicia en las coordenadas de la tienda)
          location:
            order.status === 'en_camino' && typeof lat === 'number' && typeof lng === 'number'
              ? {
                  lat,
                  lng,
                  heading: useMem ? memLoc!.heading || 0 : 0,
                  speed: useMem ? memLoc!.speed || 0 : 0,
                  updated_at: updatedAt,
                }
              : null,
        };
      } else if (order.delivery_name || order.delivery_id) {
        driverData = {
          id: order.delivery_id || 'driver',
          name: order.delivery_name || 'Repartidor',
          photo_url: null,
          phone: null,
          color: null,
          location:
            order.status === 'en_camino' && typeof central.lat === 'number' && typeof central.lng === 'number'
              ? {
                  lat: central.lat,
                  lng: central.lng,
                  heading: 0,
                  speed: 0,
                  updated_at: new Date().toISOString(),
                }
              : null,
        };
      }
    } else if (order.status === 'en_camino') {
      driverData = {
        id: 'driver',
        name: 'Repartidor',
        photo_url: null,
        phone: null,
        color: null,
        location:
          typeof central.lat === 'number' && typeof central.lng === 'number'
            ? {
                lat: central.lat,
                lng: central.lng,
                heading: 0,
                speed: 0,
                updated_at: new Date().toISOString(),
              }
            : null,
      };
    }

    // Calcular paradas previas en curso del mismo repartidor (pedidos a los que se les dio "En camino" antes que a este pedido y que aún no se han entregado)
    let priorStops: Array<{ id: string; lat: number; lng: number; stop_number: number; en_camino_at_ms: number }> = [];
    const currentOrderEnCaminoMs = extractEnCaminoAtMs(order);
    const activeDriverId = driverData?.id || order.delivery_id;

    if (order.status === 'en_camino' && activeDriverId) {
      try {
        const driverActiveEnCaminoOrders = await prisma.order.findMany({
          where: {
            delivery_id: activeDriverId,
            status: 'en_camino',
            is_quote: false,
            order_type: 'delivery',
          },
          select: {
            id: true,
            lat: true,
            lng: true,
            status: true,
            wait_for_notice: true,
            quote_description: true,
            updated_at: true,
            created_at: true,
          },
        });

        const validChain = (driverActiveEnCaminoOrders || [])
          .filter(
            (o: any) =>
              o &&
              !o.wait_for_notice &&
              typeof o.lat === 'number' &&
              typeof o.lng === 'number' &&
              !isNaN(o.lat) &&
              !isNaN(o.lng)
          )
          .map((o: any) => ({
            id: String(o.id),
            lat: Number(o.lat),
            lng: Number(o.lng),
            en_camino_at_ms: extractEnCaminoAtMs(o) || 0,
            created_ms: o.created_at ? new Date(o.created_at).getTime() : 0,
          }))
          .sort((a: any, b: any) => {
            if (a.en_camino_at_ms !== b.en_camino_at_ms) {
              return a.en_camino_at_ms - b.en_camino_at_ms;
            }
            return a.created_ms - b.created_ms;
          });

        const myIdx = validChain.findIndex((o: any) => o.id === String(order.id));
        if (myIdx > 0) {
          priorStops = validChain.slice(0, myIdx).map((stop: any, idx: number) => ({
            id: stop.id,
            lat: stop.lat,
            lng: stop.lng,
            stop_number: idx + 1,
            en_camino_at_ms: stop.en_camino_at_ms,
          }));
        }
      } catch (chainErr) {
        console.warn('Non-fatal error computing prior_stops:', chainErr);
      }
    }

    res.json({
      expired: false,
      server_time_ms: nowMs,
      prior_stops: priorStops,
      order: {
        id: order.id,
        order_number: order.order_number,
        customer_name: order.customer_name,
        order_type: order.order_type,
        delivery_address: order.delivery_address,
        lat: order.lat,
        lng: order.lng,
        status: order.status,
        en_camino_at_ms: currentOrderEnCaminoMs,
        prepared: Boolean(order.prepared),
        prepared_at: order.prepared_at ? order.prepared_at.toISOString() : null,
        paid_at: order.paid_at ? order.paid_at.toISOString() : null,
        delivered_at: deliveredAtDate ? new Date(deliveredAtDate).toISOString() : null,
        delivered_at_ms: deliveredAtMs,
        scheduled_for: order.scheduled_for || null,
        velitas: Boolean(order.velitas),
        receiver_name: order.receiver_name || null,
        notes: order.notes || '',
        total_usd: order.total_usd,
        items_total: order.items_total,
        delivery_fee: order.delivery_fee,
        created_at: order.created_at.toISOString(),
        updated_at: order.updated_at.toISOString(),
        items: (order.items || []).map((it: any) => ({
          id: it.id,
          flavor_id: it.flavor_id,
          flavor_name: resolveCustomerWebFlavorName(it.flavor_id, it.flavor_name),
          quantity: it.quantity,
          price_usd: it.price_usd,
          image: flavorMap.get(it.flavor_id) || flavorMap.get(String(it.flavor_name || '').trim()) || null,
        })),
      },
      driver: driverData,
      store: {
        lat: central.lat,
        lng: central.lng,
        whatsapp_phone: '584221013580',
        store_is_open: settings?.store_is_open !== false,
        store_closed_reason: settings?.store_closed_reason || '',
      },
    });
  } catch (err: any) {
    console.error('Error in GET /api/public/orders/:order_id/tracking:', err);
    res.status(500).json({ detail: 'Error al obtener seguimiento del pedido' });
  }
});

// Recibe la ubicación compartida por quien abre el link único del pedido (almacenamiento en memoria, 0 consultas a BD)
app.post('/api/public/orders/:order_id/viewer-location', (req: Request, res: Response) => {
  try {
    const rawId = String(req.params.order_id || '').trim();
    const { viewer_id, lat, lng, accuracy } = req.body || {};

    if (!rawId || !viewer_id || typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
      res.status(400).json({ detail: 'Datos de ubicación incompletos' });
      return;
    }

    const cleanViewerId = String(viewer_id).trim().slice(0, 64);
    const parsedAcc = typeof accuracy === 'number' && !isNaN(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null;
    const updatedAt = new Date().toISOString();
    const entry = {
      viewer_id: cleanViewerId,
      order_id: rawId,
      lat,
      lng,
      accuracy: parsedAcc,
      updated_at: updatedAt,
    };

    let orderMap = activeOrderViewerLocations.get(rawId);
    if (!orderMap) {
      orderMap = new Map();
      activeOrderViewerLocations.set(rawId, orderMap);
    }
    orderMap.set(cleanViewerId, entry);

    broadcastEvent('viewer_location_update', entry);

    res.json({ ok: true });
  } catch (err: any) {
    console.error('Error in POST /api/public/orders/:order_id/viewer-location:', err);
    res.status(500).json({ detail: 'Error al registrar ubicación' });
  }
});

// Endpoint to assign / link order to a specific customer or merge customer history
app.post('/api/orders/:id/assign-customer', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { customer_id, update_customer_name } = req.body || {};
    if (!customer_id) {
      res.status(400).json({ detail: 'customer_id requerido' });
      return;
    }
    const customer = await prisma.customer.findUnique({ where: { id: customer_id } });
    if (!customer) {
      res.status(404).json({ detail: 'Cliente no encontrado en base de datos' });
      return;
    }
    
    const targetOrder = await prisma.order.findUnique({ where: { id } });
    if (!targetOrder) {
      res.status(404).json({ detail: 'Pedido no encontrado' });
      return;
    }

    const updatedOrder = await prisma.order.update({
      where: { id },
      data: {
        customer_id: customer.id,
        customer_name: update_customer_name ? customer.name : targetOrder.customer_name,
        customer_phone: customer.phone,
      },
      include: { items: true },
    });

    // Update customer's order count if not already counted
    if (targetOrder.customer_id !== customer.id) {
      await prisma.customer.update({
        where: { id: customer.id },
        data: {
          order_count: customer.order_count + 1,
        },
      });
    }

    broadcastEvent('orders_changed', { order_id: updatedOrder.id, action: 'update', self: true });
    res.json({ success: true, order: updatedOrder, customer });
  } catch (err: any) {
    console.error('Error assigning customer to order:', err);
    res.status(500).json({ detail: 'Error al vincular cliente' });
  }
});

app.get('/api/bcv-rate', authMiddleware, async (req: Request, res: Response) => {
  try {
    const isCachedOnly = req.query.cached === 'true';
    if (isCachedOnly) {
      const settings = await getLightAppSettings();
      const rate = settings?.exchange_rate_ves || 36.5;
      return res.json({ rate, tomorrowRate: scheduledNextDayBcvRate, source: 'cached', updated: false });
    }

    console.log('[API/BCV-RATE] Manual request received, resolving live rate for current date...');
    const result = await resolveCurrentBcvRate();
    if (result && result.activeRate > 0) {
      const liveRate = result.activeRate;
      await prisma.appSettings.upsert({
        where: { key: 'app_settings' },
        update: { exchange_rate_ves: liveRate },
        create: { key: 'app_settings', exchange_rate_ves: liveRate, delivery_driver_pct: 85.0 }
      });
      console.log(`[API/BCV-RATE] Database successfully updated to active rate: ${liveRate} (${result.reason})`);
      broadcastEvent('settings_changed');
      res.json({ 
        rate: liveRate, 
        tomorrowRate: result.tomorrowRate, 
        reason: result.reason, 
        source: 'bcv_official', 
        updated: true 
      });
    } else {
      // Fallback to currently stored rate
      const settings = await getLightAppSettings();
      const rate = settings?.exchange_rate_ves || 36.5;
      res.json({ rate, source: 'bcv_official', updated: false, message: 'Fallback to DB rate' });
    }
  } catch (err: any) {
    console.error('Error getting BCV rate:', err);
    res.status(500).json({ detail: 'Error al obtener tasa BCV' });
  }
});

// ── 7. FINANCE & DASHBOARD ──

app.get('/api/finance/daily', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const todayVe = getVeDateStr(new Date());
    const startDateStr = (req.query.startDate as string) || (req.query.date as string) || todayVe;
    const endDateStr = (req.query.endDate as string) || (req.query.date as string) || startDateStr;

    const dbDrivers = await prisma.user.findMany({ where: { role: { in: ['repartidor', 'delivery'] } } });

    // Bound SQL query to the requested date window (with 36h padding for Caracas timezone safety)
    // instead of scanning all historical orders in the database
    const startBoundMs = new Date(`${startDateStr}T00:00:00Z`).getTime() - 36 * 60 * 60 * 1000;
    const endBoundMs = new Date(`${endDateStr}T23:59:59Z`).getTime() + 36 * 60 * 60 * 1000;
    const whereOrders: any = { is_quote: false };
    if (!Number.isNaN(startBoundMs) && !Number.isNaN(endBoundMs)) {
      const startBound = new Date(startBoundMs);
      const endBound = new Date(endBoundMs);
      whereOrders.OR = [
        { created_at: { gte: startBound, lte: endBound } },
        { paid_at: { gte: startBound, lte: endBound } },
        { delivered_at: { gte: startBound, lte: endBound } },
        { updated_at: { gte: startBound, lte: endBound } },
      ];
    }

    const allOrders = await prisma.order.findMany({
      where: whereOrders,
      include: { items: true },
    });

    const salesOrders = allOrders.filter((o) => {
      if (o.status === 'cancelado' || o.status === 'cotizacion' || o.status === 'sin_pagar') return false;
      const dt = getVeDateStr(o.paid_at || o.created_at);
      return dt >= startDateStr && dt <= endDateStr;
    });

    const revenueTotal = salesOrders.reduce((sum, o) => sum + (o.total_usd || 0), 0);
    const revenueDelivery = salesOrders.reduce((sum, o) => sum + (o.delivery_fee || 0), 0);
    const revenueProducts = revenueTotal - revenueDelivery;

    // Flavors breakdown (unified using canonical internal flavor names)
    const flavorMap = new Map<string, { id: string; name: string; quantity: number; revenue: number }>();
    salesOrders.forEach((o) => {
      o.items.forEach((it) => {
        const name = resolveInternalFlavorName(it.flavor_id, it.flavor_name);
        const entry = flavorMap.get(name) || { id: name, name: name, quantity: 0, revenue: 0 };
        entry.quantity += it.quantity;
        entry.revenue += it.quantity * it.price_usd;
        flavorMap.set(name, entry);
      });
    });

    const isNonDriverName = (n?: string | null) => {
      if (!n) return true;
      const clean = cleanName(n);
      return (
        clean.includes('venta') ||
        clean.includes('tienda') ||
        clean.includes('pickup') ||
        clean.includes('retiro') ||
        clean.includes('sin delivery')
      );
    };

    const deliveredToday = allOrders.filter((o) => {
      if (o.status !== 'entregado' || o.order_type === 'pickup' || o.order_type === 'tienda') return false;
      const dt = getVeDateStr(o.delivered_at || o.updated_at || o.created_at);
      return dt >= startDateStr && dt <= endDateStr;
    });

    // Drivers breakdown
    const driverMap = new Map<string, { id: string; name: string; earned: number; delivered_count: number; pending_amount: number; pending_count: number; orders: any[] }>();
    dbDrivers.forEach((d) => {
      driverMap.set(d.id, {
        id: d.id,
        name: d.name,
        earned: 0,
        delivered_count: 0,
        pending_amount: 0,
        pending_count: 0,
        orders: [],
      });
    });

    let pendingUnassignedAmount = 0;
    let pendingUnassignedCount = 0;

    const pct = await getDeliveryDriverPct();
    const factor = pct / 100;

    // Delivered orders today
    deliveredToday.forEach((o) => {
      if (o.order_type === 'pickup' || o.order_type === 'tienda') return;

      let driverKey = o.delivery_id;
      if (!driverKey && o.delivery_name && !isNonDriverName(o.delivery_name)) {
        const match = dbDrivers.find((d) => cleanName(d.name) === cleanName(o.delivery_name));
        if (match) driverKey = match.id;
      }

      const driverEarned = Math.round(((o.delivery_fee || 0) * factor) * 100) / 100;

      const orderItemData = {
        id: o.id,
        order_number: o.order_number,
        customer_name: o.customer_name,
        delivery_fee: driverEarned,
        delivered_at: o.delivered_at || o.updated_at || o.created_at,
        items: (o.items || []).map((it) => ({
          quantity: it.quantity,
          flavor_name: resolveInternalFlavorName(it.flavor_id, it.flavor_name),
        })),
      };

      if (driverKey && driverMap.has(driverKey)) {
        const d = driverMap.get(driverKey)!;
        d.earned += driverEarned;
        d.delivered_count += 1;
        d.orders.push(orderItemData);
      } else if (o.delivery_name && !isNonDriverName(o.delivery_name)) {
        let existingKey: string | null = null;
        for (const [k, v] of driverMap.entries()) {
          if (cleanName(v.name) === cleanName(o.delivery_name)) {
            existingKey = k;
            break;
          }
        }
        if (!existingKey) {
          existingKey = o.delivery_name;
          driverMap.set(existingKey, {
            id: existingKey,
            name: o.delivery_name,
            earned: 0,
            delivered_count: 0,
            pending_amount: 0,
            pending_count: 0,
            orders: [],
          });
        }
        const d = driverMap.get(existingKey)!;
        d.earned += driverEarned;
        d.delivered_count += 1;
        d.orders.push(orderItemData);
      }
    });

    // Pending orders on dateStr (exclude unapproved sin_pagar orders)
    const pendingOrders = allOrders.filter((o) => {
      if (o.status === 'cancelado' || o.status === 'entregado' || o.status === 'cotizacion' || o.status === 'sin_pagar' || o.order_type === 'pickup' || o.order_type === 'tienda') return false;
      const dt = getVeDateStr(o.created_at);
      return dt >= startDateStr && dt <= endDateStr;
    });

    pendingOrders.forEach((o) => {
      let driverKey = o.delivery_id;
      if (!driverKey && o.delivery_name && !isNonDriverName(o.delivery_name)) {
        const match = dbDrivers.find((d) => cleanName(d.name) === cleanName(o.delivery_name));
        if (match) driverKey = match.id;
      }

      const driverPendingFee = Math.round(((o.delivery_fee || 0) * factor) * 100) / 100;

      if (driverKey && driverMap.has(driverKey)) {
        const d = driverMap.get(driverKey)!;
        d.pending_amount += driverPendingFee;
        d.pending_count += 1;
      } else if (o.delivery_name && !isNonDriverName(o.delivery_name)) {
        let existingKey: string | null = null;
        for (const [k, v] of driverMap.entries()) {
          if (cleanName(v.name) === cleanName(o.delivery_name)) {
            existingKey = k;
            break;
          }
        }
        if (existingKey) {
          const d = driverMap.get(existingKey)!;
          d.pending_amount += driverPendingFee;
          d.pending_count += 1;
        } else {
          pendingUnassignedAmount += driverPendingFee;
          pendingUnassignedCount += 1;
        }
      } else {
        pendingUnassignedAmount += driverPendingFee;
        pendingUnassignedCount += 1;
      }
    });

    const activeDrivers = Array.from(driverMap.values())
      .map((d) => ({
        ...d,
        earned: Math.round(d.earned * 100) / 100,
        pending_amount: Math.round(d.pending_amount * 100) / 100,
      }))
      .filter((d) => d.delivered_count > 0 || d.pending_count > 0);

    const workingDriversCount = activeDrivers.filter((d) => d.delivered_count > 0).length;
    const totalDriverEarnings = activeDrivers.reduce((s, d) => s + d.earned, 0);
    const avgEarningsPerDriver = workingDriversCount > 0 ? Math.round((totalDriverEarnings / workingDriversCount) * 100) / 100 : 0;

    res.json({
      date: startDateStr === endDateStr ? startDateStr : `${startDateStr} a ${endDateStr}`,
      startDate: startDateStr,
      endDate: endDateStr,
      totals: {
        revenue_total: Math.round(revenueTotal * 100) / 100,
        revenue_products: Math.round(revenueProducts * 100) / 100,
        revenue_delivery: Math.round(revenueDelivery * 100) / 100,
        total_driver_earnings: Math.round(totalDriverEarnings * 100) / 100,
        working_drivers_count: workingDriversCount,
        avg_driver_earnings: avgEarningsPerDriver,
      },
      flavors: Array.from(flavorMap.values()).map((f) => ({ ...f, revenue: Math.round(f.revenue * 100) / 100 })),
      deliveries: activeDrivers,
      pending_unassigned: {
        amount: Math.round(pendingUnassignedAmount * 100) / 100,
        count: pendingUnassignedCount,
      },
      summary_orders: {
        paid_today: salesOrders.length,
        delivered_today: deliveredToday.length,
        cancelled_today: allOrders.filter((o) => o.status === 'cancelado' && getVeDateStr(o.created_at) >= startDateStr && getVeDateStr(o.created_at) <= endDateStr).length,
      },
    });
  } catch (err: any) {
    console.error('Error getting daily finance:', err);
    res.status(500).json({ detail: 'Error al obtener finanzas diarias' });
  }
});

// ── 7.1 FINANCIAL ACCOUNTS & MOVEMENTS (ADMIN ONLY) ──

// Helper to seed initial accounts if empty
async function ensureDefaultFinancialAccounts() {
  const count = await prisma.financialAccount.count();
  if (count === 0) {
    await prisma.financialAccount.createMany({
      data: [
        { name: "Lubo's Banesco", type: 'banco_ves', currency: 'VES', initial_balance: 0, bank_name: 'Banesco', color: '#004F9F', is_revenue_destination: false },
        { name: 'Pago Móvil Mercantil', type: 'banco_ves', currency: 'VES', initial_balance: 0, bank_name: 'Mercantil', color: '#002D72', is_revenue_destination: false },
        { name: 'Jhonny Binance USDT', type: 'binance_usdt', currency: 'USDT', initial_balance: 0, bank_name: 'Binance P2P', color: '#F3BA2F', is_revenue_destination: true },
        { name: 'Efectivo USD (Caja)', type: 'efectivo_usd', currency: 'USD', initial_balance: 0, bank_name: 'Efectivo Dólares', color: '#3F634A', is_revenue_destination: false },
        { name: 'Efectivo Bolívares', type: 'efectivo_ves', currency: 'VES', initial_balance: 0, bank_name: 'Efectivo Bs', color: '#501122', is_revenue_destination: false },
      ],
    });
  } else {
    // Ensure at least one account is designated as revenue destination
    const revAccount = await prisma.financialAccount.findFirst({ where: { is_revenue_destination: true, is_active: true } });
    if (!revAccount) {
      const firstAcc = await prisma.financialAccount.findFirst({ where: { is_active: true }, orderBy: { created_at: 'asc' } });
      if (firstAcc) {
        await prisma.financialAccount.update({
          where: { id: firstAcc.id },
          data: { is_revenue_destination: true },
        });
      }
    }
  }
}

// GET /api/finance/accounts - List all active accounts with calculated real-time balances
app.get('/api/finance/accounts', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureDefaultFinancialAccounts();
    const accounts = await prisma.financialAccount.findMany({
      where: { is_active: true },
      orderBy: [{ is_revenue_destination: 'desc' }, { created_at: 'asc' }],
    });

    const movements = await prisma.financialMovement.findMany({
      orderBy: { movement_date: 'asc' },
    });

    // Calculate balances
    const accountsWithBalance = accounts.map((acc) => {
      let balance = acc.initial_balance || 0;
      const isVes = acc.currency === 'VES';

      movements.forEach((m) => {
        // Outflow from this account
        if (m.origin_account_id === acc.id) {
          if (m.type === 'gasto' || m.type === 'transformar' || m.type === 'ajuste_salida') {
            const outAmt = isVes ? (m.amount_ves || (m.amount_usd || 0) * (m.exchange_rate || 1)) : (m.amount_usd || 0);
            balance -= outAmt;
          }
        }
        // Inflow to this account
        if (m.dest_account_id === acc.id) {
          if (m.type === 'transformar' || m.type === 'ingreso_extra' || m.type === 'ajuste_entrada') {
            const inAmt = isVes ? (m.amount_ves || (m.amount_usd || 0) * (m.exchange_rate || 1)) : (m.amount_usd || 0);
            balance += inAmt;
          }
        }
      });

      return {
        ...acc,
        current_balance: Math.round(balance * 100) / 100,
      };
    });

    res.json(accountsWithBalance);
  } catch (err: any) {
    console.error('Error fetching financial accounts:', err);
    res.status(500).json({ detail: 'Error al obtener cuentas financieras' });
  }
});

// POST /api/finance/accounts - Create a new account
app.post('/api/finance/accounts', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { name, type, currency, initial_balance, account_number, bank_name, holder_name, holder_id, color, is_revenue_destination } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ detail: 'El nombre de la cuenta es requerido' });
    }

    if (is_revenue_destination) {
      await prisma.financialAccount.updateMany({
        data: { is_revenue_destination: false },
      });
    }

    const created = await prisma.financialAccount.create({
      data: {
        name: name.trim(),
        type: type || 'banco_ves',
        currency: currency || (type === 'binance_usdt' ? 'USDT' : type === 'efectivo_usd' || type === 'zelle_usd' ? 'USD' : 'VES'),
        initial_balance: parseFloat(initial_balance) || 0,
        account_number: account_number ? account_number.trim() : null,
        bank_name: bank_name ? bank_name.trim() : null,
        holder_name: holder_name ? holder_name.trim() : null,
        holder_id: holder_id ? holder_id.trim() : null,
        color: color || '#501122',
        is_revenue_destination: !!is_revenue_destination,
        is_active: true,
      },
    });

    res.status(201).json(created);
  } catch (err: any) {
    console.error('Error creating financial account:', err);
    res.status(500).json({ detail: 'Error al crear cuenta financiera' });
  }
});

// PUT /api/finance/accounts/:id - Update an account
app.put('/api/finance/accounts/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, type, currency, initial_balance, account_number, bank_name, holder_name, holder_id, color, is_active, is_revenue_destination } = req.body;

    if (is_revenue_destination) {
      await prisma.financialAccount.updateMany({
        data: { is_revenue_destination: false },
      });
    }

    const updated = await prisma.financialAccount.update({
      where: { id },
      data: {
        name: name !== undefined ? name.trim() : undefined,
        type: type !== undefined ? type : undefined,
        currency: currency !== undefined ? currency : undefined,
        initial_balance: initial_balance !== undefined ? parseFloat(initial_balance) || 0 : undefined,
        account_number: account_number !== undefined ? account_number.trim() : undefined,
        bank_name: bank_name !== undefined ? bank_name.trim() : undefined,
        holder_name: holder_name !== undefined ? holder_name.trim() : undefined,
        holder_id: holder_id !== undefined ? holder_id.trim() : undefined,
        color: color !== undefined ? color : undefined,
        is_active: is_active !== undefined ? is_active : undefined,
        is_revenue_destination: is_revenue_destination !== undefined ? !!is_revenue_destination : undefined,
      },
    });

    res.json(updated);
  } catch (err: any) {
    console.error('Error updating financial account:', err);
    res.status(500).json({ detail: 'Error al actualizar cuenta financiera' });
  }
});

// PUT /api/finance/accounts/:id/set-revenue-destination - Set primary revenue destination account
app.put('/api/finance/accounts/:id/set-revenue-destination', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const target = await prisma.financialAccount.findUnique({ where: { id } });
    if (!target) {
      return res.status(404).json({ detail: 'Cuenta no encontrada' });
    }

    // Unset all other accounts
    await prisma.financialAccount.updateMany({
      data: { is_revenue_destination: false },
    });

    // Set this account as primary revenue destination
    const updated = await prisma.financialAccount.update({
      where: { id },
      data: { is_revenue_destination: true, is_active: true },
    });

    res.json(updated);
  } catch (err: any) {
    console.error('Error setting revenue destination account:', err);
    res.status(500).json({ detail: 'Error al establecer billetera de ganancias' });
  }
});

// DELETE /api/finance/accounts/:id - Delete financial account
app.delete('/api/finance/accounts/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Disconnect any associated movements so foreign key checks don't block deletion
    await prisma.financialMovement.updateMany({
      where: { origin_account_id: id },
      data: { origin_account_id: null },
    });
    await prisma.financialMovement.updateMany({
      where: { dest_account_id: id },
      data: { dest_account_id: null },
    });

    await prisma.financialAccount.delete({ where: { id } });
    res.json({ message: 'Cuenta eliminada exitosamente' });
  } catch (err: any) {
    console.error('Error deleting financial account:', err);
    res.status(500).json({ detail: 'Error al eliminar cuenta financiera' });
  }
});

// ── 7.2 PROVEEDORES (SUPPLIERS) CRUD & STATS (ADMIN ONLY) ──

// GET /api/finance/suppliers - List all suppliers with stats (supports optional startDate and endDate)
app.get('/api/finance/suppliers', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { startDate, endDate } = req.query;
    const movementWhere: any = {};

    if (startDate || endDate) {
      movementWhere.movement_date = {};
      if (startDate) {
        const { startUtc } = getVeStartAndEndUtc(startDate as string);
        movementWhere.movement_date.gte = startUtc;
      }
      if (endDate) {
        const { endUtc } = getVeStartAndEndUtc(endDate as string);
        movementWhere.movement_date.lte = endUtc;
      }
    }

    const suppliers = await prisma.financialSupplier.findMany({
      where: { is_active: true },
      orderBy: { name: 'asc' },
      include: {
        movements: {
          where: Object.keys(movementWhere).length > 0 ? movementWhere : undefined,
          orderBy: { movement_date: 'desc' },
          select: {
            id: true,
            amount_usd: true,
            amount_ves: true,
            movement_date: true,
            concept: true,
            category: true,
          },
        },
      },
    });

    const formatted = suppliers.map((sup) => {
      const totalPaidUsd = sup.movements.reduce((sum, m) => sum + (m.amount_usd || 0), 0);
      const totalPaidVes = sup.movements.reduce((sum, m) => sum + (m.amount_ves || 0), 0);
      const lastPayment = sup.movements.length > 0 ? sup.movements[0].movement_date : null;

      return {
        id: sup.id,
        name: sup.name,
        category: sup.category || 'materia_prima',
        phone: sup.phone,
        rif_ci: sup.rif_ci,
        bank_info: sup.bank_info,
        notes: sup.notes,
        total_paid_usd: Math.round(totalPaidUsd * 100) / 100,
        total_paid_ves: Math.round(totalPaidVes * 100) / 100,
        payments_count: sup.movements.length,
        last_payment_date: lastPayment,
        recent_movements: sup.movements.slice(0, 10),
      };
    });

    res.json(formatted);
  } catch (err: any) {
    console.error('Error fetching suppliers:', err);
    res.status(500).json({ detail: 'Error al obtener proveedores' });
  }
});

// POST /api/finance/suppliers - Create supplier
app.post('/api/finance/suppliers', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { name, category, phone, rif_ci, bank_info, notes } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ detail: 'El nombre del proveedor es obligatorio' });
    }

    const created = await prisma.financialSupplier.create({
      data: {
        name: name.trim(),
        category: category || 'materia_prima',
        phone: phone ? phone.trim() : null,
        rif_ci: rif_ci ? rif_ci.trim() : null,
        bank_info: bank_info ? bank_info.trim() : null,
        notes: notes ? notes.trim() : null,
        is_active: true,
      },
    });

    res.status(201).json(created);
  } catch (err: any) {
    console.error('Error creating supplier:', err);
    res.status(500).json({ detail: 'Error al registrar proveedor' });
  }
});

// PUT /api/finance/suppliers/:id - Update supplier
app.put('/api/finance/suppliers/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, category, phone, rif_ci, bank_info, notes } = req.body;

    const updated = await prisma.financialSupplier.update({
      where: { id },
      data: {
        name: name !== undefined ? name.trim() : undefined,
        category: category !== undefined ? category : undefined,
        phone: phone !== undefined ? phone.trim() : undefined,
        rif_ci: rif_ci !== undefined ? rif_ci.trim() : undefined,
        bank_info: bank_info !== undefined ? bank_info.trim() : undefined,
        notes: notes !== undefined ? notes.trim() : undefined,
      },
    });

    res.json(updated);
  } catch (err: any) {
    console.error('Error updating supplier:', err);
    res.status(500).json({ detail: 'Error al actualizar proveedor' });
  }
});

// DELETE /api/finance/suppliers/:id - Delete supplier
app.delete('/api/finance/suppliers/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.financialMovement.updateMany({
      where: { supplier_id: id },
      data: { supplier_id: null },
    });
    await prisma.financialSupplier.delete({ where: { id } });
    res.json({ message: 'Proveedor eliminado' });
  } catch (err: any) {
    console.error('Error deleting supplier:', err);
    res.status(500).json({ detail: 'Error al eliminar proveedor' });
  }
});

// ── 7.2.1 NÓMINA & EQUIPO (TEAM MEMBERS PAYROLL) (ADMIN ONLY) ──

// GET /api/finance/team-payroll - List all team members with payroll stats and payment history
app.get('/api/finance/team-payroll', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { startDate, endDate } = req.query;
    const movementWhere: any = {
      category: 'nomina',
    };

    if (startDate || endDate) {
      movementWhere.movement_date = {};
      if (startDate) {
        const { startUtc } = getVeStartAndEndUtc(startDate as string);
        movementWhere.movement_date.gte = startUtc;
      }
      if (endDate) {
        const { endUtc } = getVeStartAndEndUtc(endDate as string);
        movementWhere.movement_date.lte = endUtc;
      }
    }

    // 1. Get all system users
    const users = await prisma.user.findMany({
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });

    // 2. Get all nomina/team movements for the period
    const nominaMovements = await prisma.financialMovement.findMany({
      where: {
        type: 'gasto',
        ...movementWhere,
        OR: [
          { category: 'nomina' },
          { category: 'delivery_empresa' },
          { money_register: 'repartidores' },
        ],
      },
      orderBy: { movement_date: 'desc' },
      include: {
        origin_account: true,
      },
    });

    // Group movements by team member name or reference
    const formatted = users.map((u) => {
      const uNameLower = u.name.trim().toLowerCase();
      const userMovements = nominaMovements.filter((m) => {
        const recip = (m.recipient_name || '').trim().toLowerCase();
        const concept = (m.concept || '').trim().toLowerCase();
        return recip === uNameLower || concept.includes(uNameLower);
      });

      const totalPaidUsd = userMovements.reduce((sum, m) => sum + (m.amount_usd || 0), 0);
      const totalPaidVes = userMovements.reduce((sum, m) => sum + (m.amount_ves || 0), 0);
      const lastPayment = userMovements.length > 0 ? userMovements[0].movement_date : null;

      // Extract bank info from photo_data_url or color or notes if stored, or allow flexible fields
      return {
        id: u.id,
        name: u.name,
        username: u.username,
        role: u.role,
        color: u.color,
        photo_data_url: u.photo_data_url,
        phone: u.phone || null,
        rif_ci: u.rif_ci || null,
        bank_info: u.bank_info || null,
        total_paid_usd: Math.round(totalPaidUsd * 100) / 100,
        total_paid_ves: Math.round(totalPaidVes * 100) / 100,
        payments_count: userMovements.length,
        last_payment_date: lastPayment,
        recent_movements: userMovements.slice(0, 10),
      };
    });

    res.json(formatted);
  } catch (err: any) {
    console.error('Error fetching team payroll:', err);
    res.status(500).json({ detail: 'Error al obtener nómina del equipo' });
  }
});

// PUT /api/finance/team-payroll/:user_id/pago-movil - Update team member's Pago Móvil info
app.put('/api/finance/team-payroll/:user_id/pago-movil', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { user_id } = req.params;
    const { bank, rif_ci, phone, bank_info } = req.body || {};

    const existing = await prisma.user.findUnique({ where: { id: user_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Miembro del equipo no encontrado' });
      return;
    }

    // bank_info can be passed directly or constructed as JSON or string
    const finalBank = bank !== undefined ? (bank || '').trim() : '';
    const finalRif = rif_ci !== undefined ? (rif_ci || '').trim() : '';
    const finalPhone = phone !== undefined ? (phone || '').trim() : '';

    let finalBankInfo = bank_info !== undefined ? bank_info : JSON.stringify({
      bank: finalBank,
      rif_ci: finalRif,
      phone: finalPhone,
    });

    const updated = await prisma.user.update({
      where: { id: user_id },
      data: {
        phone: finalPhone || null,
        rif_ci: finalRif || null,
        bank_info: finalBankInfo,
      },
    });

    res.json({
      id: updated.id,
      name: updated.name,
      phone: updated.phone,
      rif_ci: updated.rif_ci,
      bank_info: updated.bank_info,
      message: 'Datos de Pago Móvil actualizados',
    });
  } catch (err: any) {
    console.error('Error updating team member pago movil:', err);
    res.status(500).json({ detail: 'Error al actualizar datos de pago móvil' });
  }
});

// GET /api/finance/movements - List movements with flexible filters
app.get('/api/finance/movements', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { startDate, endDate, type, category, accountId, supplierId, moneyRegister, q } = req.query;
    const where: any = {};

    if (startDate || endDate) {
      where.movement_date = {};
      if (startDate) {
        const { startUtc } = getVeStartAndEndUtc(startDate as string);
        where.movement_date.gte = startUtc;
      }
      if (endDate) {
        const { endUtc } = getVeStartAndEndUtc(endDate as string);
        where.movement_date.lte = endUtc;
      }
    }

    if (type && type !== 'all') {
      where.type = type;
    }

    if (category && category !== 'all') {
      where.category = category;
    }

    if (accountId && accountId !== 'all') {
      where.OR = [{ origin_account_id: accountId as string }, { dest_account_id: accountId as string }];
    }

    if (supplierId && supplierId !== 'all') {
      where.supplier_id = supplierId as string;
    }

    if (moneyRegister && moneyRegister !== 'all') {
      where.money_register = moneyRegister as string;
    }

    if (q) {
      const searchStr = (q as string).trim();
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { concept: { contains: searchStr, mode: 'insensitive' } },
            { recipient_name: { contains: searchStr, mode: 'insensitive' } },
            { reference: { contains: searchStr, mode: 'insensitive' } },
            { notes: { contains: searchStr, mode: 'insensitive' } },
            { supplier: { name: { contains: searchStr, mode: 'insensitive' } } },
          ],
        },
      ];
    }

    const movements = await prisma.financialMovement.findMany({
      where,
      include: {
        origin_account: true,
        dest_account: true,
        supplier: true,
      },
      orderBy: { movement_date: 'desc' },
      take: 200,
    });

    res.json(movements);
  } catch (err: any) {
    console.error('Error fetching financial movements:', err);
    res.status(500).json({ detail: 'Error al obtener movimientos financieros' });
  }
});

// POST /api/finance/movements - Record a new movement (Gasto, Transformar / Cambio de Divisa, Ingreso Extra)
app.post('/api/finance/movements', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const {
      type,
      category,
      concept,
      amount_usd,
      amount_ves,
      exchange_rate,
      rate_type,
      origin_account_id,
      dest_account_id,
      supplier_id,
      recipient_name,
      reference,
      notes,
      movement_date,
      money_register,
    } = req.body;

    if (!type) {
      return res.status(400).json({ detail: 'El tipo de movimiento es requerido' });
    }

    let resolvedRecipient = recipient_name ? recipient_name.trim() : null;
    let resolvedSupplierId = supplier_id || null;

    if (resolvedSupplierId) {
      const sup = await prisma.financialSupplier.findUnique({ where: { id: resolvedSupplierId } });
      if (sup && !resolvedRecipient) {
        resolvedRecipient = sup.name;
      }
    }

    let resolvedConcept = concept && concept.trim() ? concept.trim() : '';
    if (!resolvedConcept) {
      if (resolvedRecipient) {
        resolvedConcept = `Pago a ${resolvedRecipient}`;
      } else if (category) {
        const catLabels: Record<string, string> = {
          materia_prima: 'Compra de Materia Prima',
          nomina: 'Pago de Nómina',
          gastos_empresa: 'Gasto Operativo de Empresa',
          delivery_empresa: 'Logística / Delivery Empresa',
          servicios: 'Pago de Servicios',
          empaques: 'Compra de Empaques',
          otros: 'Gasto General',
        };
        resolvedConcept = catLabels[category] || 'Gasto Operativo';
      } else {
        resolvedConcept = type === 'transformar' ? 'Cambio de Divisa' : 'Movimiento Financiero';
      }
    }

    const parsedUsd = amount_usd ? parseFloat(amount_usd) : 0;
    const parsedVes = amount_ves ? parseFloat(amount_ves) : 0;
    const parsedRate = exchange_rate ? parseFloat(exchange_rate) : null;

    let finalDate = new Date();
    if (movement_date) {
      if (movement_date.length === 10) {
        const { startUtc } = getVeStartAndEndUtc(movement_date);
        finalDate = new Date(startUtc.getTime() + 12 * 3600 * 1000);
      } else {
        finalDate = new Date(movement_date);
      }
    }

    const userObj = (req as any).user;

    const created = await prisma.financialMovement.create({
      data: {
        type,
        category: category || null,
        concept: resolvedConcept,
        amount_usd: isNaN(parsedUsd) ? 0 : parsedUsd,
        amount_ves: isNaN(parsedVes) ? 0 : parsedVes,
        exchange_rate: parsedRate && !isNaN(parsedRate) ? parsedRate : null,
        rate_type: rate_type || 'manual',
        origin_account_id: origin_account_id || null,
        dest_account_id: dest_account_id || null,
        supplier_id: resolvedSupplierId,
        recipient_name: resolvedRecipient,
        reference: reference ? reference.trim() : null,
        money_register: money_register || (category === 'delivery_empresa' ? 'delivery' : 'negocio'),
        notes: notes ? notes.trim() : null,
        movement_date: finalDate,
        created_by_id: userObj?.id || null,
        created_by_name: userObj?.name || 'Administrador',
      },
      include: {
        origin_account: true,
        dest_account: true,
        supplier: true,
      },
    });

    res.status(201).json(created);
  } catch (err: any) {
    console.error('Error creating financial movement:', err);
    res.status(500).json({ detail: 'Error al registrar movimiento financiero' });
  }
});

// DELETE /api/finance/movements/:id - Delete a movement
app.delete('/api/finance/movements/:id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.financialMovement.delete({ where: { id } });
    res.json({ message: 'Movimiento eliminado exitosamente' });
  } catch (err: any) {
    console.error('Error deleting financial movement:', err);
    res.status(500).json({ detail: 'Error al eliminar movimiento financiero' });
  }
});

// GET /api/finance/overview - Comprehensive financial control and breakdown
app.get('/api/finance/overview', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const todayVe = getVeDateStr(new Date());
    const startDateStr = (req.query.startDate as string) || todayVe.substring(0, 7) + '-01'; // Default 1st day of current month
    const endDateStr = (req.query.endDate as string) || todayVe;

    const { startUtc } = getVeStartAndEndUtc(startDateStr);
    const { endUtc } = getVeStartAndEndUtc(endDateStr);

    const appSettings = await getLightAppSettings();
    const currentRate = appSettings?.exchange_rate_ves || 36.5;
    const driverPct = appSettings?.delivery_driver_pct !== undefined && appSettings?.delivery_driver_pct !== null ? appSettings.delivery_driver_pct : 85.0;
    const companyDeliveryPct = Math.max(0, 100 - driverPct); // e.g. 15%

    // 1. Fetch sales orders within range
    const ordersInRange = await prisma.order.findMany({
      where: {
        is_quote: false,
        created_at: { gte: startUtc, lte: endUtc },
      },
      include: { items: true },
    });

    const paidOrders = ordersInRange.filter((o) => o.status !== 'cancelado' && o.status !== 'cotizacion' && o.status !== 'sin_pagar');
    const revenueTotal = paidOrders.reduce((s, o) => s + (o.total_usd || 0), 0);
    const revenueDelivery = paidOrders.reduce((s, o) => s + (o.delivery_fee || 0), 0);
    const revenueProducts = revenueTotal - revenueDelivery;

    // Company's share from delivery
    const companyDeliveryProfit = Math.round(((revenueDelivery * companyDeliveryPct) / 100) * 100) / 100;
    const driversDeliveryTotal = Math.round(((revenueDelivery * driverPct) / 100) * 100) / 100;

    // 2. Fetch financial movements within range
    const movementsInRange = await prisma.financialMovement.findMany({
      where: {
        movement_date: { gte: startUtc, lte: endUtc },
      },
      include: {
        origin_account: true,
        dest_account: true,
      },
      orderBy: { movement_date: 'desc' },
    });

    // Expenses breakdown by category
    const expenseCategories: Record<string, { label: string; amount_usd: number; amount_ves: number; count: number; color: string }> = {
      materia_prima: { label: 'Materia Prima e Insumos', amount_usd: 0, amount_ves: 0, count: 0, color: '#3F634A' },
      nomina: { label: 'Nómina y Sueldos', amount_usd: 0, amount_ves: 0, count: 0, color: '#4285F4' },
      gastos_empresa: { label: 'Gastos de Empresa', amount_usd: 0, amount_ves: 0, count: 0, color: '#C27A29' },
      delivery_empresa: { label: 'Delivery y Logística', amount_usd: 0, amount_ves: 0, count: 0, color: '#E3742F' },
      servicios: { label: 'Servicios y Alquiler', amount_usd: 0, amount_ves: 0, count: 0, color: '#9C27B0' },
      empaques: { label: 'Empaques y Cajas', amount_usd: 0, amount_ves: 0, count: 0, color: '#501122' },
      otros: { label: 'Otros Gastos', amount_usd: 0, amount_ves: 0, count: 0, color: '#78686C' },
    };

    let totalExpensesUsd = 0;
    let totalExpensesVes = 0;
    let totalExtraIncomeUsd = 0;
    let totalExtraIncomeVes = 0;
    let deliveryRegisterExpenses = 0;
    let driversRegisterPaid = 0;

    movementsInRange.forEach((m) => {
      const rate = m.exchange_rate || currentRate;
      let effectiveUsd = m.amount_usd || 0;
      let effectiveVes = m.amount_ves || 0;

      if (effectiveUsd === 0 && effectiveVes > 0 && rate > 0) {
        effectiveUsd = Math.round((effectiveVes / rate) * 100) / 100;
      }
      if (effectiveVes === 0 && effectiveUsd > 0 && rate > 0) {
        effectiveVes = Math.round(effectiveUsd * rate * 100) / 100;
      }

      if (m.type === 'gasto') {
        if (m.money_register === 'delivery') {
          deliveryRegisterExpenses += effectiveUsd;
        } else if (m.money_register === 'repartidores') {
          driversRegisterPaid += effectiveUsd;
        }

        const catKey = m.category || 'otros';
        if (!expenseCategories[catKey]) {
          const cleanLabel = catKey.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
          expenseCategories[catKey] = {
            label: cleanLabel,
            amount_usd: 0,
            amount_ves: 0,
            count: 0,
            color: '#501122',
          };
        }

        expenseCategories[catKey].amount_usd += effectiveUsd;
        expenseCategories[catKey].amount_ves += effectiveVes;
        expenseCategories[catKey].count += 1;

        totalExpensesUsd += effectiveUsd;
        totalExpensesVes += effectiveVes;
      } else if (m.type === 'ingreso_extra') {
        totalExtraIncomeUsd += effectiveUsd;
        totalExtraIncomeVes += effectiveVes;
      }
    });

    // Net profit calculation
    // Total income generated for company = product sales + company's delivery margin + extra incomes
    const totalCompanyIncomeUsd = revenueProducts + companyDeliveryProfit + totalExtraIncomeUsd;
    const netProfitUsd = totalCompanyIncomeUsd - totalExpensesUsd;

    // Accounts balances
    await ensureDefaultFinancialAccounts();
    const allAccounts = await prisma.financialAccount.findMany({ where: { is_active: true } });
    const allMovements = await prisma.financialMovement.findMany();

    const accountsSummary = allAccounts.map((acc) => {
      let balance = acc.initial_balance || 0;
      const isVes = acc.currency === 'VES';

      allMovements.forEach((m) => {
        if (m.origin_account_id === acc.id) {
          if (m.type === 'gasto' || m.type === 'transformar' || m.type === 'ajuste_salida') {
            const outAmt = isVes ? (m.amount_ves || (m.amount_usd || 0) * (m.exchange_rate || 1)) : (m.amount_usd || 0);
            balance -= outAmt;
          }
        }
        if (m.dest_account_id === acc.id) {
          if (m.type === 'transformar' || m.type === 'ingreso_extra' || m.type === 'ajuste_entrada') {
            const inAmt = isVes ? (m.amount_ves || (m.amount_usd || 0) * (m.exchange_rate || 1)) : (m.amount_usd || 0);
            balance += inAmt;
          }
        }
      });

      return {
        id: acc.id,
        name: acc.name,
        type: acc.type,
        currency: acc.currency,
        color: acc.color,
        is_revenue_destination: acc.is_revenue_destination,
        balance: Math.round(balance * 100) / 100,
      };
    });

    const revenueDestinationAccount = accountsSummary.find((a) => a.is_revenue_destination) || accountsSummary[0] || null;

    res.json({
      period: {
        startDate: startDateStr,
        endDate: endDateStr,
      },
      revenue_destination_account: revenueDestinationAccount,
      income: {
        revenue_total: Math.round(revenueTotal * 100) / 100,
        revenue_products: Math.round(revenueProducts * 100) / 100,
        revenue_delivery: Math.round(revenueDelivery * 100) / 100,
        company_delivery_profit: Math.round(companyDeliveryProfit * 100) / 100,
        company_delivery_expenses: Math.round(deliveryRegisterExpenses * 100) / 100,
        company_delivery_net: Math.round((companyDeliveryProfit - deliveryRegisterExpenses) * 100) / 100,
        drivers_delivery_total: Math.round(driversDeliveryTotal * 100) / 100,
        drivers_delivery_paid: Math.round(driversRegisterPaid * 100) / 100,
        drivers_delivery_net: Math.round((driversDeliveryTotal - driversRegisterPaid) * 100) / 100,
        company_delivery_pct: companyDeliveryPct,
        driver_pct: driverPct,
        extra_income_usd: Math.round(totalExtraIncomeUsd * 100) / 100,
        extra_income_ves: Math.round(totalExtraIncomeVes * 100) / 100,
        total_company_income_usd: Math.round(totalCompanyIncomeUsd * 100) / 100,
      },
      expenses: {
        total_usd: Math.round(totalExpensesUsd * 100) / 100,
        total_ves: Math.round(totalExpensesVes),
        categories: Object.entries(expenseCategories).map(([key, data]) => ({
          key,
          ...data,
          amount_usd: Math.round(data.amount_usd * 100) / 100,
          amount_ves: Math.round(data.amount_ves),
        })),
      },
      net_profit: {
        usd: Math.round(netProfitUsd * 100) / 100,
        ves: Math.round(netProfitUsd * currentRate),
      },
      accounts: accountsSummary,
      recent_movements: movementsInRange.slice(0, 15),
    });
  } catch (err: any) {
    console.error('Error fetching financial overview:', err);
    res.status(500).json({ detail: 'Error al obtener resumen de finanzas' });
  }
});

app.get('/api/dashboard/client-stats', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const q = (req.query.q as string || '').trim();
    const limit = Math.max(1, Math.min(parseInt((req.query.limit as string) || '50', 10), 200));

    const total_customers = await prisma.customer.count();

    const deliveredOrders = await prisma.order.findMany({
      where: { status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] }, is_quote: false },
      select: { customer_id: true, customer_phone: true },
    });

    const allCustomers = await prisma.customer.findMany();
    const formattedCustomers = allCustomers.map((c) => {
      const fc = formatCustomer(c);
      const memLocs = getCustomerSavedLocations(c.id);
      return {
        ...fc,
        saved_locations: memLocs.length > 0 ? memLocs : (fc.saved_locations || []).map(normalizeSavedLocationItem),
      };
    });

    const phoneMap = new Map<string, string>();
    allCustomers.forEach((c) => {
      const pDigits = (c.phone || '').replace(/[^0-9]/g, '');
      if (pDigits.length >= 7) {
        phoneMap.set(pDigits.slice(-10), c.id);
      }
    });

    const countsMap = new Map<string, number>();
    deliveredOrders.forEach((o) => {
      let cId = o.customer_id;
      if (!cId && o.customer_phone) {
        const oDigits = o.customer_phone.replace(/[^0-9]/g, '');
        if (oDigits.length >= 7) cId = phoneMap.get(oDigits.slice(-10)) || null;
      }
      if (cId) {
        countsMap.set(cId, (countsMap.get(cId) || 0) + 1);
      }
    });

    let listWithCounts = formattedCustomers.map((c) => ({
      ...c,
      order_count: countsMap.get(c.id) || 0,
    }));

    const repeat_customers = listWithCounts.filter((c) => (c.order_count || 0) > 1).length;
    const unassigned_gender_count = listWithCounts.filter((c) => !c.gender || (c.gender !== 'M' && c.gender !== 'F')).length;

    // Distribución acumulativa de clientes por pedidos: 1+, 2+, 3+, ..., 10+ y >10
    const order_buckets: Record<string, number> = {
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
      '6': 0,
      '7': 0,
      '8': 0,
      '9': 0,
      '10': 0,
      '10+': 0,
    };

    listWithCounts.forEach((c) => {
      const cnt = c.order_count || 0;
      if (cnt >= 1) order_buckets['1']++;
      if (cnt >= 2) order_buckets['2']++;
      if (cnt >= 3) order_buckets['3']++;
      if (cnt >= 4) order_buckets['4']++;
      if (cnt >= 5) order_buckets['5']++;
      if (cnt >= 6) order_buckets['6']++;
      if (cnt >= 7) order_buckets['7']++;
      if (cnt >= 8) order_buckets['8']++;
      if (cnt >= 9) order_buckets['9']++;
      if (cnt >= 10) order_buckets['10']++;
      if (cnt > 10) order_buckets['10+']++;
    });

    if (q) {
      const qNormalized = normalizeText(q).trim();
      const tokens = qNormalized.split(/\s+/).filter(Boolean);
      const digits = q.replace(/[^0-9]/g, '');

      listWithCounts = listWithCounts.filter((c) => {
        const nameNorm = normalizeText(c.name);
        const phoneNorm = normalizeText(c.phone || '');
        const phoneDigits = (c.phone || '').replace(/[^0-9]/g, '');
        const numStr = c.customer_number != null ? String(c.customer_number) : '';

        const matchesTokens = tokens.length > 0 && tokens.every(
          (tok) => {
            const rawTok = tok.replace(/^#/, '');
            return (
              nameNorm.includes(tok) ||
              phoneNorm.includes(tok) ||
              (numStr && (numStr === rawTok || numStr.includes(rawTok)))
            );
          }
        );
        const matchesDigits = !!(digits && (phoneDigits.includes(digits) || (numStr && numStr.includes(digits))));

        return matchesTokens || matchesDigits;
      });
    }

    // Sort by order_count desc (most delivered orders to least), then created_at desc
    listWithCounts.sort((a, b) => (b.order_count - a.order_count) || (new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()));

    const topCustomers = listWithCounts.slice(0, limit);

    res.json({
      total_customers,
      repeat_customers,
      unassigned_gender_count,
      active_in_period: total_customers,
      period_revenue: 0,
      period_orders: 0,
      order_buckets,
      customers: topCustomers,
    });
  } catch (err: any) {
    console.error('Error getting client stats:', err);
    res.status(500).json({ detail: 'Error al obtener estadísticas de clientes' });
  }
});

app.get('/api/dashboard/stats', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const total_orders = await prisma.order.count({ where: { is_quote: false } });
    const total_customers = await prisma.customer.count();
    const total_pending = await prisma.order.count({ where: { is_quote: false, status: 'pendiente' } });

    const revAgg = await prisma.order.aggregate({
      where: { status: { notIn: ['cancelado', 'cotizacion', 'sin_pagar'] }, is_quote: false },
      _sum: { total_usd: true },
    });
    const total_revenue_usd = Math.round((revAgg._sum.total_usd || 0) * 100) / 100;

    res.json({
      total_orders,
      total_customers,
      total_pending,
      total_revenue_usd,
      daily_stats: [],
    });
  } catch (err: any) {
    console.error('Error getting dashboard stats:', err);
    res.status(500).json({ detail: 'Error al obtener estadísticas del dashboard' });
  }
});

async function computeDashboardRecords() {
  const now = Date.now();
  if (recordsCache && recordsCache.expiresAt > now) {
    return recordsCache.data;
  }
  if (recordsInFlightPromise) {
    return recordsInFlightPromise;
  }

  recordsInFlightPromise = (async () => {
    const orders = await prisma.order.findMany({
      where: {
        is_quote: false,
        status: { notIn: ['cancelado', 'cotizacion', 'sin_pagar'] },
      },
      select: { created_at: true, paid_at: true, total_usd: true },
    });

    const daysMap: Record<string, number> = {};
    const monthsMap: Record<string, number> = {};

    orders.forEach((o: any) => {
      const dt = o.paid_at || o.created_at;
      const dStr = getVeDateStr(dt);
      const mStr = dStr.substring(0, 7);

      daysMap[dStr] = (daysMap[dStr] || 0) + (o.total_usd || 0);
      monthsMap[mStr] = (monthsMap[mStr] || 0) + (o.total_usd || 0);
    });

    const todayStr = getVeTodayStr();
    const currentMonthStr = todayStr.substring(0, 7);

    const todayRev = Math.round((daysMap[todayStr] || 0) * 100) / 100;
    const currentMonthRev = Math.round((monthsMap[currentMonthStr] || 0) * 100) / 100;

    const pastDaysList = Object.entries(daysMap)
      .filter(([d]) => d !== todayStr)
      .map(([date, total]) => ({ date, total: Math.round(total * 100) / 100 }))
      .sort((a, b) => b.total - a.total);

    const top_days = pastDaysList.slice(0, 5);

    const pastMaxDayRecord = pastDaysList.length > 0 ? pastDaysList[0].total : todayRev;
    const pastMaxDayRecordDate = pastDaysList.length > 0 ? pastDaysList[0].date : todayStr;
    const dailyBroken = pastDaysList.length > 0 ? todayRev > pastMaxDayRecord : false;

    const pastMonthsList = Object.entries(monthsMap)
      .filter(([m]) => m !== currentMonthStr)
      .map(([month, total]) => ({ month, total: Math.round(total * 100) / 100 }))
      .sort((a, b) => b.total - a.total);

    const monthNamesES = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
    ];

    const formatMonthName = (mStr: string) => {
      if (!mStr) return '';
      const [y, m] = mStr.split('-').map(Number);
      return `${monthNamesES[(m || 1) - 1]} ${y}`;
    };

    const isFirstMonth = pastMonthsList.length === 0;
    const pastMaxMonthRecord = !isFirstMonth ? pastMonthsList[0].total : currentMonthRev;
    const pastMaxMonthRecordName = !isFirstMonth ? formatMonthName(pastMonthsList[0].month) : formatMonthName(currentMonthStr);
    const monthlyBroken = !isFirstMonth ? currentMonthRev > pastMaxMonthRecord : false;

    const result = {
      today: {
        revenue: todayRev,
        record: pastMaxDayRecord,
        record_date: pastMaxDayRecordDate,
        broken: dailyBroken,
      },
      month: {
        revenue: currentMonthRev,
        record: pastMaxMonthRecord,
        record_month: pastMaxMonthRecordName,
        broken: monthlyBroken,
        is_first_month: isFirstMonth,
      },
      top_days,
    };

    recordsCache = { data: result, expiresAt: Date.now() + 300000 };
    lastKnownRecordsSnapshot = result;
    return result;
  })().finally(() => {
    recordsInFlightPromise = null;
  });

  return recordsInFlightPromise;
}

function toRecordsProgressOnly(records: any) {
  const todayRecord = Number(records?.today?.record) || 0;
  const todayRevenue = Number(records?.today?.revenue) || 0;
  const todayBroken = Boolean(records?.today?.broken);
  let dailyPct = 0;
  if (todayRecord > 0) {
    const exact = (todayRevenue / todayRecord) * 100;
    dailyPct = todayBroken || todayRevenue >= todayRecord
      ? Math.max(100, Math.round(exact))
      : Math.min(99, Math.round(exact));
  } else if (todayRevenue > 0) {
    dailyPct = 100;
  }

  const isFirstMonth = Boolean(records?.month?.is_first_month);
  const monthRecord = Number(records?.month?.record) || 0;
  const monthRevenue = Number(records?.month?.revenue) || 0;
  const monthBroken = Boolean(records?.month?.broken);
  let monthlyPct = 0;
  if (isFirstMonth) {
    monthlyPct = monthRevenue > 0 ? 100 : 0;
  } else if (monthRecord > 0) {
    const exact = (monthRevenue / monthRecord) * 100;
    monthlyPct = monthBroken || monthRevenue >= monthRecord
      ? Math.max(100, Math.round(exact))
      : Math.min(99, Math.round(exact));
  } else if (monthRevenue > 0) {
    monthlyPct = 100;
  }

  return {
    today: {
      pct: Math.max(0, dailyPct),
      broken: todayBroken,
    },
    month: {
      pct: Math.max(0, monthlyPct),
      broken: monthBroken,
      is_first_month: isFirstMonth,
    },
  };
}

app.get('/api/dashboard/records', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    const result = await computeDashboardRecords();
    res.json(result);
  } catch (err: any) {
    console.error('Error fetching records:', err);
    res.status(500).json({ detail: 'Error al obtener records' });
  }
});

// Unified initial load endpoint for Admin / Vendor Dashboard to replace ~10 separate HTTP calls on mount
app.get('/api/dashboard/bootstrap', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    await Promise.all([
      ensureUserWhatsappAccessColumn(),
      ensurePagoMovilVerifiedSourceColumn(),
    ]);
    const user = req.user!;
    const isAdmin = user.role === 'admin';
    const mondayStr = getVeMondayStr();
    const mondayStartUtc = getVeStartAndEndUtc(mondayStr).startUtc;
    const pendingStatuses = ['pendiente', 'en_camino', 'sin_pagar'];

    const orderWhere: any = {
      is_quote: false,
      OR: [
        { status: { in: pendingStatuses } },
        { created_at: { gte: mondayStartUtc } },
        { paid_at: { gte: mondayStartUtc } },
        { scheduled_for: { gte: mondayStr } },
      ],
    };

    const ve = getVeDateTimeParts();
    const targetDateStr = `${ve.year}-${String(ve.month).padStart(2, '0')}-${String(ve.day).padStart(2, '0')}`;
    const startOfDay = new Date(`${targetDateStr}T00:00:00-04:00`);
    const endOfDay = new Date(`${targetDateStr}T23:59:59.999-04:00`);
    const pmWhere = { created_at: { gte: startOfDay, lte: endOfDay } };

    const [
      rawOrders,
      allUsers,
      flavorsList,
      settings,
      records,
      notificationsList,
      pmNotifications,
      pmUnverifiedCount,
    ] = await Promise.all([
      prisma.order.findMany({
        where: orderWhere,
        include: { items: true },
        orderBy: { created_at: 'desc' },
        take: 350,
      }),
      prisma.user.findMany({ orderBy: { created_at: 'asc' } }),
      prisma.flavor.findMany({
        orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
      }),
      getLightAppSettings(),
      isAdmin ? computeDashboardRecords() : Promise.resolve(null),
      prisma.notification.findMany({
        where: { user_id: user.user_id },
        orderBy: { created_at: 'desc' },
        take: 40,
      }),
      prisma.pagoMovilNotification.findMany({
        where: pmWhere,
        orderBy: [{ created_at: 'desc' }],
      }),
      prisma.pagoMovilNotification.count({
        where: { ...pmWhere, verified: false },
      }),
    ]);

    const photoMap = new Map<string, string | null>();
    allUsers.forEach((u) => {
      if (u.role === 'delivery') {
        photoMap.set(u.id, u.photo_data_url || null);
      }
    });

    refreshFlavorCanonicalCache(
      flavorsList,
      cachedSalesWebConfigMemory?.data && typeof cachedSalesWebConfigMemory.data === 'object'
        ? cachedSalesWebConfigMemory.data
        : undefined
    );

    let orders = rawOrders.map((o) => {
      const formatted = formatOrder(o);
      return {
        ...formatted,
        delivery_photo_url: formatted.delivery_id ? photoMap.get(formatted.delivery_id) || null : null,
      };
    });

    orders = await enrichSinPagarOrdersWithMatchedCustomers(orders);

    const fiveMinutesAgoMs = Date.now() - 5 * 60 * 1000;
    const delivery_locations = allUsers
      .filter(
        (u) =>
          u.location_lat !== null &&
          u.location_lng !== null &&
          u.location_updated_at &&
          u.location_updated_at.getTime() >= fiveMinutesAgoMs
      )
      .map((u) => {
        const memLoc = activeDriverLocations.get(u.id);
        const dbTime = u.location_updated_at ? u.location_updated_at.getTime() : 0;
        const memTime = memLoc?.updated_at ? new Date(memLoc.updated_at).getTime() : 0;
        const useMem = memLoc && memTime > dbTime;
        return {
          delivery_id: u.id,
          driver_id: u.id,
          name: u.name || u.username,
          username: u.username,
          photo_url: u.photo_data_url || null,
          color: u.color || null,
          lat: useMem ? memLoc.lat : u.location_lat!,
          lng: useMem ? memLoc.lng : u.location_lng!,
          speed: useMem ? memLoc.speed : 0,
          bearing: useMem ? memLoc.heading : 0,
          updated_at: useMem
            ? memLoc.updated_at
            : u.location_updated_at
            ? u.location_updated_at.toISOString()
            : new Date().toISOString(),
        };
      });

    const visibleUsers = (isAdmin ? allUsers : allUsers.filter((u) => u.role === 'delivery')).map((u) => {
      const formatted = formatUser(u);
      const { password_hash, ...rest } = formatted;
      return rest;
    });

    const currentMinutes = ve.hour * 60 + ve.minute;
    const autoSchedule = settings?.tracking_auto_schedule ?? true;
    const autoStart = settings?.tracking_auto_start || '10:00';
    const autoEnd = settings?.tracking_auto_end || '19:15';
    const [startH, startM] = autoStart.split(':').map((n: string) => parseInt(n, 10));
    const [endH, endM] = autoEnd.split(':').map((n: string) => parseInt(n, 10));
    const startMinutes = (isNaN(startH) ? 10 : startH) * 60 + (isNaN(startM) ? 0 : startM);
    const endMinutes = (isNaN(endH) ? 19 : endH) * 60 + (isNaN(endM) ? 15 : endM);
    const isInSchedule = currentMinutes >= startMinutes && currentMinutes < endMinutes;

    const formattedSettings = settings
      ? {
          key: settings.key,
          exchange_rate_ves: settings.exchange_rate_ves ?? 36.5,
          delivery_driver_pct: settings.delivery_driver_pct ?? 85.0,
          central_point_url: settings.central_point_url,
          central_point_lat: settings.central_point_lat,
          central_point_lng: settings.central_point_lng,
          logo_url: settings.logo_url || '/logo.svg',
          favicon_url: settings.favicon_url || '/isotipo.webp',
          font_family: settings.font_family || 'Playfair Display',
          primary_color: settings.primary_color || '#501122',
          secondary_color: settings.secondary_color || '#FBF7F0',
          app_title: settings.app_title || "Lubo's Tiramisú",
          app_subtitle: settings.app_subtitle || 'Gestión y Logística',
          tracking_enabled: settings.tracking_enabled ?? true,
          tracking_auto_schedule: autoSchedule,
          tracking_auto_start: autoStart,
          tracking_auto_end: autoEnd,
          tracking_in_schedule: isInSchedule,
          ve_current_time: ve.timeStr,
          updated_at: settings.updated_at ? settings.updated_at.toISOString() : undefined,
        }
      : {
          exchange_rate_ves: 36.5,
          delivery_driver_pct: 85.0,
          logo_url: '/logo.svg',
          favicon_url: '/isotipo.webp',
          font_family: 'Playfair Display',
          primary_color: '#501122',
          secondary_color: '#FBF7F0',
          app_title: "Lubo's Tiramisú",
          app_subtitle: 'Gestión y Logística',
          tracking_enabled: true,
          tracking_auto_schedule: true,
          tracking_auto_start: '10:00',
          tracking_auto_end: '19:15',
          tracking_in_schedule: isInSchedule,
          ve_current_time: ve.timeStr,
        };

    const bank_logos =
      settings?.bank_logos && typeof settings.bank_logos === 'object' ? settings.bank_logos : {};

    const enrichedNotifications = await attachOrderScheduleMetaToNotifications(notificationsList, rawOrders);

    res.json({
      orders,
      delivery_locations,
      flavors: flavorsList.map(formatFlavor),
      users: visibleUsers,
      settings: formattedSettings,
      records: isAdmin ? records : null,
      notifications: enrichedNotifications,
      pagomovil: {
        notifications: pmNotifications,
        unverified_count: pmUnverifiedCount,
        status: getStoredPagoMovilStatus(),
      },
      bank_logos,
    });
  } catch (err: any) {
    console.error('Error in /api/dashboard/bootstrap:', err);
    res.status(500).json({ detail: 'Error al cargar datos iniciales' });
  }
});

app.get('/api/dashboard/report', requireRoles('admin', 'operador', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { preset = 'today', date_from, date_to, status } = req.query as Record<string, string>;

    // Calculate dates in America/Caracas timezone (VE)
    const todayStr = getVeTodayStr();

    let startDateStr = '';
    let endDateStr = '';

    if (preset === 'custom' || date_from || date_to) {
      startDateStr = (date_from || date_to || todayStr).trim();
      endDateStr = (date_to || date_from || todayStr).trim();
      if (startDateStr && endDateStr && startDateStr > endDateStr) {
        const tmp = startDateStr;
        startDateStr = endDateStr;
        endDateStr = tmp;
      }
    } else if (preset === 'today') {
      startDateStr = todayStr;
      endDateStr = todayStr;
    } else if (preset === 'yesterday') {
      const [y, m, d] = todayStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0));
      startDateStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      endDateStr = startDateStr;
    } else if (preset === 'last7') {
      const [y, m, d] = todayStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d - 6, 12, 0, 0));
      startDateStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      endDateStr = todayStr;
    } else if (preset === 'this_week') {
      startDateStr = getVeMondayStr();
      endDateStr = todayStr;
    } else if (preset === 'last_week') {
      const thisMonStr = getVeMondayStr();
      const [y, m, d] = thisMonStr.split('-').map(Number);
      const lastMon = new Date(Date.UTC(y, m - 1, d - 7, 12, 0, 0));
      const lastSun = new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0));
      startDateStr = `${lastMon.getUTCFullYear()}-${String(lastMon.getUTCMonth() + 1).padStart(2, '0')}-${String(lastMon.getUTCDate()).padStart(2, '0')}`;
      endDateStr = `${lastSun.getUTCFullYear()}-${String(lastSun.getUTCMonth() + 1).padStart(2, '0')}-${String(lastSun.getUTCDate()).padStart(2, '0')}`;
    } else if (preset === 'this_month') {
      startDateStr = `${todayStr.substring(0, 7)}-01`;
      endDateStr = todayStr;
    } else if (preset === 'last_month') {
      const [year, month] = todayStr.substring(0, 7).split('-').map(Number);
      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;
      const pStr = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
      const lastDayNum = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
      startDateStr = `${pStr}-01`;
      endDateStr = `${pStr}-${String(lastDayNum).padStart(2, '0')}`;
    }

    const statusFilterList = status && status !== 'all' ? status.split(',') : null;

    const whereReport: any = { is_quote: false };
    let periodStartUtc: Date | null = null;
    let periodEndUtc: Date | null = null;

    if (startDateStr || endDateStr) {
      const dateFilter: any = {};
      if (startDateStr) {
        const { startUtc } = getVeStartAndEndUtc(startDateStr);
        dateFilter.gte = startUtc;
        periodStartUtc = startUtc;
      }
      if (endDateStr) {
        const { endUtc } = getVeStartAndEndUtc(endDateStr);
        dateFilter.lte = endUtc;
        periodEndUtc = endUtc;
      }
      // Align with order approval/payment date (paid_at || created_at), matching RecordsBar and Finance
      whereReport.OR = [
        { paid_at: dateFilter },
        { paid_at: null, created_at: dateFilter },
      ];
    }
    if (statusFilterList) {
      whereReport.status = { in: statusFilterList };
    } else {
      whereReport.status = { notIn: ['sin_pagar', 'cotizacion'] };
    }

    const [filteredOrders, allHistoricalOrders, dbDrivers, dbFlavors, salesWebConfig] = await Promise.all([
      prisma.order.findMany({
        where: whereReport,
        include: { items: true },
        orderBy: { created_at: 'asc' },
      }),
      prisma.order.findMany({
        where: { status: { notIn: ['cancelado', 'sin_pagar', 'cotizacion'] }, is_quote: false },
        select: { id: true, created_at: true, paid_at: true, customer_id: true, customer_phone: true, customer_name: true, order_type: true },
        orderBy: { created_at: 'asc' },
      }),
      prisma.user.findMany({
        where: { role: { in: ['repartidor', 'delivery'] } },
        select: { id: true, name: true }
      }),
      prisma.flavor.findMany({
        orderBy: { sort_order: 'asc' },
        select: { id: true, name: true, available: true, sort_order: true }
      }),
      getPersistedSalesWebConfig(),
    ]);

    refreshFlavorCanonicalCache(dbFlavors, salesWebConfig);

    const total_orders = filteredOrders.length;
    const paidOrders = filteredOrders.filter((o) => o.status !== 'cancelado' && o.status !== 'sin_pagar' && o.status !== 'cotizacion');
    const cancelledOrders = filteredOrders.filter((o) => o.status === 'cancelado');
    const total_delivered = paidOrders.length;
    const total_cancelled = cancelledOrders.length;
    const cancellation_rate = total_orders > 0 ? Math.round((total_cancelled / total_orders) * 1000) / 10 : 0;

    const total_revenue = Math.round(paidOrders.reduce((sum, o) => sum + (o.total_usd || 0), 0) * 100) / 100;
    const delivery_revenue = Math.round(paidOrders.reduce((sum, o) => sum + (o.delivery_fee || 0), 0) * 100) / 100;
    const product_revenue = Math.round((total_revenue - delivery_revenue) * 100) / 100;

    const avg_ticket = total_delivered > 0 ? Math.round((total_revenue / total_delivered) * 100) / 100 : 0;

    const pickupOrders = paidOrders.filter((o) => o.order_type === 'pickup');
    const tiendaOrders = paidOrders.filter((o) => o.order_type === 'tienda');
    const deliveryOrders = paidOrders.filter((o) => o.order_type !== 'pickup' && o.order_type !== 'tienda');
    const pickup_count = pickupOrders.length;
    const tienda_count = tiendaOrders.length;
    const delivery_count = deliveryOrders.length;
    const pickup_revenue = Math.round(pickupOrders.reduce((sum, o) => sum + (o.total_usd || 0), 0) * 100) / 100;
    const tienda_revenue = Math.round(tiendaOrders.reduce((sum, o) => sum + (o.total_usd || 0), 0) * 100) / 100;
    const delivery_orders_revenue = Math.round(deliveryOrders.reduce((sum, o) => sum + (o.total_usd || 0), 0) * 100) / 100;

    // Helper to identify unique customer across orders
    const getCustKey = (o: { customer_id?: string | null; customer_phone?: string | null; customer_name?: string | null; id: string }) => {
      const rawPhone = (o.customer_phone || '').trim();
      const rawName = (o.customer_name || '').trim();
      if (o.customer_id) return `id_${o.customer_id}`;
      if (rawPhone) return `phone_${rawPhone.replace(/[^0-9]/g, '')}`;
      if (rawName) return `name_${rawName.toLowerCase()}`;
      return `order_${o.id}`;
    };

    // Group all historical non-cancelled orders by customer key (excluding tienda walk-ins)
    const customerHistoryMap = new Map<string, Array<Date>>();
    allHistoricalOrders.forEach((o) => {
      if (o.order_type === 'tienda') return;
      const k = getCustKey(o);
      const list = customerHistoryMap.get(k) || [];
      list.push(new Date(o.paid_at || o.created_at));
      customerHistoryMap.set(k, list);
    });

    // Customers who bought in the FILTERED PERIOD (agenda contacts)
    const periodCustomerMap = new Map<string, { name: string; phone: string }>();
    paidOrders.forEach((o) => {
      if (o.order_type === 'tienda') return;
      const rawPhone = (o.customer_phone || '').trim();
      const rawName = (o.customer_name || '').trim();
      const key = getCustKey(o);

      if (!periodCustomerMap.has(key)) {
        periodCustomerMap.set(key, {
          name: rawName || 'Cliente',
          phone: rawPhone,
        });
      }
    });

    const agenda_customers = periodCustomerMap.size;
    const tienda_customers = tiendaOrders.length;
    const total_buyers = agenda_customers + tienda_customers;
    const unique_customers = total_buyers;
    let new_customers = 0;
    let repeat_customers = 0;
    let customers_1_order = 0;
    let customers_2_orders = 0;
    let customers_3_orders = 0;
    let customers_4_plus_orders = 0;

    periodCustomerMap.forEach((custInfo, custKey) => {
      const history = customerHistoryMap.get(custKey) || [];

      // Count orders prior to the start of this period
      const priorCount = periodStartUtc
        ? history.filter((d) => d < periodStartUtc!).length
        : 0;

      // Count orders up to the end of this period
      const cumulativeCount = periodEndUtc
        ? history.filter((d) => d <= periodEndUtc!).length
        : history.length;

      // Classification: New if 0 prior orders, Repeat if >0 prior orders
      if (priorCount === 0) {
        new_customers++;
      } else {
        repeat_customers++;
      }

      // Cumulative order count distribution at the end of this period
      if (cumulativeCount === 1) customers_1_order++;
      else if (cumulativeCount === 2) customers_2_orders++;
      else if (cumulativeCount === 3) customers_3_orders++;
      else if (cumulativeCount >= 4) customers_4_plus_orders++;
    });

    const retention_rate = agenda_customers > 0 ? Math.round((repeat_customers / agenda_customers) * 100) : 0;
    const pct_new = total_buyers > 0 ? Math.round((new_customers / total_buyers) * 100) : 0;
    const pct_repeat = total_buyers > 0 ? Math.round((repeat_customers / total_buyers) * 100) : 0;
    const pct_tienda = total_buyers > 0 ? Math.round((tienda_customers / total_buyers) * 100) : 0;
    const pct_1_order = agenda_customers > 0 ? Math.round((customers_1_order / agenda_customers) * 100) : 0;
    const pct_2_orders = agenda_customers > 0 ? Math.round((customers_2_orders / agenda_customers) * 100) : 0;
    const pct_3_orders = agenda_customers > 0 ? Math.round((customers_3_orders / agenda_customers) * 100) : 0;
    const pct_4_plus_orders = agenda_customers > 0 ? Math.round((customers_4_plus_orders / agenda_customers) * 100) : 0;

    // Daily Chart
    const dailyMap = new Map<string, { revenue: number; product_revenue: number; delivery_revenue: number; orders: number }>();
    paidOrders.forEach((o) => {
      const dStr = getVeDateStr(o.paid_at || o.created_at);
      const cur = dailyMap.get(dStr) || { revenue: 0, product_revenue: 0, delivery_revenue: 0, orders: 0 };
      const orderTotal = o.total_usd || 0;
      const orderDel = o.delivery_fee || 0;
      const orderProd = Math.max(0, orderTotal - orderDel);
      cur.revenue += orderTotal;
      cur.product_revenue += orderProd;
      cur.delivery_revenue += orderDel;
      cur.orders += 1;
      dailyMap.set(dStr, cur);
    });

    const daily_chart: Array<{ date: string; revenue: number; product_revenue: number; delivery_revenue: number; orders: number }> = [];
    const validStart = startDateStr && !isNaN(new Date(`${startDateStr}T00:00:00.000Z`).getTime());
    const validEnd = endDateStr && !isNaN(new Date(`${endDateStr}T00:00:00.000Z`).getTime());
    if (validStart && validEnd) {
      const curDate = new Date(`${startDateStr}T00:00:00.000Z`);
      const endDate = new Date(`${endDateStr}T00:00:00.000Z`);
      while (curDate <= endDate) {
        const dStr = curDate.toISOString().substring(0, 10);
        const entry = dailyMap.get(dStr) || { revenue: 0, product_revenue: 0, delivery_revenue: 0, orders: 0 };
        daily_chart.push({
          date: dStr,
          revenue: Math.round(entry.revenue * 100) / 100,
          product_revenue: Math.round(entry.product_revenue * 100) / 100,
          delivery_revenue: Math.round(entry.delivery_revenue * 100) / 100,
          orders: entry.orders,
        });
        curDate.setDate(curDate.getDate() + 1);
      }
    } else {
      const sortedDates = Array.from(dailyMap.keys()).sort();
      sortedDates.forEach((dStr) => {
        const entry = dailyMap.get(dStr)!;
        daily_chart.push({
          date: dStr,
          revenue: Math.round(entry.revenue * 100) / 100,
          product_revenue: Math.round(entry.product_revenue * 100) / 100,
          delivery_revenue: Math.round(entry.delivery_revenue * 100) / 100,
          orders: entry.orders,
        });
      });
    }

    // Peak Hours
    const hourCounts: Record<number, number> = {};
    for (let h = 0; h < 24; h++) hourCounts[h] = 0;
    filteredOrders.forEach((o) => {
      const h = getVeDateTimeParts(o.paid_at || o.created_at).hour;
      hourCounts[h] = (hourCounts[h] || 0) + 1;
    });

    const peak_hours = Object.entries(hourCounts).map(([hStr, count]) => {
      const hNum = parseInt(hStr, 10);
      return { hour: `${String(hNum).padStart(2, '0')}:00`, orders: count };
    });

    let maxHour = 19;
    let maxHourOrders = 0;
    Object.entries(hourCounts).forEach(([hStr, count]) => {
      if (count > maxHourOrders) {
        maxHourOrders = count;
        maxHour = parseInt(hStr, 10);
      }
    });
    const peak_hour = `${String(maxHour).padStart(2, '0')}:00 (${maxHourOrders} pedidos)`;

    // Status Breakdown
    const statusCounts: Record<string, number> = {};
    filteredOrders.forEach((o) => {
      statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;
    });

    const statusConfig: Record<string, { label: string; color: string }> = {
      entregado: { label: 'Entregados', color: '#3F634A' },
      en_camino: { label: 'En Camino', color: '#4285F4' },
      preparando: { label: 'En Preparación', color: '#C27A29' },
      pendiente: { label: 'Pendientes', color: '#501122' },
      sin_pagar: { label: 'Sin Pagar', color: '#C27A29' },
      cancelado: { label: 'Cancelados', color: '#dc2626' },
    };

    const status_breakdown = Object.entries(statusCounts).map(([st, count]) => {
      const cfg = statusConfig[st] || { label: st, color: '#501122' };
      return {
        status: st,
        label: cfg.label,
        count,
        percentage: total_orders > 0 ? Math.round((count / total_orders) * 100) : 0,
        color: cfg.color,
      };
    });

    // Top Flavors & Daily Flavor Rotation
    const flavorStatsMap = new Map<string, { quantity: number; revenue: number }>();
    const dailyFlavorMap = new Map<string, Map<string, number>>();
    let totalFlavorQty = 0;
    paidOrders.forEach((o) => {
      const dStr = getVeDateStr(o.paid_at || o.created_at);
      let dayFMap = dailyFlavorMap.get(dStr);
      if (!dayFMap) {
        dayFMap = new Map<string, number>();
        dailyFlavorMap.set(dStr, dayFMap);
      }
      o.items.forEach((it) => {
        const name = resolveInternalFlavorName(it.flavor_id, it.flavor_name, dbFlavors, salesWebConfig);
        const qty = it.quantity || 0;
        const cur = flavorStatsMap.get(name) || { quantity: 0, revenue: 0 };
        cur.quantity += qty;
        cur.revenue += qty * it.price_usd;
        totalFlavorQty += qty;
        flavorStatsMap.set(name, cur);
        dayFMap!.set(name, (dayFMap!.get(name) || 0) + qty);
      });
    });

    const flavorColors = ['#501122', '#3F634A', '#C27A29', '#8B4513', '#E11D48', '#4285F4', '#9333EA'];
    const top_flavors = Array.from(flavorStatsMap.entries())
      .map(([name, stat], idx) => ({
        name,
        quantity: stat.quantity,
        revenue: Math.round(stat.revenue * 100) / 100,
        percentage: totalFlavorQty > 0 ? Math.round((stat.quantity / totalFlavorQty) * 100) : 0,
        color: flavorColors[idx % flavorColors.length],
      }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10);

    // Build Flavor Rotation Series & Daily Line Chart Data (matching exact colors from top_flavors)
    const topFlavorColorMap = new Map<string, string>();
    top_flavors.forEach((f) => {
      if (f.name) topFlavorColorMap.set(f.name.trim(), f.color);
    });

    const allFlavorNamesSet = new Set<string>();
    // Put top_flavors first so order & colors match "Sabores Más Vendidos"
    top_flavors.forEach((f) => {
      if (f.name && f.name.trim()) allFlavorNamesSet.add(f.name.trim());
    });
    dbFlavors.forEach((f) => {
      if (f.name && f.name.trim()) allFlavorNamesSet.add(f.name.trim());
    });

    const usedColors = new Set<string>(Array.from(topFlavorColorMap.values()));
    let fallbackIdx = 0;

    const flavor_rotation_series = Array.from(allFlavorNamesSet)
      .map((name) => {
        let assignedColor = topFlavorColorMap.get(name);
        if (!assignedColor) {
          const unused = flavorColors.find((c) => !usedColors.has(c));
          assignedColor = unused || flavorColors[fallbackIdx % flavorColors.length];
          usedColors.add(assignedColor);
          fallbackIdx++;
        }
        return {
          key: name,
          name,
          color: assignedColor,
          total_qty: flavorStatsMap.get(name)?.quantity || 0,
        };
      })
      .sort((a, b) => b.total_qty - a.total_qty);

    // Build the date list for rotation chart (if 'this_week' on a Monday has 1 day, expand to the 7 days of the week)
    let rotationDates = daily_chart.map((d) => d.date);
    if (preset === 'this_week' && rotationDates.length === 1 && startDateStr) {
      const [y, m, d] = startDateStr.split('-').map(Number);
      rotationDates = [];
      for (let i = 0; i < 7; i++) {
        const dt = new Date(Date.UTC(y, m - 1, d + i, 12, 0, 0));
        rotationDates.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`);
      }
    }

    const flavor_rotation_chart = rotationDates.map((dStr) => {
      const dayFMap = dailyFlavorMap.get(dStr);
      const point: Record<string, any> = { date: dStr };
      flavor_rotation_series.forEach((s) => {
        point[s.key] = dayFMap ? (dayFMap.get(s.name) || 0) : 0;
      });
      return point;
    });

    // Top Combinations (5 most common + "Otras combinaciones")
    const combinationStatsMap = new Map<string, { combination: string; items: Array<{ name: string; quantity: number }>; count: number; revenue: number }>();
    let totalOrdersWithItems = 0;

    paidOrders.forEach((o) => {
      if (!o.items || o.items.length === 0) return;
      const itemGroupMap = new Map<string, number>();
      o.items.forEach((it) => {
        const fName = resolveInternalFlavorName(it.flavor_id, it.flavor_name, dbFlavors, salesWebConfig);
        itemGroupMap.set(fName, (itemGroupMap.get(fName) || 0) + (it.quantity || 1));
      });

      const sortedPairs = Array.from(itemGroupMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      if (sortedPairs.length === 0) return;

      const comboKey = sortedPairs.map(([name, qty]) => `${qty}x ${name}`).join(' + ');
      totalOrdersWithItems += 1;

      const cur = combinationStatsMap.get(comboKey) || {
        combination: comboKey,
        items: sortedPairs.map(([name, quantity]) => ({ name, quantity })),
        count: 0,
        revenue: 0,
      };
      cur.count += 1;
      cur.revenue += o.total_usd || 0;
      combinationStatsMap.set(comboKey, cur);
    });

    const allSortedCombos = Array.from(combinationStatsMap.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b.revenue - a.revenue;
    });

    const top5Combos = allSortedCombos.slice(0, 5);
    const otherCombos = allSortedCombos.slice(5);
    const comboColors = ['#501122', '#C27A29', '#3F634A', '#4285F4', '#9333EA', '#E11D48'];

    const top_combinations = top5Combos.map((c, idx) => ({
      combination: c.combination,
      items: c.items,
      count: c.count,
      revenue: Math.round(c.revenue * 100) / 100,
      percentage: totalOrdersWithItems > 0 ? Math.round((c.count / totalOrdersWithItems) * 1000) / 10 : 0,
      color: comboColors[idx % comboColors.length],
      is_other: false,
    }));

    if (otherCombos.length > 0) {
      const othersCount = otherCombos.reduce((sum, c) => sum + c.count, 0);
      const othersRevenue = otherCombos.reduce((sum, c) => sum + c.revenue, 0);
      top_combinations.push({
        combination: 'Otras combinaciones',
        items: [],
        count: othersCount,
        revenue: Math.round(othersRevenue * 100) / 100,
        percentage: totalOrdersWithItems > 0 ? Math.round((othersCount / totalOrdersWithItems) * 1000) / 10 : 0,
        color: '#78686C',
        is_other: true,
      });
    }

    // Top Customers
    const customerSpentMap = new Map<string, { id: string; name: string; phone: string; total_orders: number; total_spent: number }>();
    paidOrders.forEach((o) => {
      const name = o.customer_name || 'Cliente';
      const cur = customerSpentMap.get(name) || {
        id: o.customer_id || name,
        name,
        phone: o.customer_phone || '',
        total_orders: 0,
        total_spent: 0,
      };
      cur.total_orders += 1;
      cur.total_spent += o.total_usd || 0;
      customerSpentMap.set(name, cur);
    });

    const top_customers = Array.from(customerSpentMap.values())
      .map((c) => ({
        ...c,
        orders: c.total_orders,
        revenue: Math.round(c.total_spent * 100) / 100,
        total_spent: Math.round(c.total_spent * 100) / 100,
      }))
      .sort((a, b) => b.total_spent - a.total_spent)
      .slice(0, 5);

    // Delivery Ranking
    const driverStatsMap = new Map<string, { id: string; name: string; delivered: number; earnings: number; revenue: number; km_delivered: number; avg_mins: number }>();
    dbDrivers.forEach((d) => {
      driverStatsMap.set(d.id, { id: d.id, name: d.name, delivered: 0, earnings: 0, revenue: 0, km_delivered: 0, avg_mins: 25 });
    });

    const driverPct = await getDeliveryDriverPct();
    const driverFactor = driverPct / 100;

    paidOrders.forEach((o) => {
      if (o.order_type === 'pickup' || o.order_type === 'tienda') return;
      let dKey = o.delivery_id;
      if (!dKey && o.delivery_name) {
        const match = dbDrivers.find((d) => cleanName(d.name) === cleanName(o.delivery_name));
        if (match) dKey = match.id;
      }
      const driverEarned = Math.round(((o.delivery_fee || 0) * driverFactor) * 100) / 100;
      if (dKey && driverStatsMap.has(dKey)) {
        const st = driverStatsMap.get(dKey)!;
        st.delivered += 1;
        st.earnings += driverEarned;
        st.revenue += o.total_usd || 0;
        st.km_delivered += 3.5;
      } else if (o.delivery_name) {
        let existingKey: string | null = null;
        for (const [k, v] of driverStatsMap.entries()) {
          if (cleanName(v.name) === cleanName(o.delivery_name)) {
            existingKey = k;
            break;
          }
        }
        if (!existingKey) {
          existingKey = o.delivery_name;
          driverStatsMap.set(existingKey, { id: existingKey, name: o.delivery_name, delivered: 0, earnings: 0, revenue: 0, km_delivered: 0, avg_mins: 25 });
        }
        const st = driverStatsMap.get(existingKey)!;
        st.delivered += 1;
        st.earnings += driverEarned;
        st.revenue += o.total_usd || 0;
        st.km_delivered += 3.5;
      }
    });

    const delivery_ranking = Array.from(driverStatsMap.values())
      .map((d) => ({
        ...d,
        earnings: Math.round(d.earnings * 100) / 100,
        revenue: Math.round(d.revenue * 100) / 100,
        km_delivered: Math.round(d.km_delivered * 10) / 10,
      }))
      .filter((d) => d.delivered > 0)
      .sort((a, b) => b.delivered - a.delivered);

    // Quote conversion
    const allQuotesAndConverted = await prisma.order.findMany({
      where: {
        OR: [
          { is_quote: true },
          {
            is_quote: false,
            quote_description: { not: null },
          },
        ],
      },
      select: {
        id: true,
        is_quote: true,
        status: true,
        total_usd: true,
        quote_description: true,
      },
    });

    const pending_quotes = allQuotesAndConverted.filter((o) => o.is_quote).length;
    const converted_orders = allQuotesAndConverted.filter(
      (o) => !o.is_quote && o.quote_description && o.quote_description.trim() !== ''
    ).length;
    const total_quotes = pending_quotes + converted_orders;
    const conversion_rate = total_quotes > 0 ? Math.round((converted_orders / total_quotes) * 100) : 0;
    const revenue_from_quotes = allQuotesAndConverted
      .filter((o) => !o.is_quote && o.quote_description && o.quote_description.trim() !== '' && o.status === 'entregado')
      .reduce((sum, o) => sum + o.total_usd, 0);

    const quote_funnel = {
      total_quotes,
      converted_orders,
      conversion_rate,
      revenue_from_quotes,
      pending_quotes,
      avg_conversion_time_hours: 1.5,
    };

    // Product matrix
    const product_matrix = top_flavors.map((f) => ({
      name: f.name,
      tag: f.percentage > 30 ? 'Estrella 🌟' : f.percentage > 15 ? 'High Margin 💎' : 'Rotación Rápida ⚡',
      units: f.quantity,
      price: f.quantity > 0 ? Math.round((f.revenue / f.quantity) * 100) / 100 : 10,
      revenue: f.revenue,
      margin_pct: 70,
      trend: '+15%',
    }));

    // Customer cohorts
    const customer_cohorts = {
      first_time_count: new_customers,
      repeat_count: repeat_customers,
      retention_rate: retention_rate,
      avg_days_between_orders: 6,
      avg_customer_ltv: unique_customers > 0 ? Math.round((total_revenue / unique_customers) * 100) / 100 : 0,
      vip_customers_count: customers_3_orders + customers_4_plus_orders,
    };

    const page_visits = await getPageVisitsStats(startDateStr, endDateStr);

    // Pedidos hechos en la web durante este período
    const webWhere: any = {
      is_quote: false,
      OR: [
        { created_by: 'public_online' },
        { order_number: { startsWith: 'WEB-' } },
        { quote_description: { contains: 'ONLINE_ORDER' } },
        { notes: { contains: '[PEDIDO EN LÍNEA' } },
      ],
    };
    if (periodStartUtc || periodEndUtc) {
      webWhere.created_at = {};
      if (periodStartUtc) webWhere.created_at.gte = periodStartUtc;
      if (periodEndUtc) webWhere.created_at.lte = periodEndUtc;
    }
    const allWebOrdersInPeriod = await prisma.order.findMany({
      where: webWhere,
      select: { id: true, status: true, total_usd: true },
    });
    const web_orders_count = allWebOrdersInPeriod.length;
    const web_orders_revenue = Math.round(
      allWebOrdersInPeriod
        .filter((o) => o.status !== 'cancelado')
        .reduce((sum, o) => sum + (o.total_usd || 0), 0) * 100
    ) / 100;

    (page_visits as any).web_orders = web_orders_count;
    (page_visits as any).web_orders_revenue = web_orders_revenue;

    res.json({
      summary: {
        total_revenue,
        product_revenue,
        delivery_revenue,
        total_orders,
        total_delivered,
        total_cancelled,
        cancellation_rate,
        avg_ticket,
        unique_customers,
        total_buyers,
        agenda_customers,
        tienda_customers,
        new_customers,
        repeat_customers,
        pct_new,
        pct_repeat,
        pct_tienda,
        retention_rate,
        customers_1_order,
        customers_2_orders,
        customers_3_orders,
        customers_4_plus_orders,
        pct_1_order,
        pct_2_orders,
        pct_3_orders,
        pct_4_plus_orders,
        pickup_count,
        tienda_count,
        delivery_count,
        pickup_revenue,
        tienda_revenue,
        delivery_orders_revenue,
        sales_visits: page_visits.sales_visits,
        tracking_visits: page_visits.tracking_visits,
        total_page_visits: page_visits.total_visits,
        cart_started: page_visits.cart_started || 0,
        payment_reached: page_visits.payment_reached || 0,
        web_orders_count,
        web_orders_revenue,
      },
      page_visits,
      peak_hour,
      daily_chart,
      flavor_rotation_series,
      flavor_rotation_chart,
      peak_hours,
      status_breakdown,
      top_flavors,
      top_combinations,
      top_customers,
      delivery_ranking,
      quote_funnel,
      product_matrix,
      customer_cohorts,
    });
  } catch (err: any) {
    console.error('Error generating report:', err);
    res.status(500).json({ detail: 'Error al generar reporte' });
  }
});

app.get('/api/dashboard/export', requireRoles('admin'), async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="reporte_lubos.csv"');
  res.send('Numero,Fecha,Cliente,Total USD\n');
});

function parseCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

app.post('/api/dashboard/import-csv', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { csvText } = req.body || {};
    if (!csvText || typeof csvText !== 'string') {
      res.status(400).json({ detail: 'Se requiere el contenido del archivo CSV' });
      return;
    }

    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
    if (lines.length === 0) {
      res.status(400).json({ detail: 'El archivo CSV está vacío' });
      return;
    }

    // Check for BCV rate
    for (const l of lines) {
      if (l.toLowerCase().includes('tasa bcv:')) {
        const match = l.match(/tasa\s+bcv:\s*([0-9.]+)/i);
        if (match && match[1]) {
          const rate = parseFloat(match[1]);
          if (!isNaN(rate) && rate > 0) {
            await prisma.appSettings.upsert({
              where: { key: 'app_settings' },
              update: { exchange_rate_ves: rate },
              create: { key: 'app_settings', exchange_rate_ves: rate },
            }).catch(() => {});
          }
        }
      }
    }

    // Find table header row
    let headerIndex = -1;
    for (let i = 0; i < lines.length; i++) {
      const parsed = parseCsvRow(lines[i]);
      const joined = parsed.join(',').toLowerCase();
      if (joined.includes('numero') && (joined.includes('fecha') || joined.includes('cliente'))) {
        headerIndex = i;
        break;
      }
    }

    if (headerIndex === -1) {
      res.status(400).json({ detail: 'No se encontró el encabezado (Numero,Fecha,Cliente,...) en el CSV' });
      return;
    }

    // Fetch existing db records for reference
    const allCustomers = await prisma.customer.findMany();
    const allFlavors = await prisma.flavor.findMany();
    const allDrivers = await prisma.user.findMany({ where: { role: { in: ['repartidor', 'delivery'] } } });

    // Track phone numbers and names -> customer
    const customerPhoneMap = new Map<string, typeof allCustomers[0]>();
    const customerNameMap = new Map<string, typeof allCustomers[0]>();

    allCustomers.forEach((c) => {
      customerNameMap.set(c.name.toLowerCase().trim(), c);
      const digits = (c.phone || '').replace(/[^0-9]/g, '');
      if (digits.length >= 7) {
        customerPhoneMap.set(digits.slice(-10), c);
      }
    });

    const newlyCreatedCustomers: { id: string; name: string; phone: string; gender: string | null }[] = [];
    let importedOrdersCount = 0;

    for (let i = headerIndex + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line || line.startsWith('RESUMEN') || line.startsWith('Total pedidos')) {
        break; // Reached summary section
      }

      const row = parseCsvRow(line);
      if (row.length < 5) continue;

      const orderNumber = row[0]?.trim();
      const fecha = row[1]?.trim();
      const hora = row[2]?.trim();
      const cliente = row[3]?.trim();
      const telefono = row[4]?.trim();
      const saboresStr = row[5]?.trim();
      const repartidor = row[6]?.trim();
      const estado = row[7]?.trim();
      const totalUsd = parseFloat(row[8]) || 0;
      const totalVes = parseFloat(row[9]) || 0;
      const deliveryUsd = parseFloat(row[10]) || 0;
      const notas = row[11]?.trim() || '';

      if (!orderNumber || !fecha) continue;

      // Handle Customer
      let customerId: string | null = null;
      let customerName = cliente || '(Sin cliente)';
      let customerPhone: string | null = telefono || null;
      let customerGender: string | null = null;

      const isAnon = !cliente || cliente === '(Cotizacion sin cliente)' || cliente === '(Sin cliente)';

      if (!isAnon) {
        const phoneDigits = (telefono || '').replace(/[^0-9]/g, '');
        let existingCust: typeof allCustomers[0] | undefined;

        if (phoneDigits.length >= 7) {
          existingCust = customerPhoneMap.get(phoneDigits.slice(-10));
        }
        if (!existingCust && cliente) {
          existingCust = customerNameMap.get(cliente.toLowerCase().trim());
        }

        if (existingCust) {
          customerId = existingCust.id;
          customerName = existingCust.name;
          customerPhone = existingCust.phone;
          customerGender = existingCust.gender || null;
        } else {
          // Create new customer
          const nextCustNum = await getNextCustomerNumber();
          const createdCust = await prisma.customer.create({
            data: {
              customer_number: nextCustNum,
              name: cliente,
              phone: telefono || '',
              gender: null,
            },
          });
          customerId = createdCust.id;
          customerName = createdCust.name;
          customerPhone = createdCust.phone;
          customerGender = null;

          // Register in lookup maps
          customerNameMap.set(createdCust.name.toLowerCase().trim(), createdCust);
          if (phoneDigits.length >= 7) {
            customerPhoneMap.set(phoneDigits.slice(-10), createdCust);
          }
          allCustomers.push(createdCust);

          newlyCreatedCustomers.push({
            id: createdCust.id,
            name: createdCust.name,
            phone: createdCust.phone,
            gender: null,
          });
        }
      }

      // Handle Delivery / Repartidor
      const rep = (repartidor || '').trim();
      let orderType = 'delivery';
      let deliveryName: string | null = rep;
      let deliveryId: string | null = null;

      if (!rep || rep.toLowerCase().includes('pickup') || rep.toLowerCase().includes('tienda') || rep.toLowerCase().includes('cotizacion')) {
        orderType = 'pickup';
        deliveryName = rep || 'Pickup en tienda';
      } else {
        const matchDriver = allDrivers.find((d) =>
          d.name.toLowerCase().trim() === rep.toLowerCase() ||
          d.name.toLowerCase().includes(rep.toLowerCase()) ||
          rep.toLowerCase().includes(d.name.toLowerCase())
        );
        if (matchDriver) {
          deliveryId = matchDriver.id;
          deliveryName = matchDriver.name;
        }
      }

      // Handle Status & Dates
      const est = (estado || '').trim().toLowerCase();
      let status = 'pendiente';
      let isQuote = false;

      if (est === 'cotizacion' || est.includes('cotiza')) {
        status = 'cotizacion';
        isQuote = true;
      } else if (est === 'entregado') {
        status = 'entregado';
      } else if (est === 'cancelado') {
        status = 'cancelado';
      } else if (est === 'pendiente') {
        status = 'pendiente';
      } else {
        status = est || 'pendiente';
      }

      let orderCreatedAt = new Date();
      if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        const timeStr = hora && /^\d{1,2}:\d{2}$/.test(hora) ? hora : '12:00';
        const d = new Date(`${fecha}T${timeStr.length === 4 ? '0' + timeStr : timeStr}:00-04:00`);
        if (!isNaN(d.getTime())) {
          orderCreatedAt = d;
        }
      }

      // Handle Items / Sabores
      const itemParts = (saboresStr || '').split(',').map((s) => s.trim()).filter(Boolean);
      const parsedItems: { flavorName: string; quantity: number; flavorId: string; priceUsd: number }[] = [];

      let totalItemQty = 0;
      const tempItems: { flavorName: string; quantity: number }[] = [];

      for (const part of itemParts) {
        const m = part.match(/^(.*?)\s*x\s*(\d+)$/i);
        if (m) {
          const fn = m[1].trim();
          const q = parseInt(m[2], 10) || 1;
          tempItems.push({ flavorName: fn, quantity: q });
          totalItemQty += q;
        } else if (part) {
          tempItems.push({ flavorName: part, quantity: 1 });
          totalItemQty += 1;
        }
      }

      const itemsTotalCalculated = Math.max(0, totalUsd - deliveryUsd);

      for (const ti of tempItems) {
        let matchedFlavor = allFlavors.find((f) => f.name.toLowerCase().trim() === ti.flavorName.toLowerCase());
        if (!matchedFlavor) {
          matchedFlavor = allFlavors.find((f) =>
            f.name.toLowerCase().includes(ti.flavorName.toLowerCase()) ||
            ti.flavorName.toLowerCase().includes(f.name.toLowerCase())
          );
        }

        const flavorId = matchedFlavor ? matchedFlavor.id : (allFlavors[0]?.id || 'manual');
        const flavorName = matchedFlavor ? matchedFlavor.name : ti.flavorName;
        const itemPrice = matchedFlavor ? matchedFlavor.price_usd : Math.round((itemsTotalCalculated / (totalItemQty || 1)) * 100) / 100;

        parsedItems.push({
          flavorName,
          quantity: ti.quantity,
          flavorId,
          priceUsd: itemPrice,
        });
      }

      // Address
      const deliveryAddress = orderType === 'pickup' ? 'Pickup en tienda' : (notas || 'Delivery');

      // Check if order already exists in database by order_number
      const existingOrder = await prisma.order.findFirst({
        where: { order_number: orderNumber },
      });

      const orderData = {
        order_number: orderNumber,
        customer_id: customerId,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_gender: customerGender,
        order_type: orderType,
        delivery_address: deliveryAddress,
        delivery_id: deliveryId,
        delivery_name: deliveryName,
        delivery_fee: deliveryUsd,
        status: status,
        is_quote: isQuote,
        total_usd: totalUsd,
        items_total: itemsTotalCalculated,
        notes: notas || null,
        created_at: orderCreatedAt,
        delivered_at: status === 'entregado' ? orderCreatedAt : null,
      };

      if (existingOrder) {
        await prisma.orderItem.deleteMany({ where: { order_id: existingOrder.id } });
        await prisma.order.update({
          where: { id: existingOrder.id },
          data: {
            ...orderData,
            items: {
              create: parsedItems.map((pi) => ({
                flavor_id: pi.flavorId,
                flavor_name: pi.flavorName,
                quantity: pi.quantity,
                price_usd: pi.priceUsd,
              })),
            },
          },
        });
      } else {
        await prisma.order.create({
          data: {
            ...orderData,
            items: {
              create: parsedItems.map((pi) => ({
                flavor_id: pi.flavorId,
                flavor_name: pi.flavorName,
                quantity: pi.quantity,
                price_usd: pi.priceUsd,
              })),
            },
          },
        });
      }

      importedOrdersCount++;
    }

    // Recalculate order_count for all customers
    const deliveredOrders = await prisma.order.findMany({
      where: { status: { not: 'cancelado' }, is_quote: false },
      select: { customer_id: true },
    });
    const countsMap = new Map<string, number>();
    deliveredOrders.forEach((o) => {
      if (o.customer_id) countsMap.set(o.customer_id, (countsMap.get(o.customer_id) || 0) + 1);
    });

    for (const c of allCustomers) {
      const cnt = countsMap.get(c.id) || 0;
      await prisma.customer.update({
        where: { id: c.id },
        data: { order_count: cnt },
      }).catch(() => {});
    }

    broadcastEvent('customers_changed');
    broadcastEvent('orders_changed');

    res.json({
      success: true,
      importedCount: importedOrdersCount,
      newCustomers: newlyCreatedCustomers,
    });
  } catch (err: any) {
    console.error('Error importing CSV:', err);
    res.status(500).json({ detail: 'Error al procesar la importación CSV: ' + (err?.message || 'Error interno') });
  }
});

// ── 8. DELIVERY & ZONES ──

// In-memory cache for user matching to avoid querying DB on every GPS ping
let cachedUsers: any[] = [];
let cachedUsersTime = 0;
let cachedUsersInFlight: Promise<any[]> | null = null;
async function getCachedUsers() {
  const now = Date.now();
  if (cachedUsers.length > 0 && now - cachedUsersTime <= 60000) {
    return cachedUsers;
  }
  if (cachedUsersInFlight) {
    return cachedUsersInFlight;
  }
  cachedUsersInFlight = (async () => {
    try {
      const users = await runWithDbPriority('low', () =>
        prisma.user.findMany({
          select: {
            id: true,
            name: true,
            username: true,
            phone: true,
            role: true,
            color: true,
          },
        })
      );
      if (Array.isArray(users) && users.length > 0) {
        cachedUsers = users;
        cachedUsersTime = Date.now();
      }
    } catch {
      // Return previous cache if DB query fails or backs off
    } finally {
      cachedUsersInFlight = null;
    }
    return cachedUsers;
  })();
  return cachedUsersInFlight;
}

// ── TRACCAR CLIENT WEBHOOK ENDPOINT (GET, POST, OPTIONS) ──
export const handleTraccarPing = async (req: Request, res: Response) => {
  try {
    // ── MASTER TRACKING SWITCH BYPASS ──
    // If tracking is turned off (e.g. store is closed for the night), bypass immediately.
    // 0 database reads, 0 database writes, 0 distance calculations, 0 SSE events.
    const isTrackingActive = await getCachedTrackingEnabled();
    if (!isTrackingActive) {
      res.status(200).send('OK');
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, HEAD');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

    if (req.method === 'OPTIONS') {
      res.status(200).send('OK');
      return;
    }

    // 1. Extract params from URL search string
    const urlParamsObj: Record<string, string> = {};
    try {
      const fullUrl = 'http://localhost' + (req.originalUrl || req.url || '');
      const parsedUrl = new URL(fullUrl);
      parsedUrl.searchParams.forEach((val, key) => {
        urlParamsObj[key] = val;
      });
    } catch {}

    // 2. Extract params from body
    let bodyParams: Record<string, any> = {};
    if (typeof req.body === 'object' && req.body !== null) {
      bodyParams = req.body;
    } else if (typeof req.body === 'string') {
      try {
        bodyParams = JSON.parse(req.body);
      } catch {
        const searchParams = new URLSearchParams(req.body);
        searchParams.forEach((val, key) => { bodyParams[key] = val; });
      }
    }

    // Helper to search value across all param sources (case-insensitive keys)
    const getValue = (keys: string[]): string | undefined => {
      for (const k of keys) {
        for (const source of [urlParamsObj, req.query, bodyParams]) {
          if (!source) continue;
          for (const [sKey, sVal] of Object.entries(source)) {
            if (sKey.toLowerCase() === k.toLowerCase() && sVal !== undefined && sVal !== null && String(sVal).trim() !== '') {
              return String(sVal).trim();
            }
          }
        }
      }
      return undefined;
    };

    const parseNum = (valStr?: string): number => {
      if (!valStr) return NaN;
      // Handle commas in Spanish decimal format e.g. "10,245523" -> "10.245523"
      const clean = String(valStr).replace(',', '.').trim();
      return parseFloat(clean);
    };

    const rawDeviceId = getValue([
      'id', 'deviceid', 'deviceId', 'device_id', 'uniqueId', 'uniqueid',
      'user', 'username', 'name', 'dev_id', 'tracker_id', 'identificador',
      'repartidor', 'driver', 'phone', 'telefono',
    ]);

    const latStr = getValue(['lat', 'latitude', 'location_lat', 'y']);
    const lonStr = getValue(['lon', 'lng', 'long', 'longitude', 'location_lng', 'x']);
    const speedStr = getValue(['speed', 'spd', 'velocity']);
    const bearingStr = getValue(['bearing', 'heading', 'hdg', 'course']);
    const altStr = getValue(['altitude', 'alt']);
    const battStr = getValue(['batt', 'battery', 'bat']);
    const accStr = getValue(['acc', 'accuracy', 'hdop']);
    const timestampStr = getValue(['timestamp', 'time', 'date', 'gpstime', 'fixtime']);

    let lat = parseNum(latStr);
    let lng = parseNum(lonStr);
    const speed = parseNum(speedStr) || 0;
    const bearing = parseNum(bearingStr) || 0;
    const altitude = parseNum(altStr) || 0;
    const battery = parseNum(battStr) || 0;
    const accuracy = parseNum(accStr);

    // If no valid numeric coordinates provided in heartbeat, confirm server availability with HTTP 200
    if (isNaN(lat) || isNaN(lng)) {
      console.log('[TRACCAR GPS HEARTBEAT] Handshake ping received:', { rawDeviceId, url: req.originalUrl });
      res.status(200).send('OK');
      return;
    }

    // Filter out obvious GPS 0,0 glitches (Null Island) or out-of-world coordinates
    if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) {
      console.warn('[TRACCAR GPS] Ignored 0,0 null coordinates');
      res.status(200).send('OK');
      return;
    }

    // Check if lat/long were inverted by client (Venezuela: Lat ~ 0 to 15 North, Lng ~ -55 to -75 West)
    if (lat < -30 && lng > 0 && lng < 30) {
      const temp = lat;
      lat = lng;
      lng = temp;
    }

    // Latitude must be [-90, 90] and Longitude [-180, 180]
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      console.warn(`[TRACCAR GPS] Out-of-bounds coordinates ignored: lat ${lat}, lng ${lng}`);
      res.status(200).send('OK');
      return;
    }

    // If accuracy is provided and indicates a wildly inaccurate cell-tower triangulation (> 200m), skip updating
    if (!isNaN(accuracy) && accuracy > 200) {
      res.status(200).send('OK');
      return;
    }

    // Accent-insensitive normalization (e.g. "Víctor" -> "victor")
    const norm = (str: string) =>
      str ? str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').trim() : '';

    const cleanDeviceId = rawDeviceId ? norm(rawDeviceId) : '';

    // Fetch users from memory cache
    const allUsers = await getCachedUsers();
    const deliveryDrivers = allUsers.filter(u => u.role === 'repartidor' || u.role === 'delivery');

    let driver: any = null;

    if (cleanDeviceId) {
      driver = allUsers.find(u => {
        const uName = norm(u.name || '');
        const uUser = norm(u.username || '');
        const uId = norm(u.id || '');
        const uPhone = norm(u.phone || '');
        return (
          (uName && (uName === cleanDeviceId || uName.includes(cleanDeviceId) || cleanDeviceId.includes(uName))) ||
          (uUser && (uUser === cleanDeviceId || uUser.includes(cleanDeviceId) || cleanDeviceId.includes(uUser))) ||
          (uId && (uId === cleanDeviceId || uId.includes(cleanDeviceId) || cleanDeviceId.includes(uId))) ||
          (uPhone && (uPhone === cleanDeviceId || uPhone.includes(cleanDeviceId) || cleanDeviceId.includes(uPhone)))
        );
      });

      // If deviceId is a numeric sequence like "1", "2", "3", match the N-th driver
      if (!driver && /^\d+$/.test(rawDeviceId) && deliveryDrivers.length > 0) {
        const idx = parseInt(rawDeviceId, 10) - 1;
        if (idx >= 0 && idx < deliveryDrivers.length) {
          driver = deliveryDrivers[idx];
        }
      }
    }

    // If deviceId wasn't provided or didn't match and there is exactly one delivery driver, use that driver
    if (!driver && deliveryDrivers.length === 1) {
      driver = deliveryDrivers[0];
    } else if (!driver && deliveryDrivers.length > 0 && !cleanDeviceId) {
      driver = deliveryDrivers[0];
    }

    // Fallback: if only 1 user exists overall
    if (!driver && allUsers.length === 1) {
      driver = allUsers[0];
    }

    if (driver) {
      const nowMs = Date.now();
      const recordTime = new Date();

      // Check distance to store central point
      const central = await getCachedCentralPoint();
      const distFromStore = calculateDistanceMeters(central.lat, central.lng, lat, lng);
      const isCurrentlyInStore = distFromStore < 60; // Inside store zone (< 60 meters)

      const prevTracking = driverGpsThrottleMap.get(driver.id);
      let shouldWriteToDb = true;

      if (prevTracking) {
        const distMoved = calculateDistanceMeters(prevTracking.lat, prevTracking.lng, lat, lng);
        const timeSinceDb = nowMs - prevTracking.lastDbWrite;

        // ── STORE REST MODE (MODO REPOSO EN TIENDA) ──
        if (isCurrentlyInStore && prevTracking.inStore) {
          // If already in store and haven't moved at least 25m, throttle DB writes to every 90 seconds
          if (distMoved < 25 && timeSinceDb < 90000) {
            shouldWriteToDb = false;
          }
        } else if (!isCurrentlyInStore) {
          // En ruta: persiste en PG máx cada 15s (o si saltó >=120m), y si está detenido cada 45s.
          // La posición en vivo en mapa y SSE se transmite al instante en cada ping sin esperar la BD.
          if ((timeSinceDb < 15000 && distMoved < 120) || (distMoved < 15 && timeSinceDb < 45000)) {
            shouldWriteToDb = false;
          }
        }
      }

      if (shouldWriteToDb) {
        try {
          await runWithDbPriority('low', () =>
            prisma.user.update({
              where: { id: driver.id },
              data: {
                location_lat: lat,
                location_lng: lng,
                location_updated_at: recordTime,
              },
            })
          );
        } catch (e) {}

        driverGpsThrottleMap.set(driver.id, {
          lat,
          lng,
          lastDbWrite: nowMs,
          inStore: isCurrentlyInStore,
        });
      }

      const locData = {
        driver_id: driver.id,
        delivery_id: driver.id,
        driver_name: driver.name || driver.username || 'Repartidor',
        lat,
        lng,
        heading: bearing,
        speed,
        updated_at: recordTime.toISOString(),
      };

      activeDriverLocations.set(driver.id, locData);

      // Broadcast real-time location update to all connected clients (lightweight payload without 17KB base64 photo)
      broadcastEvent('location_update', {
        driver_id: driver.id,
        delivery_id: driver.id,
        name: driver.name || driver.username || 'Repartidor',
        username: driver.username,
        color: driver.color || null,
        lat,
        lng,
        speed,
        bearing,
        heading: bearing,
        altitude,
        battery,
        accuracy: !isNaN(accuracy) ? accuracy : null,
        updated_at: recordTime.toISOString(),
      });
    } else {
      console.warn(`[TRACCAR GPS] Received location for unknown deviceId: "${rawDeviceId}". Please register this driver in users or specify their username in Traccar Client.`);
    }

    res.status(200).send('OK');
  } catch (err: any) {
    console.error('Error in Traccar handler:', err);
    res.status(200).send('OK');
  }
};

// Bind all possible endpoints Traccar Client or external GPS might use
app.all('/api/traccar', handleTraccarPing);
app.all('/api/traccar/*', handleTraccarPing);
app.all('/traccar', handleTraccarPing);
app.all('/traccar/*', handleTraccarPing);
app.all('/api/gps', handleTraccarPing);
app.all('/gps', handleTraccarPing);
app.all('/api/location/ping', handleTraccarPing);

app.get('/api/delivery/locations', requireRoles('admin', 'vendedor', 'delivery'), async (req: Request, res: Response) => {
  try {
    const isLite = req.query.lite === '1' || req.query.lite === 'true';
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const active = await prisma.user.findMany({
      where: {
        location_lat: { not: null },
        location_lng: { not: null },
        location_updated_at: { gte: fiveMinutesAgo },
      },
      select: {
        id: true,
        name: true,
        username: true,
        color: true,
        photo_data_url: !isLite,
        location_lat: true,
        location_lng: true,
        location_updated_at: true,
      },
    });
    const result = active.map((u: any) => {
      const memLoc = activeDriverLocations.get(u.id);
      const dbTime = u.location_updated_at ? u.location_updated_at.getTime() : 0;
      const memTime = memLoc?.updated_at ? new Date(memLoc.updated_at).getTime() : 0;
      const useMem = memLoc && memTime > dbTime;
      return {
        delivery_id: u.id,
        driver_id: u.id,
        name: u.name || u.username,
        username: u.username,
        photo_url: isLite ? undefined : (u.photo_data_url || null),
        color: u.color || null,
        lat: useMem ? memLoc.lat : u.location_lat!,
        lng: useMem ? memLoc.lng : u.location_lng!,
        speed: useMem ? memLoc.speed : 0,
        bearing: useMem ? memLoc.heading : 0,
        updated_at: useMem
          ? memLoc.updated_at
          : (u.location_updated_at ? u.location_updated_at.toISOString() : new Date().toISOString()),
      };
    });
    res.json(result);
  } catch (err: any) {
    console.error('Error getting delivery locations:', err);
    res.status(500).json({ detail: 'Error al obtener ubicaciones de repartidores' });
  }
});

// ── SALA DE ENTREGAS (MONITOR DE PANTALLA COMPLETA / SALA DE DESPACHO) ──
app.post('/api/delivery-room/auth', async (req: Request, res: Response) => {
  try {
    const { password, pin } = req.body || {};
    const inputPass = String(password || pin || '').trim();
    if (inputPass !== '241198') {
      return res.status(401).json({ detail: 'Contraseña de acceso incorrecta' });
    }

    const token = createToken('sala-entregas-01', 'sala_entregas', 'operador', 'Sala de Entregas');
    return res.json({
      success: true,
      token,
      user: {
        id: 'sala-entregas-01',
        username: 'sala_entregas',
        role: 'operador',
        name: 'Sala de Entregas',
      },
    });
  } catch (err: any) {
    console.error('Error in /api/delivery-room/auth:', err);
    return res.status(500).json({ detail: 'Error en autenticación de sala de entregas' });
  }
});

app.get('/api/delivery-room/data', async (req: Request, res: Response) => {
  try {
    const user = getCurrentUser(req);
    const pinHeader = req.headers['x-delivery-pin'] as string | undefined;
    const pinQuery = req.query.pin as string | undefined;
    const isValidPin = pinHeader === '241198' || pinQuery === '241198';

    if (!user && !isValidPin) {
      return res.status(401).json({ detail: 'No autorizado para acceder a Sala de Entregas' });
    }

    const onlyLocations = req.query.only_locations === '1' || req.query.only_locations === 'true';
    const isLite = onlyLocations || req.query.lite === '1' || req.query.lite === 'true';

    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const activeDrivers = await prisma.user.findMany({
      where: {
        location_lat: { not: null },
        location_lng: { not: null },
        location_updated_at: { gte: fiveMinutesAgo },
      },
      select: {
        id: true,
        name: true,
        username: true,
        color: true,
        photo_data_url: !isLite,
        location_lat: true,
        location_lng: true,
        location_updated_at: true,
      },
    });
    const deliveryLocations = activeDrivers.map((u: any) => {
      const memLoc = activeDriverLocations.get(u.id);
      const dbTime = u.location_updated_at ? u.location_updated_at.getTime() : 0;
      const memTime = memLoc?.updated_at ? new Date(memLoc.updated_at).getTime() : 0;
      const useMem = memLoc && memTime > dbTime;
      return {
        delivery_id: u.id,
        driver_id: u.id,
        name: u.name || u.username,
        username: u.username,
        photo_url: isLite ? undefined : (u.photo_data_url || null),
        color: u.color || null,
        lat: useMem ? memLoc.lat : u.location_lat!,
        lng: useMem ? memLoc.lng : u.location_lng!,
        speed: useMem ? memLoc.speed : 0,
        bearing: useMem ? memLoc.heading : 0,
        updated_at: useMem
          ? memLoc.updated_at
          : (u.location_updated_at ? u.location_updated_at.toISOString() : new Date().toISOString()),
      };
    });

    // Ultra-lightweight mode: return driver coordinates + cached tracking_enabled flag + lightweight orders signature
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
    if (onlyLocations) {
      const [trackingEnabled, orderAggr, recordsRaw] = await Promise.all([
        getCachedTrackingEnabled(),
        prisma.order.aggregate({
          where: {
            is_quote: false,
            order_type: 'delivery',
            OR: [
              { status: { in: ['en_camino', 'pendiente', 'en_preparacion', 'listo'] } },
              { status: 'entregado', created_at: { gte: twoDaysAgo } },
            ],
          },
          _count: { id: true },
          _max: { updated_at: true, created_at: true, delivered_at: true },
        }),
        computeDashboardRecords().catch(() => lastKnownRecordsSnapshot || null),
      ]);
      const ordersSignature = `${orderAggr._count.id}:${orderAggr._max.updated_at?.getTime() || 0}:${orderAggr._max.created_at?.getTime() || 0}:${orderAggr._max.delivered_at?.getTime() || 0}`;
      return res.json({
        onlyLocations: true,
        deliveryLocations,
        tracking_enabled: trackingEnabled,
        orders_signature: ordersSignature,
        recordsProgress: recordsRaw ? toRecordsProgressOnly(recordsRaw) : null,
        serverTime: new Date().toISOString(),
      });
    }

    const orders = await prisma.order.findMany({
      where: {
        is_quote: false,
        order_type: 'delivery',
        status: { in: ['en_camino', 'pendiente', 'en_preparacion', 'listo', 'entregado'] },
      },
      include: { items: true },
      orderBy: [{ created_at: 'desc' }],
      take: 200,
    });

    const sigOrders = orders.filter((o: any) =>
      ['en_camino', 'pendiente', 'en_preparacion', 'listo'].includes(o.status) || o.created_at >= twoDaysAgo
    );
    const recentTodayCount = sigOrders.length;
    let maxUpdatedMs = 0;
    let maxCreatedMs = 0;
    let maxDeliveredMs = 0;
    for (const o of sigOrders as any[]) {
      const uMs = o.updated_at ? new Date(o.updated_at).getTime() : 0;
      const cMs = o.created_at ? new Date(o.created_at).getTime() : 0;
      const dMs = o.delivered_at ? new Date(o.delivered_at).getTime() : 0;
      if (uMs > maxUpdatedMs) maxUpdatedMs = uMs;
      if (cMs > maxCreatedMs) maxCreatedMs = cMs;
      if (dMs > maxDeliveredMs) maxDeliveredMs = dMs;
    }
    const ordersSignature = `${recentTodayCount}:${maxUpdatedMs}:${maxCreatedMs}:${maxDeliveredMs}`;

    const formattedOrders = orders.map(formatOrder);

    const deliveries = await prisma.user.findMany({
      where: { role: 'delivery' },
      select: { id: true, photo_data_url: !isLite, color: true, name: true }
    });
    const photoMap = new Map<string, string | null>();
    const colorMap = new Map<string, string | null>();
    deliveries.forEach((u: any) => {
      if (!isLite) {
        photoMap.set(u.id, u.photo_data_url || null);
      }
      colorMap.set(u.id, u.color || null);
    });

    const ordersWithDriverInfo = formattedOrders.map((o) => ({
      ...o,
      delivery_photo_url: !isLite && o.delivery_id ? photoMap.get(o.delivery_id) || null : undefined,
      delivery_color: o.delivery_id ? colorMap.get(o.delivery_id) || null : null,
    }));

    const [settings, recordsRaw, flavorsRaw] = await Promise.all([
      prisma.appSettings.findUnique({
        where: { key: 'app_settings' },
        select: {
          key: true,
          exchange_rate_ves: true,
          delivery_driver_pct: true,
          central_point_lat: true,
          central_point_lng: true,
          tracking_enabled: true,
          tracking_auto_schedule: true,
          tracking_auto_start: true,
          tracking_auto_end: true,
        },
      }),
      computeDashboardRecords().catch(() => null),
      !isLite
        ? prisma.flavor
            .findMany({
              select: { id: true, name: true, image: true },
              orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
            })
            .catch(() => [])
        : Promise.resolve(null),
    ]);

    return res.json({
      orders: ordersWithDriverInfo,
      orders_signature: ordersSignature,
      deliveryLocations,
      flavors: Array.isArray(flavorsRaw) ? flavorsRaw : undefined,
      settings: settings || {},
      centralPoint: (settings?.central_point_lat && settings?.central_point_lng)
        ? { lat: settings.central_point_lat, lng: settings.central_point_lng }
        : null,
      recordsProgress: recordsRaw ? toRecordsProgressOnly(recordsRaw) : null,
      serverTime: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('Error in /api/delivery-room/data:', err);
    return res.status(500).json({ detail: 'Error al obtener datos de la sala de entregas' });
  }
});

app.get('/api/delivery/stats', requireRoles('delivery'), async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const pct = await getDeliveryDriverPct();
    const factor = pct / 100;
    const [delivered, pendingCount] = await Promise.all([
      prisma.order.findMany({
        where: { delivery_id: user.user_id, status: 'entregado' },
        include: { items: true },
        orderBy: { created_at: 'desc' },
      }),
      prisma.order.count({
        where: { delivery_id: user.user_id, status: { in: ['pendiente', 'en_camino'] } },
      }),
    ]);

    const todayStr = getVeTodayStr();
    const thisMonthStr = todayStr.substring(0, 7);

    // Previous month prefix (YYYY-MM)
    const [tYear, tMonth] = thisMonthStr.split('-').map(Number);
    const prevMonthNum = tMonth === 1 ? 12 : tMonth - 1;
    const prevYearNum = tMonth === 1 ? tYear - 1 : tYear;
    const lastMonthStr = `${prevYearNum}-${String(prevMonthNum).padStart(2, '0')}`;
    const lastMonthDaysCount = new Date(Date.UTC(prevYearNum, prevMonthNum, 0)).getUTCDate();
    const lastMonthStartStr = `${lastMonthStr}-01`;
    const lastMonthEndStr = `${lastMonthStr}-${String(lastMonthDaysCount).padStart(2, '0')}`;

    // Helper to format Date UTC to YYYY-MM-DD
    const fmtUtcYmd = (d: Date) => {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    // Last 7 rolling days
    const last7Days: string[] = [];
    const [cy, cm, cd] = todayStr.split('-').map(Number);
    const baseUtc = new Date(Date.UTC(cy, cm - 1, cd, 12, 0, 0));
    for (let i = 6; i >= 0; i--) {
      const d = new Date(baseUtc.getTime() - i * 24 * 60 * 60 * 1000);
      last7Days.push(fmtUtcYmd(d));
    }

    // This week (Monday to Sunday in Venezuela time)
    const thisMonStr = getVeMondayStr();
    const [monY, monM, monD] = thisMonStr.split('-').map(Number);
    const thisMonUtc = new Date(Date.UTC(monY, monM - 1, monD, 12, 0, 0));
    const thisWeekDays: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(thisMonUtc.getTime() + i * 24 * 60 * 60 * 1000);
      thisWeekDays.push(fmtUtcYmd(d));
    }
    const thisSunStr = thisWeekDays[6];

    // Last week (previous Monday to previous Sunday)
    const lastWeekDays: string[] = [];
    for (let i = 7; i >= 1; i--) {
      const d = new Date(thisMonUtc.getTime() - i * 24 * 60 * 60 * 1000);
      lastWeekDays.push(fmtUtcYmd(d));
    }
    const lastMonStr = lastWeekDays[0];
    const lastSunStr = lastWeekDays[6];

    const dailyMap = new Map<string, { date: string; count: number; revenue: number }>();
    last7Days.forEach(ds => dailyMap.set(ds, { date: ds, count: 0, revenue: 0 }));

    const thisWeekMap = new Map<string, { date: string; count: number; revenue: number }>();
    thisWeekDays.forEach(ds => thisWeekMap.set(ds, { date: ds, count: 0, revenue: 0 }));

    const lastWeekMap = new Map<string, { date: string; count: number; revenue: number }>();
    lastWeekDays.forEach(ds => lastWeekMap.set(ds, { date: ds, count: 0, revenue: 0 }));

    const thisMonthDailyMap = new Map<string, { date: string; count: number; revenue: number }>();
    const lastMonthDailyMap = new Map<string, { date: string; count: number; revenue: number }>();

    let todayDelivered = 0;
    let todayRevenue = 0;
    let monthDelivered = 0;
    let monthRevenue = 0;
    let lastMonthDelivered = 0;
    let lastMonthRevenue = 0;
    let allTimeRevenue = 0;

    const todayOrders: any[] = [];
    const thisWeekOrders: any[] = [];
    const lastWeekOrders: any[] = [];
    const rolling7Orders: any[] = [];
    const thisMonthOrders: any[] = [];
    const lastMonthOrders: any[] = [];
    const allTimeOrders: any[] = [];

    delivered.forEach((o: any) => {
      const dtIso = o.delivered_at || o.updated_at || o.created_at;
      const dtStr = getVeDateStr(dtIso);
      const feeEarned = Math.round(((o.delivery_fee || 0) * factor) * 100) / 100;

      const summaryOrder = {
        id: o.id,
        order_number: o.order_number,
        customer_name: o.customer_name,
        delivery_fee: feeEarned,
        delivered_at: o.delivered_at ? o.delivered_at.toISOString() : null,
        created_at: o.created_at ? o.created_at.toISOString() : new Date().toISOString(),
        date_str: dtStr,
        items: Array.isArray(o.items)
          ? o.items.map((it: any) => ({
              flavor_name: resolveInternalFlavorName(it.flavor_id, it.flavor_name),
              quantity: it.quantity,
            }))
          : [],
      };

      allTimeRevenue += feeEarned;
      if (allTimeOrders.length < 200) {
        allTimeOrders.push(summaryOrder);
      }

      if (dtStr === todayStr) {
        todayDelivered += 1;
        todayRevenue += feeEarned;
        todayOrders.push(summaryOrder);
      }
      if (dtStr.startsWith(thisMonthStr)) {
        monthDelivered += 1;
        monthRevenue += feeEarned;
        thisMonthOrders.push(summaryOrder);
        const cur = thisMonthDailyMap.get(dtStr) || { date: dtStr, count: 0, revenue: 0 };
        cur.count += 1;
        cur.revenue = Math.round((cur.revenue + feeEarned) * 100) / 100;
        thisMonthDailyMap.set(dtStr, cur);
      }
      if (dtStr.startsWith(lastMonthStr)) {
        lastMonthDelivered += 1;
        lastMonthRevenue += feeEarned;
        lastMonthOrders.push(summaryOrder);
        const cur = lastMonthDailyMap.get(dtStr) || { date: dtStr, count: 0, revenue: 0 };
        cur.count += 1;
        cur.revenue = Math.round((cur.revenue + feeEarned) * 100) / 100;
        lastMonthDailyMap.set(dtStr, cur);
      }
      if (dailyMap.has(dtStr)) {
        const item = dailyMap.get(dtStr)!;
        item.count += 1;
        item.revenue = Math.round((item.revenue + feeEarned) * 100) / 100;
        rolling7Orders.push(summaryOrder);
      }
      if (thisWeekMap.has(dtStr)) {
        const item = thisWeekMap.get(dtStr)!;
        item.count += 1;
        item.revenue = Math.round((item.revenue + feeEarned) * 100) / 100;
        thisWeekOrders.push(summaryOrder);
      }
      if (lastWeekMap.has(dtStr)) {
        const item = lastWeekMap.get(dtStr)!;
        item.count += 1;
        item.revenue = Math.round((item.revenue + feeEarned) * 100) / 100;
        lastWeekOrders.push(summaryOrder);
      }
    });

    const weekDaily = last7Days.map((ds) => dailyMap.get(ds)!);
    const weekTotalDelivered = weekDaily.reduce((s, d) => s + d.count, 0);
    const weekTotalRevenue = Math.round(weekDaily.reduce((s, d) => s + d.revenue, 0) * 100) / 100;

    const thisWeekDaily = thisWeekDays.map((ds) => thisWeekMap.get(ds)!);
    const thisWeekTotalDelivered = thisWeekDaily.reduce((s, d) => s + d.count, 0);
    const thisWeekTotalRevenue = Math.round(thisWeekDaily.reduce((s, d) => s + d.revenue, 0) * 100) / 100;

    const lastWeekDaily = lastWeekDays.map((ds) => lastWeekMap.get(ds)!);
    const lastWeekTotalDelivered = lastWeekDaily.reduce((s, d) => s + d.count, 0);
    const lastWeekTotalRevenue = Math.round(lastWeekDaily.reduce((s, d) => s + d.revenue, 0) * 100) / 100;

    const thisMonthDaily = Array.from(thisMonthDailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const lastMonthDaily = Array.from(lastMonthDailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    res.json({
      today: {
        date: todayStr,
        delivered: todayDelivered,
        revenue: Math.round(todayRevenue * 100) / 100,
        pending: pendingCount,
        orders: todayOrders,
      },
      this_week: {
        start_date: thisMonStr,
        end_date: thisSunStr,
        daily: thisWeekDaily,
        total_delivered: thisWeekTotalDelivered,
        total_revenue: thisWeekTotalRevenue,
        orders: thisWeekOrders,
      },
      last_week: {
        start_date: lastMonStr,
        end_date: lastSunStr,
        daily: lastWeekDaily,
        total_delivered: lastWeekTotalDelivered,
        total_revenue: lastWeekTotalRevenue,
        orders: lastWeekOrders,
      },
      week: {
        daily: weekDaily,
        total_delivered: weekTotalDelivered,
        total_revenue: weekTotalRevenue,
        orders: rolling7Orders,
      },
      month: {
        month_prefix: thisMonthStr,
        delivered: monthDelivered,
        revenue: Math.round(monthRevenue * 100) / 100,
        daily: thisMonthDaily,
        orders: thisMonthOrders,
      },
      last_month: {
        month_prefix: lastMonthStr,
        start_date: lastMonthStartStr,
        end_date: lastMonthEndStr,
        delivered: lastMonthDelivered,
        revenue: Math.round(lastMonthRevenue * 100) / 100,
        daily: lastMonthDaily,
        orders: lastMonthOrders,
      },
      all_time: {
        delivered: delivered.length,
        revenue: Math.round(allTimeRevenue * 100) / 100,
        orders: allTimeOrders,
      },
      driver_pct: pct,
    });
  } catch (err: any) {
    console.error('Error getting delivery stats:', err);
    res.status(500).json({ detail: 'Error al obtener estadísticas del repartidor' });
  }
});

app.get('/api/zones', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const zones = await prisma.deliveryZone.findMany({
      orderBy: [{ priority: 'desc' }, { created_at: 'asc' }],
    });
    res.json(zones.map(formatDeliveryZone));
  } catch (err: any) {
    console.error('Error getting zones:', err);
    res.status(500).json({ detail: 'Error al obtener zonas' });
  }
});

app.post('/api/zones', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const {
      name,
      polygon,
      delivery_cost_usd,
      color,
      rule_type,
      multiplier,
      fixed_cost_usd,
      surcharge_usd,
      is_active,
      has_time_restriction,
      start_time,
      end_time,
      days_of_week,
      description,
      priority,
    } = req.body || {};

    if (!name || !Array.isArray(polygon) || polygon.length < 3) {
      res.status(400).json({ detail: 'El polígono requiere al menos 3 puntos' });
      return;
    }

    const newZone = await prisma.deliveryZone.create({
      data: {
        id: uuidv4(),
        name: name.trim(),
        polygon,
        delivery_cost_usd: parseFloat(delivery_cost_usd || fixed_cost_usd || 0),
        color: color || '#501122',
        rule_type: rule_type || 'multiplier',
        multiplier: multiplier != null ? parseFloat(multiplier) : 1.0,
        fixed_cost_usd: fixed_cost_usd != null ? parseFloat(fixed_cost_usd) : null,
        surcharge_usd: surcharge_usd != null ? parseFloat(surcharge_usd) : null,
        is_active: is_active !== false,
        has_time_restriction: Boolean(has_time_restriction),
        start_time: start_time || null,
        end_time: end_time || null,
        days_of_week: days_of_week ? String(days_of_week) : null,
        description: description ? String(description).trim() : null,
        priority: priority != null ? parseInt(priority, 10) : 0,
      },
    });
    res.json(formatDeliveryZone(newZone));
  } catch (err: any) {
    console.error('Error creating zone:', err);
    res.status(500).json({ detail: 'Error al crear zona' });
  }
});

app.put('/api/zones/:zone_id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { zone_id } = req.params;
    const existing = await prisma.deliveryZone.findUnique({ where: { id: zone_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Zona no encontrada' });
      return;
    }
    const {
      name,
      polygon,
      delivery_cost_usd,
      color,
      rule_type,
      multiplier,
      fixed_cost_usd,
      surcharge_usd,
      is_active,
      has_time_restriction,
      start_time,
      end_time,
      days_of_week,
      description,
      priority,
    } = req.body || {};

    const updated = await prisma.deliveryZone.update({
      where: { id: zone_id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(polygon !== undefined && { polygon }),
        ...(delivery_cost_usd !== undefined && { delivery_cost_usd: parseFloat(delivery_cost_usd || 0) }),
        ...(color !== undefined && { color }),
        ...(rule_type !== undefined && { rule_type }),
        ...(multiplier !== undefined && { multiplier: parseFloat(multiplier || 1) }),
        ...(fixed_cost_usd !== undefined && { fixed_cost_usd: fixed_cost_usd != null ? parseFloat(fixed_cost_usd) : null }),
        ...(surcharge_usd !== undefined && { surcharge_usd: surcharge_usd != null ? parseFloat(surcharge_usd) : null }),
        ...(is_active !== undefined && { is_active: Boolean(is_active) }),
        ...(has_time_restriction !== undefined && { has_time_restriction: Boolean(has_time_restriction) }),
        ...(start_time !== undefined && { start_time: start_time || null }),
        ...(end_time !== undefined && { end_time: end_time || null }),
        ...(days_of_week !== undefined && { days_of_week: days_of_week ? String(days_of_week) : null }),
        ...(description !== undefined && { description: description ? String(description).trim() : null }),
        ...(priority !== undefined && { priority: parseInt(priority || 0, 10) }),
      },
    });
    res.json(formatDeliveryZone(updated));
  } catch (err: any) {
    console.error('Error updating zone:', err);
    res.status(500).json({ detail: 'Error al actualizar zona' });
  }
});

app.delete('/api/zones/:zone_id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    const { zone_id } = req.params;
    const existing = await prisma.deliveryZone.findUnique({ where: { id: zone_id } });
    if (!existing) {
      res.status(404).json({ detail: 'Zona no encontrada' });
      return;
    }
    await prisma.deliveryZone.delete({ where: { id: zone_id } });
    res.json({ message: 'Zona eliminada' });
  } catch (err: any) {
    console.error('Error deleting zone:', err);
    res.status(500).json({ detail: 'Error al eliminar zona' });
  }
});

async function handleZonesCheckRequest(req: Request, res: Response) {
  try {
    let { lat, lng, url, mode, target_time, target_date, formatted_address: clientFormattedAddress, short_address: clientShortAddress } = req.body || {};
    if (lat != null && lng != null && url && !isVenezuelaCoords(Number(lat), Number(lng))) {
      lat = undefined;
      lng = undefined;
    }
    let resolvedUrl: string | undefined = undefined;
    let resolvedUrlPlaceName: string = url ? extractPlaceNameFromGoogleUrl(String(url)) : '';
    let resolvedWrittenAddress: string | undefined = clientFormattedAddress ? String(clientFormattedAddress).trim() : undefined;
    let resolvedShortAddress: string | undefined = clientShortAddress ? String(clientShortAddress).trim() : undefined;
    if ((lat == null || lng == null) && url) {
      const resolved = await resolveGoogleMapsUrlForZones(String(url));
      if (resolved.coords && isVenezuelaCoords(resolved.coords[0], resolved.coords[1])) {
        [lat, lng] = resolved.coords;
        resolvedUrl = resolved.expandedUrl;
        if (resolved.placeName) {
          resolvedUrlPlaceName = resolved.placeName;
        }
      } else {
        const rawInput = typeof url === 'string' ? url.trim() : '';
        const placeFallbackQuery = (resolved.placeName || extractPlaceNameFromGoogleUrl(rawInput) || '').trim();
        if (resolved.placeName) {
          resolvedUrlPlaceName = resolved.placeName;
        }
        const isRawUrlInput = /^https?:\/\/|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(rawInput);
        const searchQuery = placeFallbackQuery || (!isRawUrlInput ? rawInput : '');
        if (searchQuery.length >= 3) {
          const textMatches = await searchPlacesByText(searchQuery);
          const validMatch = textMatches.find((m) => isVenezuelaCoords(m.lat, m.lng));
          if (validMatch) {
            lat = validMatch.lat;
            lng = validMatch.lng;
            resolvedUrl = validMatch.maps_url;
            resolvedWrittenAddress = validMatch.display_label;
            resolvedShortAddress = validMatch.name;
          }
        }
      }
    }
    if (lat == null || lng == null) {
      res.json({ matched: false, reason: 'no_coords' });
      return;
    }

    const zonesRaw = await prisma.deliveryZone.findMany({
      orderBy: [{ priority: 'desc' }, { created_at: 'asc' }],
    });
    const zones = zonesRaw.map(formatDeliveryZone);

    const settings = await getLightAppSettings();
    const cpLat = settings?.central_point_lat;
    const cpLng = settings?.central_point_lng;

    const response: any = { lat, lng, ...(resolvedUrl && { resolved_url: resolvedUrl }) };
    let baseDeliveryCost = 1.5;
    let routeDestAddress: string | undefined = undefined;

    if (cpLat != null && cpLng != null) {
      // NUNCA por ninguna razón calcular de forma lineal: obligatoriamente cálculo por ruta por carretera
      const [dist, src, destAddr] = await roadDistanceKm(cpLat, cpLng, lat, lng, 3);
      routeDestAddress = destAddr;
      if ((src === 'google' || src === 'osrm') && dist >= 0) {
        const roundedDist = Math.round(dist * 100) / 100;
        response.distance_km = roundedDist;
        baseDeliveryCost = calcDeliveryCost(roundedDist);
        response.base_cost_usd = baseDeliveryCost;
        response.delivery_cost_usd = baseDeliveryCost;
        response.distance_source = 'route';
      } else {
        response.route_failed = true;
        response.distance_source = 'failed';
        response.detail = 'No se pudo cargar la ruta por carretera. Reintentando seguidamente...';
      }
      response.central_point = { lat: cpLat, lng: cpLng };
    }

    // Resolve written address:
    // 1) Public Institutions / Official Agencies (Palacio de Justicia, SAIME, SENIAT, Alcaldías, etc. — $0.00 locally)
    // 2) User-drawn polygons from Config > Mapa > Direcciones ($0.00, 0 Google API calls)
    // 3) Outside all user polygons -> Pre-resolved clean client address OR Google Maps Geocoding API v4
    await ensureAddressSectorsLoaded();
    const useGoogleNames = hasGoogleMapsServerKey();
    const explicitPublicName =
      [resolvedWrittenAddress, resolvedUrlPlaceName].find((candidate) => isPublicInstitutionName(candidate)) || '';
    const matchedPublicOrg = resolvePublicInstitutionForCoords(Number(lat), Number(lng));
    const matchedAddressSector = resolveAddressSectorForCoords(Number(lat), Number(lng));

    if (explicitPublicName || matchedPublicOrg?.name) {
      const orgName = explicitPublicName
        ? cleanFormattedAddress(explicitPublicName) || explicitPublicName.trim()
        : matchedPublicOrg!.name.trim();
      response.formatted_address = orgName;
      response.short_address = orgName.length > 48 ? `${orgName.slice(0, 45).trim()}...` : orgName;
      response.address_source = 'public_institution';
      response.matched_public_institution = orgName;
      if (matchedAddressSector?.name) {
        response.matched_address_sector = matchedAddressSector.name.trim();
      }
    } else if (matchedAddressSector && matchedAddressSector.name) {
      const sectorName = matchedAddressSector.name.trim();
      response.formatted_address = sectorName;
      response.short_address = sectorName.length > 48 ? `${sectorName.slice(0, 45).trim()}...` : sectorName;
      response.address_source = 'sector_polygon';
      response.matched_address_sector = sectorName;
    } else {
      const cleanedClient = resolvedWrittenAddress
        ? cleanFormattedAddress(resolvedWrittenAddress) || abbreviateAddressTerms(resolvedWrittenAddress.replace(/\.+$/, '').trim())
        : '';
      const shouldUpgradeClientAddress = Boolean(
        !cleanedClient ||
        isStreetOrMicroZoneLabel(cleanedClient)
      );
      if (cleanedClient && !shouldUpgradeClientAddress) {
        response.formatted_address = cleanedClient;
        response.short_address = buildShortAddressFromText(cleanedClient) || cleanedClient;
        if (useGoogleNames) {
          response.address_source = 'google';
        }
      } else {
        const geocoded = await reverseGeocodeCoords(lat, lng, routeDestAddress);
        if (geocoded) {
          response.formatted_address = geocoded.formatted_address;
          response.short_address = geocoded.short_address;
          response.address_source = geocoded.source || (useGoogleNames ? 'google' : 'osm');
        } else if (cleanedClient) {
          response.formatted_address = cleanedClient;
          response.short_address = buildShortAddressFromText(cleanedClient) || cleanedClient;
        }
      }
    }

    // Determine target datetime to evaluate time conditions (either provided target or current time)
    let evalDate: Date | null = null;
    if (target_date) {
      const parsed = new Date(target_date);
      if (!isNaN(parsed.getTime())) evalDate = parsed;
    }
    const evalTime = target_time ? String(target_time).trim() : null;

    response.evaluated_time = evalTime;
    response.evaluated_date = evalDate ? evalDate.toISOString() : undefined;

    // Evaluate zones in priority order
    let matchedRuleResult: any = null;
    let matchedInactiveScheduleZone: any = null;

    for (const zone of zones) {
      if (!zone.is_active) continue;
      const resEval = evaluateZoneAlgorithm(baseDeliveryCost, zone, lat, lng, evalDate, evalTime);
      if (resEval.matched && resEval.time_active) {
        matchedRuleResult = resEval;
        break; // Winning rule found
      } else if (resEval.in_polygon && !resEval.time_active && !matchedInactiveScheduleZone) {
        matchedInactiveScheduleZone = resEval;
      }
    }

    if (matchedRuleResult) {
      response.matched = true;
      response.in_polygon = true;
      response.time_active = true;
      response.blocked = matchedRuleResult.blocked;
      response.delivery_cost_usd = matchedRuleResult.cost;
      if (matchedRuleResult.blocked) {
        response.blocked_reason = matchedRuleResult.explanation;
      }
      response.applied_rule = {
        rule_type: matchedRuleResult.rule_type,
        explanation: matchedRuleResult.explanation,
        multiplier: matchedRuleResult.zone.multiplier,
        surcharge_usd: matchedRuleResult.zone.surcharge_usd,
        fixed_cost_usd: matchedRuleResult.zone.fixed_cost_usd,
      };
      response.zone = {
        id: matchedRuleResult.zone.id,
        name: matchedRuleResult.zone.name,
        color: matchedRuleResult.zone.color,
        rule_type: matchedRuleResult.zone.rule_type,
        description: matchedRuleResult.zone.description,
        multiplier: matchedRuleResult.zone.multiplier,
        has_time_restriction: matchedRuleResult.zone.has_time_restriction,
        start_time: matchedRuleResult.zone.start_time,
        end_time: matchedRuleResult.zone.end_time,
      };
    } else if (matchedInactiveScheduleZone) {
      response.matched = false;
      response.in_polygon = true;
      response.time_active = false;
      response.reason = 'outside_schedule';
      response.zone_note = matchedInactiveScheduleZone.explanation;
      response.zone = {
        id: matchedInactiveScheduleZone.zone.id,
        name: matchedInactiveScheduleZone.zone.name,
        color: matchedInactiveScheduleZone.zone.color,
      };
    } else {
      response.matched = false;
      response.in_polygon = false;
      response.reason = 'out_of_zone';
    }

    // Todas las ubicaciones activas para delivery se cotizan sí o sí (mínimo 0.5$ de 0 a 1 km)
    if (!response.blocked) {
      if (typeof response.delivery_cost_usd === 'number') {
        response.delivery_cost_usd = Math.max(0.5, Math.round(response.delivery_cost_usd * 10) / 10);
      } else {
        response.delivery_cost_usd = Math.max(0.5, baseDeliveryCost || 1.5);
      }
    } else if (typeof response.delivery_cost_usd === 'number') {
      response.delivery_cost_usd = Math.round(response.delivery_cost_usd * 10) / 10;
    }

    if (typeof response.base_cost_usd === 'number') {
      response.base_cost_usd = Math.max(0.5, Math.round(response.base_cost_usd * 10) / 10);
    }
    if (typeof response.linear_cost_usd === 'number') {
      response.linear_cost_usd = Math.round(response.linear_cost_usd * 10) / 10;
    }

    res.json(response);
  } catch (err: any) {
    console.error('Error checking zone:', err);
    res.status(500).json({ detail: 'Error al verificar zona' });
  }
}

app.post('/api/zones/check', requireRoles('admin', 'vendedor'), handleZonesCheckRequest);
app.post('/api/public/zones/check', handleZonesCheckRequest);

app.post('/api/public/locations/normalize', async (req: Request, res: Response) => {
  try {
    await ensureAddressSectorsLoaded();
    const rawList = Array.isArray(req.body?.locations) ? req.body.locations.slice(0, 10) : [];
    const results: any[] = [];
    let liveLookups = 0;

    for (const loc of rawList) {
      if (!loc || typeof loc !== 'object' || loc.lat == null || loc.lng == null) {
        continue;
      }
      let normalized = normalizeSavedLocationItem(loc);
      const matchedPublicOrg = resolvePublicInstitutionForCoords(normalized.lat, normalized.lng);
      const matchedPoly = resolveAddressSectorForCoords(normalized.lat, normalized.lng);
      const needsLookup =
        !matchedPublicOrg &&
        !matchedPoly &&
        !isPublicInstitutionName(normalized.full_address) &&
        (isCoordOnlyLabel(normalized.full_address) ||
          normalized.full_address === 'Ubicación guardada' ||
          isStreetOrMicroZoneLabel(normalized.full_address));

      if (needsLookup && liveLookups < 3) {
        liveLookups++;
        try {
          const geocoded = await reverseGeocodeCoords(normalized.lat, normalized.lng);
          if (geocoded?.formatted_address) {
            normalized = normalizeSavedLocationItem({
              ...normalized,
              label: geocoded.formatted_address,
              short_address: geocoded.short_address || geocoded.formatted_address,
              full_address: geocoded.formatted_address,
              formatted_address: geocoded.formatted_address,
            });
          }
        } catch {
          // ignore geocode failures
        }
      }

      results.push({
        ...loc,
        ...normalized,
        reference: loc.reference || '',
      });
    }

    res.json({ locations: results });
  } catch {
    res.json({ locations: Array.isArray(req.body?.locations) ? req.body.locations : [] });
  }
});

app.get('/api/public/route-polyline', async (req: Request, res: Response) => {
  try {
    const origLat = parseFloat(String(req.query.orig_lat || ''));
    const origLng = parseFloat(String(req.query.orig_lng || ''));
    const destLat = parseFloat(String(req.query.dest_lat || ''));
    const destLng = parseFloat(String(req.query.dest_lng || ''));

    if (isNaN(origLat) || isNaN(origLng) || isNaN(destLat) || isNaN(destLng)) {
      res.status(400).json({ detail: 'Coordenadas inválidas' });
      return;
    }

    const points = await fetchRoadRouteCoordinates(origLat, origLng, destLat, destLng);
    res.json({ points });
  } catch (err: any) {
    console.error('Error fetching route polyline:', err);
    res.status(500).json({ detail: 'Error al obtener polilínea de ruta' });
  }
});

async function handleZonesSearchPlacesRequest(req: Request, res: Response) {
  try {
    const q = String(req.query.q || req.body?.q || '').trim();
    if (q.length < 3) {
      res.json({ results: [] });
      return;
    }
    const settings = await getLightAppSettings();
    const cpLat = settings?.central_point_lat ?? 10.2512;
    const cpLng = settings?.central_point_lng ?? -67.6014;
    const results = await searchPlacesByText(q, cpLat, cpLng);
    res.json({ results });
  } catch (err: any) {
    console.error('Error searching places:', err);
    res.status(500).json({ detail: 'Error al buscar ubicaciones', results: [] });
  }
}

app.get('/api/zones/search-places', requireRoles('admin', 'vendedor', 'operador'), handleZonesSearchPlacesRequest);
app.post('/api/zones/search-places', requireRoles('admin', 'vendedor', 'operador'), handleZonesSearchPlacesRequest);
app.get('/api/public/zones/search-places', handleZonesSearchPlacesRequest);

async function regeocodeAllStoredLocationsWithGoogle(): Promise<{
  totalOrdersChecked: number;
  updatedOrders: number;
  totalCustomersChecked: number;
  updatedCustomers: number;
  updatedSavedLocations: number;
  uniqueCoordsGeocoded: number;
  googleHits: number;
}> {
  if (!hasGoogleMapsServerKey()) {
    throw new Error('GOOGLE_MAPS_KEY no está configurada en el servidor');
  }

  const inFlightCoords = new Map<string, ReturnType<typeof reverseGeocodeCoords>>();
  const uniqueCoordsSet = new Set<string>();
  let googleHits = 0;

  const geocodeDeduplicated = async (lat: number, lng: number) => {
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    uniqueCoordsSet.add(key);
    let pending = inFlightCoords.get(key);
    if (!pending) {
      pending = reverseGeocodeCoords(lat, lng).then((res) => {
        if (res?.source === 'google') googleHits++;
        return res;
      });
      inFlightCoords.set(key, pending);
    }
    return pending;
  };

  let totalOrdersChecked = 0;
  let updatedOrders = 0;
  let totalCustomersChecked = 0;
  let updatedCustomers = 0;
  let updatedSavedLocations = 0;

  // 1. Re-geocode ALL delivery orders in PostgreSQL that have coordinates
  const orderRows: Array<{
    id: string;
    delivery_address: string | null;
    quote_description: string | null;
    lat: number | null;
    lng: number | null;
  }> = await prisma.$queryRawUnsafe(`
    SELECT id, delivery_address, quote_description, lat, lng
    FROM "Order"
    WHERE order_type = 'delivery'
    ORDER BY created_at DESC
  `);

  totalOrdersChecked = Array.isArray(orderRows) ? orderRows.length : 0;
  if (Array.isArray(orderRows) && orderRows.length > 0) {
    const BATCH_SIZE = 5;
    for (let i = 0; i < orderRows.length; i += BATCH_SIZE) {
      const batch = orderRows.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (row) => {
          if (!row?.id) return;
          const currentAddr = String(row.delivery_address || '').trim();
          let nLat = typeof row.lat === 'number' ? row.lat : row.lat != null ? Number(row.lat) : null;
          let nLng = typeof row.lng === 'number' ? row.lng : row.lng != null ? Number(row.lng) : null;
          if ((nLat == null || nLng == null || isNaN(nLat) || isNaN(nLng)) && currentAddr) {
            const parsed = parseCoordsFromUrl(currentAddr);
            if (parsed) [nLat, nLng] = parsed;
          }
          if (nLat == null || nLng == null || isNaN(nLat) || isNaN(nLng)) return;

          const qd = String(row.quote_description || '');
          const cleaned = resolveCleanOrderLocation(currentAddr, qd, nLat, nLng);
          if (cleaned.isManualRef) return;

          const existingLandmark = cleaned.displayRef && isLandmarkName(cleaned.displayRef);
          if (existingLandmark) return;

          const geocoded = await geocodeDeduplicated(nLat, nLng);
          if (!geocoded || geocoded.source !== 'google' || !geocoded.formatted_address) return;

          const nextAddr = `${geocoded.formatted_address} (${buildCanonicalMapsUrl(nLat, nLng)})`;
          const needsCoordFill = row.lat == null || row.lng == null;
          if (nextAddr !== currentAddr || needsCoordFill) {
            try {
              await prisma.$executeRawUnsafe(
                'UPDATE "Order" SET "delivery_address" = $1, "lat" = COALESCE("lat", $2), "lng" = COALESCE("lng", $3) WHERE id = $4',
                nextAddr,
                nLat,
                nLng,
                row.id
              );
              updatedOrders++;
            } catch {
              // ignore individual row update error
            }
          }
        })
      );
      await new Promise((r) => setTimeout(r, 80));
    }
  }

  // 2. Re-geocode ALL Customer.saved_locations in PostgreSQL & customerLocationsMap
  const custRows: Array<{ id: string; saved_locations: any }> = await prisma.$queryRawUnsafe(
    'SELECT id, saved_locations FROM "Customer" WHERE saved_locations IS NOT NULL'
  );

  const mergedCustomers = new Map<string, any[]>();
  if (Array.isArray(custRows)) {
    for (const r of custRows) {
      if (!r?.id) continue;
      let parsed: any[] = [];
      if (Array.isArray(r.saved_locations)) parsed = r.saved_locations;
      else if (typeof r.saved_locations === 'string') {
        try {
          parsed = JSON.parse(r.saved_locations);
        } catch {}
      }
      if (Array.isArray(parsed) && parsed.length > 0) {
        mergedCustomers.set(String(r.id), parsed);
      }
    }
  }
  for (const [cid, locs] of customerLocationsMap.entries()) {
    if (!mergedCustomers.has(cid) && Array.isArray(locs) && locs.length > 0) {
      mergedCustomers.set(cid, locs);
    }
  }

  const custEntries = [...mergedCustomers.entries()];
  totalCustomersChecked = custEntries.length;
  let fileChanged = false;
  const CUST_BATCH_SIZE = 5;

  for (let i = 0; i < custEntries.length; i += CUST_BATCH_SIZE) {
    const batch = custEntries.slice(i, i + CUST_BATCH_SIZE);
    await Promise.all(
      batch.map(async ([cid, locs]) => {
        let custUpdated = false;
        const nextLocs: SavedCustomerLocation[] = [];

        for (const rawLoc of locs) {
          if (!rawLoc || typeof rawLoc !== 'object') continue;
          let cLat = typeof rawLoc.lat === 'number' ? rawLoc.lat : rawLoc.lat != null ? Number(rawLoc.lat) : null;
          let cLng = typeof rawLoc.lng === 'number' ? rawLoc.lng : rawLoc.lng != null ? Number(rawLoc.lng) : null;
          if ((cLat == null || cLng == null || isNaN(cLat) || isNaN(cLng)) && (rawLoc.url || rawLoc.maps_url)) {
            const parsed = parseCoordsFromUrl(rawLoc.url || rawLoc.maps_url);
            if (parsed) [cLat, cLng] = parsed;
          }
          if (cLat == null || cLng == null || isNaN(cLat) || isNaN(cLng)) continue;

          const existingText = String(rawLoc.full_address || rawLoc.formatted_address || rawLoc.label || '').trim();
          let candidateLoc = { ...rawLoc, lat: cLat, lng: cLng };

          if (!isLandmarkName(existingText)) {
            const geocoded = await geocodeDeduplicated(cLat, cLng);
            if (geocoded?.source === 'google' && geocoded.formatted_address) {
              candidateLoc = {
                ...candidateLoc,
                label: geocoded.formatted_address,
                short_address: geocoded.short_address || geocoded.formatted_address,
                full_address: geocoded.formatted_address,
                formatted_address: geocoded.formatted_address,
              };
            }
          }

          const normalized = normalizeSavedLocationItem(candidateLoc);
          if (hasSavedLocationChanged(rawLoc, normalized)) {
            custUpdated = true;
            updatedSavedLocations++;
          }
          nextLocs.push(normalized);
        }

        if (nextLocs.length > 0 && (custUpdated || nextLocs.length !== locs.length)) {
          customerLocationsMap.set(cid, nextLocs);
          fileChanged = true;
          try {
            await prisma.$executeRawUnsafe(
              'UPDATE "Customer" SET "saved_locations" = $1::jsonb WHERE id = $2',
              JSON.stringify(nextLocs),
              cid
            );
            updatedCustomers++;
          } catch {
            // ignore row error
          }
        }
      })
    );
    await new Promise((r) => setTimeout(r, 80));
  }

  if (fileChanged || updatedCustomers > 0) {
    persistCustomerLocationsToFile();
  }
  if (updatedOrders > 0) {
    broadcastEvent('orders_changed', { action: 'locations_normalized' });
  }
  if (updatedCustomers > 0) {
    broadcastEvent('customers_changed');
  }

  return {
    totalOrdersChecked,
    updatedOrders,
    totalCustomersChecked,
    updatedCustomers,
    updatedSavedLocations,
    uniqueCoordsGeocoded: uniqueCoordsSet.size,
    googleHits,
  };
}

app.post('/api/zones/regeocode-all', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    const result = await regeocodeAllStoredLocationsWithGoogle();
    res.json({ ok: true, ...result });
  } catch (err: any) {
    console.error('Error re-geocoding stored locations:', err);
    res.status(500).json({ detail: err?.message || 'Error al actualizar direcciones con Google Maps' });
  }
});

// ── CUSTOM ADDRESS SECTORS (Config > Mapa > Direcciones — 0 Google API calls inside drawn polygons) ──

app.get('/api/address-sectors', requireRoles('admin', 'vendedor'), async (_req: Request, res: Response) => {
  try {
    await ensureAddressSectorsLoaded();
    res.json(getAddressSectors());
  } catch (err: any) {
    console.error('Error fetching address sectors:', err);
    res.status(500).json({ detail: 'Error al obtener áreas de direcciones' });
  }
});

app.post('/api/address-sectors', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureAddressSectorsLoaded();
    const { name, color, polygon, is_active, priority, description } = req.body || {};
    const cleanName = String(name || '').trim();
    const pts = sanitizePolygonPoints(polygon);
    if (!cleanName) {
      res.status(400).json({ detail: 'El nombre de la ubicación es obligatorio' });
      return;
    }
    if (pts.length < 3) {
      res.status(400).json({ detail: 'El polígono requiere al menos 3 puntos' });
      return;
    }

    const existing = [...getAddressSectors()];
    const newSector: AddressSector = {
      id: `sector-${uuidv4().slice(0, 8)}`,
      name: cleanName,
      color: String(color || '#501122'),
      polygon: pts,
      is_active: is_active !== false,
      priority: Number.isFinite(Number(priority)) ? parseInt(String(priority), 10) : existing.length + 1,
      description: description ? String(description).trim() : null,
      created_at: new Date().toISOString(),
    };

    const saved = await saveAddressSectorsStore([...existing, newSector]);
    const created = saved.find((s) => s.id === newSector.id) || newSector;
    res.status(201).json(created);
  } catch (err: any) {
    console.error('Error creating address sector:', err);
    res.status(500).json({ detail: 'Error al guardar área de dirección' });
  }
});

app.put('/api/address-sectors/:sector_id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureAddressSectorsLoaded();
    const { sector_id } = req.params;
    const existing = [...getAddressSectors()];
    const idx = existing.findIndex((s) => s.id === sector_id);
    if (idx === -1) {
      res.status(404).json({ detail: 'Área no encontrada' });
      return;
    }

    const cur = existing[idx];
    const body = req.body || {};
    const nextPolygon = body.polygon !== undefined ? sanitizePolygonPoints(body.polygon) : cur.polygon;
    if (nextPolygon.length < 3) {
      res.status(400).json({ detail: 'El polígono requiere al menos 3 puntos' });
      return;
    }
    const nextName = body.name !== undefined ? String(body.name || '').trim() : cur.name;
    if (!nextName) {
      res.status(400).json({ detail: 'El nombre de la ubicación es obligatorio' });
      return;
    }

    const updatedSector: AddressSector = {
      ...cur,
      name: nextName,
      color: body.color !== undefined ? String(body.color) : cur.color,
      polygon: nextPolygon,
      is_active: body.is_active !== undefined ? Boolean(body.is_active) : cur.is_active,
      priority: body.priority !== undefined ? (parseInt(String(body.priority), 10) || 0) : cur.priority,
      description: body.description !== undefined ? (body.description ? String(body.description).trim() : null) : cur.description,
    };

    existing[idx] = updatedSector;
    const saved = await saveAddressSectorsStore(existing);
    const persisted = saved.find((s) => s.id === sector_id) || updatedSector;
    res.json(persisted);
  } catch (err: any) {
    console.error('Error updating address sector:', err);
    res.status(500).json({ detail: 'Error al actualizar área de dirección' });
  }
});

app.delete('/api/address-sectors/:sector_id', requireRoles('admin'), async (req: Request, res: Response) => {
  try {
    await ensureAddressSectorsLoaded();
    const { sector_id } = req.params;
    const existing = getAddressSectors();
    if (!existing.some((s) => s.id === sector_id)) {
      res.status(404).json({ detail: 'Área no encontrada' });
      return;
    }
    await saveAddressSectorsStore(existing.filter((s) => s.id !== sector_id));
    res.json({ message: 'Área eliminada' });
  } catch (err: any) {
    console.error('Error deleting address sector:', err);
    res.status(500).json({ detail: 'Error al eliminar área de dirección' });
  }
});

app.post('/api/address-sectors/test', requireRoles('admin', 'vendedor'), async (req: Request, res: Response) => {
  try {
    await ensureAddressSectorsLoaded();
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (isNaN(lat) || isNaN(lng)) {
      res.status(400).json({ detail: 'Coordenadas inválidas' });
      return;
    }

    const matchedPublicOrg = resolvePublicInstitutionForCoords(lat, lng);
    const matchedSector = resolveAddressSectorForCoords(lat, lng);

    if (matchedPublicOrg && matchedPublicOrg.name) {
      const orgName = matchedPublicOrg.name.trim();
      res.json({
        lat,
        lng,
        matched: true,
        public_institution: {
          name: orgName,
          category: matchedPublicOrg.category || 'government',
        },
        sector: matchedSector
          ? {
              id: matchedSector.id,
              name: matchedSector.name,
              color: matchedSector.color,
              priority: matchedSector.priority,
            }
          : null,
        formatted_address: orgName,
        short_address: orgName.length > 48 ? `${orgName.slice(0, 45).trim()}...` : orgName,
        source: 'public_institution',
        google_api_saved: true,
      });
      return;
    }

    if (matchedSector && matchedSector.name) {
      const sectorName = matchedSector.name.trim();
      res.json({
        lat,
        lng,
        matched: true,
        sector: {
          id: matchedSector.id,
          name: matchedSector.name,
          color: matchedSector.color,
          priority: matchedSector.priority,
        },
        formatted_address: sectorName,
        short_address: sectorName.length > 48 ? `${sectorName.slice(0, 45).trim()}...` : sectorName,
        source: 'sector_polygon',
        google_api_saved: true,
      });
      return;
    }

    const geocoded = await reverseGeocodeCoords(lat, lng);
    res.json({
      lat,
      lng,
      matched: false,
      sector: null,
      formatted_address: geocoded?.formatted_address || 'Sin dirección detectada',
      short_address: geocoded?.short_address || geocoded?.formatted_address || 'Sin dirección detectada',
      source: geocoded?.source || (hasGoogleMapsServerKey() ? 'google' : 'osm'),
      google_api_saved: false,
    });
  } catch (err: any) {
    console.error('Error testing address sector:', err);
    res.status(500).json({ detail: 'Error al probar ubicación' });
  }
});

app.post('/api/address-sectors/reapply-orders', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    await ensureAddressSectorsLoaded();
    const activeSectors = getAddressSectors().filter((s) => s.is_active !== false);
    if (activeSectors.length === 0) {
      res.json({ ok: true, updatedOrders: 0, updatedCustomers: 0, updatedSavedLocations: 0 });
      return;
    }

    let updatedOrders = 0;
    let updatedCustomers = 0;
    let updatedSavedLocations = 0;

    // 1. Update matching delivery orders ($0.00 — purely local point-in-polygon)
    const orderRows: Array<{
      id: string;
      delivery_address: string | null;
      quote_description: string | null;
      lat: number | null;
      lng: number | null;
    }> = await prisma.$queryRawUnsafe(`
      SELECT id, delivery_address, quote_description, lat, lng
      FROM "Order"
      WHERE order_type = 'delivery'
      ORDER BY created_at DESC
    `);

    if (Array.isArray(orderRows)) {
      for (const row of orderRows) {
        if (!row?.id) continue;
        const currentAddr = String(row.delivery_address || '').trim();
        let nLat = typeof row.lat === 'number' ? row.lat : row.lat != null ? Number(row.lat) : null;
        let nLng = typeof row.lng === 'number' ? row.lng : row.lng != null ? Number(row.lng) : null;
        if ((nLat == null || nLng == null || isNaN(nLat) || isNaN(nLng)) && currentAddr) {
          const parsed = parseCoordsFromUrl(currentAddr);
          if (parsed) [nLat, nLng] = parsed;
        }
        if (nLat == null || nLng == null || isNaN(nLat) || isNaN(nLng)) continue;

        const matchedPublicOrg = resolvePublicInstitutionForCoords(nLat, nLng);
        const matchedSector = resolveAddressSectorForCoords(nLat, nLng);
        const cleaned = resolveCleanOrderLocation(currentAddr, row.quote_description, nLat, nLng);
        if (cleaned.isManualRef) continue;

        const targetLabel =
          matchedPublicOrg?.name?.trim() ||
          (isPublicInstitutionName(cleaned.displayRef) ? cleaned.displayRef : '') ||
          matchedSector?.name?.trim() ||
          '';
        if (!targetLabel) continue;

        const nextAddr = `${targetLabel} (${buildCanonicalMapsUrl(nLat, nLng)})`;
        if (nextAddr !== currentAddr) {
          await prisma.$executeRawUnsafe(
            'UPDATE "Order" SET "delivery_address" = $1, "lat" = COALESCE("lat", $2), "lng" = COALESCE("lng", $3) WHERE id = $4',
            nextAddr,
            nLat,
            nLng,
            row.id
          ).catch(() => {});
          updatedOrders++;
        }
      }
    }

    // 2. Update matching customer saved_locations ($0.00)
    const custRows: Array<{ id: string; saved_locations: any }> = await prisma.$queryRawUnsafe(
      'SELECT id, saved_locations FROM "Customer" WHERE saved_locations IS NOT NULL'
    );
    const mergedCustomers = new Map<string, any[]>();
    if (Array.isArray(custRows)) {
      for (const r of custRows) {
        if (!r?.id) continue;
        let parsed: any[] = [];
        if (Array.isArray(r.saved_locations)) parsed = r.saved_locations;
        else if (typeof r.saved_locations === 'string') {
          try { parsed = JSON.parse(r.saved_locations); } catch {}
        }
        if (Array.isArray(parsed) && parsed.length > 0) mergedCustomers.set(String(r.id), parsed);
      }
    }
    for (const [cid, locs] of customerLocationsMap.entries()) {
      if (!mergedCustomers.has(cid) && Array.isArray(locs) && locs.length > 0) {
        mergedCustomers.set(cid, locs);
      }
    }

    let fileChanged = false;
    for (const [cid, locs] of mergedCustomers.entries()) {
      let custChanged = false;
      const nextLocs: SavedCustomerLocation[] = [];
      for (const rawLoc of locs) {
        if (!rawLoc || typeof rawLoc !== 'object') continue;
        const normalized = normalizeSavedLocationItem(rawLoc);
        if (hasSavedLocationChanged(rawLoc, normalized)) {
          custChanged = true;
          updatedSavedLocations++;
        }
        nextLocs.push(normalized);
      }
      if (custChanged && nextLocs.length > 0) {
        customerLocationsMap.set(cid, nextLocs);
        fileChanged = true;
        await prisma.$executeRawUnsafe(
          'UPDATE "Customer" SET "saved_locations" = $1::jsonb WHERE id = $2',
          JSON.stringify(nextLocs),
          cid
        ).catch(() => {});
        updatedCustomers++;
      }
    }

    if (fileChanged) persistCustomerLocationsToFile();
    if (updatedOrders > 0) broadcastEvent('orders_changed', { action: 'locations_normalized' });
    if (updatedCustomers > 0) broadcastEvent('customers_changed');

    res.json({ ok: true, updatedOrders, updatedCustomers, updatedSavedLocations });
  } catch (err: any) {
    console.error('Error reapplying address sectors:', err);
    res.status(500).json({ detail: 'Error al aplicar áreas a pedidos guardados' });
  }
});



// ── 9. NOTIFICATIONS & PUSH ──

app.get('/api/notifications', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const notifs = await prisma.notification.findMany({
      where: { user_id: user.user_id },
      orderBy: { created_at: 'desc' },
      take: 40,
    });
    const enriched = await attachOrderScheduleMetaToNotifications(notifs);
    res.json(enriched);
  } catch (err: any) {
    console.error('Error getting notifications:', err);
    res.status(500).json({ detail: 'Error al obtener notificaciones' });
  }
});

app.patch('/api/notifications/:notif_id/read', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { notif_id } = req.params;
    const user = req.user!;
    await prisma.notification.updateMany({
      where: { id: notif_id, user_id: user.user_id },
      data: { read: true },
    });
    res.json({ message: 'ok' });
  } catch (err: any) {
    console.error('Error reading notification:', err);
    res.status(500).json({ detail: 'Error al marcar notificacion como leida' });
  }
});

app.patch('/api/notifications/read-all', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    await prisma.notification.updateMany({
      where: { user_id: user.user_id },
      data: { read: true },
    });
    res.json({ message: 'ok' });
  } catch (err: any) {
    console.error('Error reading all notifications:', err);
    res.status(500).json({ detail: 'Error al marcar todas las notificaciones' });
  }
});

app.post('/api/push/subscribe', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const sub = req.body;
    if (sub?.endpoint) {
      await prisma.pushSubscription.upsert({
        where: { endpoint: sub.endpoint },
        update: { user_id: user.user_id, subscription: sub },
        create: {
          id: uuidv4(),
          user_id: user.user_id,
          endpoint: sub.endpoint,
          subscription: sub,
        },
      });
    }
    res.json({ ok: true });
  } catch (err: any) {
    console.error('Error subscribing push:', err);
    res.status(500).json({ detail: 'Error al suscribir notificaciones push' });
  }
});

app.post('/api/push/unsubscribe', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const sub = req.body;
    if (sub?.endpoint) {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: sub.endpoint },
      });
    }
    res.json({ ok: true });
  } catch (err: any) {
    console.error('Error unsubscribing push:', err);
    res.status(500).json({ detail: 'Error al desuscribir notificaciones push' });
  }
});

// ── 9.2 PAGO MÓVIL NOTIFICATIONS & WEBHOOK ──

const KNOWN_BANKS: { canonical: string; code: string; keywords: string[] }[] = [
  {
    canonical: 'BBVA Provincial',
    code: '0108',
    keywords: ['provincial', 'bbva', '0108', 'banco provincial', 'bbva provincial', 'bbva banco provincial'],
  },
  {
    canonical: 'Banesco',
    code: '0134',
    keywords: ['banesco', '0134', 'banco banesco'],
  },
  {
    canonical: 'Banco de Venezuela',
    code: '0102',
    keywords: ['venezuela', 'bdv', '0102', 'banco de venezuela', 'banco venezuela'],
  },
  {
    canonical: 'Mercantil',
    code: '0105',
    keywords: ['mercantil', '0105', 'banco mercantil'],
  },
  {
    canonical: 'Bancamiga',
    code: '0172',
    keywords: ['bancamiga', '0172', 'banco bancamiga'],
  },
  {
    canonical: 'BNC',
    code: '0191',
    keywords: ['bnc', 'nacional de credito', 'nacional de crédito', '0191', 'banco nacional de credito'],
  },
  {
    canonical: 'Banplus',
    code: '0174',
    keywords: ['banplus', '0174', 'banco banplus'],
  },
  {
    canonical: 'Bancaribe',
    code: '0114',
    keywords: ['bancaribe', 'del caribe', 'caribe', '0114', 'banco del caribe', 'banco caribe'],
  },
  {
    canonical: 'Banco del Tesoro',
    code: '0163',
    keywords: ['tesoro', 'del tesoro', 'bdt', '0163', 'banco del tesoro'],
  },
  {
    canonical: 'Banco Bicentenario',
    code: '0175',
    keywords: ['bicentenario', '0175', 'banco bicentenario', 'bco.digital d los trabajadores', 'bco digital', 'banco digital de los trabajadores', 'digital de los trabajadores'],
  },
  {
    canonical: 'Banco Activo',
    code: '0171',
    keywords: ['activo', '0171', 'banco activo'],
  },
  {
    canonical: 'Banco Plaza',
    code: '0138',
    keywords: ['plaza', '0138', 'banco plaza'],
  },
  {
    canonical: '100% Banco',
    code: '0156',
    keywords: ['100%', '100% banco', '100banco', 'cien por ciento', '0156'],
  },
  {
    canonical: 'Banco Caroní',
    code: '0128',
    keywords: ['caroni', 'caroní', '0128', 'banco caroni', 'banco caroní'],
  },
  {
    canonical: 'Sofitasa',
    code: '0137',
    keywords: ['sofitasa', '0137', 'banco sofitasa'],
  },
  {
    canonical: 'Delsur',
    code: '0157',
    keywords: ['delsur', 'del sur', '0157', 'banco delsur'],
  },
  {
    canonical: 'BFC',
    code: '0151',
    keywords: ['bfc', 'fondo comun', 'fondo común', '0151', 'banco fondo comun'],
  },
  {
    canonical: 'Venezolano de Crédito',
    code: '0104',
    keywords: ['venezolano de credito', 'venezolano de crédito', 'banco venezolano de credito', 'banco venezolano de crédito', 'bvc', '0104'],
  },
  {
    canonical: 'Bancrecer',
    code: '0168',
    keywords: ['bancrecer', '0168', 'banco bancrecer'],
  },
  {
    canonical: 'Mi Banco',
    code: '0169',
    keywords: ['mi banco', 'mibanco', '0169'],
  },
  {
    canonical: 'Banco Agrícola',
    code: '0166',
    keywords: ['agricola', 'agrícola', '0166', 'banco agricola', 'banco agrícola'],
  },
  {
    canonical: 'Bangente',
    code: '0146',
    keywords: ['bangente', '0146'],
  },
  {
    canonical: 'N58 Banco Digital',
    code: '0178',
    keywords: ['n58', '0178', 'n58 banco digital'],
  },
];

function normalizeEmailText(input: string): string {
  if (!input) return '';
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    // Keep table rows (<tr>...</tr>) on a single line so label <td> and value <td> stay together
    .replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_m, rowContent) => {
      const flatRow = String(rowContent)
        .replace(/[\r\n]+/g, ' ')
        .replace(/<(?:\/p|\/div|br)\b[^>]*>/gi, ' ')
        .replace(/<(?:td|th)\b[^>]*>/gi, '\t');
      return `${flatRow}\n`;
    })
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<(?:td|th)\b[^>]*>/gi, '\t')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&ntilde;/gi, 'ñ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/(\d)\*{2,}(\d)/g, '$1___MASK___$2')
    .replace(/\*+/g, ' ')
    .replace(/___MASK___/g, '***')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n/g, '\n');
}

function detectBankFromText(text: string): string {
  if (!text) return 'Otro';

  const normalized = normalizeEmailText(text);

  // 1. Try to find the origin bank label from text directly preserving linebreaks/tabs
  const originRegex = /(?:Banco\s*(?:de\s*)?Origen(?:\s+de\s+los\s+Fondos)?|Banco\s*Emisor|Entidad\s*Emisora|Banco\s*Ordenante|Banco\s*Remitente|Instituci[oó]n\s*(?:Emisora|Origen|Financiera)|Desde\s*(?:el\s*)?Banco|Banco\s*Pagador)\s*:?\s*([^\n\r\t]+)/i;
  const originMatch = normalized.match(originRegex);

  if (originMatch && originMatch[1]) {
    const originSegment = originMatch[1].toLowerCase().trim();
    for (const b of KNOWN_BANKS) {
      if (b.keywords.some((k) => originSegment.includes(k))) {
        return b.canonical;
      }
    }
    if (originSegment.includes('exterior') || originSegment.includes('0115')) {
      return 'Banco Exterior';
    }
  }

  // Normalize text: replace html entities, clean whitespace & newlines
  const clean = normalized.replace(/\r/g, ' ').replace(/\s+/g, ' ');
  const cleanLower = clean.toLowerCase();

  // 2. Search entire text against non-exterior banks
  for (const b of KNOWN_BANKS) {
    if (b.canonical === 'Banco Exterior') continue;
    if (b.keywords.some((k) => cleanLower.includes(k))) {
      return b.canonical;
    }
  }

  // 3. Check for same-bank transfer (Exterior a Exterior)
  if (
    cleanLower.includes('mismo banco') ||
    cleanLower.includes('exterior a exterior') ||
    cleanLower.includes('entre cuentas exterior') ||
    cleanLower.includes('0115')
  ) {
    return 'Banco Exterior';
  }

  return 'Otro';
}

function extractTransactionDateTime(text: string): {
  date?: Date;
  dateStr?: string;
  timeStr?: string;
} {
  if (!text) return {};

  // Normalize spaces and dots in AM/PM (e.g. "P. M." -> "PM", "a. m." -> "AM")
  // Matches:
  // "el 26/09/2026 a las 15:24:02"
  // "el 26/09/2026 a las 03:32:31 P. M."
  // "el 26/09/2026 a las 15:24"
  // "Fecha: 26/09/2026 ... Hora: 15:24:02"
  const regex = /(?:el\s+|el\s+d[ií]a\s+|fecha[^\d\n\r]*)?(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})[^\d\n\r]*(?:a\s+las\s+|,\s*|\s+Hora[^\d\n\r]*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap]\.?\s*m\.?))?/i;

  const match = text.match(regex);
  if (match) {
    const [_, d, mo, y, h, min, s, ampmRaw] = match;
    const day = parseInt(d, 10);
    const month = parseInt(mo, 10);
    const year = parseInt(y, 10);
    let hour = parseInt(h, 10);
    const minute = parseInt(min, 10);
    const second = s ? parseInt(s, 10) : 0;

    if (ampmRaw) {
      const ampm = ampmRaw.toLowerCase().replace(/[^ap]/g, '');
      if (ampm === 'p' && hour < 12) hour += 12;
      else if (ampm === 'a' && hour === 12) hour = 0;
    }

    if (
      day >= 1 && day <= 31 &&
      month >= 1 && month <= 12 &&
      year >= 2020 && year <= 2040 &&
      hour >= 0 && hour <= 23 &&
      minute >= 0 && minute <= 59 &&
      second >= 0 && second <= 59
    ) {
      const pad = (n: number) => String(n).padStart(2, '0');
      const dateStr = `${year}-${pad(month)}-${pad(day)}`;
      const timeStr = `${pad(hour)}:${pad(minute)}:${pad(second)}`;
      // America/Caracas (UTC-4)
      const isoStr = `${dateStr}T${timeStr}-04:00`;
      const dateObj = new Date(isoStr);
      if (!isNaN(dateObj.getTime())) {
        return { date: dateObj, dateStr, timeStr };
      }
    }
  }

  // Fallback: Check if there is only a date without time e.g. "el 26/09/2026"
  const dateOnlyRegex = /(?:el\s+|el\s+d[ií]a\s+|fecha[^\d\n\r]*)(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/i;
  const matchDate = text.match(dateOnlyRegex);
  if (matchDate) {
    const day = parseInt(matchDate[1], 10);
    const month = parseInt(matchDate[2], 10);
    const year = parseInt(matchDate[3], 10);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2020 && year <= 2040) {
      const pad = (n: number) => String(n).padStart(2, '0');
      const dateStr = `${year}-${pad(month)}-${pad(day)}`;
      return { dateStr };
    }
  }

  return {};
}

function parsePagoMovilEmail(rawText: string, subject: string = ''): {
  bank: string;
  amount_ves: number;
  reference: string;
  phone?: string;
  sender_name?: string;
  is_outgoing?: boolean;
  transaction_date?: Date;
  transaction_date_str?: string;
  transaction_time_str?: string;
} {
  const combined = normalizeEmailText(`${subject}\n${rawText}`);
  const lower = combined.toLowerCase();

  // 1. Detect if this is an OUTGOING payment (pago móvil o transferencia enviada/saliente desde la cuenta propia)
  // Correo saliente de Banco Exterior dice:
  // "Te informamos que el 04/10/2026 a las 9:34:47 ha sido efectuada una transacción desde Exterior NEXO pago móvil"
  // "ha sido efectuada una Transferencia de Crédito Inmediato desde Exterior Pago Movil"
  // "Desde Número: 412***9909" / "Banco Origen de los Fondos: EXTERIOR C.A." / "Cédula o RIF del Beneficiario: ..."
  // Correo entrante de Banco Exterior dice:
  // "has recibido una transacción de Pago Móvil Interbancario" o "recibiste una transferencia de un tercero"
  const lowerNoAccents = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const isIncomingExplicit =
    lowerNoAccents.includes('has recibido una transaccion') ||
    lowerNoAccents.includes('recibiste una transferencia') ||
    lowerNoAccents.includes('ha recibido una transferencia') ||
    lowerNoAccents.includes('transferencia recibida');

  const isOutgoingExplicit =
    lowerNoAccents.includes('ha sido efectuada una transaccion') ||
    lowerNoAccents.includes('ha sido efectuada una transferencia') ||
    lowerNoAccents.includes('ha sido efectuado un pago') ||
    lowerNoAccents.includes('desde exterior nexo pago movil') ||
    lowerNoAccents.includes('desde exterior pago movil') ||
    lowerNoAccents.includes('cedula o rif del beneficiario') ||
    lowerNoAccents.includes('abonados en linea a la cuenta del beneficiario') ||
    lowerNoAccents.includes('debito en su cuenta') ||
    /desde\s*n[uú]mero\s*:?\s*0?412\*+9909/i.test(combined) ||
    (/banco\s*origen(?:\s+de\s+los\s+fondos)?\s*:?\s*(?:banco\s*)?exterior/i.test(combined) &&
      !/banco\s*destino(?:\s+de\s+los\s+fondos)?\s*:?\s*(?:banco\s*)?exterior/i.test(combined)) ||
    /titular\s*de\s*la\s*cuenta\s*origen[^:\n\r]*:[ \t]*[^\n\r]*(?:lubo|jhonny)/i.test(combined);

  if (isOutgoingExplicit || (!isIncomingExplicit && lowerNoAccents.includes('ha sido efectuada'))) {
    return { bank: 'Otro', amount_ves: 0, reference: '', is_outgoing: true };
  }

  const bank = detectBankFromText(combined);
  let amount_ves = 0;
  let reference = '';
  let phone = '';
  let sender_name = '';

  // 2. Reference extraction (handles "Referencia: 36871976", "No. de Referencia: 73142309", including across linebreaks)
  const refMatches = [
    /(?:no\.?\s*de\s*referencia|nro\.?\s*de\s*referencia|referencia|ref\.?|operaci[oó]n|aprobaci[oó]n|comprobante|secuencia|c[oó]digo)\s*:?\s*(\d{5,16})/i,
    /#\s*(\d{6,16})/,
    /\b(\d{7,14})\b/
  ];
  for (const regex of refMatches) {
    const match = combined.match(regex);
    if (match && match[1]) {
      reference = match[1].trim();
      break;
    }
  }

  // 3. Amount extraction (handles "Monto: 100,00" and "Monto: Bs 100,00", including across linebreaks)
  const amountMatches = [
    /Monto\s*:?\s*(?:Bs\.?|VES)?\s*([0-9.,]+)/i,
    /(?:monto|importe|valor|total|por\s+la\s+cantidad\s+de|por\s+un\s+monto\s+de)[^\d]{0,25}(?:bs\.?|ves\.?)?\s*([0-9.,]+)/i,
    /(?:bs\.?|ves\.?)\s*([0-9.,]+)/i,
  ];
  for (const regex of amountMatches) {
    const match = combined.match(regex);
    if (match && match[1]) {
      let rawNum = match[1].trim();
      if (rawNum.includes('.') && rawNum.includes(',')) {
        rawNum = rawNum.replace(/\./g, '').replace(',', '.');
      } else if (rawNum.includes(',')) {
        rawNum = rawNum.replace(',', '.');
      }
      const val = parseFloat(rawNum);
      if (!isNaN(val) && val > 0) {
        amount_ves = Math.round(val);
        break;
      }
    }
  }

  // 4. Phone extraction (handles masked phone e.g. "Desde Número: 414***2966" or "04141234567")
  const phoneMatches = [
    /(?:Desde N[uú]mero|Desde Nro|Desde Celular|Desde Tel[eé]fono|Tlf Origen)\s*:?\s*([0-9*]{7,15})/i,
    /(?:tel[eé]fono|celular|tlf|m[oó]vil|origen)?[^\d]{0,5}(04(?:14|24|12|16|26)[0-9*]{7})/i,
    /(04(?:14|24|12|16|26)\d{7})/i,
    /\b(4(?:14|24|12|16|26)[0-9*]{7})\b/i
  ];
  for (const regex of phoneMatches) {
    const match = combined.match(regex);
    if (match && match[1]) {
      let matchedPhone = match[1].trim();
      if (matchedPhone.startsWith('4') && matchedPhone.length === 10) {
        matchedPhone = '0' + matchedPhone;
      }
      phone = matchedPhone;
      break;
    }
  }

  // 5. Sender Name (if available)
  const nameMatch = combined.match(/(?:Sr\(a\)|Cliente|Enviado por|De:)[ \t]*:?[ \t]*([A-ZÁÉÍÓÚÑa-záéíóúñ,\s]{4,40})/i);
  if (nameMatch && nameMatch[1]) {
    const raw = nameMatch[1].trim().replace(/^:\s*/, '');
    if (!raw.toLowerCase().includes('exterior') && !raw.toLowerCase().includes('lubo')) {
      sender_name = raw;
    }
  }

  // 6. Transaction Date and Time extraction (e.g. "el 26/09/2026 a las 15:24:02")
  const dtInfo = extractTransactionDateTime(combined);

  return {
    bank,
    amount_ves,
    reference,
    phone,
    sender_name,
    transaction_date: dtInfo.date,
    transaction_date_str: dtInfo.dateStr,
    transaction_time_str: dtInfo.timeStr,
  };
}

// ── BANK LOGOS PERSISTENCE ──
const BANK_LOGOS_FILE = path.join(process.cwd(), 'bank_logos.json');
const PAGOMOVIL_STATUS_FILE = path.join(process.cwd(), 'pagomovil_status.json');

interface PagoMovilStatusRecord {
  connected: boolean;
  status: 'connected' | 'disconnected' | 'error' | 'connecting';
  email: string | null;
  admin_name: string | null;
  last_sync_at: string | null;
  updated_at: string;
}

function getStoredPagoMovilStatus(): PagoMovilStatusRecord {
  try {
    if (fs.existsSync(PAGOMOVIL_STATUS_FILE)) {
      const data = JSON.parse(fs.readFileSync(PAGOMOVIL_STATUS_FILE, 'utf-8'));
      if (typeof data === 'object' && data !== null) {
        // If last sync or update is older than 2 hours, mark as disconnected
        const lastTime = new Date(data.updated_at || 0).getTime();
        const now = Date.now();
        // If it was marked connected but inactive for > 2.5 hours, consider disconnected
        if (data.connected && (now - lastTime > 2.5 * 60 * 60 * 1000)) {
          return {
            connected: false,
            status: 'disconnected',
            email: data.email || null,
            admin_name: data.admin_name || null,
            last_sync_at: data.last_sync_at || null,
            updated_at: new Date().toISOString(),
          };
        }
        return data;
      }
    }
  } catch (err) {
    console.warn('Error reading pagomovil_status.json:', err);
  }
  return {
    connected: false,
    status: 'disconnected',
    email: null,
    admin_name: null,
    last_sync_at: null,
    updated_at: new Date().toISOString(),
  };
}

function saveStoredPagoMovilStatus(statusData: Partial<PagoMovilStatusRecord>): PagoMovilStatusRecord {
  const current = getStoredPagoMovilStatus();
  const updated: PagoMovilStatusRecord = {
    ...current,
    ...statusData,
    updated_at: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(PAGOMOVIL_STATUS_FILE, JSON.stringify(updated, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing pagomovil_status.json:', err);
  }
  return updated;
}

app.get('/api/pagomovil/status', authMiddleware, async (_req: AuthRequest, res: Response) => {
  try {
    const status = getStoredPagoMovilStatus();
    res.json({ success: true, ...status });
  } catch (err: any) {
    res.json({ success: true, connected: false, status: 'disconnected' });
  }
});

app.post('/api/pagomovil/status', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { connected, status, email, admin_name, last_sync_at } = req.body || {};
    const effectiveStatus = status || (connected ? 'connected' : 'disconnected');
    const updated = saveStoredPagoMovilStatus({
      connected: Boolean(connected),
      status: effectiveStatus,
      email: email !== undefined ? email : null,
      admin_name: admin_name || req.user?.name || req.user?.username || null,
      last_sync_at: last_sync_at || (connected ? new Date().toISOString() : null),
    });

    broadcastEvent('pagomovil_status_changed', updated);
    res.json({ success: true, ...updated });
  } catch (err: any) {
    console.error('Error updating pagomovil status:', err);
    res.status(500).json({ detail: 'Error al actualizar estado central de pago móvil' });
  }
});

app.get('/api/pagomovil/bank-logos', async (_req: Request, res: Response) => {
  try {
    const now = Date.now();
    if (bankLogosMemCache && bankLogosMemCache.expiresAt > now) {
      return res.json({ success: true, logos: bankLogosMemCache.logos });
    }
    const settings = await prisma.appSettings.findUnique({
      where: { key: 'app_settings' },
      select: { bank_logos: true },
    });
    if (settings?.bank_logos && typeof settings.bank_logos === 'object') {
      const logosObj = settings.bank_logos as Record<string, any>;
      bankLogosMemCache = { logos: logosObj, expiresAt: now + 300000 };
      return res.json({ success: true, logos: logosObj });
    }
    if (fs.existsSync(BANK_LOGOS_FILE)) {
      const data = JSON.parse(fs.readFileSync(BANK_LOGOS_FILE, 'utf-8'));
      bankLogosMemCache = { logos: data, expiresAt: now + 300000 };
      return res.json({ success: true, logos: data });
    }
    res.json({ success: true, logos: {} });
  } catch (err: any) {
    res.json({ success: true, logos: {} });
  }
});

app.put('/api/pagomovil/bank-logos', requireRoles('admin', 'operador', 'vendedor'), async (req: Request, res: Response) => {
  try {
    const { logos } = req.body || {};
    if (typeof logos === 'object' && logos !== null) {
      const { value: uploadedLogos } = await uploadNestedBase64Images(
        logos,
        'bank-logos',
        'bank'
      );
      bankLogosMemCache = { logos: uploadedLogos, expiresAt: Date.now() + 300000 };
      publicStoreInfoCache = null;

      // 1. Guardar en Base de Datos PostgreSQL persistente (solo URLs públicas si Supabase Storage está activo)
      await prisma.appSettings.upsert({
        where: { key: 'app_settings' },
        update: { bank_logos: uploadedLogos },
        create: { key: 'app_settings', bank_logos: uploadedLogos },
      });

      // 2. Backup en archivo local
      try {
        fs.writeFileSync(BANK_LOGOS_FILE, JSON.stringify(uploadedLogos, null, 2), 'utf-8');
      } catch {}

      // 3. Notificar en tiempo real a todos los clientes conectados
      broadcastEvent('bank_logos_updated', uploadedLogos);

      res.json({ success: true, logos: uploadedLogos });
    } else {
      res.status(400).json({ detail: 'Formato de logos inválido' });
    }
  } catch (err: any) {
    console.error('Error saving bank logos:', err);
    res.status(500).json({ detail: 'Error al guardar logos de bancos' });
  }
});

async function countTodayUnverifiedPagoMovil(): Promise<number> {
  const parts = getVeDateTimeParts(new Date());
  const targetDateStr = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  const startOfDay = new Date(`${targetDateStr}T00:00:00-04:00`);
  const endOfDay = new Date(`${targetDateStr}T23:59:59.999-04:00`);
  return prisma.pagoMovilNotification.count({
    where: {
      created_at: { gte: startOfDay, lte: endOfDay },
      verified: false,
    },
  });
}

let pagoMovilVerifiedSourceEnsured = false;
let pagoMovilVerifiedSourcePromise: Promise<void> | null = null;

async function ensurePagoMovilVerifiedSourceColumn(): Promise<void> {
  if (pagoMovilVerifiedSourceEnsured) return;
  if (!pagoMovilVerifiedSourcePromise) {
    pagoMovilVerifiedSourcePromise = (async () => {
      try {
        await prisma.$executeRawUnsafe(
          'ALTER TABLE "PagoMovilNotification" ADD COLUMN IF NOT EXISTS verified_source TEXT'
        );
        pagoMovilVerifiedSourceEnsured = true;
      } catch {
        // Fallback store active or DB not ready yet
      } finally {
        pagoMovilVerifiedSourcePromise = null;
      }
    })();
  }
  await pagoMovilVerifiedSourcePromise;
}

// GET list of Pago Móvil notifications (supports ?date=YYYY-MM-DD or defaults to today Caracas time)
app.get('/api/pagomovil/notifications', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.role === 'delivery' || req.user?.role === 'repartidor') {
      res.status(403).json({ detail: 'Acceso no autorizado para repartidores' });
      return;
    }
    await ensurePagoMovilVerifiedSourceColumn();
    const { date, all } = req.query;
    let whereClause: any = {};

    if (!all) {
      const now = new Date();
      let targetDateStr = typeof date === 'string' && date ? date : null;
      if (!targetDateStr) {
        const parts = getVeDateTimeParts(now);
        targetDateStr = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
      }

      const startOfDay = new Date(`${targetDateStr}T00:00:00-04:00`);
      const endOfDay = new Date(`${targetDateStr}T23:59:59.999-04:00`);

      // Scope notifications strictly to the requested date (default: today Caracas time)
      whereClause = {
        created_at: { gte: startOfDay, lte: endOfDay },
      };
    }

    const [rawNotifications, unverifiedCount] = await Promise.all([
      prisma.pagoMovilNotification.findMany({
        where: whereClause,
        orderBy: [{ created_at: 'desc' }],
      }),
      prisma.pagoMovilNotification.count({
        where: {
          ...whereClause,
          verified: false,
        },
      }),
    ]);

    const notifications = rawNotifications.map((n: any) => ({
      ...n,
      verified_source: n.verified_source ?? null,
    }));

    res.json({
      success: true,
      notifications,
      unverified_count: unverifiedCount,
    });
  } catch (err: any) {
    console.error('Error fetching pagomovil notifications:', err);
    res.status(500).json({ detail: 'Error al obtener notificaciones de pago móvil' });
  }
});

// DELETE clear all notifications
app.delete('/api/pagomovil/notifications/all', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.role === 'delivery' || req.user?.role === 'repartidor') {
      res.status(403).json({ detail: 'Acceso no autorizado' });
      return;
    }
    const result = await prisma.pagoMovilNotification.deleteMany({});
    broadcastEvent('pagomovil_cleared', {
      cleared_all: true,
      deleted_count: result.count,
      unverified_count: 0,
    });
    res.json({ success: true, deleted_count: result.count, unverified_count: 0 });
  } catch (err: any) {
    console.error('Error clearing all pagomovil notifications:', err);
    res.status(500).json({ detail: 'Error al limpiar todas las notificaciones' });
  }
});

// DELETE single notification by ID
app.delete('/api/pagomovil/notifications/:id', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.role === 'delivery' || req.user?.role === 'repartidor') {
      res.status(403).json({ detail: 'Acceso no autorizado' });
      return;
    }
    const { id } = req.params;
    await prisma.pagoMovilNotification.delete({ where: { id } });
    const unverifiedCount = await countTodayUnverifiedPagoMovil();
    broadcastEvent('pagomovil_cleared', { deleted_id: id, unverified_count: unverifiedCount });
    res.json({ success: true, unverified_count: unverifiedCount });
  } catch (err: any) {
    console.error('Error deleting single notification:', err);
    res.status(500).json({ detail: 'Error al eliminar notificación' });
  }
});

// PATCH toggle verification
app.patch('/api/pagomovil/notifications/:id/verify', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.role === 'delivery' || req.user?.role === 'repartidor') {
      res.status(403).json({ detail: 'Acceso no autorizado' });
      return;
    }
    await ensurePagoMovilVerifiedSourceColumn();
    const { id } = req.params;
    const user = req.user!;
    const existing = await prisma.pagoMovilNotification.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ detail: 'Notificación no encontrada' });
      return;
    }

    const newVerified = !existing.verified;
    const rawUpdated = await prisma.pagoMovilNotification.update({
      where: { id },
      data: {
        verified: newVerified,
        verified_at: newVerified ? new Date() : null,
        verified_by: newVerified ? (user.name || user.username) : null,
        verified_source: newVerified ? 'gestion' : null,
      },
    });
    const updated = {
      ...rawUpdated,
      verified_source: rawUpdated.verified_source ?? (newVerified ? 'gestion' : null),
    };

    const unverifiedCount = await countTodayUnverifiedPagoMovil();

    broadcastEvent('pagomovil_updated', {
      notification: updated,
      unverified_count: unverifiedCount,
    });

    res.json({ success: true, notification: updated, unverified_count: unverifiedCount });
  } catch (err: any) {
    console.error('Error toggling pagomovil verification:', err);
    res.status(err?.statusCode === 503 ? 503 : 500).json({ detail: err?.statusCode === 503 ? err.message : 'Error al verificar notificación' });
  }
});

// DELETE clear verified notifications (also scoped cleanly without losing today's unverified count)
app.delete('/api/pagomovil/notifications/verified', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.role === 'delivery' || req.user?.role === 'repartidor') {
      res.status(403).json({ detail: 'Acceso no autorizado' });
      return;
    }
    const result = await prisma.pagoMovilNotification.deleteMany({
      where: { verified: true },
    });

    const unverifiedCount = await countTodayUnverifiedPagoMovil();

    broadcastEvent('pagomovil_cleared', {
      deleted_count: result.count,
      unverified_count: unverifiedCount,
    });

    res.json({
      success: true,
      deleted_count: result.count,
      unverified_count: unverifiedCount,
    });
  } catch (err: any) {
    console.error('Error clearing verified pagomovil notifications:', err);
    res.status(500).json({ detail: 'Error al limpiar notificaciones verificadas' });
  }
});

// POST external SSE sync trigger (para Lubo's Chats cuando verifica/limpia directo en Supabase)
app.post('/api/pagomovil/sync-event', async (req: Request, res: Response) => {
  try {
    await ensurePagoMovilVerifiedSourceColumn();
    const authUser = getCurrentUser(req);
    const expectedToken = process.env.PAGOMOVIL_WEBHOOK_SECRET || 'lubos_pagomovil_secret';
    const secretHeader = String(req.headers['x-pagomovil-secret'] || req.body?.secret_token || '').trim();
    if (!authUser && secretHeader !== expectedToken) {
      res.status(401).json({ detail: 'No autorizado' });
      return;
    }

    const action = req.body?.action === 'cleared' ? 'cleared' : 'updated';
    const notificationId = req.body?.notification_id ? String(req.body.notification_id) : null;
    const unverifiedCount = await countTodayUnverifiedPagoMovil();

    if (action === 'cleared') {
      broadcastEvent('pagomovil_cleared', {
        deleted_id: req.body?.deleted_id || undefined,
        cleared_all: Boolean(req.body?.cleared_all),
        unverified_count: unverifiedCount,
      });
    } else {
      const rawNotification = notificationId
        ? await prisma.pagoMovilNotification.findUnique({ where: { id: notificationId } })
        : null;
      const notification = rawNotification
        ? { ...rawNotification, verified_source: rawNotification.verified_source ?? null }
        : null;
      broadcastEvent('pagomovil_updated', {
        ...(notification ? { notification } : {}),
        unverified_count: unverifiedCount,
      });
    }

    res.json({ success: true, unverified_count: unverifiedCount });
  } catch (err: any) {
    console.error('Error in /api/pagomovil/sync-event:', err);
    res.status(500).json({ detail: 'Error al sincronizar evento Pago Móvil' });
  }
});

// POST external SSE sync trigger for orders & quotes created/converted/deleted in Lubo's Chats (Supabase)
app.post('/api/orders/sync-event', async (req: Request, res: Response) => {
  try {
    const authUser = getCurrentUser(req);
    const expectedSecret = process.env.PAGOMOVIL_SECRET || 'lubos_pagomovil_secret';
    const altWebhookSecret = process.env.PAGOMOVIL_WEBHOOK_SECRET || '';
    const secretHeader = String(req.headers['x-pagomovil-secret'] || req.body?.secret_token || '').trim();
    const isSecretValid =
      secretHeader === expectedSecret ||
      (Boolean(altWebhookSecret) && secretHeader === altWebhookSecret);

    if (!authUser && !isSecretValid) {
      res.status(401).json({ detail: 'No autorizado' });
      return;
    }

    const body = req.body || {};
    const resolvedAction: string = body.action || 'create';
    const rawOrderId = body.order_id || body.order?.id || null;
    const rawOrderNumber = body.order_number || body.order?.order_number || null;

    // Reload order + items from PostgreSQL ("Order" + "OrderItem") if available without ever overwriting or deleting external rows
    let formattedOrder: any = body.order ? formatOrder(body.order) : undefined;
    if (resolvedAction !== 'delete_quote') {
      let dbOrder: any = null;
      if (rawOrderId) {
        dbOrder = await prisma.order.findUnique({
          where: { id: String(rawOrderId) },
          include: { items: true },
        });
      }
      if (!dbOrder && rawOrderNumber) {
        dbOrder = await prisma.order.findFirst({
          where: { order_number: String(rawOrderNumber) },
          include: { items: true },
        });
      }
      if (dbOrder) {
        formattedOrder = formatOrder(dbOrder);
      }
    }

    const resolvedOrderId = formattedOrder?.id || rawOrderId || undefined;
    const resolvedOrderNumber = formattedOrder?.order_number || rawOrderNumber || undefined;
    const resolvedIsQuote =
      body.is_quote !== undefined
        ? Boolean(body.is_quote)
        : Boolean(formattedOrder?.is_quote || formattedOrder?.status === 'cotizacion');

    // Invalidate server-side memory caches so subsequent bootstrap/store/records reads reflect new order & stock
    publicStoreInfoCache = null;
    recordsCache = null;

    broadcastEvent('orders_changed', {
      action: resolvedAction,
      order: formattedOrder,
      order_id: resolvedOrderId,
      is_future_scheduled: isScheduledForFutureVeDay(formattedOrder?.scheduled_for),
      ...(resolvedOrderNumber ? { order_number: resolvedOrderNumber } : {}),
      is_quote: resolvedIsQuote,
      ...(body.previous_quote_code ? { previous_quote_code: body.previous_quote_code } : {}),
      ...(Array.isArray(body.deleted_ids) ? { deleted_ids: body.deleted_ids } : {}),
    });

    if (!resolvedIsQuote && resolvedAction !== 'delete_quote') {
      broadcastEvent('flavors_changed', {});
      broadcastEvent('notifications_changed', { order_id: resolvedOrderId });
    }

    // Sync customer to Google Contacts when order/quote arrives from Lubo's Chats
    if (resolvedAction !== 'delete_quote') {
      const custName = formattedOrder?.customer_name || body.customer_name || body.customer?.name || '';
      const custPhone = formattedOrder?.customer_phone || body.customer_phone || body.customer?.phone || '';
      const custId = formattedOrder?.customer_id || body.customer_id || body.customer?.id || null;
      if (custName && custPhone) {
        broadcastEvent('customers_changed');
        void syncCustomerToGoogleContacts(
          {
            id: custId,
            name: String(custName),
            phone: String(custPhone),
          },
          'chats'
        );
      } else {
        void detectAndSyncExternalCustomers();
      }
    }

    res.json({ ok: true });
  } catch (err: any) {
    console.error('Error in /api/orders/sync-event:', err);
    res.status(500).json({ detail: 'Error al sincronizar evento de pedido' });
  }
});

// POST external SSE & Google Contacts sync trigger when a contact is saved in Lubo's Chats (Supabase)
app.post('/api/customers/sync-event', async (req: Request, res: Response) => {
  try {
    const authUser = getCurrentUser(req);
    const expectedSecret = process.env.PAGOMOVIL_SECRET || 'lubos_pagomovil_secret';
    const altWebhookSecret = process.env.PAGOMOVIL_WEBHOOK_SECRET || '';
    const secretHeader = String(req.headers['x-pagomovil-secret'] || req.body?.secret_token || '').trim();
    const isSecretValid =
      secretHeader === expectedSecret ||
      (Boolean(altWebhookSecret) && secretHeader === altWebhookSecret);

    if (!authUser && !isSecretValid) {
      res.status(401).json({ detail: 'No autorizado' });
      return;
    }

    const body = req.body || {};
    const customerPayload = body.customer || body;
    const rawId = customerPayload.customer_id || customerPayload.id || null;
    let name = customerPayload.name || customerPayload.customer_name || '';
    let phone = customerPayload.phone || customerPayload.customer_phone || '';
    const oldName = customerPayload.old_name || body.old_name || undefined;
    const oldPhone = customerPayload.old_phone || body.old_phone || undefined;
    let customerNumber = customerPayload.customer_number ?? null;
    let gender = customerPayload.gender ?? null;

    if (rawId && (!name || !phone)) {
      const dbCust = await prisma.customer.findUnique({ where: { id: String(rawId) } });
      if (dbCust) {
        name = dbCust.name;
        phone = dbCust.phone;
        customerNumber = dbCust.customer_number;
        gender = dbCust.gender;
      }
    }

    broadcastEvent('customers_changed');

    if (name && phone) {
      void syncCustomerToGoogleContacts(
        {
          id: rawId ? String(rawId) : null,
          name: String(name),
          phone: String(phone),
          old_name: oldName ? String(oldName) : undefined,
          old_phone: oldPhone ? String(oldPhone) : undefined,
          customer_number: customerNumber,
          gender,
        },
        oldName || oldPhone ? 'chats_update' : 'chats'
      );
    } else {
      void detectAndSyncExternalCustomers();
    }

    res.json({ ok: true });
  } catch (err: any) {
    console.error('Error in /api/customers/sync-event:', err);
    res.status(500).json({ detail: 'Error al sincronizar contacto' });
  }
});

// Recent webhook diagnostic ring buffer
const recentWebhookLogs: any[] = [];
function logWebhookEvent(entry: Record<string, any>) {
  recentWebhookLogs.unshift({
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (recentWebhookLogs.length > 25) {
    recentWebhookLogs.length = 25;
  }
}

app.get('/api/webhooks/pagomovil/logs', async (_req: Request, res: Response) => {
  res.json({ success: true, logs: recentWebhookLogs });
});

// POST Webhook from Gmail / Apps Script / Make / Zapier / CloudMailin
app.post('/api/webhooks/pagomovil', async (req: Request, res: Response) => {
  try {
    let body: any = req.body || {};
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        body = { raw_text: body };
      }
    }

    let { bank, amount_ves, reference, phone, sender_name, sender_id, raw_text, subject, secret_token } = body;

    // Detect if payload comes from CloudMailin (JSON Normalized, Legacy, or URL-encoded format)
    const headersObj = body.headers || {};
    const plainPart = body.plain || body['plain'] || '';
    const htmlPart = body.html || body['html'] || '';
    const rawMimePart = body.raw || body.message || '';

    if (body.headers || plainPart || htmlPart || rawMimePart || body['headers[subject]'] || body['headers[Subject]']) {
      subject =
        subject ||
        headersObj.subject ||
        headersObj.Subject ||
        body['headers[subject]'] ||
        body['headers[Subject]'] ||
        body.subject ||
        '';
      raw_text = [raw_text, plainPart, htmlPart, rawMimePart].filter(Boolean).join('\n');
    }

    const expectedToken = process.env.PAGOMOVIL_WEBHOOK_SECRET || 'lubos_pagomovil_secret';
    const providedToken = req.headers['x-webhook-token'] || req.query.token || secret_token;
    if (process.env.PAGOMOVIL_WEBHOOK_SECRET && providedToken !== expectedToken) {
      logWebhookEvent({ status: 'unauthorized', subject });
      res.status(401).json({ detail: 'Token de webhook inválido' });
      return;
    }

    const fromHeader = [
      headersObj.from,
      headersObj.From,
      body['headers[from]'],
      body['headers[From]'],
      body.from,
      body.envelope?.from,
      body['envelope[from]'],
      body.sender,
    ]
      .flat()
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const combinedForConfirm = `${subject || ''}\n${raw_text || ''}\n${htmlPart || ''}`;
    const normalizedForCheck = normalizeEmailText(combinedForConfirm);

    // Check if this is a Gmail Forwarding Confirmation email
    const isGmailConfirmation =
      fromHeader.includes('forwarding-noreply@google.com') ||
      /confirmaci[oó]n de reenv[ií]o|forwarding confirmation|mail-settings\.google\.com|isolated\.mail\.google\.com/i.test(combinedForConfirm);

    if (isGmailConfirmation) {
      const urlMatch = combinedForConfirm.match(/https?:\/\/(?:mail-settings|isolated\.mail|mail)\.google\.com\/[^\s"'<>]+/i) ||
                       combinedForConfirm.match(/https?:\/\/[^\s"'<>]*google\.com\/mail\/[^\s"'<>]+/i);
      const codeMatch = combinedForConfirm.match(/(?:confirmation code|c[oó]digo de confirmaci[oó]n)[^\d]{1,25}(\d{6,12})/i) ||
                        combinedForConfirm.match(/\b(\d{8,10})\b/);

      const confirmUrl = urlMatch ? urlMatch[0] : '';
      const confirmCode = codeMatch ? codeMatch[1] : 'GMAIL-CONF';

      console.log('[CloudMailin] Gmail forwarding confirmation detected:', { confirmCode, confirmUrl });
      logWebhookEvent({ status: 'gmail_confirmation', confirmCode, confirmUrl });

      const savedConfirmation = await prisma.pagoMovilNotification.create({
        data: {
          id: uuidv4(),
          bank: 'Confirmación Gmail',
          amount_ves: 1,
          reference: confirmCode,
          phone: null,
          sender_name: confirmUrl ? confirmUrl.slice(0, 500) : 'Verificación Gmail',
          raw_text: combinedForConfirm.slice(0, 4000),
          verified: false,
        },
      });

      const unverifiedCount = await countTodayUnverifiedPagoMovil();

      broadcastEvent('pagomovil_received', {
        notification: savedConfirmation,
        unverified_count: unverifiedCount,
      });

      res.status(200).json({
        success: true,
        gmail_confirmation: true,
        confirmation_code: confirmCode,
        confirmation_url: confirmUrl,
        notification: savedConfirmation,
      });
      return;
    }

    // Sender & content check: allow Banco Exterior notifications (including auto-forwarded or manually forwarded from Gmail)
    const isBancoExteriorEmail =
      fromHeader.includes('exteriornexo@bancoexterior.com') ||
      fromHeader.includes('bancoexterior.com') ||
      /exterior\s*nexo|banco\s*exterior|exterior\s*c\.?a|bancoexterior\.com|nexocliente|pago\s*m[oó]vil\s*interbancario/i.test(normalizedForCheck);

    if (fromHeader && !isBancoExteriorEmail) {
      logWebhookEvent({ status: 'ignored_non_exterior', from: fromHeader, subject });
      res.json({
        success: false,
        ignored: true,
        detail: 'Correo ignorado: Sólo se procesan notificaciones de Banco Exterior (exteriornexo@bancoexterior.com)',
      });
      return;
    }

    let parsed: any = null;
    if (plainPart || htmlPart || raw_text || subject) {
      // If CloudMailin sent both plain and html, try plain first, then html, then combined
      const candidates = [plainPart, htmlPart, raw_text].filter(Boolean);
      for (const candidate of candidates) {
        const p = parsePagoMovilEmail(String(candidate), subject || '');
        if (p.is_outgoing) {
          parsed = p;
          break;
        }
        if (!parsed) {
          parsed = p;
        } else {
          if (!parsed.amount_ves && p.amount_ves) parsed.amount_ves = p.amount_ves;
          if (!parsed.reference && p.reference) parsed.reference = p.reference;
          if ((!parsed.bank || parsed.bank === 'Otro') && p.bank && p.bank !== 'Otro') parsed.bank = p.bank;
          if (!parsed.phone && p.phone) parsed.phone = p.phone;
          if (!parsed.sender_name && p.sender_name) parsed.sender_name = p.sender_name;
          if (!parsed.transaction_date && p.transaction_date) {
            parsed.transaction_date = p.transaction_date;
            parsed.transaction_date_str = p.transaction_date_str;
            parsed.transaction_time_str = p.transaction_time_str;
          }
        }
        if (parsed.amount_ves && parsed.reference && parsed.bank && parsed.bank !== 'Otro') {
          break;
        }
      }

      if (parsed?.is_outgoing) {
        logWebhookEvent({ status: 'ignored_outgoing', from: fromHeader, subject });
        res.json({
          success: false,
          ignored: true,
          detail: 'Correo ignorado: Corresponde a un pago o transferencia saliente (débito)',
        });
        return;
      }
      if (!bank || bank === 'Otro' || bank === 'Banco Exterior' || bank === 'Pago Móvil') {
        if (parsed?.bank && parsed.bank !== 'Otro') {
          bank = parsed.bank;
        }
      }
      if (!amount_ves && parsed?.amount_ves) amount_ves = parsed.amount_ves;
      if (!reference && parsed?.reference) reference = parsed.reference;
      if (!phone && parsed?.phone) phone = parsed.phone;
      if (!sender_name && parsed?.sender_name) sender_name = parsed.sender_name;
    }

    if (!amount_ves || !reference) {
      logWebhookEvent({
        status: 'missing_amount_or_ref',
        from: fromHeader,
        subject,
        parsed_bank: bank,
        parsed_amount: amount_ves,
        parsed_ref: reference,
        sample: normalizedForCheck.slice(0, 300),
      });
      // If it's a CloudMailin verification or non-pago-movil email, respond 200 so CloudMailin doesn't retry
      if (body.headers || plainPart || htmlPart || rawMimePart) {
        res.status(200).json({
          success: false,
          detail: 'Correo procesado pero no contiene datos de pago móvil',
          received_subject: subject,
        });
        return;
      }
      res.status(400).json({
        detail: 'Faltan datos requeridos (monto o referencia)',
        received: { bank, amount_ves, reference, phone, subject },
      });
      return;
    }

    // Rule: Solo transacciones recientes (últimos 3 días hora Venezuela)
    const todayVeStr = getVeTodayStr();
    const txDateStr = parsed?.transaction_date_str || (body.date ? getVeDateStr(body.date) : '');
    const isManualTestForward = fromHeader.includes('jhonnylubo') && !fromHeader.includes('caf_=');

    if (txDateStr && !isRecentVeDate(txDateStr, 3) && !isManualTestForward) {
      console.log(`[PagoMóvil Webhook] Transacción ${parsed?.reference || reference} ignorada: fecha ${txDateStr} es anterior al rango permitido (${todayVeStr})`);
      logWebhookEvent({ status: 'ignored_old_date', reference, txDateStr, todayVeStr });
      res.json({
        success: false,
        ignored: true,
        detail: `Transacción ignorada: la fecha (${txDateStr}) es anterior al rango permitido de 3 días`,
        transaction_date: txDateStr,
      });
      return;
    }

    const refClean = String(reference).trim();

    // Check if reference already exists in last 7 days
    const existing = await prisma.pagoMovilNotification.findFirst({
      where: {
        reference: refClean,
        created_at: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
      },
    });

    if (existing) {
      // If it's a manual test forward or if existing was on an older day and verified, refresh it for today so the user sees it
      if (isManualTestForward) {
        const refreshed = await prisma.pagoMovilNotification.update({
          where: { id: existing.id },
          data: {
            verified: false,
            verified_at: null,
            verified_by: null,
            verified_source: null,
            created_at: new Date(),
          },
        });
        const unverifiedCount = await countTodayUnverifiedPagoMovil();
        broadcastEvent('pagomovil_received', {
          notification: refreshed,
          unverified_count: unverifiedCount,
        });
        logWebhookEvent({ status: 'refreshed_manual_test', reference: refClean, amount_ves, bank });
        res.json({
          success: true,
          notification: refreshed,
          unverified_count: unverifiedCount,
        });
        return;
      }

      logWebhookEvent({ status: 'duplicate', reference: refClean, amount_ves, bank });
      res.json({
        success: true,
        message: 'Notificación ya registrada previamente',
        notification: existing,
        duplicate: true,
      });
      return;
    }

    // Ensure webhook notifications arriving in real-time appear under today's list
    const txDateObj =
      txDateStr === todayVeStr && parsed?.transaction_date
        ? parsed.transaction_date
        : new Date();

    const cleanRaw = normalizedForCheck ? normalizedForCheck.slice(0, 1000) : null;

    const newNotification = await prisma.pagoMovilNotification.create({
      data: {
        id: uuidv4(),
        bank: String(bank || 'Pago Móvil').trim(),
        amount_ves: Math.round(Number(amount_ves) || 0),
        reference: refClean,
        phone: phone ? String(phone).trim() : null,
        sender_name: sender_name ? String(sender_name).trim() : null,
        sender_id: sender_id ? String(sender_id).trim() : null,
        raw_text: cleanRaw,
        verified: false,
        created_at: txDateObj,
      },
    });

    logWebhookEvent({
      status: 'created',
      id: newNotification.id,
      bank: newNotification.bank,
      amount_ves: newNotification.amount_ves,
      reference: newNotification.reference,
    });

    const updatedStatus = saveStoredPagoMovilStatus({
      connected: true,
      status: 'connected',
      email: 'CloudMailin 24/7',
      last_sync_at: new Date().toISOString(),
    });
    broadcastEvent('pagomovil_status_changed', updatedStatus);

    const unverifiedCount = await countTodayUnverifiedPagoMovil();

    broadcastEvent('pagomovil_received', {
      notification: newNotification,
      unverified_count: unverifiedCount,
    });

    res.json({
      success: true,
      notification: newNotification,
      unverified_count: unverifiedCount,
    });
  } catch (err: any) {
    console.error('Error processing pagomovil webhook:', err);
    res.status(500).json({ detail: 'Error al procesar webhook de pago móvil' });
  }
});

// POST Test notification endpoint for testing UI & audio without needing an email
app.post('/api/pagomovil/test', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { bank, amount_ves, reference } = req.body || {};
    const sampleBank = bank || 'Banesco';
    const sampleAmount = amount_ves ? Math.round(Number(amount_ves)) : 2341;
    const sampleRef = reference || String(Math.floor(100000000 + Math.random() * 900000000));

    const newNotification = await prisma.pagoMovilNotification.create({
      data: {
        id: uuidv4(),
        bank: sampleBank,
        amount_ves: sampleAmount,
        reference: sampleRef,
        phone: '04141234567',
        sender_name: 'Cliente Prueba',
        raw_text: `Pago Móvil recibido por Bs. ${sampleAmount.toLocaleString('es-VE')} Ref: ${sampleRef}`,
        verified: false,
      },
    });

    const unverifiedCount = await countTodayUnverifiedPagoMovil();

    broadcastEvent('pagomovil_received', {
      notification: newNotification,
      unverified_count: unverifiedCount,
    });

    res.json({ success: true, notification: newNotification, unverified_count: unverifiedCount });
  } catch (err: any) {
    console.error('Error in test notification:', err);
    res.status(500).json({ detail: 'Error al crear notificación de prueba' });
  }
});

// POST Batch Ingest from Gmail API directly (Frontend client sync)
app.post('/api/pagomovil/ingest-batch', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.role === 'delivery' || req.user?.role === 'repartidor') {
      res.status(403).json({ detail: 'Acceso no autorizado' });
      return;
    }
    const { emails } = req.body || {};
    if (!Array.isArray(emails) || emails.length === 0) {
      res.json({ success: true, processed: 0, inserted: 0 });
      return;
    }

    const insertedList: any[] = [];

    for (const email of emails) {
      // Strict filter: Only process emails from Banco Exterior (exteriornexo@bancoexterior.com)
      if (email.from) {
        const fromLower = String(email.from).toLowerCase();
        if (!fromLower.includes('exteriornexo@bancoexterior.com') && !fromLower.includes('bancoexterior.com')) {
          continue;
        }
      }

      const subject = email.subject || '';
      const rawText = email.raw_text || email.snippet || '';

      // Ensure content is actually related to Banco Exterior
      const combined = (subject + ' ' + rawText).toLowerCase();
      if (!combined.includes('exterior') && !email.from?.toLowerCase().includes('exterior')) {
        continue;
      }

      const parsed = parsePagoMovilEmail(rawText, subject);

      if (parsed.is_outgoing || !parsed.amount_ves || !parsed.reference) {
        continue;
      }

      // Rule: Solo transacciones recientes (últimos 3 días hora Venezuela)
      const todayVeStr = getVeTodayStr();
      const txDateStr = parsed.transaction_date_str || (email.date ? getVeDateStr(email.date) : '');
      if (txDateStr && !isRecentVeDate(txDateStr, 3)) {
        console.log(`[PagoMóvil Batch] Saltando transacción ${parsed.reference}: fecha ${txDateStr} es anterior al rango permitido (${todayVeStr})`);
        continue;
      }

      const refClean = String(parsed.reference).trim();

      // Check if reference already exists in last 7 days
      const existing = await prisma.pagoMovilNotification.findFirst({
        where: {
          reference: refClean,
          created_at: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        },
      });

      if (existing) {
        continue;
      }

      const txDateObj = parsed.transaction_date || (email.date ? new Date(email.date) : new Date());

      const created = await prisma.pagoMovilNotification.create({
        data: {
          id: uuidv4(),
          bank: parsed.bank || 'Pago Móvil',
          amount_ves: parsed.amount_ves,
          reference: refClean,
          phone: parsed.phone || null,
          sender_name: parsed.sender_name || null,
          raw_text: rawText.slice(0, 1000),
          verified: false,
          created_at: txDateObj,
        },
      });

      insertedList.push(created);

      const unverifiedCount = await countTodayUnverifiedPagoMovil();

      broadcastEvent('pagomovil_received', {
        notification: created,
        unverified_count: unverifiedCount,
      });
    }

    const finalUnverifiedCount = await countTodayUnverifiedPagoMovil();

    res.json({
      success: true,
      processed: emails.length,
      inserted: insertedList.length,
      items: insertedList,
      unverified_count: finalUnverifiedCount,
    });
  } catch (err: any) {
    console.error('Error in batch ingest pagomovil:', err);
    res.status(500).json({ detail: 'Error al procesar lote de correos' });
  }
});

// ── GLOBAL ERROR HANDLING MIDDLEWARE ──
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('[Global Error Handler]:', err?.stack || err);
  if (!res.headersSent) {
    res.status(500).json({ detail: 'Error interno del servidor. Por favor, intente de nuevo más tarde.' });
  }
});

// ── 10. VITE / STATIC SERVING ──

function escapeHtmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function injectSocialMetaIntoHtml(html: string, req: Request): Promise<string> {
  try {
    // Never block HTML page navigation on a cold 7.3MB DB read; use in-memory cache if available and warm up in background
    let social = DEFAULT_SOCIAL_SHARE;
    if (cachedSalesWebConfigMemory?.data?.social_share) {
      social = cachedSalesWebConfigMemory.data.social_share;
    } else {
      void getPersistedSalesWebConfig();
    }
    const title = escapeHtmlAttr(social.title || DEFAULT_SOCIAL_SHARE.title);
    const description = escapeHtmlAttr(social.description || DEFAULT_SOCIAL_SHARE.description);

    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || '';
    const origin = host ? `${proto}://${host}` : (process.env.APP_URL || '');
    const versionParam = social.updated_at ? `?v=${social.updated_at}` : '';

    let ogImageUrl = `${origin}/api/public/og-image.jpg${versionParam}`;
    const rawImg = String(social.image || '').trim();
    if (rawImg.startsWith('http://') || rawImg.startsWith('https://')) {
      ogImageUrl = escapeHtmlAttr(rawImg);
    } else if (rawImg.startsWith('/')) {
      ogImageUrl = escapeHtmlAttr(`${origin}${rawImg}`);
    } else {
      ogImageUrl = escapeHtmlAttr(ogImageUrl);
    }

    let updated = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
      .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${description}" />`)
      .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${title}" />`)
      .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${description}" />`)
      .replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${ogImageUrl}" />`)
      .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:title" content="${title}" />`)
      .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:description" content="${description}" />`)
      .replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:image" content="${ogImageUrl}" />`);

    return updated;
  } catch {
    return html;
  }
}

// ── FULL DATABASE BACKUP ENDPOINT (JSON & SQL) FOR MIGRATION ──
function escapeSqlLiteral(val: any, dataType?: string): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (val instanceof Date) return `'${val.toISOString().replace(/'/g, "''")}'`;
  if (typeof val === 'object') {
    const jsonStr = JSON.stringify(val).replace(/'/g, "''");
    return dataType === 'json' ? `'${jsonStr}'::json` : `'${jsonStr}'::jsonb`;
  }
  const str = String(val).replace(/'/g, "''");
  return `'${str}'`;
}

app.get('/api/admin/backup-full', async (req: Request, res: Response) => {
  try {
    // 1. Authenticate admin via Bearer header, ?token= query param, or ?username=&password= query params
    let isAuthorizedAdmin = false;

    const queryToken = String(req.query.token || '').trim();
    if (!req.headers.authorization && queryToken) {
      req.headers.authorization = `Bearer ${queryToken}`;
    }

    if (req.headers.authorization) {
      const currentUser = await getCurrentUser(req);
      if (currentUser && currentUser.role === 'admin') {
        isAuthorizedAdmin = true;
      }
    }

    if (!isAuthorizedAdmin && req.query.username && req.query.password) {
      const uname = String(req.query.username).trim();
      const pass = String(req.query.password);
      const u = await prisma.user.findFirst({
        where: {
          OR: [
            { username: { equals: uname, mode: 'insensitive' } },
            ...(uname.toLowerCase() === 'jhonny' ? [{ username: 'jhonnylubo' }] : []),
          ],
        },
      });
      if (u && u.role === 'admin' && verifyPassword(pass, u.password_hash)) {
        isAuthorizedAdmin = true;
      }
    }

    if (!isAuthorizedAdmin) {
      res.status(401).json({
        detail:
          'No autorizado. Envía tu token JWT de admin (?token=TU_TOKEN o header Authorization: Bearer) o tus credenciales de admin (?username=jhonnylubo&password=TU_CLAVE).',
      });
      return;
    }

    const format = String(req.query.format || 'json').toLowerCase();
    const metaOnly = String(req.query.meta_only || '') === '1';

    // Inspect DATABASE_URL host structure safely (without leaking raw password)
    const rawDbUrl = process.env.DATABASE_URL || '';
    let dbLocationInfo = {
      has_env_database_url: Boolean(process.env.DATABASE_URL),
      host: 'unknown',
      port: '5432',
      database: 'unknown',
      is_internal_or_unix_socket: false,
      connection_type: 'unknown',
    };
    try {
      if (rawDbUrl) {
        const parsed = new URL(rawDbUrl);
        const socketHost = parsed.searchParams.get('host') || '';
        const hostName = parsed.hostname || socketHost || 'localhost';
        const isInternal =
          hostName === 'localhost' ||
          hostName === '127.0.0.1' ||
          hostName.startsWith('/cloudsql/') ||
          socketHost.startsWith('/cloudsql/') ||
          hostName.endsWith('.internal') ||
          /^10\.|^172\.(1[6-9]|2[0-9]|3[0-1])\.|^192\.168\./.test(hostName);
        dbLocationInfo = {
          has_env_database_url: true,
          host: socketHost || hostName,
          port: parsed.port || '5432',
          database: (parsed.pathname || '').replace(/^\//, '') || 'postgres',
          is_internal_or_unix_socket: isInternal,
          connection_type: socketHost.startsWith('/cloudsql/')
            ? 'Google Cloud SQL Unix Socket (interno al contenedor)'
            : isInternal
            ? 'Red interna / Local al contenedor'
            : 'Servidor PostgreSQL externo accesible por red',
        };
      }
    } catch {
      // ignore URL parse error
    }

    // Whitelist estricta: solo las 23 tablas propias de Lubos Gestión.
    // Las tablas externas de Lubos Chats (users, contacts, conversations, messages,
    // contact_notes, app_config) se ignoran y respetan por completo.
    const tableRowsResult: Array<{ table_name: string }> = await prisma.$queryRawUnsafe(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        AND table_name != '_prisma_migrations'
      ORDER BY table_name;
    `);

    const discoveredTables = tableRowsResult.map((r) => r.table_name);
    const orderedTables: string[] = GESTION_TABLES.filter((t) => discoveredTables.includes(t));
    const externalChatsDetected = EXTERNAL_LUBOS_CHATS_TABLES.filter((t) =>
      discoveredTables.includes(t)
    );

    if (metaOnly) {
      const counts: Record<string, number> = {};
      for (const tbl of orderedTables) {
        const cntRes: Array<{ cnt: number }> = await prisma.$queryRawUnsafe(
          `SELECT COUNT(*)::int AS cnt FROM "${tbl}"`
        );
        counts[tbl] = cntRes[0]?.cnt ?? 0;
      }
      res.json({
        db_location: {
          ...dbLocationInfo,
          pooler: inspectDatabaseConnectionConfig(),
        },
        tables: orderedTables,
        ignored_external_tables: externalChatsDetected,
        row_counts: counts,
      });
      return;
    }

    // Fetch column data types ONLY for Lubos Gestión tables (parameterized)
    const colTypesResult: Array<{ table_name: string; column_name: string; data_type: string }> =
      orderedTables.length > 0
        ? await prisma.$queryRawUnsafe(
            `SELECT table_name, column_name, data_type
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = ANY($1::text[]);`,
            orderedTables
          )
        : [];
    const colTypeMap = new Map<string, string>();
    for (const c of colTypesResult) {
      colTypeMap.set(`${c.table_name}.${c.column_name}`, c.data_type);
    }

    const tablesData: Record<string, any[]> = {};
    const rowCounts: Record<string, number> = {};

    for (const tbl of orderedTables) {
      const rows: any[] = await prisma.$queryRawUnsafe(`SELECT * FROM "${tbl}"`);
      tablesData[tbl] = rows;
      rowCounts[tbl] = rows.length;
    }

    // Also include auxiliary JSON files stored on disk if present
    let pageVisitsDisk: any = null;
    try {
      const pvPath = path.join(process.cwd(), 'page_visits.json');
      if (fs.existsSync(pvPath)) {
        pageVisitsDisk = JSON.parse(fs.readFileSync(pvPath, 'utf-8'));
      }
    } catch {}

    const dateStamp = getVeTodayStr();

    if (format === 'sql') {
      const sqlLines: string[] = [];
      sqlLines.push(`-- ============================================================================`);
      sqlLines.push(`-- LUBOS TIRAMISU - RESPALDO COMPLETO POSTGRESQL (${new Date().toISOString()})`);
      sqlLines.push(`-- Tablas incluidas (solo Lubos Gestión): ${orderedTables.join(', ')}`);
      sqlLines.push(`-- Instrucción de restauración (100% aditiva, sin tocar Lubos Chats):`);
      sqlLines.push(`--   1. En el nuevo servidor ejecuta: npm run prisma:migrate`);
      sqlLines.push(`--   2. Luego importa este archivo: psql "$DATABASE_URL" -f lubos-backup-full-${dateStamp}.sql`);
      sqlLines.push(`-- ============================================================================`);
      sqlLines.push(`BEGIN;`);
      sqlLines.push(`SET session_replication_role = 'replica';`);
      sqlLines.push(``);
      sqlLines.push(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS whatsapp_access BOOLEAN NOT NULL DEFAULT false;`);
      sqlLines.push(`ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "saved_locations" JSONB DEFAULT '[]'::jsonb;`);
      sqlLines.push(`ALTER TABLE "PagoMovilNotification" ADD COLUMN IF NOT EXISTS verified_source TEXT;`);
      sqlLines.push(``);

      for (const tbl of orderedTables) {
        const rows = tablesData[tbl] || [];
        sqlLines.push(`-- Tabla: "${tbl}" (${rows.length} registros)`);
        if (rows.length === 0) continue;

        for (const row of rows) {
          const cols = Object.keys(row);
          const colNamesSql = cols.map((c) => `"${c}"`).join(', ');
          const colValsSql = cols
            .map((c) => escapeSqlLiteral(row[c], colTypeMap.get(`${tbl}.${c}`)))
            .join(', ');
          sqlLines.push(
            `INSERT INTO "${tbl}" (${colNamesSql}) VALUES (${colValsSql}) ON CONFLICT DO NOTHING;`
          );
        }
        sqlLines.push(``);
      }

      sqlLines.push(`SET session_replication_role = 'origin';`);
      sqlLines.push(`COMMIT;`);

      const sqlPayload = sqlLines.join('\n');
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="lubos-backup-full-${dateStamp}.sql"`
      );
      res.status(200).send(sqlPayload);
      return;
    }

    // Default: Complete JSON backup
    const backupPayload = {
      backup_version: '1.0',
      generated_at: new Date().toISOString(),
      timezone: 'America/Caracas',
      db_location: dbLocationInfo,
      row_counts: rowCounts,
      tables: tablesData,
      disk_files: {
        page_visits: pageVisitsDisk,
      },
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="lubos-backup-full-${dateStamp}.json"`
    );
    res.status(200).send(JSON.stringify(backupPayload, null, 2));
  } catch (err: any) {
    console.error('Error generating full backup:', err);
    res.status(500).json({ detail: 'Error al generar el respaldo completo', error: err?.message });
  }
});

async function migrateExistingBase64ImagesToSupabase() {
  if (!isSupabaseStorageConfigured()) {
    return {
      configured: false,
      migrated: { users: 0, flavors: 0, settings_branding: 0, bank_logos: 0, sales_web_config: 0 },
    };
  }

  const migrated = {
    users: 0,
    flavors: 0,
    settings_branding: 0,
    bank_logos: 0,
    sales_web_config: 0,
  };

  try {
    // 1. Migrate User.photo_data_url
    const users = await prisma.user.findMany({
      select: { id: true, photo_data_url: true },
    });
    for (const u of users) {
      if (isBase64ImageString(u.photo_data_url)) {
        const publicUrl = await uploadBase64ToSupabaseStorage(u.photo_data_url, 'users', `user-${u.id}`);
        if (publicUrl && publicUrl !== u.photo_data_url) {
          await prisma.user.update({
            where: { id: u.id },
            data: { photo_data_url: publicUrl },
          });
          migrated.users++;
        }
      }
    }

    // 2. Migrate Flavor.image
    const flavors = await prisma.flavor.findMany({
      select: { id: true, image: true },
    });
    for (const f of flavors) {
      if (isBase64ImageString(f.image)) {
        const publicUrl = await uploadBase64ToSupabaseStorage(f.image, 'flavors', `flavor-${f.id}`);
        if (publicUrl && publicUrl !== f.image) {
          await prisma.flavor.update({
            where: { id: f.id },
            data: { image: publicUrl },
          });
          migrated.flavors++;
        }
      }
    }

    // 3. Migrate AppSettings (logo_url, favicon_url, bank_logos, sales_web_config)
    const settings = await prisma.appSettings.findUnique({
      where: { key: 'app_settings' },
    });
    if (settings) {
      const updatePayload: Record<string, any> = {};

      if (isBase64ImageString(settings.logo_url)) {
        const publicLogo = await uploadBase64ToSupabaseStorage(settings.logo_url, 'branding', 'logo');
        if (publicLogo && publicLogo !== settings.logo_url) {
          updatePayload.logo_url = publicLogo;
          migrated.settings_branding++;
        }
      }

      if (isBase64ImageString(settings.favicon_url)) {
        const publicFavicon = await uploadBase64ToSupabaseStorage(settings.favicon_url, 'branding', 'favicon');
        if (publicFavicon && publicFavicon !== settings.favicon_url) {
          updatePayload.favicon_url = publicFavicon;
          migrated.settings_branding++;
        }
      }

      if (settings.bank_logos && typeof settings.bank_logos === 'object') {
        const { value: nextBankLogos, uploadedCount } = await uploadNestedBase64Images(
          settings.bank_logos,
          'bank-logos',
          'bank'
        );
        if (uploadedCount > 0) {
          updatePayload.bank_logos = nextBankLogos;
          migrated.bank_logos += uploadedCount;
          bankLogosMemCache = { logos: nextBankLogos as Record<string, any>, expiresAt: Date.now() + 300000 };
        }
      }

      if (settings.sales_web_config && typeof settings.sales_web_config === 'object') {
        const { value: nextSalesWebConfig, uploadedCount } = await uploadNestedBase64Images(
          settings.sales_web_config,
          'sales-web',
          'web'
        );
        if (uploadedCount > 0) {
          updatePayload.sales_web_config = nextSalesWebConfig;
          migrated.sales_web_config += uploadedCount;
          cachedSalesWebConfigMemory = {
            data: nextSalesWebConfig as Record<string, any>,
            expiresAt: Date.now() + 1800000,
          };
        }
      }

      if (Object.keys(updatePayload).length > 0) {
        await prisma.appSettings.update({
          where: { key: 'app_settings' },
          data: updatePayload,
        });
        publicStoreInfoCache = null;
      }
    }
  } catch (err: any) {
    console.warn('[SupabaseStorageMigration] Error no fatal migrando imágenes existentes:', err?.message || err);
  }

  return {
    configured: true,
    migrated,
  };
}

app.post('/api/admin/migrate-images-to-supabase', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    const result = await migrateExistingBase64ImagesToSupabase();
    res.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    res.status(500).json({ detail: 'Error migrando imágenes a Supabase Storage', error: err?.message });
  }
});

// Verificación de solo lectura de conexión PostgreSQL / Supabase Pooler y aislamiento de tablas
app.get('/api/admin/db-health', requireRoles('admin'), async (_req: Request, res: Response) => {
  try {
    const startMs = Date.now();
    await prisma.$queryRawUnsafe('SELECT 1 AS ok');
    const latencyMs = Date.now() - startMs;

    const rows: Array<{ table_name: string }> = await prisma.$queryRawUnsafe(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    const existing = new Set(rows.map((r) => r.table_name));

    res.json({
      connected: true,
      latency_ms: latencyMs,
      connection: inspectDatabaseConnectionConfig(),
      queue: getDbPoolQueueStats(),
      gestion_tables: {
        expected: GESTION_TABLES.length,
        present: GESTION_TABLES.filter((t) => existing.has(t)),
        missing: GESTION_TABLES.filter((t) => !existing.has(t)),
      },
      external_lubos_chats_tables: {
        protected_and_ignored: EXTERNAL_LUBOS_CHATS_TABLES,
        detected_untouched: EXTERNAL_LUBOS_CHATS_TABLES.filter((t) => existing.has(t)),
      },
    });
  } catch (err: any) {
    console.error('Error checking DB health:', err);
    res.status(500).json({
      connected: false,
      connection: inspectDatabaseConnectionConfig(),
      queue: getDbPoolQueueStats(),
      detail: 'No se pudo verificar la conexión a PostgreSQL',
    });
  }
});

async function startServer() {
  app.use('/sw.js', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    next();
  });

  let viteInstance: any = null;
  let viteMiddleware: any = null;
  let viteReadyPromise: Promise<any> | null = null;
  if (process.env.NODE_ENV !== 'production') {
    viteReadyPromise = createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    })
      .then((vite) => {
        viteInstance = vite;
        viteMiddleware = vite.middlewares;
        return vite;
      })
      .catch((err) => {
        console.error('[Vite] Error iniciando servidor Vite en middlewareMode:', err);
        return null;
      });

    app.use(async (req, res, next) => {
      if (!viteMiddleware && viteReadyPromise) {
        try {
          await viteReadyPromise;
        } catch {
          // ignore
        }
      }

      // Intercept HTML page navigation requests to inject custom social sharing meta tags
      const accept = String(req.headers.accept || '');
      const isHtmlNav =
        req.method === 'GET' &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/@') &&
        !req.path.includes('.') &&
        (accept.includes('text/html') || accept.includes('*/*') || !accept);

      if (isHtmlNav) {
        try {
          const indexPath = path.join(process.cwd(), 'index.html');
          if (fs.existsSync(indexPath)) {
            const rawHtml = fs.readFileSync(indexPath, 'utf-8');
            const transformed = viteInstance
              ? await viteInstance.transformIndexHtml(req.originalUrl, rawHtml)
              : rawHtml;
            const finalHtml = await injectSocialMetaIntoHtml(transformed, req);
            res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
            return;
          }
        } catch {
          // fallback to standard viteMiddleware
        }
      }

      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      next();
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const publicPath = path.join(process.cwd(), 'public');
    app.use(express.static(distPath, { index: false }));
    app.use(express.static(publicPath, { index: false }));
    app.get('*', async (req, res) => {
      if (/\.(mp3|wav|ogg|m4a)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      const indexPath = path.join(distPath, 'index.html');
      if (fs.existsSync(indexPath)) {
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const finalHtml = await injectSocialMetaIntoHtml(rawHtml, req);
        res.status(200).set({ 'Content-Type': 'text/html' }).send(finalHtml);
      } else {
        res.sendFile(indexPath);
      }
    });
  }

  let backgroundStartupScheduled = false;
  const yieldEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

  const runDeferredBackgroundStartup = () => {
    if (backgroundStartupScheduled) return;
    backgroundStartupScheduled = true;

    const launch = () => {
      const timer = setTimeout(() => {
        void runWithDbPriority('low', async () => {
          try {
            const dbConn = inspectDatabaseConnectionConfig();
            const tblRows: Array<{ table_name: string }> = await prisma.$queryRawUnsafe(`
              SELECT table_name
              FROM information_schema.tables
              WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
              ORDER BY table_name
            `);
            const existingSet = new Set(tblRows.map((r) => r.table_name));
            const gestionCount = GESTION_TABLES.filter((t) => existingSet.has(t)).length;
            const chatsDetected = EXTERNAL_LUBOS_CHATS_TABLES.filter((t) => existingSet.has(t));
            console.log(
              `✅ PostgreSQL (${dbConn.pooler_mode}, ${dbConn.host}:${dbConn.port}, max=${dbConn.max_connections}, ssl=${dbConn.sslmode}) · Gestión: ${gestionCount}/${GESTION_TABLES.length} tablas · Lubos Chats ignoradas: ${chatsDetected.length}`
            );
          } catch (err) {
            console.warn('No se pudo verificar tablas en arranque PostgreSQL:', err);
          }

          await yieldEventLoop();

          try {
            await Promise.all([
              ensureUserWhatsappAccessColumn(),
              ensurePagoMovilVerifiedSourceColumn(),
            ]);
          } catch (err) {
            console.error('Error ensuring startup DB columns:', err);
          }

          await yieldEventLoop();

          try {
            const defaultCredentials: Record<string, string> = {
              jhonnylubo: '9422',
              jhonylubo: '9422',
              ivan: '9422',
              oscar: '9422',
              vito: '8080',
              joseangel: '2906',
              joherly: '1024',
            };

            for (const [uname, pass] of Object.entries(defaultCredentials)) {
              await yieldEventLoop();
              const u = await prisma.user.findUnique({ where: { username: uname } });
              if (u && !verifyPassword(pass, u.password_hash)) {
                await prisma.user.update({
                  where: { username: uname },
                  data: { password_hash: hashPassword(pass) },
                });
              }
            }
            console.log('✅ Synchronized user credentials successfully');
          } catch (err) {
            console.error('Error synchronizing user passwords:', err);
          }

          await yieldEventLoop();

          try {
            await ensureAllCustomersHaveNumbers();
          } catch (err) {
            console.error('Error ensuring customer numbers:', err);
          }

          await yieldEventLoop();

          try {
            await ensureAddressSectorsLoaded();
            void initPublicInstitutionsCache();
          } catch (err) {
            console.error('Error initializing address sectors store:', err);
          }

          await yieldEventLoop();

          try {
            await initCustomerLocationsStore();
          } catch (err) {
            console.error('Error initializing customer locations store:', err);
          }

          await yieldEventLoop();

          try {
            await scheduleNextTrackingBoundary();
          } catch (err) {
            console.error('Error initializing tracking schedule:', err);
          }

          await yieldEventLoop();

          try {
            await syncHistoricalOrderItemFlavorNames();
          } catch (err) {
            console.error('Error syncing historical flavor names:', err);
          }

          await yieldEventLoop();

          try {
            if (isSupabaseStorageConfigured()) {
              const migResult = await migrateExistingBase64ImagesToSupabase();
              const totalMigrated = Object.values(migResult.migrated).reduce((a, b) => a + b, 0);
              if (totalMigrated > 0) {
                console.log('✅ Migradas imágenes Base64 existentes a Supabase Storage:', migResult.migrated);
              }
            }
          } catch (err) {
            console.warn('Error en migración automática de imágenes a Supabase Storage:', err);
          }
        });
      }, viteReadyPromise ? 2500 : 1000);
      if (typeof timer.unref === 'function') timer.unref();
    };

    if (viteReadyPromise) {
      void viteReadyPromise.finally(launch);
    } else {
      launch();
    }
  };

  let listenRetried = false;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    // Defer heavy DB/CPU background checks until Vite is ready so port 3000 responds immediately
    runDeferredBackgroundStartup();
  });

  server.on('error', (err: any) => {
    if (err?.code === 'EADDRINUSE' && !listenRetried) {
      listenRetried = true;
      console.warn(`[Server] Puerto ${PORT} ocupado momentáneamente; reintentando enlace en 500ms...`);
      setTimeout(() => {
        server.listen(PORT, '0.0.0.0');
      }, 500);
      return;
    }
    console.error('[Server] Error fatal en servidor HTTP:', err);
    process.exit(1);
  });

  let shuttingDown = false;
  const handleShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Shutdown] Recibido ${signal}, cerrando servidor y liberando pool PostgreSQL...`);

    const forceExitTimer = setTimeout(async () => {
      await shutdownDatabasePool().catch(() => {});
      process.exit(0);
    }, 1500);
    if (typeof forceExitTimer.unref === 'function') forceExitTimer.unref();

    for (const client of sseClients) {
      try {
        client.end();
      } catch {}
    }
    sseClients.clear();

    try {
      if (viteInstance && typeof viteInstance.close === 'function') {
        await viteInstance.close();
      }
    } catch {}

    try {
      if (typeof (server as any).closeAllConnections === 'function') {
        (server as any).closeAllConnections();
      }
    } catch {}

    server.close(async () => {
      await shutdownDatabasePool().catch(() => {});
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void handleShutdown('SIGINT');
  });
}

startServer();
