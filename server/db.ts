import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://postgres:password@localhost:5432/postgres';
}

/**
 * Tablas propias de Lubos Gestión (PascalCase en esquema public).
 * Toda sincronización, respaldo o inspección de esta app se limita estrictamente a estas 23 tablas.
 */
export const GESTION_TABLES = Object.freeze([
  'User',
  'Customer',
  'Flavor',
  'StockMovement',
  'Order',
  'OrderItem',
  'Notification',
  'DeliveryZone',
  'AppSettings',
  'WidgetSettings',
  'PushSubscription',
  'FinancialAccount',
  'FinancialSupplier',
  'FinancialMovement',
  'InventoryItem',
  'InventoryDeductionRule',
  'InventoryMovement',
  'Recipe',
  'RecipeIngredient',
  'ProductionFormula',
  'PagoMovilNotification',
  'DailyProduction',
  'DailySalesClose',
] as const);

/**
 * Tablas externas pertenecientes a Lubos Chats en la misma base de datos Supabase.
 * NUNCA deben ser modificadas, borradas, truncadas ni exportadas por esta aplicación.
 */
export const EXTERNAL_LUBOS_CHATS_TABLES = Object.freeze([
  'users',
  'contacts',
  'conversations',
  'messages',
  'contact_notes',
  'app_config',
] as const);

/**
 * Límite máximo de conexiones activas hacia PostgreSQL y timeouts para liberación rápida
 * de conexiones inactivas (convivencia segura con Lubos Chats en Supabase Session Pooler IPv4).
 */
export const MAX_PG_POOL_CONNECTIONS = 3;
export const PG_POOL_TIMEOUT_SEC = 10;
export const PG_CONNECT_TIMEOUT_SEC = 10;
export const PG_SOCKET_TIMEOUT_SEC = 30;
export const PG_IDLE_RELEASE_MS = 15000;

/**
 * Normaliza DATABASE_URL para operar limpio con Supabase Session Pooler IPv4 (*.pooler.supabase.com:5432)
 * o Transaction Pooler (:6543) con sslmode=require, máximo 3 conexiones activas (connection_limit=3)
 * y timeouts cortos para evitar conexiones colgadas o saturar el pool compartido con Lubos Chats.
 */
export function normalizeDatabaseUrlForPooler(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const protocol = (parsed.protocol || '').toLowerCase();
    if (protocol !== 'postgres:' && protocol !== 'postgresql:') {
      return trimmed;
    }

    const host = (parsed.hostname || '').toLowerCase();
    const isSupabasePooler = host.endsWith('.pooler.supabase.com');
    const isSupabaseDirect = host.endsWith('.supabase.co');

    if (isSupabasePooler || isSupabaseDirect) {
      const currentSslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
      if (!currentSslMode || currentSslMode === 'disable' || currentSslMode === 'allow' || currentSslMode === 'prefer') {
        parsed.searchParams.set('sslmode', 'require');
      }
    }

    if (isSupabasePooler) {
      // Puerto 6543 = Transaction Pooler (requiere pgbouncer=true para evitar choque de prepared statements)
      // Puerto 5432 = Session Pooler IPv4 (soporta sesiones completas y prepared statements nativos)
      if (parsed.port === '6543' && !parsed.searchParams.has('pgbouncer')) {
        parsed.searchParams.set('pgbouncer', 'true');
      }
    }

    // Limitar estrictamente a máximo 3 conexiones activas por instancia (connection_limit=3 / max: 3)
    const rawLimit = Number(parsed.searchParams.get('connection_limit'));
    if (!Number.isFinite(rawLimit) || rawLimit <= 0 || rawLimit > MAX_PG_POOL_CONNECTIONS) {
      parsed.searchParams.set('connection_limit', String(MAX_PG_POOL_CONNECTIONS));
    }

    const rawPoolTimeout = Number(parsed.searchParams.get('pool_timeout'));
    if (!Number.isFinite(rawPoolTimeout) || rawPoolTimeout <= 0 || rawPoolTimeout > 15) {
      parsed.searchParams.set('pool_timeout', String(PG_POOL_TIMEOUT_SEC));
    }

    const rawConnectTimeout = Number(parsed.searchParams.get('connect_timeout'));
    if (!Number.isFinite(rawConnectTimeout) || rawConnectTimeout <= 0 || rawConnectTimeout > 15) {
      parsed.searchParams.set('connect_timeout', String(PG_CONNECT_TIMEOUT_SEC));
    }

    if (!parsed.searchParams.has('socket_timeout')) {
      parsed.searchParams.set('socket_timeout', String(PG_SOCKET_TIMEOUT_SEC));
    }

    return parsed.toString();
  } catch {
    return trimmed;
  }
}

export function inspectDatabaseConnectionConfig(rawUrl: string = process.env.DATABASE_URL || '') {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname || parsed.searchParams.get('host') || 'localhost';
    const port = parsed.port || '5432';
    const lowerHost = host.toLowerCase();
    const isSupabasePooler = lowerHost.endsWith('.pooler.supabase.com');
    const isSupabaseDirect = lowerHost.endsWith('.supabase.co');
    const poolerMode = isSupabasePooler
      ? port === '6543'
        ? 'supabase_transaction_pooler_ipv4'
        : 'supabase_session_pooler_ipv4'
      : isSupabaseDirect
      ? 'supabase_direct'
      : 'postgres_standard';

    const parsedLimit = Number(parsed.searchParams.get('connection_limit'));
    const maxConnections =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(MAX_PG_POOL_CONNECTIONS, parsedLimit)
        : MAX_PG_POOL_CONNECTIONS;

    return {
      host,
      port,
      database: (parsed.pathname || '').replace(/^\//, '') || 'postgres',
      is_supabase_pooler: isSupabasePooler,
      pooler_mode: poolerMode,
      sslmode: parsed.searchParams.get('sslmode') || (isSupabasePooler || isSupabaseDirect ? 'require' : 'default'),
      pgbouncer: parsed.searchParams.get('pgbouncer') === 'true',
      connection_limit: parsed.searchParams.get('connection_limit') || String(MAX_PG_POOL_CONNECTIONS),
      max_connections: maxConnections,
      pool_timeout_sec: Number(parsed.searchParams.get('pool_timeout')) || PG_POOL_TIMEOUT_SEC,
      connect_timeout_sec: Number(parsed.searchParams.get('connect_timeout')) || PG_CONNECT_TIMEOUT_SEC,
      idle_release_ms: PG_IDLE_RELEASE_MS,
    };
  } catch {
    return {
      host: 'unknown',
      port: '5432',
      database: 'unknown',
      is_supabase_pooler: false,
      pooler_mode: 'unknown',
      sslmode: 'unknown',
      pgbouncer: false,
      connection_limit: String(MAX_PG_POOL_CONNECTIONS),
      max_connections: MAX_PG_POOL_CONNECTIONS,
      pool_timeout_sec: PG_POOL_TIMEOUT_SEC,
      connect_timeout_sec: PG_CONNECT_TIMEOUT_SEC,
      idle_release_ms: PG_IDLE_RELEASE_MS,
    };
  }
}

const normalizedDbUrl = normalizeDatabaseUrlForPooler(process.env.DATABASE_URL);
if (normalizedDbUrl && normalizedDbUrl !== process.env.DATABASE_URL) {
  process.env.DATABASE_URL = normalizedDbUrl;
}

const seedHashCache = new Map<string, string>();
function hashPassword(password: string): string {
  const cached = seedHashCache.get(password);
  if (cached) return cached;
  const h = bcrypt.hashSync(password, 8);
  seedHashCache.set(password, h);
  return h;
}

const rawPrisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DATABASE_URL,
    },
  },
});

// Control de concurrencia ordenada, prioridad, reintentos transitorios y liberación rápida
export type DbPriority = 'high' | 'normal' | 'low';

export class DbPoolError extends Error {
  code: string;
  statusCode: number;
  constructor(message: string, code: string = 'POOL_BUSY', statusCode: number = 503) {
    super(message);
    this.name = 'DbPoolError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const dbPriorityStorage = new AsyncLocalStorage<DbPriority>();

export function runWithDbPriority<T>(priority: DbPriority, fn: () => T): T {
  return dbPriorityStorage.run(priority, fn);
}

export function getCurrentDbPriority(): DbPriority {
  return dbPriorityStorage.getStore() || 'normal';
}

// Reserva 1 de las 3 conexiones para operaciones críticas ('high') cuando hay lecturas/GPS en curso
const MAX_NON_HIGH_CONCURRENCY = Math.max(1, MAX_PG_POOL_CONNECTIONS - 1);
const MAX_LOW_CONCURRENCY = 1;
const MAX_HIGH_QUEUE_SIZE = 80;
const MAX_NORMAL_QUEUE_SIZE = 60;
const MAX_LOW_QUEUE_SIZE = 25;

const QUEUE_WAIT_TIMEOUT_MS: Record<DbPriority, number> = {
  high: 10000,
  normal: 7000,
  low: 2500,
};

const EXECUTION_TIMEOUT_MS: Record<DbPriority, number> = {
  high: 14000,
  normal: 11000,
  low: 7000,
};

const OVERALL_BUDGET_MS: Record<DbPriority, number> = {
  high: 16000,
  normal: 10000,
  low: 4000,
};

interface DbQueueWaiter {
  priority: DbPriority;
  resolve: (release: () => void) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  settled: boolean;
}

const highQueue: DbQueueWaiter[] = [];
const normalQueue: DbQueueWaiter[] = [];
const lowQueue: DbQueueWaiter[] = [];

let activeDbQueries = 0;
let activeNonHighQueries = 0;
let activeLowQueries = 0;
let hasOpenEnginePool = false;
let idleReleaseTimer: ReturnType<typeof setTimeout> | null = null;
let disconnectInFlight: Promise<void> | null = null;

function hasQueuedDbWork(): boolean {
  return highQueue.length > 0 || normalQueue.length > 0 || lowQueue.length > 0;
}

export function getDbPoolQueueStats() {
  return {
    max_connections: MAX_PG_POOL_CONNECTIONS,
    active_queries: activeDbQueries,
    active_non_high: activeNonHighQueries,
    active_low: activeLowQueries,
    queued_high: highQueue.length,
    queued_normal: normalQueue.length,
    queued_low: lowQueue.length,
  };
}

function clearIdleReleaseTimer() {
  if (idleReleaseTimer) {
    clearTimeout(idleReleaseTimer);
    idleReleaseTimer = null;
  }
}

async function releaseEnginePoolIfIdle() {
  if (activeDbQueries > 0 || hasQueuedDbWork() || !hasOpenEnginePool || disconnectInFlight) {
    return;
  }
  disconnectInFlight = rawPrisma
    .$disconnect()
    .catch(() => {})
    .finally(() => {
      hasOpenEnginePool = false;
      disconnectInFlight = null;
    });
  await disconnectInFlight;
}

function scheduleIdleRelease() {
  clearIdleReleaseTimer();
  if (activeDbQueries > 0 || hasQueuedDbWork() || !hasOpenEnginePool) return;
  idleReleaseTimer = setTimeout(() => {
    idleReleaseTimer = null;
    void releaseEnginePoolIfIdle();
  }, PG_IDLE_RELEASE_MS);
  if (typeof (idleReleaseTimer as any).unref === 'function') {
    (idleReleaseTimer as any).unref();
  }
}

function canDispatchPriority(priority: DbPriority): boolean {
  if (activeDbQueries >= MAX_PG_POOL_CONNECTIONS) return false;
  if (priority === 'high') return true;
  if (highQueue.length > 0) return false;
  if (activeNonHighQueries >= MAX_NON_HIGH_CONCURRENCY) return false;
  if (priority === 'normal') return true;
  // priority === 'low'
  if (normalQueue.length > 0) return false;
  return activeLowQueries < MAX_LOW_CONCURRENCY;
}

function createSlotReleaser(priority: DbPriority): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeDbQueries = Math.max(0, activeDbQueries - 1);
    if (priority !== 'high') {
      activeNonHighQueries = Math.max(0, activeNonHighQueries - 1);
    }
    if (priority === 'low') {
      activeLowQueries = Math.max(0, activeLowQueries - 1);
    }
    drainDbQueues();
    if (activeDbQueries === 0 && !hasQueuedDbWork()) {
      scheduleIdleRelease();
    }
  };
}

function markSlotAcquired(priority: DbPriority): () => void {
  clearIdleReleaseTimer();
  activeDbQueries += 1;
  if (priority !== 'high') {
    activeNonHighQueries += 1;
  }
  if (priority === 'low') {
    activeLowQueries += 1;
  }
  hasOpenEnginePool = true;
  return createSlotReleaser(priority);
}

function shiftValidWaiter(queue: DbQueueWaiter[]): DbQueueWaiter | null {
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (!next.settled) return next;
  }
  return null;
}

function drainDbQueues() {
  while (highQueue.length > 0 && canDispatchPriority('high')) {
    const waiter = shiftValidWaiter(highQueue);
    if (!waiter) break;
    waiter.settled = true;
    clearTimeout(waiter.timer);
    waiter.resolve(markSlotAcquired('high'));
  }

  while (normalQueue.length > 0 && canDispatchPriority('normal')) {
    const waiter = shiftValidWaiter(normalQueue);
    if (!waiter) break;
    waiter.settled = true;
    clearTimeout(waiter.timer);
    waiter.resolve(markSlotAcquired('normal'));
  }

  while (lowQueue.length > 0 && canDispatchPriority('low')) {
    const waiter = shiftValidWaiter(lowQueue);
    if (!waiter) break;
    waiter.settled = true;
    clearTimeout(waiter.timer);
    waiter.resolve(markSlotAcquired('low'));
  }
}

async function acquireDbSlot(priority: DbPriority, deadlineMs: number): Promise<() => void> {
  if (disconnectInFlight) {
    await disconnectInFlight.catch(() => {});
  }
  clearIdleReleaseTimer();

  if (canDispatchPriority(priority)) {
    return markSlotAcquired(priority);
  }

  const remainingMs = deadlineMs - Date.now();
  if (remainingMs <= 30) {
    throw new DbPoolError(
      'La base de datos está ocupada en este momento; intenta nuevamente en unos segundos.',
      'POOL_QUEUE_TIMEOUT',
      503
    );
  }

  const targetQueue =
    priority === 'high' ? highQueue : priority === 'normal' ? normalQueue : lowQueue;
  const maxQueueSize =
    priority === 'high'
      ? MAX_HIGH_QUEUE_SIZE
      : priority === 'normal'
      ? MAX_NORMAL_QUEUE_SIZE
      : MAX_LOW_QUEUE_SIZE;

  if (targetQueue.length >= maxQueueSize) {
    throw new DbPoolError(
      priority === 'low'
        ? 'Cola secundaria saturada; operación diferida para proteger operaciones críticas.'
        : 'Demasiadas operaciones simultáneas esperando conexión a PostgreSQL.',
      'POOL_BACKPRESSURE',
      503
    );
  }

  const waitMs = Math.min(QUEUE_WAIT_TIMEOUT_MS[priority], remainingMs);

  return new Promise<() => void>((resolve, reject) => {
    const waiter: DbQueueWaiter = {
      priority,
      resolve,
      reject,
      settled: false,
      timer: setTimeout(() => {
        if (waiter.settled) return;
        waiter.settled = true;
        const idx = targetQueue.indexOf(waiter);
        if (idx !== -1) targetQueue.splice(idx, 1);
        reject(
          new DbPoolError(
            `Tiempo de espera agotado en cola de PostgreSQL (${waitMs}ms).`,
            'POOL_QUEUE_TIMEOUT',
            503
          )
        );
      }, waitMs),
    };
    if (typeof (waiter.timer as any).unref === 'function') {
      (waiter.timer as any).unref();
    }
    targetQueue.push(waiter);
  });
}

function isTransientDbError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || err.errorCode || '').toUpperCase();
  if (
    code === 'P2024' || // Prisma pool timeout
    code === 'P1001' || // Can't reach DB
    code === 'P1002' || // DB server timed out
    code === 'P1008' || // Operations timed out
    code === 'P1017' || // Server closed the connection
    code === 'P2034' || // Transaction write conflict / deadlock
    code === 'POOL_QUEUE_TIMEOUT' ||
    code === 'EXECUTION_TIMEOUT' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    code === '57P01' ||
    code === '57P03' ||
    code === '53300' ||
    code === '40001' ||
    code === '40P01' ||
    code === '08001' ||
    code === '08003' ||
    code === '08006'
  ) {
    return true;
  }
  const msg = String(err.message || err || '');
  return /timed out fetching a new connection|connection pool|server has closed the connection|connection terminated unexpectedly|can't reach database server|too many connections|deadlock detected|socket hang up|econnreset|etimedout/i.test(
    msg
  );
}

function isOfflineLocalPlaceholderDb(): boolean {
  try {
    const parsed = new URL(process.env.DATABASE_URL || '');
    const host = (parsed.hostname || '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return true;
  }
}

function isLocalConnectionUnreachableError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || err || '');
  return (
    code === 'ECONNREFUSED' ||
    code === 'P1001' ||
    /econnrefused|can't reach database server/i.test(msg)
  );
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runTrackedDbCall<T>(fn: () => Promise<T>, priorityOverride?: DbPriority): Promise<T> {
  const priority = priorityOverride || getCurrentDbPriority();
  const maxAttempts = priority === 'high' ? 3 : priority === 'normal' ? 2 : 1;
  const deadlineMs = Date.now() + OVERALL_BUDGET_MS[priority];

  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let releaseSlot: (() => void) | null = null;
    let execTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      releaseSlot = await acquireDbSlot(priority, deadlineMs);
      const safeRelease = releaseSlot;

      const remainingForExec = Math.max(500, deadlineMs - Date.now());
      const execLimitMs = Math.min(EXECUTION_TIMEOUT_MS[priority], remainingForExec);

      const rawPromise = Promise.resolve().then(fn);
      rawPromise.then(safeRelease, safeRelease);

      const result = await Promise.race([
        rawPromise,
        new Promise<T>((_, reject) => {
          execTimer = setTimeout(() => {
            reject(
              new DbPoolError(
                `Operación PostgreSQL excedió el tiempo límite (${execLimitMs}ms).`,
                'EXECUTION_TIMEOUT',
                503
              )
            );
          }, execLimitMs);
          if (typeof (execTimer as any).unref === 'function') {
            (execTimer as any).unref();
          }
        }),
      ]);

      return result;
    } catch (err: any) {
      lastErr = err;
      if (!releaseSlot) {
        // Error ocurrió en acquireDbSlot antes de tomar slot
      }
      const canRetry =
        attempt < maxAttempts &&
        isTransientDbError(err) &&
        err?.code !== 'POOL_BACKPRESSURE' &&
        Date.now() + 260 < deadlineMs;

      if (!canRetry) {
        throw err;
      }

      const backoffMs =
        attempt === 1
          ? Math.round(140 + Math.random() * 110)
          : Math.round(300 + Math.random() * 180);
      console.warn(
        `[Prisma Retry ${attempt}/${maxAttempts - 1} · ${priority}] Reintentando tras fallo transitorio (${err?.code || err?.message || err}) en ${backoffMs}ms`
      );
      await delayMs(Math.min(backoffMs, Math.max(50, deadlineMs - Date.now() - 100)));
    } finally {
      if (execTimer) {
        clearTimeout(execTimer);
      }
    }
  }

  throw lastErr;
}

export async function shutdownDatabasePool(): Promise<void> {
  clearIdleReleaseTimer();
  for (const q of [highQueue, normalQueue, lowQueue]) {
    while (q.length > 0) {
      const w = q.shift()!;
      if (!w.settled) {
        w.settled = true;
        clearTimeout(w.timer);
        w.reject(new DbPoolError('Servidor cerrándose; pool PostgreSQL detenido.', 'POOL_SHUTDOWN', 503));
      }
    }
  }
  if (disconnectInFlight) {
    await disconnectInFlight.catch(() => {});
    return;
  }
  hasOpenEnginePool = false;
  await rawPrisma.$disconnect().catch(() => {});
}

// In-Memory Fallback Data Store (active if PostgreSQL is offline)
const memoryStore: {
  users: any[];
  customers: any[];
  flavors: any[];
  stockMovements: any[];
  orders: any[];
  orderItems: any[];
  notifications: any[];
  deliveryZones: any[];
  appSettings: any[];
  widgetSettings: any[];
  pushSubscriptions: any[];
  pagoMovilNotifications: any[];
} = {
  users: [
    {
      id: 'u-jhonny-001',
      username: 'jhonnylubo',
      password_hash: hashPassword('9422'),
      name: 'Jhonny lubo',
      role: 'admin',
      photo_data_url: null,
      location_lat: null,
      location_lng: null,
      location_updated_at: null,
      whatsapp_access: false,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'u-ivan-002',
      username: 'ivan',
      password_hash: hashPassword('9422'),
      name: 'Ivan Ochoa',
      role: 'admin',
      photo_data_url: null,
      location_lat: null,
      location_lng: null,
      location_updated_at: null,
      whatsapp_access: false,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'u-oscar-003',
      username: 'oscar',
      password_hash: hashPassword('9422'),
      name: 'Oscar Ochoa',
      role: 'delivery',
      photo_data_url: null,
      location_lat: null,
      location_lng: null,
      location_updated_at: null,
      whatsapp_access: false,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'u-vito-004',
      username: 'vito',
      password_hash: hashPassword('8080'),
      name: 'Victor Manrique',
      role: 'delivery',
      photo_data_url: null,
      location_lat: null,
      location_lng: null,
      location_updated_at: null,
      whatsapp_access: false,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'u-joseangel-005',
      username: 'joseangel',
      password_hash: hashPassword('2906'),
      name: 'Jose Angel',
      role: 'delivery',
      photo_data_url: null,
      location_lat: null,
      location_lng: null,
      location_updated_at: null,
      whatsapp_access: false,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'u-joherly-006',
      username: 'joherly',
      password_hash: hashPassword('1024'),
      name: 'Joherly Pinilla',
      role: 'operador',
      photo_data_url: null,
      location_lat: null,
      location_lng: null,
      location_updated_at: null,
      whatsapp_access: false,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'u-carlos-004',
      username: 'carlos',
      password_hash: hashPassword('carlos123'),
      name: 'Carlos Delivery',
      role: 'delivery',
      photo_data_url: null,
      location_lat: null,
      location_lng: null,
      location_updated_at: null,
      whatsapp_access: false,
      created_at: new Date('2024-01-01'),
    },
  ],
  customers: [
    { id: 'c-maria-01', name: 'María Rodríguez', phone: '+584121112233', gender: 'femenino', order_count: 5, created_at: new Date() },
    { id: 'c-carlos-02', name: 'Carlos Pérez', phone: '+584149998877', gender: 'masculino', order_count: 3, created_at: new Date() },
    { id: 'c-ana-03', name: 'Ana Gómez', phone: '+584245554433', gender: 'femenino', order_count: 8, created_at: new Date() },
    { id: 'c-luis-04', name: 'Luis Fernández', phone: '+584127776655', gender: 'masculino', order_count: 2, created_at: new Date() },
    { id: 'c-sofia-05', name: 'Sofía Martínez', phone: '+584163332211', gender: 'femenino', order_count: 4, created_at: new Date() },
  ],
  flavors: [
    {
      id: 'f-clasico-01',
      name: 'Clásico',
      price_usd: 10.0,
      available: true,
      stock: 25,
      stock_unlimited: false,
      image: null,
      sort_order: 0,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'f-cacao-02',
      name: 'Chocolate Denso',
      price_usd: 10.0,
      available: true,
      stock: 18,
      stock_unlimited: false,
      image: null,
      sort_order: 1,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'f-pistacho-03',
      name: 'Pistacho Cream',
      price_usd: 12.0,
      available: true,
      stock: 12,
      stock_unlimited: false,
      image: null,
      sort_order: 2,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'f-nutella-04',
      name: 'Nutella Crunch',
      price_usd: 12.0,
      available: true,
      stock: 15,
      stock_unlimited: false,
      image: null,
      sort_order: 3,
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'f-frutos-05',
      name: 'Frutos Rojos',
      price_usd: 11.0,
      available: true,
      stock: 10,
      stock_unlimited: false,
      image: null,
      sort_order: 4,
      created_at: new Date('2024-01-01'),
    },
  ],
  stockMovements: [],
  orders: [
    {
      id: 'ord-today-01',
      order_number: 'PED-1001',
      customer_id: 'c-maria-01',
      customer_name: 'María Rodríguez',
      customer_phone: '+584121112233',
      customer_gender: 'femenino',
      order_type: 'delivery',
      delivery_address: 'Av. Principal de Chacao, Res. Las Flores, Apto 4B',
      lat: 10.495,
      lng: -66.852,
      delivery_id: 'u-oscar-003',
      delivery_name: 'Oscar',
      delivery_fee: 2.5,
      status: 'pendiente',
      notes: 'Por favor tocar timbre duro',
      velitas: true,
      receiver_name: 'María Rodríguez',
      receiver_phone: '+584121112233',
      prepared: true,
      prepared_at: new Date(),
      prepared_by_name: 'Ivan',
      created_by: 'u-ivan-002',
      created_by_name: 'Ivan',
      total_usd: 22.5,
      items_total: 20.0,
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: 'ord-today-02',
      order_number: 'PED-1002',
      customer_id: 'c-carlos-02',
      customer_name: 'Carlos Pérez',
      customer_phone: '+584149998877',
      customer_gender: 'masculino',
      order_type: 'delivery',
      delivery_address: 'Calle Madrid, Las Mercedes, Qta. Bella Vista',
      lat: 10.482,
      lng: -66.861,
      delivery_id: 'u-oscar-003',
      delivery_name: 'Oscar',
      delivery_fee: 3.0,
      status: 'en_camino',
      notes: 'Entregar en garita de vigilancia',
      velitas: false,
      prepared: true,
      prepared_at: new Date(),
      prepared_by_name: 'Ivan',
      created_by: 'u-jhonny-001',
      created_by_name: 'Jhonny',
      total_usd: 15.0,
      items_total: 12.0,
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: 'ord-today-03',
      order_number: 'PED-1003',
      customer_id: 'c-ana-03',
      customer_name: 'Ana Gómez',
      customer_phone: '+584245554433',
      customer_gender: 'femenino',
      order_type: 'delivery',
      delivery_address: 'Altamira Sur, Edif. Plaza, Piso 2',
      lat: 10.498,
      lng: -66.848,
      delivery_id: 'u-carlos-004',
      delivery_name: 'Carlos Delivery',
      delivery_fee: 2.5,
      status: 'entregado',
      paid_at: new Date(),
      delivered_at: new Date(),
      prepared: true,
      prepared_at: new Date(),
      prepared_by_name: 'Ivan',
      created_by: 'u-ivan-002',
      created_by_name: 'Ivan',
      total_usd: 24.5,
      items_total: 22.0,
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: 'ord-today-04',
      order_number: 'PED-1004',
      customer_id: 'c-luis-04',
      customer_name: 'Luis Fernández',
      customer_phone: '+584127776655',
      customer_gender: 'masculino',
      order_type: 'pickup',
      delivery_address: 'Retiro en Tienda',
      delivery_fee: 0,
      status: 'pendiente',
      notes: 'Pasa a retirar a las 5:00 PM',
      prepared: false,
      created_by: 'u-ivan-002',
      created_by_name: 'Ivan',
      total_usd: 20.0,
      items_total: 20.0,
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: 'ord-yest-01',
      order_number: 'PED-0998',
      customer_id: 'c-sofia-05',
      customer_name: 'Sofía Martínez',
      customer_phone: '+584163332211',
      customer_gender: 'femenino',
      order_type: 'delivery',
      delivery_address: 'Los Palos Grandes, Av. Andrés Bello',
      lat: 10.499,
      lng: -66.841,
      delivery_id: 'u-oscar-003',
      delivery_name: 'Oscar',
      delivery_fee: 2.5,
      status: 'entregado',
      paid_at: new Date(Date.now() - 86400000),
      delivered_at: new Date(Date.now() - 86400000),
      prepared: true,
      created_by: 'u-jhonny-001',
      created_by_name: 'Jhonny',
      total_usd: 36.5,
      items_total: 34.0,
      created_at: new Date(Date.now() - 86400000),
      updated_at: new Date(Date.now() - 86400000),
    },
    {
      id: 'ord-prev-01',
      order_number: 'PED-0985',
      customer_id: 'c-maria-01',
      customer_name: 'María Rodríguez',
      customer_phone: '+584121112233',
      customer_gender: 'femenino',
      order_type: 'delivery',
      delivery_address: 'Chacao Calle Comercio',
      lat: 10.492,
      lng: -66.855,
      delivery_id: 'u-carlos-004',
      delivery_name: 'Carlos Delivery',
      delivery_fee: 2.5,
      status: 'entregado',
      paid_at: new Date(Date.now() - 172800000),
      delivered_at: new Date(Date.now() - 172800000),
      prepared: true,
      created_by: 'u-ivan-002',
      created_by_name: 'Ivan',
      total_usd: 22.5,
      items_total: 20.0,
      created_at: new Date(Date.now() - 172800000),
      updated_at: new Date(Date.now() - 172800000),
    },
  ],
  orderItems: [
    { id: 'item-01', order_id: 'ord-today-01', flavor_id: 'f-clasico-01', flavor_name: 'Clásico', quantity: 1, price_usd: 10.0 },
    { id: 'item-02', order_id: 'ord-today-01', flavor_id: 'f-pistacho-03', flavor_name: 'Pistacho Cream', quantity: 1, price_usd: 12.0 },
    { id: 'item-03', order_id: 'ord-today-02', flavor_id: 'f-nutella-04', flavor_name: 'Nutella Crunch', quantity: 1, price_usd: 12.0 },
    { id: 'item-04', order_id: 'ord-today-03', flavor_id: 'f-clasico-01', flavor_name: 'Clásico', quantity: 1, price_usd: 10.0 },
    { id: 'item-05', order_id: 'ord-today-03', flavor_id: 'f-frutos-05', flavor_name: 'Frutos Rojos', quantity: 1, price_usd: 11.0 },
    { id: 'item-06', order_id: 'ord-today-04', flavor_id: 'f-cacao-02', flavor_name: 'Cacao Denso', quantity: 2, price_usd: 10.0 },
    { id: 'item-07', order_id: 'ord-yest-01', flavor_id: 'f-clasico-01', flavor_name: 'Clásico', quantity: 1, price_usd: 10.0 },
    { id: 'item-08', order_id: 'ord-yest-01', flavor_id: 'f-pistacho-03', flavor_name: 'Pistacho Cream', quantity: 2, price_usd: 12.0 },
    { id: 'item-09', order_id: 'ord-prev-01', flavor_id: 'f-cacao-02', flavor_name: 'Cacao Denso', quantity: 2, price_usd: 10.0 },
  ],
  notifications: [],
  deliveryZones: [
    {
      id: 'z-centro-01',
      name: 'Zona Centro / Chacao',
      polygon: [
        [10.49, -66.86],
        [10.5, -66.86],
        [10.5, -66.84],
        [10.49, -66.84],
      ],
      delivery_cost_usd: 2.5,
      color: '#501122',
      created_at: new Date('2024-01-01'),
    },
    {
      id: 'z-mercedes-02',
      name: 'Las Mercedes / Baruta',
      polygon: [
        [10.47, -66.87],
        [10.49, -66.87],
        [10.49, -66.85],
        [10.47, -66.85],
      ],
      delivery_cost_usd: 3.0,
      color: '#3F634A',
      created_at: new Date('2024-01-01'),
    },
  ],
  appSettings: [
    {
      key: 'app_settings',
      exchange_rate_ves: 36.5,
      delivery_driver_pct: 85.0,
      central_point_url: null,
      central_point_lat: null,
      central_point_lng: null,
      logo_url: '/logo.svg',
      favicon_url: '/isotipo.webp',
      font_family: 'Playfair Display',
      primary_color: '#501122',
      secondary_color: '#FBF7F0',
      app_title: "Lubo's Tiramisú",
      app_subtitle: 'Gestión y Logística',
      tracking_enabled: true,
      updated_at: new Date(),
    },
  ],
  widgetSettings: [
    {
      key: 'widget_settings',
      msg_stock_1: 'Quedan 1',
      msg_stock_2: 'Quedan 2',
      msg_stock_3: 'Quedan 3',
      msg_stock_4: 'Quedan 4',
      msg_stock_5: 'Quedan 5',
      msg_out: 'Agotados',
      updated_at: new Date(),
    },
  ],
  pushSubscriptions: [],
  pagoMovilNotifications: [],
};

// Generic In-Memory Query Engine
function executeMemoryMethod(modelName: string, methodName: string, args: any = {}) {
  const storeKey =
    modelName === 'user'
      ? 'users'
      : modelName === 'customer'
      ? 'customers'
      : modelName === 'flavor'
      ? 'flavors'
      : modelName === 'stockMovement'
      ? 'stockMovements'
      : modelName === 'order'
      ? 'orders'
      : modelName === 'orderItem'
      ? 'orderItems'
      : modelName === 'notification'
      ? 'notifications'
      : modelName === 'deliveryZone'
      ? 'deliveryZones'
      : modelName === 'appSettings'
      ? 'appSettings'
      : modelName === 'widgetSettings'
      ? 'widgetSettings'
      : modelName === 'pushSubscription'
      ? 'pushSubscriptions'
      : modelName === 'pagoMovilNotification'
      ? 'pagoMovilNotifications'
      : '';

  const list: any[] = (memoryStore as any)[storeKey] || [];

  if (methodName === 'findMany') {
    let result = [...list];
    if (args.where) {
      result = result.filter((item) => matchesWhere(item, args.where));
    }
    if (args.orderBy) {
      const orders = Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy];
      for (const ord of orders) {
        const field = Object.keys(ord)[0];
        const dir = ord[field];
        result.sort((a, b) => {
          if (a[field] < b[field]) return dir === 'asc' ? -1 : 1;
          if (a[field] > b[field]) return dir === 'asc' ? 1 : -1;
          return 0;
        });
      }
    }
    if (args.include?.items && modelName === 'order') {
      result = result.map((o) => ({
        ...o,
        items: memoryStore.orderItems.filter((it) => it.order_id === o.id),
      }));
    }
    return result;
  }

  if (methodName === 'findUnique' || methodName === 'findFirst') {
    let result = list.find((item) => matchesWhere(item, args.where));
    if (result && args.include?.items && modelName === 'order') {
      result = {
        ...result,
        items: memoryStore.orderItems.filter((it) => it.order_id === result.id),
      };
    }
    return result || null;
  }

  if (methodName === 'count') {
    if (args.where) {
      return list.filter((item) => matchesWhere(item, args.where)).length;
    }
    return list.length;
  }

  if (methodName === 'create') {
    const data = { ...args.data };
    if (!data.id && modelName !== 'appSettings' && modelName !== 'widgetSettings') {
      data.id = `mem-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    }
    if (modelName === 'user') {
      data.whatsapp_access = Boolean(data.whatsapp_access);
    }
    if (modelName === 'pagoMovilNotification') {
      data.verified = Boolean(data.verified);
      data.verified_source = data.verified_source ?? null;
    }
    if (!data.created_at) data.created_at = new Date();
    if (!data.updated_at) data.updated_at = new Date();

    if (modelName === 'order' && data.items?.create) {
      const itemsToCreate = data.items.create;
      delete data.items;
      list.push(data);
      for (const it of itemsToCreate) {
        memoryStore.orderItems.push({
          ...it,
          order_id: data.id,
        });
      }
      return {
        ...data,
        items: memoryStore.orderItems.filter((it) => it.order_id === data.id),
      };
    }

    list.push(data);
    return data;
  }

  if (methodName === 'update') {
    const idx = list.findIndex((item) => matchesWhere(item, args.where));
    if (idx !== -1) {
      const updated = {
        ...list[idx],
        ...args.data,
        updated_at: new Date(),
      };
      list[idx] = updated;
      if (args.include?.items && modelName === 'order') {
        return {
          ...updated,
          items: memoryStore.orderItems.filter((it) => it.order_id === updated.id),
        };
      }
      return updated;
    }
    return null;
  }

  if (methodName === 'updateMany') {
    let count = 0;
    list.forEach((item, idx) => {
      if (matchesWhere(item, args.where)) {
        list[idx] = { ...item, ...args.data, updated_at: new Date() };
        count++;
      }
    });
    return { count };
  }

  if (methodName === 'upsert') {
    const existingIdx = list.findIndex((item) => matchesWhere(item, args.where));
    if (existingIdx !== -1) {
      const updated = { ...list[existingIdx], ...args.update, updated_at: new Date() };
      list[existingIdx] = updated;
      return updated;
    } else {
      const created = { ...args.create, updated_at: new Date() };
      list.push(created);
      return created;
    }
  }

  if (methodName === 'delete') {
    const idx = list.findIndex((item) => matchesWhere(item, args.where));
    if (idx !== -1) {
      const [removed] = list.splice(idx, 1);
      if (modelName === 'order') {
        memoryStore.orderItems = memoryStore.orderItems.filter((it) => it.order_id !== removed.id);
      }
      return removed;
    }
    return null;
  }

  if (methodName === 'deleteMany') {
    let count = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      if (matchesWhere(list[i], args.where)) {
        const [removed] = list.splice(i, 1);
        if (modelName === 'order') {
          memoryStore.orderItems = memoryStore.orderItems.filter((it) => it.order_id !== removed.id);
        }
        count++;
      }
    }
    return { count };
  }

  return null;
}

function matchesWhere(item: any, where: any): boolean {
  if (!where) return true;
  for (const key of Object.keys(where)) {
    const val = where[key];
    if (key === 'NOT') {
      if (matchesWhere(item, val)) return false;
      continue;
    }
    if (val && typeof val === 'object' && !(val instanceof Date)) {
      if ('in' in val && Array.isArray(val.in)) {
        if (!val.in.includes(item[key])) return false;
      } else if ('notIn' in val && Array.isArray(val.notIn)) {
        if (val.notIn.includes(item[key])) return false;
      } else if ('not' in val) {
        if (item[key] === val.not) return false;
      } else if ('gte' in val || 'lte' in val || 'gt' in val || 'lt' in val) {
        const rawItemVal = item[key];
        const itemTs = rawItemVal instanceof Date ? rawItemVal.getTime() : (typeof rawItemVal === 'string' && !isNaN(Date.parse(rawItemVal)) ? Date.parse(rawItemVal) : Number(rawItemVal));
        const toNum = (v: any) => (v instanceof Date ? v.getTime() : (typeof v === 'string' && !isNaN(Date.parse(v)) ? Date.parse(v) : Number(v)));
        if ('gte' in val && !(itemTs >= toNum(val.gte))) return false;
        if ('lte' in val && !(itemTs <= toNum(val.lte))) return false;
        if ('gt' in val && !(itemTs > toNum(val.gt))) return false;
        if ('lt' in val && !(itemTs < toNum(val.lt))) return false;
      } else if (key === 'username' || key === 'id') {
        if (item[key] !== val) return false;
      }
    } else {
      if (item[key] !== val) return false;
    }
  }
  return true;
}

// Transparent Prisma Proxy that enforces ordered queuing, brief transient retries, fast idle release, and offline dev fallback only when localhost DB is unreachable
export const prisma: any = new Proxy(rawPrisma, {
  get(target, modelName: string | symbol) {
    if (modelName === '$connect') {
      return async () => {};
    }
    if (modelName === '$disconnect') {
      return async () => {
        await shutdownDatabasePool();
      };
    }
    const modelObj = (target as any)[modelName];
    if (
      typeof modelName === 'symbol' ||
      String(modelName).startsWith('$') ||
      String(modelName).startsWith('_')
    ) {
      if (typeof modelObj === 'function') {
        const key = String(modelName);
        if (
          key === '$queryRaw' ||
          key === '$queryRawUnsafe' ||
          key === '$executeRaw' ||
          key === '$executeRawUnsafe' ||
          key === '$transaction'
        ) {
          return (...args: any[]) => runTrackedDbCall(() => modelObj.apply(target, args));
        }
        return modelObj.bind(target);
      }
      return modelObj;
    }
    if (modelObj === null || (typeof modelObj !== 'object' && typeof modelObj !== 'function')) {
      return modelObj;
    }
    return new Proxy(modelObj || {}, {
      get(mTarget, methodName: string) {
        return async (...args: any[]) => {
          try {
            if (typeof mTarget[methodName] === 'function') {
              return await runTrackedDbCall(() => mTarget[methodName](...args));
            }
          } catch (err: any) {
            if (isOfflineLocalPlaceholderDb() && isLocalConnectionUnreachableError(err)) {
              console.warn(`[Prisma Local Offline Fallback] ${String(modelName)}.${methodName}:`, err?.message || err);
              return executeMemoryMethod(String(modelName), methodName, args[0]);
            }
            throw err;
          }
          return executeMemoryMethod(String(modelName), methodName, args[0]);
        };
      },
    });
  },
});

export interface User {
  id: string;
  username: string;
  password_hash: string;
  name: string;
  role: 'admin' | 'operador' | 'vendedor' | 'delivery' | string;
  allowed_panels?: string[];
  photo_data_url?: string | null;
  color?: string | null;
  phone?: string | null;
  rif_ci?: string | null;
  bank_info?: string | null;
  whatsapp_access: boolean;
  location?: {
    lat: number;
    lng: number;
    updated_at: string;
  };
  created_at: string;
}

export interface Customer {
  id: string;
  customer_number?: number | null;
  name: string;
  phone: string;
  gender?: string | null;
  order_count?: number;
  saved_locations?: any[];
  created_at: string;
}

export interface Flavor {
  id: string;
  name: string;
  price_usd: number;
  available: boolean;
  stock: number;
  stock_unlimited?: boolean;
  image?: string | null;
  description?: string | null;
  sort_order?: number;
  created_at: string;
}

export interface StockMovement {
  id: string;
  flavor_id: string;
  flavor_name: string;
  delta: number;
  new_stock: number;
  description: string;
  user_id: string;
  user_name: string;
  created_at: string;
}

export interface OrderItem {
  id?: string;
  flavor_id: string;
  flavor_name: string;
  quantity: number;
  price_usd: number;
}

export interface Order {
  id: string;
  order_number: string;
  customer_id?: string | null;
  customer_name: string;
  customer_phone?: string;
  customer_gender?: string | null;
  items: OrderItem[];
  order_type: 'delivery' | 'pickup' | string;
  delivery_address: string;
  delivery_reference?: string | null;
  lat?: number | null;
  lng?: number | null;
  delivery_id?: string | null;
  delivery_name?: string | null;
  delivery_photo_url?: string | null;
  delivery_fee: number;
  status: 'sin_pagar' | 'cotizacion' | 'pendiente' | 'en_camino' | 'entregado' | 'cancelado' | string;
  is_quote?: boolean;
  quote_description?: string | null;
  scheduled_for?: string | null;
  wait_for_notice?: boolean;
  total_usd: number;
  items_total: number;
  notes?: string;
  velitas?: boolean;
  receiver_name?: string | null;
  receiver_phone?: string | null;
  prepared?: boolean;
  prepared_at?: string | null;
  prepared_by_name?: string | null;
  created_by?: string;
  created_by_name?: string;
  paid_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
  updated_at: string;
  route_polyline?: string | null;
  route_origin?: { lat: number; lng: number } | null;
  en_camino_at_ms?: number | null;
}

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  order_id?: string;
  message: string;
  read: boolean;
  created_at: string;
}

export interface DeliveryZone {
  id: string;
  name: string;
  polygon: number[][];
  delivery_cost_usd: number;
  color: string;
  rule_type: string; // 'multiplier' | 'fixed' | 'surcharge' | 'blocked'
  multiplier: number;
  fixed_cost_usd?: number | null;
  surcharge_usd?: number | null;
  is_active: boolean;
  has_time_restriction: boolean;
  start_time?: string | null;
  end_time?: string | null;
  days_of_week?: string | null;
  description?: string | null;
  priority: number;
  created_at: string;
}

export interface Settings {
  key: string;
  exchange_rate_ves?: number;
  central_point_url?: string | null;
  central_point_lat?: number | null;
  central_point_lng?: number | null;
  updated_at?: string;
  [key: string]: any;
}

// Helpers to format Prisma objects to frontend expectations
export function formatUser(u: any): User {
  if (!u) return u;
  let allowedPanels: string[] | undefined = undefined;
  if (u.allowed_panels) {
    if (Array.isArray(u.allowed_panels)) {
      allowedPanels = u.allowed_panels;
    } else if (typeof u.allowed_panels === 'string') {
      try {
        const parsed = JSON.parse(u.allowed_panels);
        allowedPanels = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        allowedPanels = u.allowed_panels.split(',').map((s: string) => s.trim()).filter(Boolean);
      }
    }
  } else if (u.role === 'operador' || u.role === 'vendedor') {
    allowedPanels = ['nuevo-pedido', 'pedidos', 'clientes', 'formulas'];
  } else if (u.role === 'admin') {
    allowedPanels = ['resumen', 'pedidos', 'nuevo-pedido', 'finanzas', 'clientes', 'produccion', 'formulas'];
  }

  return {
    id: u.id,
    username: u.username,
    password_hash: u.password_hash,
    name: u.name,
    role: u.role,
    allowed_panels: allowedPanels,
    photo_data_url: u.photo_data_url,
    color: u.color,
    phone: u.phone || null,
    rif_ci: u.rif_ci || null,
    bank_info: u.bank_info || null,
    whatsapp_access: Boolean(u.whatsapp_access),
    location: u.location_lat != null && u.location_lng != null
      ? {
          lat: u.location_lat,
          lng: u.location_lng,
          updated_at: u.location_updated_at ? new Date(u.location_updated_at).toISOString() : new Date().toISOString(),
        }
      : undefined,
    created_at: u.created_at ? new Date(u.created_at).toISOString() : new Date().toISOString(),
  };
}

export function formatCustomer(c: any): Customer {
  if (!c) return c;
  let savedLocations: any[] = [];
  if (Array.isArray(c.saved_locations)) {
    savedLocations = c.saved_locations;
  } else if (typeof c.saved_locations === 'string') {
    try {
      const parsed = JSON.parse(c.saved_locations);
      if (Array.isArray(parsed)) savedLocations = parsed;
    } catch {
      // ignore
    }
  }
  return {
    id: c.id,
    customer_number: c.customer_number != null ? Number(c.customer_number) : null,
    name: c.name,
    phone: c.phone,
    gender: c.gender,
    order_count: c.order_count || 0,
    saved_locations: savedLocations,
    created_at: c.created_at ? new Date(c.created_at).toISOString() : new Date().toISOString(),
  };
}

export function formatFlavor(f: any): Flavor {
  if (!f) return f;
  return {
    id: f.id,
    name: f.name,
    price_usd: f.price_usd,
    available: f.available,
    stock: f.stock,
    stock_unlimited: f.stock_unlimited,
    image: f.image,
    description: f.description || null,
    sort_order: f.sort_order ?? 0,
    created_at: f.created_at ? new Date(f.created_at).toISOString() : new Date().toISOString(),
  };
}

let flavorNameCanonicalizer: ((flavorId?: string | null, flavorName?: string | null) => string) | null = null;

export function registerFlavorNameCanonicalizer(
  fn: (flavorId?: string | null, flavorName?: string | null) => string
) {
  flavorNameCanonicalizer = fn;
}

function isCoordinateOrUrlGarbage(str: string): boolean {
  if (!str) return true;
  const s = str.trim();
  if (s.length === 0) return true;
  if (/@-?\d+\.\d+/.test(s)) return true;
  if (/data=!|!\d+m|!\d+d|!3d|!4d|entry=ttu|g_ep=/.test(s)) return true;
  if (/https?:|\/maps|\.goo\.gl|goo\.gl|g\.co/.test(s)) return true;
  if (/%22[NSEW]|%C2%B0|[°'\"”][NSEW]|[\d.]+[°'\"”][\d.]+[NSEW]/i.test(s)) return true;
  if (/^[-+0-9.,\s@\/%()]+$/.test(s)) return true;
  const words = s.split(/[\s,./\\;:=+_\-()]+/).filter(w => w.length >= 3 && !/^[0-9]+$/.test(w) && !/^(data|ttu|data|hl|entry|maps|view|utm|http|https|www)$/i.test(w));
  if (words.length === 0) return true;
  return false;
}

export function extractDeliveryReference(address?: string | null, quoteDesc?: string | null): string {
  if (quoteDesc && quoteDesc.includes('DIR_REF:')) {
    const m = quoteDesc.match(/DIR_REF:([^|]*)/);
    if (m && m[1] && m[1].trim()) return m[1].trim();
  }
  if (!address) return '';
  const raw = String(address).trim();
  if (!raw || raw === 'Ubicación GPS fijada en mapa' || raw === 'Delivery' || raw === 'Pickup en Tienda') {
    return '';
  }
  const urlRegex = /https?:\/\/[^\s)"'<>]+|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\/[^\s)"'<>]+/gi;
  const cleaned = raw.replace(urlRegex, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
  if (!cleaned || cleaned === 'Ubicación GPS fijada en mapa' || cleaned === 'Delivery' || cleaned === 'Pickup en Tienda') {
    return '';
  }
  if (isCoordinateOrUrlGarbage(cleaned)) {
    return '';
  }
  return cleaned;
}

const orderEnCaminoTimestampMap = new Map<string, number>();

export function recordOrderEnCaminoTimestamp(
  orderId: string,
  currentQuoteDesc?: string | null,
  timestampMs: number = Date.now()
): string {
  orderEnCaminoTimestampMap.set(String(orderId), timestampMs);
  const base = String(currentQuoteDesc || '')
    .replace(/\|?EN_CAMINO_TS:\d+/g, '')
    .replace(/^\|+|\|+$/g, '')
    .trim();
  return base ? `${base}|EN_CAMINO_TS:${timestampMs}` : `EN_CAMINO_TS:${timestampMs}`;
}

export function clearOrderEnCaminoTimestamp(
  orderId: string,
  currentQuoteDesc?: string | null
): string | null {
  orderEnCaminoTimestampMap.delete(String(orderId));
  if (!currentQuoteDesc) return currentQuoteDesc ?? null;
  const cleaned = String(currentQuoteDesc)
    .replace(/\|?EN_CAMINO_TS:\d+/g, '')
    .replace(/^\|+|\|+$/g, '')
    .trim();
  return cleaned || null;
}

export function extractEnCaminoAtMs(o: any): number | null {
  if (!o || o.status !== 'en_camino') return null;
  const memTs = orderEnCaminoTimestampMap.get(String(o.id));
  if (typeof memTs === 'number' && Number.isFinite(memTs)) {
    return memTs;
  }
  const qd = String(o.quote_description || '');
  const m = qd.match(/EN_CAMINO_TS:(\d+)/);
  if (m && m[1]) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed > 0) {
      orderEnCaminoTimestampMap.set(String(o.id), parsed);
      return parsed;
    }
  }
  const fallbackTs = o.updated_at
    ? new Date(o.updated_at).getTime()
    : o.created_at
      ? new Date(o.created_at).getTime()
      : Date.now();
  return Number.isFinite(fallbackTs) ? fallbackTs : Date.now();
}

export function formatOrder(o: any): Order {
  if (!o) return o;
  return {
    id: o.id,
    order_number: o.order_number,
    customer_id: o.customer_id,
    customer_name: o.customer_name,
    customer_phone: o.customer_phone || '',
    customer_gender: o.customer_gender,
    items: (o.items || []).map((it: any) => ({
      id: it.id,
      flavor_id: it.flavor_id,
      flavor_name: flavorNameCanonicalizer
        ? flavorNameCanonicalizer(it.flavor_id, it.flavor_name)
        : it.flavor_name,
      quantity: it.quantity,
      price_usd: it.price_usd,
    })),
    order_type: o.order_type,
    delivery_address: o.delivery_address,
    delivery_reference: extractDeliveryReference(o.delivery_address, o.quote_description),
    lat: o.lat,
    lng: o.lng,
    delivery_id: o.delivery_id,
    delivery_name: o.delivery_name,
    delivery_fee: o.delivery_fee,
    status: o.status,
    is_quote: o.is_quote,
    quote_description: o.quote_description,
    scheduled_for: o.scheduled_for,
    wait_for_notice: !!o.wait_for_notice,
    total_usd: o.total_usd,
    items_total: o.items_total,
    notes: o.notes || '',
    velitas: o.velitas,
    receiver_name: o.receiver_name,
    receiver_phone: o.receiver_phone,
    prepared: o.prepared,
    prepared_at: o.prepared_at ? new Date(o.prepared_at).toISOString() : null,
    prepared_by_name: o.prepared_by_name,
    created_by: o.created_by,
    created_by_name: o.created_by_name,
    paid_at: o.paid_at ? new Date(o.paid_at).toISOString() : null,
    delivered_at: o.delivered_at ? new Date(o.delivered_at).toISOString() : null,
    created_at: o.created_at ? new Date(o.created_at).toISOString() : new Date().toISOString(),
    updated_at: o.updated_at ? new Date(o.updated_at).toISOString() : new Date().toISOString(),
    route_polyline: o.route_polyline,
    route_origin: o.route_origin_lat != null && o.route_origin_lng != null
      ? { lat: o.route_origin_lat, lng: o.route_origin_lng }
      : null,
    en_camino_at_ms: extractEnCaminoAtMs(o),
  };
}

export function formatNotification(n: any): Notification {
  if (!n) return n;
  return {
    id: n.id,
    user_id: n.user_id,
    type: n.type,
    order_id: n.order_id || undefined,
    message: n.message,
    read: n.read,
    created_at: n.created_at ? new Date(n.created_at).toISOString() : new Date().toISOString(),
  };
}

export function formatDeliveryZone(z: any): DeliveryZone {
  if (!z) return z;
  return {
    id: z.id,
    name: z.name,
    polygon: typeof z.polygon === 'string' ? JSON.parse(z.polygon) : (z.polygon || []),
    delivery_cost_usd: z.delivery_cost_usd ?? 0,
    color: z.color || '#501122',
    rule_type: z.rule_type || 'multiplier',
    multiplier: z.multiplier != null ? Number(z.multiplier) : 1.0,
    fixed_cost_usd: z.fixed_cost_usd != null ? Number(z.fixed_cost_usd) : null,
    surcharge_usd: z.surcharge_usd != null ? Number(z.surcharge_usd) : null,
    is_active: z.is_active !== false,
    has_time_restriction: Boolean(z.has_time_restriction),
    start_time: z.start_time || null,
    end_time: z.end_time || null,
    days_of_week: z.days_of_week || null,
    description: z.description || null,
    priority: z.priority != null ? Number(z.priority) : 0,
    created_at: z.created_at ? new Date(z.created_at).toISOString() : new Date().toISOString(),
  };
}
