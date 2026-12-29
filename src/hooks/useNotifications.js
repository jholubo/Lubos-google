import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { getCaracasDateParts } from '@/lib/scheduleUtils';

const SOUND_URLS = {
  // Cash register for admin, vendor, operator (new sales & approved online orders)
  new_sale: '/caja-registradora.mp3',
  // Horn (bocina) for delivery assigned / order delivered
  new_order: '/bocina.mp3',
  order_delivered: '/bocina.mp3',
  // Lanza sound for new online orders requiring review (admins, vendors & operators)
  online_order: '/lanza.mp3',
  // PagoMovil sound for incoming payment notifications (admins, vendors & operators)
  pagomovil: '/pagomovil.mp3',
};

// Pre-loaded Audio elements (singletons) — survive component re-mounts
const audioPool = {};
function getAudio(type) {
  if (!audioPool[type]) {
    const a = new Audio(SOUND_URLS[type] || SOUND_URLS.new_order);
    a.preload = 'auto';
    a.volume = 1.0;
    // Safari: playsinline avoids fullscreen video-player takeover on iOS
    try { a.setAttribute('playsinline', ''); } catch { /* ignore */ }
    // Load explicitly (Safari can be lazy about preloading cross-origin audio)
    try { a.load(); } catch { /* ignore */ }
    audioPool[type] = a;
  }
  return audioPool[type];
}

// Audio unlock state — once unlocked, sounds play freely
let audioUnlocked = false;
// Shared AudioContext (Safari/iOS: must be created + resumed inside a user gesture)
let sharedAudioCtx = null;
function getSharedAudioContext() {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { sharedAudioCtx = new AC(); } catch { return null; }
  return sharedAudioCtx;
}

function unlockAudio() {
  if (audioUnlocked) return;
  // Never unlock or preload staff notification sounds on the public customer sales page
  if (isCustomerFacingRoute()) return;

  // Resume the shared AudioContext (required on Safari before any WebAudio can play)
  try {
    const ctx = getSharedAudioContext();
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    // Also play a silent buffer to fully unlock Safari's audio pipeline
    if (ctx) {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      try { src.start(0); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  // Try to play each mp3 silently to unlock <audio> playback on iOS/Android/Safari.
  // CRITICAL: On iOS Safari, `a.volume = 0` is ignored by the OS (volume is hardware-only).
  // `a.muted = true` MUST be used so the unlock play is 100% silent on iPhones/iPads.
  Object.keys(SOUND_URLS).forEach(t => {
    const a = getAudio(t);
    const prevVol = a.volume;
    a.muted = true;
    a.volume = 0;
    const p = a.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        a.pause();
        a.currentTime = 0;
        a.muted = false;
        a.volume = prevVol;
      }).catch(() => {
        a.muted = false;
        a.volume = prevVol;
      });
    } else {
      a.muted = false;
      a.volume = prevVol;
    }
  });
  audioUnlocked = true;
}

// Attach unlock to first user gesture (any click/touch/key). Retry until unlocked
// in case Safari's autoplay policy rejects the initial silent play or user navigates from store to app.
if (typeof document !== 'undefined') {
  const handler = () => {
    if (isCustomerFacingRoute()) return;
    unlockAudio();
    if (audioUnlocked) {
      document.removeEventListener('click', handler);
      document.removeEventListener('touchstart', handler);
      document.removeEventListener('touchend', handler);
      document.removeEventListener('keydown', handler);
    }
  };
  document.addEventListener('click', handler, { passive: true });
  document.addEventListener('touchstart', handler, { passive: true });
  document.addEventListener('touchend', handler, { passive: true });
  document.addEventListener('keydown', handler, { passive: true });
}

function isSoundEnabled() {
  try {
    return localStorage.getItem('lubos-sound-enabled') !== 'false';
  } catch {
    return true;
  }
}

// Detect if user is on public customer-facing routes (/, /pedir, /ordenar, /lubos, /rastreo, /pedido)
export function isCustomerFacingRoute() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  return (
    path === '/' ||
    path === '/lubos' ||
    path.startsWith('/lubos/') ||
    path === '/pedir' ||
    path.startsWith('/pedir/') ||
    path === '/ordenar' ||
    path.startsWith('/ordenar/') ||
    path === '/rastreo' ||
    path.startsWith('/rastreo/') ||
    path === '/pedido' ||
    path.startsWith('/pedido/')
  );
}

/**
 * Returns true if an order or notification refers to an order scheduled for
 * tomorrow or any later calendar day in Venezuela time (America/Caracas, UTC-4).
 * Orders for today or without a future scheduled date return false.
 */
export function isOrderScheduledForFutureVeDay(target, referenceDate = new Date()) {
  if (!target) return false;
  if (typeof target === 'object' && target.is_future_scheduled === true) {
    return true;
  }

  let rawSchedule = null;
  if (typeof target === 'string' || target instanceof Date) {
    rawSchedule = target;
  } else if (typeof target === 'object') {
    rawSchedule =
      target.order_scheduled_for ||
      target.scheduled_for ||
      target.order?.scheduled_for ||
      target.scheduled_date ||
      null;

    if (!rawSchedule) {
      const qd = String(target.quote_description || target.order?.quote_description || '');
      const notes = String(target.notes || target.order?.notes || '');
      const msg = String(target.message || '');
      const combined = `${qd}\n${notes}\n${msg}`;
      const match = combined.match(/(?:PROGRAMADO|Programado)\s*:\s*(\d{4}-\d{2}-\d{2})/);
      if (match && match[1]) {
        rawSchedule = match[1];
      }
    }
  }

  if (!rawSchedule) return false;

  let schedDateStr = '';
  if (typeof rawSchedule === 'string') {
    const trimmed = rawSchedule.trim();
    if (!trimmed) return false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      schedDateStr = trimmed;
    } else if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(trimmed)) {
      schedDateStr = trimmed.slice(0, 10);
    } else {
      schedDateStr = getCaracasDateParts(trimmed)?.dateStr || '';
    }
  } else {
    schedDateStr = getCaracasDateParts(rawSchedule)?.dateStr || '';
  }

  const todayVeStr = getCaracasDateParts(referenceDate)?.dateStr || '';
  if (!schedDateStr || !todayVeStr) return false;
  return schedDateStr > todayVeStr;
}

// Simplify internal notification texts to be concise and minimal
export function simplifyNotificationText(message, type) {
  if (!message || typeof message !== 'string') return '';
  const trimmed = message.trim();

  // "El pedido 1042 (Maria Perez) ha sido entregado por Carlos" -> "Pedido #1042 entregado"
  const deliveredMatch = trimmed.match(/pedido\s+(\d+|[A-Z0-9-]+).*?ha sido entregado/i);
  if (deliveredMatch) {
    return `Pedido #${deliveredMatch[1]} entregado`;
  }
  if (/ha sido entregado/i.test(trimmed)) {
    return 'Pedido entregado';
  }

  // "Carlos revirtió el pedido 1042..." -> "Pedido #1042 revertido"
  const revertMatch = trimmed.match(/revirti[oó]\s+el\s+pedido\s+(\d+|[A-Z0-9-]+)/i);
  if (revertMatch) {
    return `Pedido #${revertMatch[1]} revertido`;
  }

  // "Carlos cobro el pedido 1042..." -> "Pedido #1042 pagado"
  const paidMatch = trimmed.match(/cobro\s+el\s+pedido\s+(\d+|[A-Z0-9-]+)/i);
  if (paidMatch) {
    return `Pedido #${paidMatch[1]} pagado`;
  }

  // "Nuevo pedido disponible 1042..." -> "Pedido #1042 disponible"
  const availableMatch = trimmed.match(/Nuevo pedido disponible\s+(\d+|[A-Z0-9-]+)/i);
  if (availableMatch) {
    return `Pedido #${availableMatch[1]} disponible`;
  }

  // "Nuevo pedido asignado: 1042..." -> "Pedido #1042 asignado"
  const assignedMatch = trimmed.match(/Nuevo pedido asignado:\s*(\d+|[A-Z0-9-]+)/i);
  if (assignedMatch) {
    return `Pedido #${assignedMatch[1]} asignado`;
  }

  // "Carlos libero el pedido 1042..." -> "Pedido #1042 liberado"
  const releasedMatch = trimmed.match(/libero\s+el\s+pedido\s+(\d+|[A-Z0-9-]+)/i);
  if (releasedMatch) {
    return `Pedido #${releasedMatch[1]} liberado`;
  }

  // "Nuevo pedido en línea de Maria (1042) - $15" -> "Nuevo pedido online (#1042)"
  const onlineMatch = trimmed.match(/Nuevo pedido en l[ií]nea.*?(\d+|[A-Z0-9-]+)/i);
  if (onlineMatch) {
    return `Nuevo pedido online #${onlineMatch[1]}`;
  }

  // If text is still longer than 55 chars, trim smoothly
  if (trimmed.length > 55) {
    return trimmed.slice(0, 52) + '…';
  }

  return trimmed;
}

// Global guard: prevents the same sound from playing multiple times when the hook
// is mounted by several components in parallel (Layout + Dashboard) for the same event.
const recentlyPlayed = { key: null, ts: 0 };
function shouldPlay(notifIds, type) {
  // Key = sorted ids + type. If same key fired in the last 3 seconds, skip.
  const key = type + ':' + [...notifIds].sort().join(',');
  const now = Date.now();
  if (recentlyPlayed.key === key && now - recentlyPlayed.ts < 3000) {
    return false;
  }
  recentlyPlayed.key = key;
  recentlyPlayed.ts = now;
  return true;
}

function playSynthBell() {
  if (!isSoundEnabled()) return;
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    // Safari: ensure context is not suspended (needs a prior user gesture to allow resume)
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try { ctx.resume(); } catch { /* ignore */ }
    }
    const now = ctx.currentTime;
    // Two short bell tones (E6 then C6) to evoke a "piiin" ring.
    const tones = [
      { freq: 1318.5, start: 0,    dur: 0.6 },
      { freq: 1046.5, start: 0.18, dur: 0.7 },
    ];
    tones.forEach(t => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, now + t.start);
      gain.gain.setValueAtTime(0.0001, now + t.start);
      gain.gain.exponentialRampToValueAtTime(0.45, now + t.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + t.start);
      osc.stop(now + t.start + t.dur + 0.05);
    });
  } catch (e) {
    console.warn('[notif] synth bell error:', e?.message || e);
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([120, 60, 120]);
  } catch { /* not supported */ }
}

// WebAudio synth fallback for the "cash register" / "horn" sound when the MP3 fails
// (e.g. Safari blocks cross-origin autoplay). Distinct tone per type so admin/vendor
// can still tell events apart even if the CDN mp3 doesn't play.
function playSynthFallback(type) {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try { ctx.resume(); } catch { /* ignore */ }
    }
    const now = ctx.currentTime;
    if (type === 'online_order') {
      // Super Mario coin chime synth fallback (B5 -> E6)
      const tones = [
        { freq: 987.77, start: 0, dur: 0.08, type: 'sine' },
        { freq: 1318.51, start: 0.08, dur: 0.35, type: 'sine' },
      ];
      tones.forEach(t => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = t.type;
        osc.frequency.setValueAtTime(t.freq, now + t.start);
        gain.gain.setValueAtTime(0.0001, now + t.start);
        gain.gain.exponentialRampToValueAtTime(0.40, now + t.start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + t.start);
        osc.stop(now + t.start + t.dur + 0.05);
      });
      return;
    }

    if (type === 'new_sale') {
      // Classic mechanical cash register ("Ka-Ching!"):
      // 1) Quick metallic latch click/drawer slide (t = 0..0.07s)
      // 2) Crisp brass bell strike + harmonic overtone ring (t = 0.08..0.85s)
      const latchOsc = ctx.createOscillator();
      const latchGain = ctx.createGain();
      latchOsc.type = 'triangle';
      latchOsc.frequency.setValueAtTime(320, now);
      latchOsc.frequency.exponentialRampToValueAtTime(780, now + 0.055);
      latchGain.gain.setValueAtTime(0.0001, now);
      latchGain.gain.linearRampToValueAtTime(0.28, now + 0.008);
      latchGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      latchOsc.connect(latchGain).connect(ctx.destination);
      latchOsc.start(now);
      latchOsc.stop(now + 0.07);

      const bellTones = [
        { freq: 2093.0, peak: 0.42, start: 0.075, dur: 0.75, type: 'sine' },     // C7 primary bell
        { freq: 2637.02, peak: 0.30, start: 0.085, dur: 0.68, type: 'sine' },    // E7 bright chime
        { freq: 3135.96, peak: 0.22, start: 0.09, dur: 0.60, type: 'sine' },     // G7 metallic harmonic
        { freq: 4186.01, peak: 0.14, start: 0.09, dur: 0.45, type: 'triangle' }, // C8 shimmer
      ];
      bellTones.forEach(t => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = t.type;
        osc.frequency.setValueAtTime(t.freq, now + t.start);
        gain.gain.setValueAtTime(0.0001, now + t.start);
        gain.gain.linearRampToValueAtTime(t.peak, now + t.start + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + t.start);
        osc.stop(now + t.start + t.dur + 0.05);
      });
      return;
    }

    // Motorcycle horn ("Beep-Beep!"): dual-tone resonant horn (F4 + A4) in two brisk blasts
    const hornBlasts = [
      { start: 0.0, dur: 0.16 },
      { start: 0.21, dur: 0.24 },
    ];
    hornBlasts.forEach(b => {
      [349.23, 440.0, 698.46].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === 2 ? 'triangle' : 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + b.start);
        const peak = idx === 0 ? 0.22 : idx === 1 ? 0.20 : 0.08;
        gain.gain.setValueAtTime(0.0001, now + b.start);
        gain.gain.linearRampToValueAtTime(peak, now + b.start + 0.012);
        gain.gain.setValueAtTime(peak * 0.9, now + b.start + b.dur - 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + b.start + b.dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + b.start);
        osc.stop(now + b.start + b.dur + 0.03);
      });
    });
  } catch (e) {
    console.warn('[notif] synth fallback error:', e?.message || e);
  }
}

function getCurrentRole() {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    return JSON.parse(raw).role || null;
  } catch { return null; }
}

function playSound(type) {
  if (isCustomerFacingRoute()) return;
  if (!isSoundEnabled()) return;
  let mp3Failed = false;
  try {
    const audio = getAudio(type);
    audio.muted = false;
    audio.volume = 1.0;
    audio.currentTime = 0;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(e => {
        console.warn('[notif] audio play blocked, using synth fallback:', e?.message || e);
        mp3Failed = true;
        playSynthFallback(type);
      });
    }
  } catch (e) {
    console.warn('[notif] audio error, using synth fallback:', e?.message || e);
    mp3Failed = true;
    playSynthFallback(type);
  }

  // Vibration for mobile devices when sound might not be audible (pocket)
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      const pattern = type === 'online_order'
        ? [150, 80, 150, 80, 250] // Mario coin jump rhythm
        : type === 'new_order'
        ? [400, 150, 400, 150, 400]
        : [200, 100, 200];
      navigator.vibrate(pattern);
    }
  } catch { /* not supported */ }
}

// Global set to track already displayed toasts by notification ID
const displayedToastIds = new Set();

// Cache to prevent duplicate sounds for the same order across components/SSE/notifications
const recentMarioSounds = new Map();
const recentCashRegisterSounds = new Map();
const recentDeliveredSounds = new Map();

function isStaffRole(role) {
  return role === 'admin' || role === 'operador' || role === 'vendedor';
}

export function playOnlineOrderMarioSound(orderId = 'generic') {
  if (isCustomerFacingRoute()) return;
  if (!isSoundEnabled()) return;

  const role = getCurrentRole();
  if (!isStaffRole(role)) return;

  const now = Date.now();
  const key = String(orderId || 'generic');
  const lastTs = recentMarioSounds.get(key) || 0;
  if (now - lastTs < 5000) {
    return; // Already played for this order within 5s
  }
  recentMarioSounds.set(key, now);

  // Clean old entries (> 30s)
  for (const [k, ts] of recentMarioSounds.entries()) {
    if (now - ts > 30000) recentMarioSounds.delete(k);
  }

  playSound('online_order');
}

export const playOnlineOrderLanzaSound = playOnlineOrderMarioSound;

export function playCashRegisterSound(orderId = 'generic') {
  if (isCustomerFacingRoute()) return;
  if (!isSoundEnabled()) return;

  const role = getCurrentRole();
  if (!isStaffRole(role)) return;

  const now = Date.now();
  const key = String(orderId || 'generic');
  const lastTs = recentCashRegisterSounds.get(key) || 0;
  if (now - lastTs < 5000) {
    return; // Already played for this order within 5s
  }
  recentCashRegisterSounds.set(key, now);

  for (const [k, ts] of recentCashRegisterSounds.entries()) {
    if (now - ts > 30000) recentCashRegisterSounds.delete(k);
  }

  playSound('new_sale');
}

export function playOrderDeliveredSound(orderId = 'generic') {
  if (isCustomerFacingRoute()) return;
  if (!isSoundEnabled()) return;

  const role = getCurrentRole();
  if (!isStaffRole(role)) return;

  const now = Date.now();
  const key = String(orderId || 'generic');
  const lastTs = recentDeliveredSounds.get(key) || 0;
  if (now - lastTs < 5000) {
    return;
  }
  recentDeliveredSounds.set(key, now);

  for (const [k, ts] of recentDeliveredSounds.entries()) {
    if (now - ts > 30000) recentDeliveredSounds.delete(k);
  }

  playSound('order_delivered');
}

// Public helper for components to trigger sounds on explicit user actions
// (e.g. cash register when admin/vendor/operator creates or approves an order).
export function playNotificationSound(type, orderId) {
  if (type === 'new_sale' && orderId) {
    playCashRegisterSound(orderId);
    return;
  }
  if (type === 'online_order') {
    playOnlineOrderMarioSound(orderId);
    return;
  }
  playSound(type);
}

const NotificationContext = createContext({
  notifications: [],
  unreadCount: 0,
  markRead: async () => {},
  markAllRead: async () => {},
  refresh: async () => {},
});

export function NotificationProvider({ children }) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const knownIdsRef = useRef(null);

  const processNotificationsList = useCallback((data) => {
    if (!Array.isArray(data)) return;
    setNotifications(data);
    const newUnreadCount = data.filter(n => !n.read).length;
    setUnreadCount(newUnreadCount);

    const currentIds = new Set(data.map(n => n.id));

    if (knownIdsRef.current === null) {
      // On initial load, mark all existing notification IDs as known so they don't trigger toast/audio
      data.forEach(n => displayedToastIds.add(n.id));
      knownIdsRef.current = currentIds;
      return;
    }

    // Detect truly new unread notifications that haven't been toasted yet
    const newOnes = data.filter(n => !knownIdsRef.current.has(n.id) && !n.read && !displayedToastIds.has(n.id));

    if (newOnes.length > 0) {
      // En la pantalla /mapaentregas (sala de entregas / monitor TV), silenciar toasts visuales
      const isDeliveryRoom = typeof window !== 'undefined' && (
        window.location.pathname.startsWith('/mapaentregas') ||
        window.location.pathname.startsWith('/mapa-entregas') ||
        window.location.pathname.startsWith('/salaentregas')
      );

      // Toast elegante en vivo con ID único para prevenir duplicados en Sonner (solo si no es /mapaentregas ni página de cliente)
      newOnes.forEach(n => {
        displayedToastIds.add(n.id);
        if (!isDeliveryRoom && !isCustomerFacingRoute() && n.message) {
          const shortMsg = simplifyNotificationText(n.message, n.type);
          const opts = { id: `notif-${n.id}` };
          if (n.type === 'order_delivered' || n.type === 'order_paid' || n.type === 'new_sale') {
            toast.success(shortMsg, opts);
          } else if (n.type === 'order_reverted') {
            toast.error(shortMsg, opts);
          } else if (n.type === 'order_available_for_delivery' || n.type === 'order_assigned' || n.type === 'order_released') {
            toast.info(shortMsg, opts);
          } else {
            toast(shortMsg, opts);
          }
        }
      });

      const types = new Set(newOnes.map(n => n.type));

      // Sonido lanza.mp3 para pedidos online que entran en esperando por revisión (solo si salen HOY o sin fecha futura)
      const role = getCurrentRole();
      const isAdminOrVendor = isStaffRole(role);
      if (types.has('online_order') && isAdminOrVendor) {
        const onlineNotifs = newOnes.filter(
          n => n.type === 'online_order' && !isOrderScheduledForFutureVeDay(n)
        );
        onlineNotifs.forEach(n => {
          playOnlineOrderMarioSound(n.order_id || n.id);
        });
      }

      // Caja registradora cuando se crea un pedido o se aprueba un pedido de la web de ventas (solo si salen HOY o sin fecha futura)
      if ((types.has('order_paid') || types.has('new_sale')) && isAdminOrVendor) {
        const saleNotifs = newOnes.filter(
          n => (n.type === 'order_paid' || n.type === 'new_sale') && !isOrderScheduledForFutureVeDay(n)
        );
        saleNotifs.forEach(n => {
          playCashRegisterSound(n.order_id || n.id);
        });
      }
      // Bocina de moto al recibir notificación de pedido entregado (admin, vendedores y operadores)
      if (types.has('order_delivered') && isAdminOrVendor) {
        const deliveredNotifs = newOnes.filter(n => n.type === 'order_delivered');
        deliveredNotifs.forEach(n => {
          playOrderDeliveredSound(n.order_id || n.id);
        });
      }
      // Campanita (piin) cuando un pedido entra a "Disponibles" — solo para repartidores (silenciada para fechas futuras).
      if (role === 'delivery') {
        const bellNotifs = newOnes.filter(
          n =>
            (n.type === 'order_available_for_delivery' || n.type === 'order_released') &&
            !isOrderScheduledForFutureVeDay(n)
        );
        if (bellNotifs.length > 0 && shouldPlay(bellNotifs.map(n => n.id), 'bell')) {
          const freeFlag = typeof window !== 'undefined' && window.__lubosDeliveryFree;
          if (freeFlag) {
            playSound('new_sale');
          } else {
            playSynthBell();
          }
        }
      }
    }

    knownIdsRef.current = currentIds;
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (isCustomerFacingRoute()) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      if (!token) return;

      const { data } = await api.get('/notifications');
      processNotificationsList(data);
    } catch (e) {
      console.warn('[useNotifications] fetch failed:', e?.message || e);
    }
  }, [processNotificationsList]);

  useEffect(() => {
    const path = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
    const isDeliveryRoom =
      path.startsWith('/mapaentregas') ||
      path.startsWith('/mapa-entregas') ||
      path.startsWith('/salaentregas');

    if (!isDeliveryRoom && !isCustomerFacingRoute()) {
      fetchNotifications();
    }

    const onBootstrap = (e) => {
      if (Array.isArray(e.detail?.notifications)) {
        processNotificationsList(e.detail.notifications);
      }
    };

    const onNewOnlineOrder = (e) => {
      const order = e?.detail;
      if (!order) return;
      const role = getCurrentRole();
      if (!isStaffRole(role)) return;
      const orderId = order.order_id || order.id || 'online_order';
      if (!isOrderScheduledForFutureVeDay(order)) {
        playOnlineOrderMarioSound(orderId);
      }
      if (!isCustomerFacingRoute()) {
        const orderNum = order.order_number || '';
        const custName = order.customer_name ? ` (${order.customer_name})` : '';
        toast.info(`Nuevo pedido online #${orderNum}${custName} esperando por revisión`, {
          id: `new-online-${orderId}`,
          duration: 6000,
        });
      }
    };

    const onOrdersChanged = (e) => {
      const detail = e?.detail;
      if (!detail) return;
      const role = getCurrentRole();
      if (!isStaffRole(role) || isCustomerFacingRoute()) return;

      const order = detail.order;
      const orderId = detail.order_id || order?.id;
      const action = detail.action;
      const isQuote = Boolean(detail.is_quote || order?.is_quote || order?.status === 'cotizacion');
      const isFutureScheduled =
        isOrderScheduledForFutureVeDay(detail) || isOrderScheduledForFutureVeDay(order);

      // 1) Pedido creado por vendedor, operador, administrador o desde Lubo's Chats (no cotización, no online sin aprobar, y solo si sale HOY o sin fecha futura)
      if (action === 'create' && !detail.is_online && !isQuote && order?.status !== 'sin_pagar' && (order || orderId)) {
        if (!isFutureScheduled) {
          playCashRegisterSound(orderId || order?.order_number || 'created');
        }
      }
      // 2) Cotización convertida en pedido firme (solo si sale HOY o sin fecha futura)
      else if (action === 'convert_quote' && !isQuote && (orderId || order?.order_number)) {
        if (!isFutureScheduled) {
          playCashRegisterSound(orderId || order?.order_number);
        }
      }
      // 3) Pedido creado en la web de ventas que estaba en esperando por revisión ('sin_pagar') y fue aprobado ('pendiente') (solo si sale HOY o sin fecha futura)
      else if (action === 'status_change' && detail.previous_status === 'sin_pagar' && detail.status === 'pendiente') {
        if (!isFutureScheduled) {
          playCashRegisterSound(orderId || order?.order_number || 'approved');
        }
      }
      // 4) Pedido entregado -> bocina de moto
      else if (action === 'status_change' && detail.status === 'entregado' && detail.previous_status && detail.previous_status !== 'entregado') {
        playOrderDeliveredSound(orderId || order?.order_number || 'delivered');
      }
    };

    window.addEventListener('lubos:new_online_order', onNewOnlineOrder);
    window.addEventListener('lubos:orders-changed', onOrdersChanged);
    window.addEventListener('lubos:orders_changed', onOrdersChanged);
    window.addEventListener('lubos:bootstrap-ready', onBootstrap);
    window.addEventListener('lubos:tab_visible', fetchNotifications);
    window.addEventListener('lubos:notifications-changed', fetchNotifications);
    return () => {
      window.removeEventListener('lubos:new_online_order', onNewOnlineOrder);
      window.removeEventListener('lubos:orders-changed', onOrdersChanged);
      window.removeEventListener('lubos:orders_changed', onOrdersChanged);
      window.removeEventListener('lubos:bootstrap-ready', onBootstrap);
      window.removeEventListener('lubos:tab_visible', fetchNotifications);
      window.removeEventListener('lubos:notifications-changed', fetchNotifications);
    };
  }, [fetchNotifications, processNotificationsList]);

  const markRead = useCallback(async (id) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      fetchNotifications();
    } catch (e) {
      console.warn('[markRead] failed:', e?.message || e);
    }
  }, [fetchNotifications]);

  const markAllRead = useCallback(async () => {
    try {
      await api.patch('/notifications/read-all');
      fetchNotifications();
    } catch (e) {
      console.warn('[markAllRead] failed:', e?.message || e);
    }
  }, [fetchNotifications]);

  const value = {
    notifications,
    unreadCount,
    markRead,
    markAllRead,
    refresh: fetchNotifications,
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  return context;
}
