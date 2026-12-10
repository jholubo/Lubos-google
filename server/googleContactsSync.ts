import crypto from 'crypto';
import { prisma } from './db.ts';

const SETTINGS_KEY = 'google_contacts_sync';
const ALLOWED_REDIRECT_HOSTS = new Set(['script.google.com', 'script.googleusercontent.com']);

export interface GoogleContactsSyncConfig {
  enabled: boolean;
  webhook_url: string;
  secret_token: string;
  name_prefix: string;
  sync_on_web_approval: boolean;
  last_synced_at: string | null;
  last_synced_name: string | null;
  last_synced_phone: string | null;
  last_error: string | null;
}

export interface AppsScriptCallResult {
  ok: boolean;
  status: number;
  created?: boolean;
  duplicate?: boolean;
  people_api_ready?: boolean;
  message?: string;
  error?: string;
}

let cachedConfig: GoogleContactsSyncConfig | null = null;
let loadConfigPromise: Promise<GoogleContactsSyncConfig> | null = null;

function generateSecretToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function validateAppsScriptWebhookUrl(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', error: 'La URL no tiene un formato válido.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, normalized: '', error: 'La URL debe usar HTTPS (https://script.google.com/...).' };
  }
  if (parsed.hostname !== 'script.google.com') {
    return {
      valid: false,
      normalized: '',
      error: 'Solo se permiten URLs oficiales de Google Apps Script (https://script.google.com/macros/s/.../exec).',
    };
  }
  const validPath =
    parsed.pathname.startsWith('/macros/s/') ||
    /^\/a\/macros\/[^/]+\/s\//.test(parsed.pathname);
  if (!validPath) {
    return {
      valid: false,
      normalized: '',
      error: 'Pega la URL de la Aplicación Web implementada (debe incluir /macros/s/.../exec).',
    };
  }
  return { valid: true, normalized: parsed.toString() };
}

function isAllowedRedirectTarget(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_REDIRECT_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function formatPhoneForGoogleContacts(rawPhone: string): string {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length < 7) return '';

  // Venezuelan mobile numbers -> +584XXXXXXXXX
  if (digits.length === 10 && digits.startsWith('4')) {
    return `+58${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('04')) {
    return `+58${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('584')) {
    return `+${digits}`;
  }
  // Already has international '+' prefix
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  // Fallback for other numbers with country code already included
  if (digits.length >= 11) {
    return `+${digits}`;
  }
  return trimmed;
}

function sanitizeConfig(raw: any): GoogleContactsSyncConfig {
  const obj = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: Boolean(obj.enabled),
    webhook_url: typeof obj.webhook_url === 'string' ? obj.webhook_url.trim() : '',
    secret_token: typeof obj.secret_token === 'string' && obj.secret_token.trim().length >= 16
      ? obj.secret_token.trim()
      : generateSecretToken(),
    name_prefix: '',
    sync_on_web_approval: obj.sync_on_web_approval !== false,
    last_synced_at: typeof obj.last_synced_at === 'string' ? obj.last_synced_at : null,
    last_synced_name: typeof obj.last_synced_name === 'string' ? obj.last_synced_name : null,
    last_synced_phone: typeof obj.last_synced_phone === 'string' ? obj.last_synced_phone : null,
    last_error: typeof obj.last_error === 'string' ? obj.last_error : null,
  };
}

async function persistConfig(cfg: GoogleContactsSyncConfig): Promise<void> {
  cachedConfig = cfg;
  await prisma.appSettings.upsert({
    where: { key: SETTINGS_KEY },
    update: { sales_web_config: cfg as any },
    create: { key: SETTINGS_KEY, sales_web_config: cfg as any },
  });
}

export async function getGoogleContactsSyncConfig(): Promise<GoogleContactsSyncConfig> {
  if (cachedConfig) return cachedConfig;
  if (loadConfigPromise) return loadConfigPromise;

  loadConfigPromise = (async () => {
    try {
      const row = await prisma.appSettings.findUnique({
        where: { key: SETTINGS_KEY },
        select: { sales_web_config: true },
      });
      const raw = row?.sales_web_config as any;
      const hadSecret = Boolean(raw && typeof raw === 'object' && typeof raw.secret_token === 'string' && raw.secret_token.trim().length >= 16);
      const cfg = sanitizeConfig(raw);
      cachedConfig = cfg;
      if (!row || !hadSecret) {
        await persistConfig(cfg).catch((err) => {
          console.warn('[ContactsSync] Could not initialize config row:', err?.message || err);
        });
      }
      return cfg;
    } catch (err: any) {
      console.warn('[ContactsSync] Error loading config from DB:', err?.message || err);
      const fallback = sanitizeConfig({});
      cachedConfig = fallback;
      return fallback;
    } finally {
      loadConfigPromise = null;
    }
  })();

  return loadConfigPromise;
}

export async function updateGoogleContactsSyncConfig(input: {
  enabled?: boolean;
  webhook_url?: string;
  secret_token?: string;
  name_prefix?: string;
  sync_on_web_approval?: boolean;
  regenerate_secret?: boolean;
}): Promise<{ ok: boolean; config?: GoogleContactsSyncConfig; error?: string }> {
  const current = await getGoogleContactsSyncConfig();

  let nextWebhookUrl = current.webhook_url;
  if (input.webhook_url !== undefined) {
    const check = validateAppsScriptWebhookUrl(input.webhook_url);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    nextWebhookUrl = check.normalized;
  }

  let nextSecret = current.secret_token;
  if (input.regenerate_secret) {
    nextSecret = generateSecretToken();
  } else if (input.secret_token !== undefined) {
    const cleanedSecret = String(input.secret_token || '').trim();
    if (cleanedSecret.length < 12 || cleanedSecret.length > 128) {
      return { ok: false, error: 'La clave secreta debe tener entre 12 y 128 caracteres.' };
    }
    nextSecret = cleanedSecret;
  }

  const nextEnabled = input.enabled !== undefined ? Boolean(input.enabled) : current.enabled;
  if (nextEnabled && !nextWebhookUrl) {
    return { ok: false, error: 'Pega primero la URL de tu Google Apps Script antes de activar la sincronización.' };
  }

  const nextConfig: GoogleContactsSyncConfig = {
    ...current,
    enabled: nextEnabled,
    webhook_url: nextWebhookUrl,
    name_prefix: '',
    sync_on_web_approval:
      input.sync_on_web_approval !== undefined ? Boolean(input.sync_on_web_approval) : current.sync_on_web_approval,
    secret_token: nextSecret,
    last_error:
      input.webhook_url !== undefined || input.secret_token !== undefined || input.regenerate_secret
        ? null
        : current.last_error,
  };

  await persistConfig(nextConfig);
  return { ok: true, config: nextConfig };
}

async function postToAppsScript(webhookUrl: string, payload: Record<string, any>): Promise<AppsScriptCallResult> {
  const urlCheck = validateAppsScriptWebhookUrl(webhookUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { ok: false, status: 400, error: urlCheck.error || 'URL de Apps Script inválida' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  try {
    let response = await fetch(urlCheck.normalized, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: controller.signal,
    });

    // Google Apps Script Web Apps respond with 302 -> https://script.googleusercontent.com/macros/echo?...
    let hops = 0;
    while ([301, 302, 303, 307, 308].includes(response.status) && hops < 2) {
      const location = response.headers.get('location');
      if (!location || !isAllowedRedirectTarget(location)) {
        return {
          ok: false,
          status: response.status,
          error: 'Google redirigió a un inicio de sesión. En Apps Script debes implementar con "Quién tiene acceso: Cualquier usuario".',
        };
      }
      hops += 1;
      response = await fetch(location, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
    }

    const rawText = await response.text();
    const trimmedText = rawText.trim();

    if (trimmedText.startsWith('<!DOCTYPE') || trimmedText.startsWith('<html')) {
      return {
        ok: false,
        status: response.status,
        error: 'Google devolvió una página HTML en vez de JSON. Revisa que la implementación sea "Aplicación web" con acceso para "Cualquier usuario".',
      };
    }

    let parsed: any = null;
    try {
      parsed = JSON.parse(trimmedText);
    } catch {
      return {
        ok: false,
        status: response.status,
        error: `Respuesta inesperada del script (HTTP ${response.status}).`,
      };
    }

    if (!response.ok || parsed?.ok === false) {
      return {
        ok: false,
        status: response.status,
        error: parsed?.error || `Error del script (HTTP ${response.status})`,
      };
    }

    return {
      ok: true,
      status: response.status,
      created: Boolean(parsed?.created),
      duplicate: Boolean(parsed?.duplicate),
      people_api_ready: parsed?.people_api_ready !== undefined ? Boolean(parsed.people_api_ready) : undefined,
      message: typeof parsed?.message === 'string' ? parsed.message : undefined,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, status: 504, error: 'Tiempo de espera agotado al conectar con Google Apps Script.' };
    }
    return { ok: false, status: 502, error: err?.message || 'No se pudo conectar con Google Apps Script.' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testGoogleContactsSync(options?: {
  webhook_url?: string;
  secret_token?: string;
}): Promise<AppsScriptCallResult> {
  const cfg = await getGoogleContactsSyncConfig();
  const targetUrl = options?.webhook_url !== undefined ? String(options.webhook_url).trim() : cfg.webhook_url;
  const targetSecret =
    options?.secret_token !== undefined && String(options.secret_token).trim().length >= 12
      ? String(options.secret_token).trim()
      : cfg.secret_token;
  if (!targetUrl) {
    return { ok: false, status: 400, error: 'Pega primero la URL de tu Google Apps Script.' };
  }

  const result = await postToAppsScript(targetUrl, {
    action: 'ping',
    secret: targetSecret,
  });

  if (!result.ok) {
    const updated: GoogleContactsSyncConfig = { ...cfg, last_error: result.error || 'Error de conexión' };
    await persistConfig(updated).catch(() => {});
  } else if (cfg.last_error) {
    const updated: GoogleContactsSyncConfig = { ...cfg, last_error: null };
    await persistConfig(updated).catch(() => {});
  }

  return result;
}

const knownCustomersMap = new Map<string, { name: string; phone: string; phoneLast10: string }>();
const syncedPhoneToName = new Map<string, string>();
let knownCustomersInitialized = false;
let knownCustomersInitPromise: Promise<void> | null = null;

function extractLast10(phone?: string | null): string {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  return digits.length >= 7 ? digits.slice(-10) : '';
}

export function markCustomerKnown(
  customerId?: string | null,
  phone?: string | null,
  name?: string | null
): void {
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();
  const last10 = extractLast10(cleanPhone);

  if (customerId) {
    knownCustomersMap.set(String(customerId), {
      name: cleanName,
      phone: cleanPhone,
      phoneLast10: last10,
    });
  }
  if (last10 && cleanName) {
    syncedPhoneToName.set(last10, cleanName);
  }
}

export async function ensureKnownCustomersInitialized(): Promise<void> {
  if (knownCustomersInitialized) return;
  if (knownCustomersInitPromise) return knownCustomersInitPromise;

  knownCustomersInitPromise = (async () => {
    try {
      const existing = await prisma.customer.findMany({
        select: { id: true, name: true, phone: true },
      });
      for (const c of existing) {
        markCustomerKnown(c.id, c.phone, c.name);
      }
      knownCustomersInitialized = true;
    } catch (err: any) {
      console.warn('[ContactsSync] Could not snapshot initial customers:', err?.message || err);
    } finally {
      knownCustomersInitPromise = null;
    }
  })();

  return knownCustomersInitPromise;
}

export async function syncCustomerToGoogleContacts(
  customer: {
    id?: string | null;
    name: string;
    phone: string;
    old_name?: string | null;
    old_phone?: string | null;
    customer_number?: number | null;
    gender?: string | null;
  },
  source: 'manual' | 'manual_update' | 'web_approval' | 'chats' | 'chats_update'
): Promise<void> {
  try {
    const cleanName = String(customer.name || '').trim();
    const formattedPhone = formatPhoneForGoogleContacts(customer.phone);
    const prevSnapshot = customer.id ? knownCustomersMap.get(String(customer.id)) : undefined;

    const effectiveOldName =
      customer.old_name !== undefined && customer.old_name !== null
        ? String(customer.old_name).trim()
        : prevSnapshot?.name || '';
    const rawOldPhone =
      customer.old_phone !== undefined && customer.old_phone !== null
        ? String(customer.old_phone).trim()
        : prevSnapshot?.phone || '';
    const formattedOldPhone = rawOldPhone ? formatPhoneForGoogleContacts(rawOldPhone) : '';

    if (customer.id) {
      markCustomerKnown(customer.id, customer.phone, cleanName);
    }

    const cfg = await getGoogleContactsSyncConfig();
    if (!cfg.enabled || !cfg.webhook_url) return;
    if (source === 'web_approval' && !cfg.sync_on_web_approval) return;

    if (!formattedPhone || !cleanName) return;

    const phoneKey = extractLast10(formattedPhone);
    const fullName = cleanName;

    const res = await postToAppsScript(cfg.webhook_url, {
      action: 'upsert_contact',
      secret: cfg.secret_token,
      name: fullName,
      phone: formattedPhone,
      old_name: effectiveOldName || undefined,
      old_phone: formattedOldPhone || undefined,
      customer_number: customer.customer_number ?? null,
      source,
    });

    if (res.ok) {
      const oldKey = extractLast10(formattedOldPhone);
      if (oldKey && oldKey !== phoneKey) {
        syncedPhoneToName.delete(oldKey);
      }
      if (phoneKey) {
        syncedPhoneToName.set(phoneKey, fullName);
      }
      const updated: GoogleContactsSyncConfig = {
        ...cfg,
        last_synced_at: new Date().toISOString(),
        last_synced_name: fullName,
        last_synced_phone: formattedPhone,
        last_error: null,
      };
      await persistConfig(updated).catch(() => {});
    } else {
      console.warn('[ContactsSync] Failed to sync customer:', res.error);
      const updated: GoogleContactsSyncConfig = {
        ...cfg,
        last_error: res.error || 'Error al sincronizar contacto',
      };
      await persistConfig(updated).catch(() => {});
    }
  } catch (err: any) {
    console.warn('[ContactsSync] Unexpected error syncing customer:', err?.message || err);
  }
}

/**
 * Zero-polling detector for customers inserted or updated directly in Supabase by Lubo's Chats.
 * Piggybacks on already-loaded customer lists or external sync events.
 */
export async function detectAndSyncExternalCustomers(
  preloadedCustomers?: Array<{
    id: string;
    name: string;
    phone: string;
    customer_number?: number | null;
    gender?: string | null;
    created_at?: Date | string | null;
  }>
): Promise<number> {
  try {
    const cfg = await getGoogleContactsSyncConfig();
    if (!cfg.enabled || !cfg.webhook_url) {
      if (preloadedCustomers && !knownCustomersInitialized) {
        for (const c of preloadedCustomers) {
          markCustomerKnown(c.id, c.phone, c.name);
        }
        knownCustomersInitialized = true;
      }
      return 0;
    }

    if (!knownCustomersInitialized) {
      await ensureKnownCustomersInitialized();
    }

    const list =
      preloadedCustomers ||
      (await prisma.customer.findMany({
        orderBy: { created_at: 'desc' },
        take: 40,
      }));

    const nowMs = Date.now();
    const maxAgeMs = 48 * 60 * 60 * 1000;
    const toSync: Array<{
      id: string;
      name: string;
      phone: string;
      old_name?: string;
      old_phone?: string;
      customer_number?: number | null;
      gender?: string | null;
      source: 'chats' | 'chats_update';
    }> = [];

    for (const c of list) {
      if (!c?.id) continue;
      const cleanName = String(c.name || '').trim();
      const cleanPhone = String(c.phone || '').trim();
      const last10 = extractLast10(cleanPhone);
      if (!cleanName || !last10) continue;

      const prev = knownCustomersMap.get(c.id);
      if (!prev) {
        // Newly discovered customer ID
        markCustomerKnown(c.id, cleanPhone, cleanName);

        const knownNameForPhone = syncedPhoneToName.get(last10);
        if (knownNameForPhone && knownNameForPhone === cleanName) {
          continue;
        }

        if (c.created_at) {
          const createdMs = new Date(c.created_at).getTime();
          if (!isNaN(createdMs) && nowMs - createdMs > maxAgeMs) {
            continue;
          }
        }

        toSync.push({
          id: c.id,
          name: cleanName,
          phone: cleanPhone,
          customer_number: c.customer_number,
          gender: c.gender,
          source: 'chats',
        });
      } else if (prev.name !== cleanName || prev.phoneLast10 !== last10) {
        // Existing customer whose name or phone was modified in Supabase / Lubo's Chats
        const oldName = prev.name;
        const oldPhone = prev.phone;
        markCustomerKnown(c.id, cleanPhone, cleanName);

        toSync.push({
          id: c.id,
          name: cleanName,
          phone: cleanPhone,
          old_name: oldName,
          old_phone: oldPhone,
          customer_number: c.customer_number,
          gender: c.gender,
          source: 'chats_update',
        });
      }
    }

    for (const item of toSync) {
      await syncCustomerToGoogleContacts(
        {
          id: item.id,
          name: item.name,
          phone: item.phone,
          old_name: item.old_name,
          old_phone: item.old_phone,
          customer_number: item.customer_number,
          gender: item.gender,
        },
        item.source
      );
    }

    return toSync.length;
  } catch (err: any) {
    console.warn('[ContactsSync] Error detecting external customers:', err?.message || err);
    return 0;
  }
}

function escapeCsvField(val: string): string {
  const cleaned = String(val || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .replace(/^[=+\-@]+/, '');
  if (cleaned.includes(',') || cleaned.includes('"')) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
}

function escapeVcardField(val: string): string {
  return String(val || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\;,]/g, ' ')
    .trim();
}

export async function buildGoogleContactsExport(format: 'csv' | 'vcf' = 'csv'): Promise<{
  content: string;
  mimeType: string;
  filename: string;
  count: number;
}> {
  const customers = await prisma.customer.findMany({
    orderBy: [{ created_at: 'desc' }],
  });

  // Deduplicate by last 10 phone digits (keeping the most recently created/updated record first)
  const uniqueByPhone = new Map<string, { name: string; phone: string; customer_number?: number | null }>();

  for (const c of customers) {
    const cleanName = String(c.name || '').trim();
    const formattedPhone = formatPhoneForGoogleContacts(c.phone);
    if (!cleanName || !formattedPhone) continue;
    const key = extractLast10(formattedPhone);
    if (!key) continue;

    if (!uniqueByPhone.has(key)) {
      uniqueByPhone.set(key, {
        name: cleanName,
        phone: formattedPhone,
        customer_number: c.customer_number,
      });
    }
  }

  // Sort alphabetically by name for a clean address book
  const contacts = Array.from(uniqueByPhone.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
  );

  const dateSuffix = new Date().toISOString().slice(0, 10);

  if (format === 'vcf') {
    const cards = contacts.map((c) => {
      const safeName = escapeVcardField(c.name);
      return [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${safeName}`,
        `N:;${safeName};;;`,
        `TEL;TYPE=CELL:${c.phone}`,
        'END:VCARD',
      ].join('\r\n');
    });
    return {
      content: cards.join('\r\n'),
      mimeType: 'text/vcard; charset=utf-8',
      filename: `contactos_lubos_${dateSuffix}.vcf`,
      count: contacts.length,
    };
  }

  // Official Google Contacts CSV format (UTF-8 BOM so accents import cleanly)
  const header = 'Name,Given Name,Phone 1 - Type,Phone 1 - Value';
  const rows = contacts.map((c) => {
    const safeName = escapeCsvField(c.name);
    return `${safeName},${safeName},Mobile,${c.phone}`;
  });

  return {
    content: '\uFEFF' + [header, ...rows].join('\r\n'),
    mimeType: 'text/csv; charset=utf-8',
    filename: `contactos_lubos_google_${dateSuffix}.csv`,
    count: contacts.length,
  };
}


