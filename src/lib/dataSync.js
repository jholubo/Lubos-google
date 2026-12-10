import { preloadGoogleMapsScript } from '@/lib/mapsLoader';
import { setBankLogosFromRemote } from '@/lib/bankLogos';

// Real-time synchronization service via Server-Sent Events (SSE) + BroadcastChannel
let eventSource = null;
let broadcastChannel = null;
let lastActivityTimestamp = Date.now();
let isWatchdogInitialized = false;

// Event deduplication cache: keeps track of recent event keys to prevent double-firing
const recentEventsCache = new Map();

function getEventKey(eventType, payload) {
  if (!payload) return `${eventType}`;
  if (eventType === 'location_update' || eventType === 'driver_location_changed') {
    const dId = payload.driver_id || payload.delivery_id || '';
    return `loc:${dId}:${payload.lat}:${payload.lng}:${payload.updated_at || ''}`;
  }
  if (eventType === 'viewer_location_update') {
    return `vloc:${payload.order_id || ''}:${payload.viewer_id || ''}:${payload.lat}:${payload.lng}:${payload.updated_at || ''}`;
  }
  if (payload.notification?.id) return `${eventType}:notif:${payload.notification.id}`;
  if (payload.notification?.reference) {
    return `${eventType}:ref:${payload.notification.bank || ''}-${payload.notification.reference}-${payload.notification.amount_ves || ''}`;
  }
  if (payload.id) return `${eventType}:${payload.id}`;
  if (payload.order_id) return `${eventType}:order:${payload.order_id}:${payload.action || ''}:${payload.status || ''}`;
  return `${eventType}:${JSON.stringify(payload)}`;
}

function shouldProcessEvent(eventType, payload) {
  // Always allow health pings/connected
  if (eventType === 'connected' || eventType === 'ping') return true;
  
  const key = getEventKey(eventType, payload);
  const now = Date.now();

  // Clean old entries (> 12s)
  for (const [k, ts] of recentEventsCache.entries()) {
    if (now - ts > 12000) recentEventsCache.delete(k);
  }

  if (recentEventsCache.has(key)) {
    const lastTs = recentEventsCache.get(key);
    if (now - lastTs < 5000) {
      return false; // Duplicate detected within 5 seconds!
    }
  }

  recentEventsCache.set(key, now);
  return true;
}

// Initialize BroadcastChannel for sub-millisecond cross-tab communication
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    broadcastChannel = new BroadcastChannel('lubos_app_sync');
    broadcastChannel.onmessage = (msg) => {
      if (msg.data && msg.data.event) {
        if (shouldProcessEvent(msg.data.event, msg.data.payload)) {
          dispatchLocalEvent(msg.data.event, msg.data.payload);
        }
      }
    };
  } catch (e) {
    console.warn('[dataSync] BroadcastChannel not supported or error:', e);
  }
}

function dispatchLocalEvent(eventType, payload) {
  try {
    if (eventType === 'orders_changed' || eventType === 'order_created' || eventType === 'order_updated') {
      window.dispatchEvent(new CustomEvent('lubos:orders-changed', { detail: payload }));
    }
    if (eventType === 'new_online_order') {
      window.dispatchEvent(new CustomEvent('lubos:new_online_order', { detail: payload }));
    }
    if (eventType === 'notifications_changed') {
      window.dispatchEvent(new CustomEvent('lubos:notifications-changed', { detail: payload }));
    }
    if (eventType === 'flavors_changed') {
      window.dispatchEvent(new CustomEvent('lubos:flavors-changed', { detail: payload }));
    }
    if (eventType === 'recipes_changed') {
      window.dispatchEvent(new CustomEvent('lubos:recipes-changed', { detail: payload }));
    }
    if (eventType === 'formulas_changed') {
      window.dispatchEvent(new CustomEvent('lubos:formulas-changed', { detail: payload }));
    }
    if (eventType === 'inventory_changed') {
      window.dispatchEvent(new CustomEvent('lubos:inventory-changed', { detail: payload }));
    }
    if (eventType === 'settings_changed') {
      window.dispatchEvent(new CustomEvent('lubos:settings-changed', { detail: payload }));
    }
    if (eventType === 'customers_changed') {
      window.dispatchEvent(new CustomEvent('lubos:customers-changed', { detail: payload }));
    }
    if (eventType === 'location_update' || eventType === 'driver_location_changed') {
      window.dispatchEvent(new CustomEvent('lubos:location_update', { detail: payload }));
    }
    if (eventType === 'viewer_location_update') {
      window.dispatchEvent(new CustomEvent('lubos:viewer_location_update', { detail: payload }));
    }
    if (eventType === 'pagomovil_received' || eventType === 'pagomovil_updated' || eventType === 'pagomovil_cleared' || eventType === 'pagomovil_status_changed') {
      window.dispatchEvent(new CustomEvent(`lubos:${eventType}`, { detail: payload }));
    }
    if (eventType === 'bank_logos_updated') {
      setBankLogosFromRemote(payload);
      window.dispatchEvent(new CustomEvent('lubos:bank_logos_updated', { detail: payload }));
    }
    if (eventType === 'page_visits_updated') {
      window.dispatchEvent(new CustomEvent('lubos:page-visits-updated', { detail: payload }));
    }
    if (eventType === 'team_users_updated') {
      window.dispatchEvent(new CustomEvent('lubos:team-users-updated', { detail: payload }));
    }
    window.dispatchEvent(new CustomEvent('lubos:data-updated', { detail: { event: eventType, payload } }));
  } catch (e) {
    console.warn('[dataSync] error dispatching event:', e);
  }
}

export function notifyLocalChange(eventType, payload = {}) {
  const fullPayload = typeof payload === 'object' && payload !== null ? payload : { value: payload };
  // 1. Dispatch locally in current window (preserves self: true for local optimistic updates)
  dispatchLocalEvent(eventType, fullPayload);

  // 2. Broadcast to other tabs on same device (strips self: true so other tabs know to sync)
  if (broadcastChannel) {
    try {
      const { self, ...broadcastPayload } = fullPayload;
      broadcastChannel.postMessage({ event: eventType, payload: broadcastPayload, timestamp: Date.now() });
    } catch (e) {
      console.warn('[dataSync] BroadcastChannel postMessage error:', e);
    }
  }
}

export function initDataSync() {
  if (typeof window === 'undefined') return;
  preloadGoogleMapsScript();

  const backendUrl = (typeof process !== 'undefined' && process.env?.REACT_APP_BACKEND_URL) || 
                     (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BACKEND_URL) || '';
  const eventsUrl = `${backendUrl}/api/events`;

  let hasConnectedOnce = false;
  let wasDisconnected = false;

  function connect() {
    try {
      if (eventSource) {
        try { eventSource.close(); } catch (_) {}
        eventSource = null;
      }

      eventSource = new EventSource(eventsUrl);

      eventSource.onopen = () => {
        lastActivityTimestamp = Date.now();
        if (hasConnectedOnce && wasDisconnected) {
          wasDisconnected = false;
          window.dispatchEvent(new CustomEvent('lubos:tab_visible', { detail: { timestamp: Date.now() } }));
        }
        hasConnectedOnce = true;
      };

      eventSource.onmessage = (e) => {
        try {
          lastActivityTimestamp = Date.now();
          const data = JSON.parse(e.data);
          if (data.event && data.event !== 'connected' && data.event !== 'ping') {
            if (shouldProcessEvent(data.event, data.payload)) {
              dispatchLocalEvent(data.event, data.payload);

              // Cross-tab relay: if this tab is active and got SSE, share with any background tabs immediately
              if (broadcastChannel) {
                try {
                  broadcastChannel.postMessage({ event: data.event, payload: data.payload, timestamp: Date.now() });
                } catch (_) {}
              }
            }
          }
        } catch (err) {
          console.warn('[dataSync] SSE message parse error:', err);
        }
      };

      eventSource.onerror = () => {
        wasDisconnected = true;
        // Auto-reconnect managed by EventSource browser standard, but if closed, retry
        if (eventSource && (eventSource.readyState === EventSource.CLOSED || eventSource.readyState === 2)) {
          try { eventSource.close(); } catch (_) {}
          eventSource = null;
          setTimeout(connect, 2000);
        }
      };
    } catch (err) {
      wasDisconnected = true;
      console.warn('[dataSync] SSE initialization failed:', err);
      setTimeout(connect, 4000);
    }
  }

  function ensureConnected() {
    if (!eventSource || eventSource.readyState === EventSource.CLOSED || eventSource.readyState === 2) {
      wasDisconnected = true;
      connect();
    }
  }

  if (!isWatchdogInitialized && typeof document !== 'undefined') {
    isWatchdogInitialized = true;

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        ensureConnected();
      }
    });
    window.addEventListener('online', () => {
      ensureConnected();
    });
  }

  if (!eventSource) {
    connect();
  }
}
