import { createClient, SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';

let supabaseClient: SupabaseClient | null = null;
let lastConfiguredKey = '';
let bucketEnsured = false;
let bucketEnsurePromise: Promise<boolean> | null = null;

// Cache en memoria para evitar subir dos veces la misma imagen Base64 (0 consultas repetidas)
const uploadedHashCache = new Map<string, string>();

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
};

export function resolveSupabaseUrl(): string {
  const explicitUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  if (explicitUrl) {
    return explicitUrl.replace(/\/+$/, '');
  }
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const directMatch = dbUrl.match(/db\.([a-z0-9-]+)\.supabase\.co/i);
  if (directMatch && directMatch[1]) {
    return `https://${directMatch[1]}.supabase.co`;
  }
  const poolerMatch = dbUrl.match(/\/\/postgres\.([a-z0-9-]+):[^@]*@[^/]*\.pooler\.supabase\.com/i);
  if (poolerMatch && poolerMatch[1]) {
    return `https://${poolerMatch[1]}.supabase.co`;
  }
  return '';
}

export function getSupabaseBucketName(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'lubos-media').trim() || 'lubos-media';
}

export function isSupabaseStorageConfigured(): boolean {
  const url = resolveSupabaseUrl();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return Boolean(url && key);
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const url = resolveSupabaseUrl();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    return null;
  }
  const configSig = `${url}|${key}`;
  if (!supabaseClient || lastConfiguredKey !== configSig) {
    supabaseClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    lastConfiguredKey = configSig;
    bucketEnsured = false;
  }
  return supabaseClient;
}

async function ensurePublicStorageBucket(client: SupabaseClient, bucketName: string): Promise<boolean> {
  if (bucketEnsured) return true;
  if (bucketEnsurePromise) return bucketEnsurePromise;

  bucketEnsurePromise = (async () => {
    try {
      const { data: existing, error: getErr } = await client.storage.getBucket(bucketName);
      if (getErr || !existing) {
        const { error: createErr } = await client.storage.createBucket(bucketName, {
          public: true,
          fileSizeLimit: 15 * 1024 * 1024, // 15 MB
        });
        if (createErr && !String(createErr.message || '').toLowerCase().includes('already exists')) {
          console.warn(`[SupabaseStorage] No se pudo crear el bucket "${bucketName}":`, createErr.message);
          return false;
        }
      } else if (!existing.public) {
        await client.storage.updateBucket(bucketName, { public: true });
      }
      bucketEnsured = true;
      return true;
    } catch (err: any) {
      console.warn('[SupabaseStorage] Error verificando bucket:', err?.message || err);
      return false;
    } finally {
      bucketEnsurePromise = null;
    }
  })();

  return bucketEnsurePromise;
}

export function isBase64ImageString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.startsWith('data:image/') && trimmed.includes(';base64,');
}

function sanitizePathSegment(segment: string, fallback = 'img'): string {
  const cleaned = String(segment || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

/**
 * Recibe una cadena (Base64 o URL existente).
 * - Si ya es una URL (https://..., /...) o null/vacía, la devuelve intacta sin hacer peticiones.
 * - Si es una imagen Base64 (data:image/...;base64,...) y Supabase Storage está configurado,
 *   la sube al bucket público y devuelve únicamente la URL pública.
 * - Si Supabase Storage no está configurado o falla la red, conserva el Base64 original como respaldo seguro.
 */
export async function uploadBase64ToSupabaseStorage(
  value: string | null | undefined,
  folder = 'general',
  filenamePrefix = 'image'
): Promise<string | null | undefined> {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;

  const trimmed = value.trim();
  if (!trimmed || !isBase64ImageString(trimmed)) {
    // Ya es una URL pública, ruta relativa o cadena vacía -> devolver sin cambios
    return trimmed;
  }

  const client = getSupabaseAdminClient();
  if (!client) {
    // Fallback transparente a Base64 si aún no se han configurado SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
    return trimmed;
  }

  const matches = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (!matches || !matches[1] || !matches[2]) {
    return trimmed;
  }

  const mimeType = matches[1].toLowerCase();
  const base64Payload = matches[2].replace(/\s+/g, '');
  const ext = MIME_TO_EXT[mimeType] || mimeType.replace('image/', '').replace(/[^a-z0-9]/g, '') || 'jpg';

  const safeFolder = sanitizePathSegment(folder, 'general');
  const safePrefix = sanitizePathSegment(filenamePrefix, 'image');
  const contentHash = crypto.createHash('sha256').update(base64Payload).digest('hex').slice(0, 24);
  const cacheKey = `${safeFolder}/${safePrefix}-${contentHash}.${ext}`;

  const cachedUrl = uploadedHashCache.get(cacheKey);
  if (cachedUrl) {
    return cachedUrl;
  }

  try {
    const bucketName = getSupabaseBucketName();
    await ensurePublicStorageBucket(client, bucketName);

    const buffer = Buffer.from(base64Payload, 'base64');
    const { error: uploadErr } = await client.storage.from(bucketName).upload(cacheKey, buffer, {
      contentType: mimeType,
      upsert: true,
      cacheControl: '31536000',
    });

    if (uploadErr) {
      console.warn(`[SupabaseStorage] Error subiendo ${cacheKey}:`, uploadErr.message);
      return trimmed;
    }

    const { data: pubData } = client.storage.from(bucketName).getPublicUrl(cacheKey);
    if (pubData?.publicUrl) {
      uploadedHashCache.set(cacheKey, pubData.publicUrl);
      if (uploadedHashCache.size > 2000) {
        const firstKey = uploadedHashCache.keys().next().value;
        if (firstKey) uploadedHashCache.delete(firstKey);
      }
      return pubData.publicUrl;
    }
  } catch (err: any) {
    console.warn(`[SupabaseStorage] Excepción subiendo imagen (${cacheKey}):`, err?.message || err);
  }

  return trimmed;
}

/**
 * Recorre recursivamente cualquier objeto o arreglo JSON (ej. sales_web_config o bank_logos),
 * detecta cualquier cadena Base64 data:image/..., la sube a Supabase Storage y la reemplaza
 * por su URL pública manteniendo intactas las URLs existentes o cualquier otro dato.
 */
export async function uploadNestedBase64Images<T>(
  input: T,
  folder = 'sales-web',
  keyHint = 'item'
): Promise<{ value: T; uploadedCount: number }> {
  let uploadedCount = 0;

  async function walk(node: any, currentHint: string): Promise<any> {
    if (node === null || node === undefined) return node;

    if (typeof node === 'string') {
      if (isBase64ImageString(node)) {
        const uploaded = await uploadBase64ToSupabaseStorage(node, folder, currentHint);
        if (uploaded && uploaded !== node) {
          uploadedCount++;
        }
        return uploaded;
      }
      return node;
    }

    if (Array.isArray(node)) {
      const results = [];
      for (let i = 0; i < node.length; i++) {
        results.push(await walk(node[i], `${currentHint}-${i}`));
      }
      return results;
    }

    if (typeof node === 'object') {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(node)) {
        const nextHint = k === 'image' || k === 'web_images' ? currentHint : `${currentHint}-${k}`;
        out[k] = await walk(v, nextHint);
      }
      return out;
    }

    return node;
  }

  const transformed = await walk(input, keyHint);
  return { value: transformed as T, uploadedCount };
}
