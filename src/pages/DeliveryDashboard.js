import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import api, { formatUSD, formatDeliveryUSD } from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import { getStoredCentralPoint, syncCentralPointWithBackend } from '@/lib/centralPoint';
import { notifyLocalChange } from '@/lib/dataSync';
import { useNotifications } from '@/hooks/useNotifications';
import usePushSubscription from '@/hooks/usePushSubscription';
import DeliveryMap from '@/components/DeliveryMap';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MessageCircle, MapPin, Check, Truck, Package, BarChart3, Undo2, DollarSign, CheckCircle2, Clock, Calendar, TrendingUp, Phone, ChevronDown, ChevronUp, ShoppingBag, Cake, Hourglass, LogOut, Volume2, VolumeX, Menu, X, Navigation, ExternalLink, Globe, FileText, Pencil, Info, UserRound } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { formatScheduledDate, getCalendarDayDiff, formatTimeCaracas, isWebOrder } from '@/lib/scheduleUtils';

const statusColors = {
  pendiente: 'bg-[#C27A29]/15 text-[#C27A29]',
  en_camino: 'bg-blue-100 text-blue-700',
  entregado: 'bg-[#3F634A]/15 text-[#3F634A]',
  cancelado: 'bg-red-100 text-red-700',
};
const statusLabels = { pendiente: 'Pendiente', en_camino: 'En Camino', entregado: 'Entregado', cancelado: 'Cancelado' };

// Build the maps URL the delivery opens for navigation. Priority:
//  1) Exact numeric coordinates (`order.lat, order.lng`) -> drops a fixed coordinate pin
//     so Google Maps never snaps to another business/place with a similar name.
//  2) Coordinates extracted from `delivery_address` (for legacy orders).
//  3) Direct URL or text search fallback only when no numeric coordinates exist.
function buildMapsHref(order) {
  if (!order) return null;
  if (
    order.lat != null &&
    order.lng != null &&
    !isNaN(Number(order.lat)) &&
    !isNaN(Number(order.lng))
  ) {
    return `https://www.google.com/maps?q=${Number(order.lat)},${Number(order.lng)}`;
  }
  const addr = String(order.delivery_address || '').trim();
  if (addr) {
    const all3d4d = [...addr.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
    if (all3d4d.length > 0) {
      const last = all3d4d[all3d4d.length - 1];
      return `https://www.google.com/maps?q=${last[1]},${last[2]}`;
    }
    const mq = addr.match(/[?&](?:q|query|ll|center|destination)=(-?\d+\.\d+)\s*(?:,|%2C)\s*(-?\d+\.\d+)/i);
    if (mq) return `https://www.google.com/maps?q=${mq[1]},${mq[2]}`;
    const mPath = addr.match(/\/maps\/(?:search|place|dir\/[^/]*)\/\s*(-?\d+\.\d+)\s*(?:,|%2C|\+|\s)\s*\+?(-?\d+\.\d+)/i);
    if (mPath) return `https://www.google.com/maps?q=${mPath[1]},${mPath[2]}`;
    const mAt = addr.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (mAt) return `https://www.google.com/maps?q=${mAt[1]},${mAt[2]}`;
    const mRaw = addr.match(/(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/);
    if (mRaw) return `https://www.google.com/maps?q=${mRaw[1]},${mRaw[2]}`;
    const urlMatch = addr.match(/https?:\/\/[^\s)]+/);
    if (urlMatch) return urlMatch[0];
    if (addr !== 'Ubicación GPS fijada en mapa') {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
    }
  }
  return null;
}

function isCoordinateOrUrlGarbage(str) {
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

const FRONTEND_HUMAN_REF_REGEX = /\b(?:frente\s+a|frente\s+al|frente\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]|diagonal\s+a|diagonal\s+al|diagonal\s+la|al\s+lado\s+de|entrando\s+por|cerca\s+de|detr[aá]s\s+de|pasando\s+el|pasando\s+la|casa\s+#?[A-Za-z0-9-]+|apto\.?\s+[A-Za-z0-9-]+|apartamento\s+[A-Za-z0-9-]+|piso\s+\d+|port[oó]n\b|reja\b|estacionamiento\b|exactamente\s+en)\b/i;

function cleanLocationAddressText(raw) {
  if (!raw) return '';
  const urlRegex = /https?:\/\/[^\s)"'<>]+|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\/[^\s)"'<>]+/gi;
  return String(raw)
    .trim()
    .replace(urlRegex, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isPlaceholderLocationText(text) {
  return !text || /^(?:Ubicaci[oó]n GPS(?:\s+fijada en mapa)?|Ubicaci[oó]n guardada|Delivery|Pickup(?:\s+en\s+tienda)?|Venta\s+en\s+tienda|Retiro\s+en\s+tienda)$/i.test(text);
}

export function extractDeliveryReference(address, quoteDesc) {
  if (!address) return '';
  const cleaned = cleanLocationAddressText(address);
  if (isPlaceholderLocationText(cleaned) || isCoordinateOrUrlGarbage(cleaned)) {
    return '';
  }

  const hasGeocodedSuffix = /,\s*(?:Maracay(?:\s+\d{4})?|(?:Estado\s+)?Aragua(?:\s+\d{4})?|Parroquia\s+[^,]+|Municipio\s+[^,]+|Venezuela)\.?$/i.test(cleaned);
  if (!hasGeocodedSuffix && FRONTEND_HUMAN_REF_REGEX.test(cleaned)) {
    return '';
  }

  if (quoteDesc && String(quoteDesc).includes('DIR_REF:')) {
    const m = String(quoteDesc).match(/DIR_REF:([^|]*)/);
    const dirRef = cleanLocationAddressText(m?.[1] || '');
    if (dirRef && dirRef.toLowerCase() === cleaned.toLowerCase() && !hasGeocodedSuffix) {
      return '';
    }
  }

  let out = cleaned
    .replace(/^[2-9CFGHJMPQRVWX]{4}(?:\+|\s+)[2-9CFGHJMPQRVWX]{2,3}\s+/i, '')
    .replace(/\b(?:Urbanizaci[oó]n|Urb\.)\s+/gi, 'Urb ')
    .replace(/\bUrbanizaci[oó]n\b/gi, 'Urb')
    .replace(/(?:,\s*(?:Avenida|Av\.?|Calle|C\.|Carrera|Autopista|Carretera)\s+[^,]+)+/gi, '')
    .replace(/(?:,\s*(?:Parroquia|Municipio)\s+[^,]+)+/gi, '')
    .replace(/(?:,\s*(?:Maracay(?:\s+\d{4})?|(?:Estado\s+)?Aragua(?:\s+\d{4})?|Venezuela))+\.?$/gi, '')
    .replace(/\.+$/, '')
    .trim();

  if (/^(?:Barrio\s+)?Ojo\s+de\s+Agua$/i.test(out)) out = 'Urb El Castaño';
  else if (/^(?:Barrio\s+)?La\s+Lagunita$/i.test(out)) out = 'Parque Aragua';
  else if (/^(?:Barrio\s+)?Santa\s+Rosa$/i.test(out)) out = 'Santa Rosa';
  else if (/^(?:Barrio\s+)?23\s+de\s+Enero$/i.test(out)) out = '23 de Enero';
  else if (/^(?:Barrio\s+)?Coromoto$/i.test(out)) out = 'La Coromoto';
  else if (/^(?:Barrio\s+)?Los\s+Olivos(?:\s+(?:Nuevos|Viejos))?$/i.test(out)) out = 'Los Olivos';
  else if (/^Urb\s+El\s+Centro$/i.test(out)) out = 'Centro de Maracay';
  else if (/^Urb\s+Madre\s+Mar[ií]a\s+de\s+San\s+Jos[eé]$/i.test(out)) out = 'Urb Madre María';

  return /^Maracay$/i.test(out) ? '' : out;
}

export function extractCustomerDeliveryReference(address, quoteDesc, resolvedLocation = '') {
  let candidate = '';
  if (quoteDesc && String(quoteDesc).includes('DIR_REF:')) {
    const m = String(quoteDesc).match(/DIR_REF:([^|]*)/);
    const cleanedDirRef = cleanLocationAddressText(m?.[1] || '');
    if (cleanedDirRef && !isPlaceholderLocationText(cleanedDirRef) && !isCoordinateOrUrlGarbage(cleanedDirRef)) {
      candidate = cleanedDirRef;
    }
  }
  if (!candidate && address) {
    const cleaned = cleanLocationAddressText(address);
    const hasGeocodedSuffix = /,\s*(?:Maracay(?:\s+\d{4})?|(?:Estado\s+)?Aragua(?:\s+\d{4})?|Parroquia\s+[^,]+|Municipio\s+[^,]+|Venezuela)\.?$/i.test(cleaned);
    if (
      !isPlaceholderLocationText(cleaned) &&
      !isCoordinateOrUrlGarbage(cleaned) &&
      !hasGeocodedSuffix &&
      FRONTEND_HUMAN_REF_REGEX.test(cleaned)
    ) {
      candidate = cleaned;
    }
  }
  if (
    candidate &&
    resolvedLocation &&
    candidate.trim().toLowerCase() === String(resolvedLocation).trim().toLowerCase()
  ) {
    return '';
  }
  return candidate;
}

function unwrapNoteQuotes(val) {
  const s = String(val || '').trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"') && !s.slice(1, -1).includes('"')) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function splitOrderNotes(rawText) {
  const raw = String(rawText || '').trim();
  if (!raw) return { bagNote: '', importantNote: '' };
  const bagParts = [];
  const importantParts = [];
  const segments = raw.split(/\r?\n|\s*\|\s*/);
  for (const seg of segments) {
    const t = seg.trim();
    if (!t) continue;
    const mImp = t.match(/^(?:IMPORTANTE|Detalle importante)\s*:\s*(.+)$/i);
    if (mImp) {
      const val = unwrapNoteQuotes(mImp[1]);
      if (val) importantParts.push(val);
      continue;
    }
    const mBag = t.match(/^(?:Nota(?:\s+para\s+la)?\s+bolsa|Nota(?:\s+del)?\s+cliente)\s*:\s*(.+)$/i);
    if (mBag) {
      const val = unwrapNoteQuotes(mBag[1]);
      if (val) bagParts.push(val);
      continue;
    }
    bagParts.push(unwrapNoteQuotes(t));
  }
  return {
    bagNote: bagParts.join(' · '),
    importantNote: importantParts.join(' · '),
  };
}

export function formatPhoneForWhatsApp(phone) {
  if (!phone) return '';
  let digits = String(phone).replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 11) {
    return '58' + digits.substring(1);
  }
  if (digits.length === 10 && (digits.startsWith('412') || digits.startsWith('414') || digits.startsWith('424') || digits.startsWith('416') || digits.startsWith('426'))) {
    return '58' + digits;
  }
  return digits;
}

export default function DeliveryDashboard() {
  usePushSubscription();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState('disponibles');
  const [orders, setOrders] = useState(() => getLocalCache('delivery_my_orders') || []);
  const [availableOrders, setAvailableOrders] = useState(() => getLocalCache('delivery_avail_orders') || []);
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [settings, setSettings] = useState(() => getLocalCache('settings') || { exchange_rate_ves: 36.5 });

  const [deliveryLocations, setDeliveryLocations] = useState(() => getLocalCache('delivery_locations') || []);

  const [gpsCheckNow, setGpsCheckNow] = useState(() => Date.now());
  const userName = user?.name || (() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}').name || ''; } catch { return ''; }
  })();

  // GPS active status is derived directly from Traccar client locations reported to server
  const myDeliveryId = user?.id || user?.user_id;
  const isGpsActive = useMemo(() => {
    if ((!myDeliveryId && !user?.username && !userName) || !Array.isArray(deliveryLocations)) return false;
    const myLoc = deliveryLocations.find(
      (d) =>
        (myDeliveryId &&
          (String(d.delivery_id) === String(myDeliveryId) || String(d.driver_id) === String(myDeliveryId))) ||
        (user?.username && d.username && String(d.username).toLowerCase() === String(user.username).toLowerCase()) ||
        (userName && d.name && String(d.name).trim().toLowerCase() === String(userName).trim().toLowerCase())
    );
    if (!myLoc || typeof myLoc.lat !== 'number' || typeof myLoc.lng !== 'number') return false;
    if (!myLoc.updated_at) return true;
    const updatedMs = new Date(myLoc.updated_at).getTime();
    if (isNaN(updatedMs)) return true;
    return gpsCheckNow - updatedMs <= 5 * 60 * 1000;
  }, [myDeliveryId, deliveryLocations, user?.username, userName, gpsCheckNow]);

  // Optimistic operations tracking to ensure 0ms instant execution without flicker during background polling
  const pendingOptimisticOpsRef = useRef(new Map());

  const applyOptimisticOrderUpdate = useCallback((orderId, patch) => {
    pendingOptimisticOpsRef.current.set(`status_${orderId}`, { type: 'status', orderId, patch, timestamp: Date.now() });
    setOrders(prev => {
      const updated = (Array.isArray(prev) ? prev : []).map(o => o.id === orderId ? { ...o, ...patch } : o);
      setLocalCache('delivery_my_orders', updated);
      return updated;
    });
  }, []);

  const clearOptimisticOrderUpdate = useCallback((orderId) => {
    pendingOptimisticOpsRef.current.delete(`status_${orderId}`);
  }, []);
  const [deliveryStats, setDeliveryStats] = useState(null);
  const [dataPeriod, setDataPeriod] = useState('this_week');
  const { unreadCount } = useNotifications();

  const handleLogout = () => {
    logout();
    navigate('/app');
  };

  const loadFast = useCallback(async () => {
    try {
      const [o, av, dloc] = await Promise.all([
        api.get('/orders'),
        api.get('/orders/available').catch(() => ({ data: [] })),
        api.get('/delivery/locations').catch(() => ({ data: [] })),
      ]);

      const now = Date.now();
      // Clean up expired locks (> 10000ms)
      for (const [key, op] of pendingOptimisticOpsRef.current.entries()) {
        if (now - op.timestamp >= 10000) {
          pendingOptimisticOpsRef.current.delete(key);
        }
      }

      let rawOrders = Array.isArray(o.data) ? [...o.data] : [];
      let rawAvail = Array.isArray(av.data) ? [...av.data] : [];

      // Reconcile in-flight optimistic operations seamlessly
      for (const [key, op] of pendingOptimisticOpsRef.current.entries()) {
        if (op.type === 'take') {
          const serverHasIt = rawOrders.some(m => m.id === op.orderId);
          if (serverHasIt) {
            pendingOptimisticOpsRef.current.delete(key);
          } else if (op.order) {
            rawOrders.push(op.order);
          }
          // Ensure it's never visible in available
          rawAvail = rawAvail.filter(a => a.id !== op.orderId);
        } else if (op.type === 'release') {
          const serverHasInAvail = rawAvail.some(a => a.id === op.orderId);
          const serverStillInOrders = rawOrders.some(m => m.id === op.orderId);
          if (serverHasInAvail && !serverStillInOrders) {
            pendingOptimisticOpsRef.current.delete(key);
          } else {
            rawOrders = rawOrders.filter(m => m.id !== op.orderId);
            if (op.order && !rawAvail.some(a => a.id === op.orderId)) {
              rawAvail.push({ ...op.order, delivery_id: null, delivery_name: null, status: 'pendiente' });
            }
          }
        } else if (op.type === 'status') {
          const matching = rawOrders.find(m => m.id === op.orderId);
          if (matching && matching.status === op.patch?.status) {
            pendingOptimisticOpsRef.current.delete(key);
          }
        }
      }

      // Apply any in-flight status patches
      const mergedOrders = rawOrders.map(ord => {
        const statusOp = pendingOptimisticOpsRef.current.get(`status_${ord.id}`);
        if (statusOp && statusOp.patch) {
          return { ...ord, ...statusOp.patch };
        }
        return ord;
      });

      setOrders(mergedOrders);
      setLocalCache('delivery_my_orders', mergedOrders);
      setAvailableOrders(rawAvail);
      setLocalCache('delivery_avail_orders', rawAvail);
      if (Array.isArray(dloc.data)) {
        setDeliveryLocations(dloc.data);
        setLocalCache('delivery_locations', dloc.data);
      }
    } catch (e) { console.warn('[Delivery] fast fetch failed:', e?.message || e); }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const { data } = await api.get('/settings');
      setSettings(data);
      setLocalCache('settings', data);
      syncCentralPointWithBackend(data);
    } catch (e) { console.warn('[Delivery] settings fetch failed:', e?.message || e); }
  }, []);

  // Kept for compatibility with existing action handlers that expect `loadOrders`.
  const loadOrders = loadFast;

  const loadDeliveryStats = useCallback(async () => {
    try {
      const { data } = await api.get('/delivery/stats');
      setDeliveryStats(data);
    } catch (e) { console.warn('[Delivery] stats fetch failed:', e?.message || e); }
  }, []);

  const statsStaleRef = useRef(true);
  const activeSectionRef = useRef(activeSection);
  useEffect(() => {
    activeSectionRef.current = activeSection;
    if ((activeSection === 'data' || activeSection === 'datos') && (!deliveryStats || statsStaleRef.current)) {
      statsStaleRef.current = false;
      loadDeliveryStats();
    }
  }, [activeSection, deliveryStats, loadDeliveryStats]);

  useEffect(() => {
    loadFast();
    loadSettings();

    const onVisible = () => {
      loadFast();
      if (activeSectionRef.current === 'data' || activeSectionRef.current === 'datos') {
        loadDeliveryStats();
      }
    };
    window.addEventListener('lubos:tab_visible', onVisible);
    // Refresco instantaneo cuando llegan notificaciones de pedidos o pings de Traccar.
    const onOrdersSync = (e) => {
      const detail = e?.detail;
      if (detail?.self) return; // Prevent local optimistic self-actions from racing background queries
      statsStaleRef.current = true;

      if (detail?.action === 'delete' && detail?.order_id) {
        setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
        setAvailableOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
      } else if (detail?.action === 'take' && detail?.order_id) {
        // Another driver took this order
        setAvailableOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
      } else if (detail?.action === 'status_change' && detail?.order_id && detail?.status) {
        if (detail.status === 'cancelado' || detail.status === 'sin_pagar' || detail.status === 'cotizacion') {
          setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
          setAvailableOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
          return;
        }
        const patch = {
          ...(detail.order || {}),
          status: detail.status,
          delivered_at: detail.status === 'entregado' ? (detail.delivered_at || new Date().toISOString()) : (detail.status !== 'entregado' ? null : undefined),
          route_polyline: detail.route_polyline,
          updated_at: detail.updated_at || new Date().toISOString(),
        };
        pendingOptimisticOpsRef.current.set(`status_${detail.order_id}`, { type: 'status', orderId: detail.order_id, patch, timestamp: Date.now() });
        // Instant reactive update across other delivery dashboards or admin updates
        setOrders(prev => {
          const list = Array.isArray(prev) ? prev : [];
          const updated = list.map(o => {
            if (o.id === detail.order_id) {
              return {
                ...o,
                ...patch,
                delivered_at: patch.delivered_at !== undefined ? patch.delivered_at : o.delivered_at,
                route_polyline: patch.route_polyline !== undefined ? patch.route_polyline : o.route_polyline,
              };
            }
            return o;
          });
          setLocalCache('delivery_my_orders', updated);
          return updated;
        });
        setAvailableOrders(prev => {
          const list = Array.isArray(prev) ? prev : [];
          const exists = list.some(o => o.id === detail.order_id);
          if (exists) {
            const updated = detail.status === 'entregado'
              ? list.filter(o => o.id !== detail.order_id)
              : list.map(o => (o.id === detail.order_id ? { ...o, ...(detail.order || {}), status: detail.status } : o));
            setLocalCache('delivery_avail_orders', updated);
            return updated;
          }
          // When an online order in review ('sin_pagar') is approved to 'pendiente', add it to Disponibles immediately
          if (detail.status === 'pendiente' && detail.order && detail.order.order_type === 'delivery' && !detail.order.delivery_id) {
            const updated = [{ ...detail.order, status: 'pendiente' }, ...list];
            setLocalCache('delivery_avail_orders', updated);
            return updated;
          }
          return list;
        });
        if (detail.status === 'pendiente' && !detail.order) {
          loadFast();
        }
        if (detail.status === 'entregado' && (activeSectionRef.current === 'data' || activeSectionRef.current === 'datos')) {
          loadDeliveryStats();
        }
      } else if (detail?.action === 'delete_quote' || detail?.action === 'update_quote' || detail?.is_quote) {
        return;
      } else if ((detail?.action === 'create' || detail?.action === 'convert_quote') && detail?.order) {
        if (detail.order.status === 'sin_pagar' || detail.order.status === 'cotizacion' || detail.order.is_quote) {
          return;
        }
        if (detail.order.order_type === 'delivery' && !detail.order.delivery_id && detail.order.status === 'pendiente') {
          setAvailableOrders(prev => {
            const list = Array.isArray(prev) ? prev : [];
            if (list.some(o => o.id === detail.order.id)) return list;
            return [detail.order, ...list];
          });
        } else {
          loadFast();
        }
      } else {
        loadFast();
      }
    };
    const onLocationUpdate = (e) => {
      const payload = e.detail;
      if (!payload || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') return;
      const driverId = String(payload.driver_id || payload.delivery_id);
      setDeliveryLocations(prevLocations => {
        const list = Array.isArray(prevLocations) ? prevLocations : [];
        const existing = list.find(d => String(d.delivery_id) === driverId);
        const filtered = list.filter(d => String(d.delivery_id) !== driverId);
        return [...filtered, {
          delivery_id: driverId,
          name: payload.name || 'Repartidor',
          lat: payload.lat,
          lng: payload.lng,
          color: payload.color !== undefined ? payload.color : (existing ? existing.color : null),
          photo_url: payload.photo_url !== undefined ? payload.photo_url : (existing ? existing.photo_url : null),
          updated_at: payload.updated_at || new Date().toISOString(),
        }];
      });
      setGpsCheckNow(Date.now());
    };

    const onViewerLocationUpdate = (e) => {
      const payload = e.detail;
      if (!payload || !payload.order_id || !payload.viewer_id || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') return;
      const targetOrderId = String(payload.order_id);
      const viewerId = String(payload.viewer_id);

      setOrders(prev => {
        const list = Array.isArray(prev) ? prev : [];
        let changed = false;
        const updated = list.map(o => {
          if (String(o.id) === targetOrderId) {
            changed = true;
            const prevViewers = Array.isArray(o.viewer_locations) ? o.viewer_locations : [];
            const filtered = prevViewers.filter(v => String(v.viewer_id) !== viewerId);
            return {
              ...o,
              viewer_locations: [
                ...filtered,
                {
                  viewer_id: viewerId,
                  order_id: targetOrderId,
                  lat: payload.lat,
                  lng: payload.lng,
                  accuracy: payload.accuracy ?? null,
                  updated_at: payload.updated_at || new Date().toISOString(),
                },
              ],
            };
          }
          return o;
        });
        if (!changed) return prev;
        setLocalCache('delivery_my_orders', updated);
        return updated;
      });
    };

    window.addEventListener('lubos:orders-changed', onOrdersSync);
    window.addEventListener('lubos:location_update', onLocationUpdate);
    window.addEventListener('lubos:viewer_location_update', onViewerLocationUpdate);
    return () => {
      window.removeEventListener('lubos:tab_visible', onVisible);
      window.removeEventListener('lubos:orders-changed', onOrdersSync);
      window.removeEventListener('lubos:location_update', onLocationUpdate);
      window.removeEventListener('lubos:viewer_location_update', onViewerLocationUpdate);
    };
  }, [loadFast, loadDeliveryStats, loadSettings]);


  const updateStatus = async (orderId, status) => {
    const prevOrder = (Array.isArray(orders) ? orders : []).find(o => o.id === orderId);
    
    // 0ms Instant Optimistic UI update
    const patch = { status, delivered_at: status === 'entregado' ? new Date().toISOString() : prevOrder?.delivered_at };
    statsStaleRef.current = true;
    applyOptimisticOrderUpdate(orderId, patch);
    notifyLocalChange('orders_changed', { order_id: orderId, action: 'status_change', status, delivered_at: patch.delivered_at, self: true });
    toast.success(status === 'entregado' ? '¡Pedido entregado!' : status === 'pendiente' ? 'Pedido revertido' : 'En camino!');

    try {
      const res = await api.patch(`/orders/${orderId}/status`, { status });
      const serverOrder = res.data?.order;
      if (serverOrder) {
        setOrders(prev => {
          const updated = (Array.isArray(prev) ? prev : []).map(o => o.id === orderId ? { ...o, ...serverOrder } : o);
          setLocalCache('delivery_my_orders', updated);
          return updated;
        });
      }
      if (activeSectionRef.current === 'data' || activeSectionRef.current === 'datos') {
        loadDeliveryStats();
      }
    } catch (err) {
      clearOptimisticOrderUpdate(orderId);
      if (prevOrder) {
        setOrders(prev => {
          const updated = (Array.isArray(prev) ? prev : []).map(o => o.id === orderId ? prevOrder : o);
          setLocalCache('delivery_my_orders', updated);
          return updated;
        });
      }
      toast.error(err.response?.data?.detail || 'Error actualizando estado');
    }
  };

  const whatsappMessage = encodeURIComponent("Listo, ya estoy aca en la ubicacion");
  const rate = settings.exchange_rate_ves || 36.5;
  
  const safeOrders = (Array.isArray(orders) ? orders : []).filter(o => o.status !== 'sin_pagar' && o.status !== 'cotizacion' && !o.is_quote);
  const activeOrders = safeOrders.filter(o => o.status !== 'entregado' && o.status !== 'cancelado');

  // Ubicación en vivo del propio repartidor para el encuadre y visualización en el mapa de Mis Pedidos
  const myLiveLocations = useMemo(() => {
    if (!myDeliveryId && !user?.username && !userName) return [];
    if (!Array.isArray(deliveryLocations)) return [];
    return deliveryLocations
      .filter(
        (d) =>
          (myDeliveryId &&
            (String(d.delivery_id) === String(myDeliveryId) || String(d.driver_id) === String(myDeliveryId))) ||
          (user?.username && d.username && String(d.username).toLowerCase() === String(user.username).toLowerCase()) ||
          (userName && d.name && String(d.name).trim().toLowerCase() === String(userName).trim().toLowerCase())
      )
      .map((d) => ({
        ...d,
        photo_url: d.photo_url || user?.photo_data_url || null,
        color: d.color || user?.color || null,
      }));
  }, [myDeliveryId, deliveryLocations, user?.username, user?.photo_data_url, user?.color, userName]);

  // One-shot timeout (cero polling) para detectar exactamente cuando la ubicación cumple 5 min y desaparece del mapa
  useEffect(() => {
    const updateClock = () => setGpsCheckNow(Date.now());
    window.addEventListener('lubos:tab_visible', updateClock);

    const currentMs = Date.now();
    let nextExpiry = Infinity;
    for (const d of myLiveLocations) {
      if (!d?.updated_at) continue;
      const t = new Date(d.updated_at).getTime();
      if (isNaN(t)) continue;
      const fiveMin = t + 5 * 60 * 1000;
      if (fiveMin > currentMs && fiveMin < nextExpiry) {
        nextExpiry = fiveMin;
      }
    }

    let timer = null;
    if (nextExpiry !== Infinity) {
      timer = setTimeout(() => setGpsCheckNow(Date.now()), Math.max(500, nextExpiry - currentMs + 250));
    }

    return () => {
      window.removeEventListener('lubos:tab_visible', updateClock);
      if (timer) clearTimeout(timer);
    };
  }, [myLiveLocations, gpsCheckNow]);

  // Verifica si el pin del repartidor aparece actualmente en el mapa (incluyendo cuando sale en gris por latencia; solo es false cuando no aparece nada)
  const hasVisibleLocationOnMap = useMemo(() => {
    return myLiveLocations.some((d) => {
      if (typeof d.lat !== 'number' || typeof d.lng !== 'number' || isNaN(d.lat) || isNaN(d.lng)) return false;
      if (d.updated_at) {
        const updatedMs = new Date(d.updated_at).getTime();
        if (!isNaN(updatedMs) && gpsCheckNow - updatedMs > 5 * 60 * 1000) return false;
      }
      return true;
    });
  }, [myLiveLocations, gpsCheckNow]);

  // Todas las ubicaciones compartidas por las personas que entran a las páginas únicas de los pedidos activos de este repartidor
  const activeViewerLocations = useMemo(() => {
    const out = [];
    for (const o of activeOrders) {
      if (Array.isArray(o.viewer_locations)) {
        const displayPerson = String(o.receiver_name || o.customer_name || '').trim();
        const firstName = displayPerson.split(/\s+/)[0] || '';
        for (const v of o.viewer_locations) {
          if (v && typeof v.lat === 'number' && typeof v.lng === 'number' && !isNaN(v.lat) && !isNaN(v.lng)) {
            out.push({
              ...v,
              order_id: v.order_id || o.id,
              customer_name: o.customer_name || '',
              receiver_name: o.receiver_name || '',
              short_name: firstName,
              order_number: o.order_number || '',
              order_lat: typeof o.lat === 'number' && !isNaN(o.lat) ? o.lat : null,
              order_lng: typeof o.lng === 'number' && !isNaN(o.lng) ? o.lng : null,
            });
          }
        }
      }
    }
    return out;
  }, [activeOrders]);

  // Expone si el delivery esta LIBRE (sin pedidos activos en Mis Pedidos) para que
  // useNotifications decida que sonido tocar cuando llega uno disponible.
  useEffect(() => {
    if (typeof window !== 'undefined') window.__lubosDeliveryFree = activeOrders.length === 0;
  }, [activeOrders.length]);
  const completedOrders = safeOrders.filter(o => o.status === 'entregado');

  // Helper: classify a scheduled order with human-friendly natural date labels.
  // Returns null when there is no schedule (treat as ASAP).
  // Otherwise returns:
  //  - { kind: 'today_later', label: 'Hoy a las 09:00 a. m.', sortKey }: scheduled later TODAY
  //  - { kind: 'future', label: 'Mañana a las 09:00 a. m.' | 'Viernes a las...', sortKey }: scheduled for a future DAY (locked)
  //  - { kind: 'today_now_or_past', label: 'Hoy a las 09:00 a. m.', sortKey }: scheduled time already arrived
  const getScheduleInfo = (order) => {
    if (!order.scheduled_for) return null;
    const sched = new Date(order.scheduled_for);
    if (isNaN(sched.getTime())) return null;

    const diffDays = getCalendarDayDiff(sched);
    const friendlyLabel = formatScheduledDate(sched);

    if (diffDays > 0) {
      return { kind: 'future', label: friendlyLabel, sortKey: sched.getTime() };
    }

    if (diffDays === 0 && sched.getTime() > Date.now()) {
      return { kind: 'today_later', label: friendlyLabel, sortKey: sched.getTime() };
    }

    return { kind: 'today_now_or_past', label: friendlyLabel, sortKey: sched.getTime() };
  };

  // Sort: ASAP (no schedule) first by creation, then today-later (chronological), then future-locked at the bottom.
  const orderByScheduleAsc = (a, b) => {
    const sa = getScheduleInfo(a);
    const sb = getScheduleInfo(b);
    const groupRank = (s) => {
      if (!s || s.kind === 'today_now_or_past') return 0; // actionable now
      if (s.kind === 'today_later') return 1;             // later today
      return 2;                                             // future day (locked)
    };
    const ra = groupRank(sa);
    const rb = groupRank(sb);
    if (ra !== rb) return ra - rb;
    const ka = sa?.sortKey ?? new Date(a.created_at).getTime();
    const kb = sb?.sortKey ?? new Date(b.created_at).getTime();
    return ka - kb;
  };

  // Available orders priority: 1) Ready in queue now, 2) Scheduled for later, 3) Blocked waiting for notice
  const orderByAvailablePriority = (a, b) => {
    const getPriorityRank = (o) => {
      if (o.wait_for_notice) return 3; // Blocked waiting for notice at the end
      const s = getScheduleInfo(o);
      if (s && (s.kind === 'today_later' || s.kind === 'future')) return 2; // Scheduled for later
      return 1; // In queue ready to go
    };
    const ra = getPriorityRank(a);
    const rb = getPriorityRank(b);
    if (ra !== rb) return ra - rb;
    const sa = getScheduleInfo(a);
    const sb = getScheduleInfo(b);
    const ka = sa?.sortKey ?? new Date(a.created_at).getTime();
    const kb = sb?.sortKey ?? new Date(b.created_at).getTime();
    return ka - kb;
  };

  const sortedActiveOrders = [...activeOrders].sort(orderByScheduleAsc);
  const sortedAvailableOrders = [...availableOrders].sort(orderByAvailablePriority);

  // Únicamente pedidos listos para llevar disponibles (excluye esperar aviso y pedidos de otros días futuros)
  const readyAvailableOrdersCount = useMemo(() => {
    return (Array.isArray(availableOrders) ? availableOrders : []).filter(o => {
      if (o.wait_for_notice) return false;
      const sched = getScheduleInfo(o);
      if (sched?.kind === 'future') return false;
      return true;
    }).length;
  }, [availableOrders]);

  const todayStats = useMemo(() => {
    // Cuenta entregados HOY (VE timezone) por delivered_at; si falta, fallback a updated_at.
    const sameVeDay = (iso) => {
      if (!iso) return false;
      return getCalendarDayDiff(iso) === 0;
    };
    const deliveredToday = safeOrders.filter(o => o.status === 'entregado' && sameVeDay(o.delivered_at || o.updated_at));
    // Pendientes = todos los actualmente abiertos asignados a este delivery (pendiente o en_camino)
    const pendingOpen = safeOrders.filter(o => o.status === 'pendiente' || o.status === 'en_camino');
    return {
      delivered: deliveredToday.length,
      pending: pendingOpen.length,
      revenue: deliveredToday.reduce((sum, o) => sum + (o.delivery_fee || 0), 0),
    };
  }, [orders]);

  const navItems = [
    { id: 'disponibles', icon: ShoppingBag, label: 'Disponibles' },
    { id: 'entregas', icon: Package, label: 'Mis Pedidos' },
    { id: 'data', icon: BarChart3, label: 'Data' },
  ];

  const releaseOrder = async (orderId) => {
    const targetOrder = (Array.isArray(orders) ? orders : []).find(o => o.id === orderId);
    if (!targetOrder) return;

    // 0ms Instant Optimistic UI update: move from orders -> availableOrders
    pendingOptimisticOpsRef.current.set(`release_${orderId}`, { type: 'release', orderId, order: targetOrder, timestamp: Date.now() });

    setOrders(prev => {
      const updated = (Array.isArray(prev) ? prev : []).filter(o => o.id !== orderId);
      setLocalCache('delivery_my_orders', updated);
      return updated;
    });

    setAvailableOrders(prev => {
      const updated = [
        ...(Array.isArray(prev) ? prev : []).filter(o => o.id !== orderId),
        { ...targetOrder, delivery_id: null, delivery_name: null, status: 'pendiente' }
      ];
      setLocalCache('delivery_avail_orders', updated);
      return updated;
    });

    notifyLocalChange('orders_changed', { order_id: orderId, action: 'unassign', self: true });
    toast.success('Pedido devuelto a Disponibles');

    try {
      await api.post(`/orders/${orderId}/unassign-delivery`);
    } catch (e) {
      pendingOptimisticOpsRef.current.delete(`release_${orderId}`);
      setOrders(prev => {
        const updated = [...(Array.isArray(prev) ? prev : []), targetOrder];
        setLocalCache('delivery_my_orders', updated);
        return updated;
      });
      setAvailableOrders(prev => {
        const updated = (Array.isArray(prev) ? prev : []).filter(o => o.id !== orderId);
        setLocalCache('delivery_avail_orders', updated);
        return updated;
      });
      toast.error(e?.response?.data?.detail || 'Error al liberar pedido');
    }
  };

  const takeOrder = async (order) => {
    if (order.wait_for_notice) {
      toast.error('Este pedido tiene "esperar aviso" activo y no se puede tomar aún');
      return;
    }

    const takenOrder = {
      ...order,
      status: order.status || 'pendiente',
      delivery_id: user?.id,
      delivery_name: user?.name || 'Delivery'
    };

    // 0ms Instant Optimistic UI update: move from availableOrders -> orders
    pendingOptimisticOpsRef.current.set(`take_${order.id}`, { type: 'take', orderId: order.id, order: takenOrder, timestamp: Date.now() });

    setAvailableOrders(prev => {
      const updated = (Array.isArray(prev) ? prev : []).filter(o => o.id !== order.id);
      setLocalCache('delivery_avail_orders', updated);
      return updated;
    });

    setOrders(prev => {
      const updated = [...(Array.isArray(prev) ? prev : []).filter(o => o.id !== order.id), takenOrder];
      setLocalCache('delivery_my_orders', updated);
      return updated;
    });

    setActiveSection('entregas');
    notifyLocalChange('orders_changed', { order_id: order.id, action: 'take', self: true });
    toast.success('Pedido tomado');

    try {
      await api.post(`/orders/${order.id}/take`);
    } catch (e) {
      pendingOptimisticOpsRef.current.delete(`take_${order.id}`);
      setOrders(prev => {
        const updated = (Array.isArray(prev) ? prev : []).filter(o => o.id !== order.id);
        setLocalCache('delivery_my_orders', updated);
        return updated;
      });
      setAvailableOrders(prev => {
        const updated = [...(Array.isArray(prev) ? prev : []), order];
        setLocalCache('delivery_avail_orders', updated);
        return updated;
      });
      toast.error(e?.response?.data?.detail || 'Error tomando pedido');
    }
  };

  // Group orders by VE date (scheduled_for or created_at) for "ordered by day"
  const groupedByDay = useMemo(() => {
    const today = new Date().toLocaleDateString('es-VE', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' });
    const groups = { today: [], future: {} };
    safeOrders.filter(o => o.status !== 'entregado' && o.status !== 'cancelado').forEach(o => {
      const ref = o.scheduled_for || o.created_at;
      const d = new Date(ref).toLocaleDateString('es-VE', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' });
      if (d === today || d < today) groups.today.push(o);
      else { groups.future[d] = groups.future[d] || []; groups.future[d].push(o); }
    });
    return groups;
  }, [orders]);

  const openWhatsApp = (phone, text) => {
    const cleanPhone = formatPhoneForWhatsApp(phone);
    if (!cleanPhone) {
      toast.error('No hay número de teléfono registrado');
      return;
    }
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
    try {
      const win = window.open(url, '_blank');
      if (!win || win.closed || typeof win.closed === 'undefined') {
        window.location.href = url;
      }
    } catch {
      window.location.href = url;
    }
  };

  const callCustomer = (phone) => {
    const clean = (phone || '').replace(/[^0-9+]/g, '');
    if (!clean) {
      toast.error('No hay número de teléfono para llamar');
      return;
    }
    window.location.href = `tel:${clean}`;
  };

  return (
    <div className="space-y-3 md:space-y-5 pb-20 md:pb-6">
      {/* Mobile Header Bar (Logo, Repartidor Info & Icon Actions: Data & Logout) */}
      <div className="md:hidden flex items-center justify-between gap-2 bg-white rounded-2xl border border-[#501122]/10 p-2.5 px-4 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/logo.svg" alt="Lubo's" className="h-6 w-auto shrink-0" />
          <div className="h-4 w-px bg-[#501122]/15 shrink-0" />
          <div className="min-w-0">
            <p className="font-heading text-xs text-[#501122] font-bold leading-tight truncate">{userName}</p>
            <p className="text-[9px] font-semibold uppercase tracking-wider text-[#78686C]">Repartidor</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isGpsActive && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[9px] font-bold bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              GPS
            </span>
          )}

          {/* Data / Stats Icon Button */}
          <button
            onClick={() => setActiveSection('data')}
            data-testid="mobile-data-btn"
            title="Estadísticas y Data"
            className={`p-2.5 rounded-xl transition-all active:scale-95 ${
              activeSection === 'data'
                ? 'bg-[#501122] text-white shadow-sm'
                : 'bg-[#501122]/5 text-[#501122] hover:bg-[#501122]/10'
            }`}
          >
            <BarChart3 className="h-5 w-5" />
          </button>

          {/* Logout Icon Button */}
          <button
            onClick={handleLogout}
            data-testid="mobile-delivery-logout-btn"
            title="Cerrar sesión"
            className="p-2.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition-colors active:scale-95"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Desktop Header Bar (Logo, Nav Tabs & Logout) */}
      <div className="hidden md:flex items-center justify-between gap-4 bg-white rounded-[1.5rem] border border-[#501122]/10 p-3 px-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
        <div className="flex items-center gap-3">
          <img src="/logo.svg" alt="Lubo's" className="h-7 w-auto" />
          <div className="h-5 w-px bg-[#501122]/15" />
          <div>
            <p className="font-heading text-sm text-[#501122] font-bold leading-tight">{userName}</p>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#78686C]">Repartidor</p>
          </div>
        </div>

        {/* Pill Tabs */}
        <div className="flex gap-1 bg-[#F0E4D8] rounded-full p-1.5">
          {navItems.map(n => (
            <button key={n.id} onClick={() => setActiveSection(n.id)} data-testid={`delivery-tab-${n.id}`}
              className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-semibold transition-all duration-300
                ${activeSection === n.id ? 'bg-white text-[#501122] shadow-sm' : 'text-[#78686C] hover:text-[#501122]'}`}>
              <n.icon className="h-4 w-4" />{n.label}
              {n.id === 'disponibles' && readyAvailableOrdersCount > 0 && (
                <span className="px-1.5 py-0.2 min-w-[18px] text-[10px] font-extrabold rounded-full bg-[#C27A29] text-white">
                  {readyAvailableOrdersCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Right Action Bar */}
        <div className="flex items-center gap-2">
          {isGpsActive && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              GPS en vivo
            </span>
          )}
          <button
            onClick={handleLogout}
            data-testid="desktop-delivery-logout-btn"
            className="flex items-center gap-2 bg-[#501122]/10 hover:bg-[#501122] hover:text-white text-[#501122] px-4 py-2 rounded-full font-bold text-xs transition-all duration-200 active:scale-95 shadow-sm"
            title="Cerrar Sesión"
          >
            <LogOut className="h-4 w-4" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>

      {/* Aviso fijo arriba en Disponibles y Mis Pedidos cuando NO aparece la ubicación del repartidor en el mapa */}
      {(activeSection === 'disponibles' || activeSection === 'entregas') && !hasVisibleLocationOnMap && (
        <div className="sticky top-2 z-30">
          <div
            data-testid="delivery-gps-reminder-banner"
            className="bg-gradient-to-r from-[#3D0C19] via-[#501122] to-[#6E1A30] border-2 border-[#7A1E36] text-white rounded-2xl px-5 py-4 shadow-[0_10px_28px_rgba(80,17,34,0.32)] flex items-center justify-center gap-3 text-center animate-in fade-in slide-in-from-top-2 duration-200"
          >
            <div className="w-9 h-9 rounded-full bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Navigation className="h-5 w-5 text-[#FDE047] animate-pulse" />
            </div>
            <p className="font-heading text-sm sm:text-base font-extrabold tracking-wide text-white">
              Activa tu ubicación GPS por favor🤎
            </p>
          </div>
        </div>
      )}

      {/* DISPONIBLES - simplified: name + location + take button */}
      {activeSection === 'disponibles' && (
        <div className="space-y-3">
          {/* Mapa de pedidos sin tomar */}
          <DeliveryMap
            orders={availableOrders}
            title="Mapa de Disponibles"
            subtitle="Pedidos sin asignar (solo hoy). Util para agruparlos por zona y entregarlos juntos."
            testId="delivery-disponibles-map"
            hideFutureDays={true}
            centralPoint={(settings.central_point_lat && settings.central_point_lng) ? { lat: settings.central_point_lat, lng: settings.central_point_lng } : getStoredCentralPoint()}
            expandHref="/map-view?scope=delivery-available"
            deliveryLocations={[]}
            showRoute={true}
          />
          {availableOrders.length === 0 ? (
            <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-10 text-center" data-testid="no-available">
              <ShoppingBag className="h-10 w-10 text-[#78686C] mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#501122]">No hay pedidos disponibles ahora</p>
              <p className="text-xs text-[#78686C] mt-1">Te aparecera aqui cuando llegue uno nuevo.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-2 sm:grid-cols-2 lg:grid-cols-2 gap-3">
              {sortedAvailableOrders.map(order => {
                const sched = getScheduleInfo(order);
                const isWaitForNotice = !!order.wait_for_notice;
                const locked = sched?.kind === 'future' || isWaitForNotice;
                const mapsHref = buildMapsHref(order);
                return (
                <div key={order.id}
                  className={`rounded-[1.5rem] border shadow-[0_8px_30px_rgba(80,17,34,0.03)] overflow-hidden transition-all ${
                    locked 
                      ? 'bg-gray-100/90 border-gray-300/80 opacity-60 grayscale pointer-events-none select-none' 
                      : 'bg-white border-[#501122]/10'
                  }`}
                  data-testid={`available-${order.id}`}>
                  <div className="p-4 space-y-3">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-bold text-[#501122] text-lg min-w-0 truncate">{order.customer_name}</p>
                            {isWebOrder(order) && (
                              <span
                                className="text-[10px] text-[#78686C] font-semibold inline-flex items-center gap-1 bg-[#F3EBE0]/80 border border-[#501122]/10 px-2 py-0.5 rounded-full shrink-0"
                                title={`Pedido hecho en la web a las ${formatTimeCaracas(order.created_at)}`}
                              >
                                <Globe className="h-2.5 w-2.5 text-[#C27A29]" />
                                <span>Web · {formatTimeCaracas(order.created_at)}</span>
                              </span>
                            )}
                          </div>
                          {order.items && order.items.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5" data-testid={`avail-items-${order.id}`}>
                              {order.items.map((it, idx) => (
                                <div key={it.id || idx} className="flex items-center gap-1.5 bg-[#F3EBE0] rounded-full pl-1 pr-2.5 py-0.5 border border-[#501122]/10">
                                  <div className="w-5 h-5 rounded-full bg-[#501122] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                                    {it.quantity}
                                  </div>
                                  <span className="text-xs font-semibold text-[#501122]">{it.flavor_name || it.name}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {isWaitForNotice && (
                            <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1 mt-0.5" data-testid={`available-wait-notice-${order.id}`}>
                              <Hourglass className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                              Esperar aviso activo (Bloqueado)
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="text-xs font-bold text-[#3F634A] bg-[#3F634A]/10 border border-[#3F634A]/20 px-2.5 py-1 rounded-full">
                            Ganancia: {formatDeliveryUSD(order.delivery_fee || 0)}
                          </span>
                          {isWaitForNotice ? (
                            <Badge className="bg-amber-700 text-white rounded-full px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider border-0 flex items-center gap-1">
                              <Hourglass className="h-3 w-3" /> Bloqueado
                            </Badge>
                          ) : locked ? (
                            <Badge className="bg-[#78686C] text-white rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border-0">Bloqueado</Badge>
                          ) : null}
                        </div>
                      </div>
                      {sched && (
                        <p className={`text-xs font-semibold flex items-center gap-1 mt-1 ${sched.kind === 'future' ? 'text-[#78686C]' : 'text-[#C27A29]'}`}>
                          <Clock className="h-3.5 w-3.5" />{sched.label}
                        </p>
                      )}
                    </div>
                    {(() => {
                      const { bagNote, importantNote } = splitOrderNotes(order.notes);
                      if (!bagNote && !importantNote) return null;
                      return (
                        <>
                          {bagNote && (
                            <div className="bg-[#F3EBE0]/80 border border-[#501122]/15 rounded-2xl px-3 py-2 flex items-start gap-1.5" data-testid={`av-notes-${order.id}`}>
                              <Pencil className="h-3.5 w-3.5 mt-0.5 text-[#501122] shrink-0" />
                              <p className="text-xs text-[#501122] leading-snug">{bagNote}</p>
                            </div>
                          )}
                          {importantNote && (
                            <div className="bg-[#FEF3C7]/75 border border-[#FDE68A] rounded-2xl px-3 py-2 flex items-start gap-1.5" data-testid={`av-important-${order.id}`}>
                              <Info className="h-3.5 w-3.5 mt-0.5 text-[#C27A29] shrink-0" />
                              <p className="text-xs text-[#854D0E] leading-snug">{importantNote}</p>
                            </div>
                          )}
                        </>
                      );
                    })()}
                    {(() => {
                      const deliveryLocation =
                        typeof order.delivery_reference === 'string'
                          ? order.delivery_reference
                          : extractDeliveryReference(order.delivery_address, order.quote_description);
                      const customerRef =
                        typeof order.customer_reference === 'string'
                          ? order.customer_reference
                          : extractCustomerDeliveryReference(order.delivery_address, order.quote_description, deliveryLocation);
                      if (!deliveryLocation && !customerRef) return null;
                      return (
                        <>
                          {deliveryLocation && (
                            <div className="bg-[#501122]/5 border border-[#501122]/15 rounded-2xl px-3 py-2 flex items-start gap-1.5" data-testid={`av-delivery-ref-${order.id}`}>
                              <MapPin className="h-3.5 w-3.5 mt-0.5 text-[#C27A29] shrink-0" />
                              <p className="text-xs text-[#501122] leading-snug">
                                <span className="font-bold">Ubicación:</span> {deliveryLocation}
                              </p>
                            </div>
                          )}
                          {customerRef && (
                            <div className="bg-[#F3EBE0]/80 border border-[#501122]/15 rounded-2xl px-3 py-2 flex items-start gap-1.5" data-testid={`av-customer-ref-${order.id}`}>
                              <FileText className="h-3.5 w-3.5 mt-0.5 text-[#501122] shrink-0" />
                              <p className="text-xs text-[#501122] leading-snug">
                                <span className="font-bold">Referencia:</span> {customerRef}
                              </p>
                            </div>
                          )}
                        </>
                      );
                    })()}
                    {(order.receiver_name || order.receiver_phone) && (
                      <div className="bg-[#501122]/5 border border-[#501122]/15 rounded-2xl px-3 py-2 flex items-center gap-1.5" data-testid={`av-receiver-${order.id}`}>
                        <UserRound className="h-3.5 w-3.5 text-[#501122] shrink-0" />
                        <p className="text-xs font-semibold text-[#501122] leading-snug">
                          {order.receiver_name || ''}
                          {order.receiver_name && order.receiver_phone ? ' \u00b7 ' : ''}
                          {order.receiver_phone || ''}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Split Action Bar flush at bottom */}
                  <div className="border-t border-[#501122]/10 flex w-full divide-x divide-white/20 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => takeOrder(order)}
                      disabled={locked}
                      data-testid={`take-${order.id}`}
                      className="flex-1 flex items-center justify-center gap-1.5 h-11 bg-[#501122] hover:bg-[#3D0C19] text-white active:opacity-90 transition-all px-3 disabled:opacity-50 disabled:bg-gray-400"
                    >
                      <span>{isWaitForNotice ? 'Esperando aviso...' : 'Tomar pedido'}</span>
                    </button>
                    <a
                      href={mapsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`av-maps-${order.id}`}
                      title="Ver ubicacion"
                      className="w-14 shrink-0 flex items-center justify-center h-11 bg-[#4285F4] hover:bg-[#3367D6] text-white active:opacity-90 transition-all"
                    >
                      <MapPin className="h-4 w-4" />
                    </a>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ENTREGAS */}
      {activeSection === 'entregas' && (
        <div className="space-y-4">
          {/* Compact Stats Row with Vertical Dividers */}
          <div className="bg-white rounded-2xl border border-[#501122]/10 p-2.5 shadow-sm flex items-center divide-x divide-[#501122]/15">
            <div className="flex-1 text-center px-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#78686C]">Pendientes</p>
              <p className="font-heading text-xl font-bold text-[#C27A29] mt-0.5">{todayStats.pending}</p>
            </div>
            <div className="flex-1 text-center px-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#78686C]">Hoy</p>
              <p className="font-heading text-xl font-bold text-[#3F634A] mt-0.5">{todayStats.delivered}</p>
            </div>
            <div className="flex-1 text-center px-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#78686C]">Ganado</p>
              <p className="font-heading text-lg font-bold text-[#501122] mt-0.5">{formatUSD(todayStats.revenue)}</p>
            </div>
          </div>

          {/* Map of my active orders */}
          <DeliveryMap
            orders={activeOrders}
            title="Mapa de Mis Pedidos"
            subtitle="Pedidos que tienes tomados (pendientes y en camino)."
            testId="delivery-mine-map"
            centralPoint={(settings.central_point_lat && settings.central_point_lng) ? { lat: settings.central_point_lat, lng: settings.central_point_lng } : getStoredCentralPoint()}
            expandHref="/map-view?scope=delivery-mine"
            deliveryLocations={myLiveLocations}
            viewerLocations={activeViewerLocations}
            excludeStoreFromBounds={true}
            showRoute={false}
          />

          {/* Active Orders */}
          {activeOrders.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-[2rem] border border-[#501122]/10 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
              <CheckCircle2 className="h-16 w-16 mx-auto mb-4 text-[#3F634A]/20" />
              <p className="font-heading text-lg text-[#501122]/50">Sin pedidos pendientes</p>
              <p className="text-sm text-[#78686C] mt-1">Buen trabajo!</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-2 sm:grid-cols-2 lg:grid-cols-2 gap-4">
              {sortedActiveOrders.map(order => {
                const itemsSummary = order.items?.map(i => `${i.quantity}x ${i.flavor_name}`).join(', ') || '';
                const mapsHref = buildMapsHref(order);
                const sched = getScheduleInfo(order);
                const locked = sched?.kind === 'future';

                // Target phone logic: prefer recipient phone if specified, otherwise customer phone
                const targetPhone = order.receiver_phone || order.customer_phone || '';
                const phoneDigits = targetPhone.replace(/[^0-9]/g, '');

                const gradientClass = {
                  pendiente: 'bg-gradient-to-t from-amber-300/75 via-amber-50/40 to-white border-amber-300/40',
                  en_camino: 'bg-gradient-to-t from-blue-400/70 via-blue-50/40 to-white border-blue-400/40',
                  entregado: 'bg-gradient-to-t from-[#3F634A]/40 via-white to-white border-[#3F634A]/20',
                  cancelado: 'bg-gradient-to-t from-red-400/35 via-white to-white border-red-400/20',
                }[order.status] || 'bg-white border-[#501122]/10';

                return (
                <div key={order.id} className={`${gradientClass} rounded-[1.5rem] border shadow-[0_8px_30px_rgba(80,17,34,0.03)] overflow-hidden flex flex-col justify-between transition-all duration-300 ${locked ? 'opacity-50 pointer-events-none' : ''}`} data-testid={`delivery-order-${order.id}`}>
                  <div className="p-4 space-y-3.5">
                    {/* Card Header */}
                    <div className="flex justify-between items-start gap-3 text-left">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-mono text-[#78686C] block">{order.order_number}</span>
                          {isWebOrder(order) && (
                            <span
                              className="text-[10px] text-[#78686C] font-semibold inline-flex items-center gap-1 bg-[#F3EBE0]/80 border border-[#501122]/10 px-2 py-0.5 rounded-full shrink-0"
                              title={`Pedido hecho en la web a las ${formatTimeCaracas(order.created_at)}`}
                            >
                              <Globe className="h-2.5 w-2.5 text-[#C27A29]" />
                              <span>Web · {formatTimeCaracas(order.created_at)}</span>
                            </span>
                          )}
                          {order.wait_for_notice && (
                            <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <Hourglass className="h-3 w-3 shrink-0" /> Esperar aviso
                            </span>
                          )}
                        </div>
                        <p className="font-heading text-xl text-[#501122] font-extrabold truncate">{order.customer_name}</p>
                        {order.items && order.items.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5" data-testid={`mine-items-${order.id}`}>
                            {order.items.map((it, idx) => (
                              <div key={it.id || idx} className="flex items-center gap-1.5 bg-[#F3EBE0] rounded-full pl-1 pr-2.5 py-0.5 border border-[#501122]/10">
                                <div className="w-5 h-5 rounded-full bg-[#501122] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                                  {it.quantity}
                                </div>
                                <span className="text-xs font-semibold text-[#501122]">{it.flavor_name || it.name}</span>
                              </div>
                            ))}
                          </div>
                        ) : itemsSummary ? (
                          <p className="text-xs text-[#78686C] truncate mt-0.5" title={itemsSummary}>{itemsSummary}</p>
                        ) : null}

                        {sched && (
                          <p className={`text-[11px] font-semibold flex items-center gap-1 mt-1 ${locked ? 'text-[#78686C]' : 'text-[#C27A29]'}`} data-testid={`schedule-badge-${order.id}`}>
                            <Clock className="h-3 w-3" />{sched.label}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              releaseOrder(order.id);
                            }}
                            title="Devolver pedido a Disponibles"
                            data-testid={`release-order-btn-${order.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 border border-amber-500/30 text-xs font-bold transition-all active:scale-95"
                          >
                            <Undo2 className="h-3.5 w-3.5" />
                            <span className="text-[10px] hidden sm:inline">Devolver</span>
                          </button>
                          <span className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-[#3F634A]/10 text-[#3F634A] border border-[#3F634A]/20 text-xs font-extrabold font-mono" title="Ganancia del delivery">
                            {formatDeliveryUSD(order.delivery_fee || 0)}
                          </span>
                        </div>
                        {locked
                          ? <Badge className="bg-[#78686C] text-white rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border-0">Bloqueado</Badge>
                          : <Badge className={`${statusColors[order.status]} rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border-0`}>{statusLabels[order.status]}</Badge>}
                      </div>
                    </div>

                    {/* Notes & Recipient Meta Banners */}
                    {(() => {
                      const deliveryLocation =
                        typeof order.delivery_reference === 'string'
                          ? order.delivery_reference
                          : extractDeliveryReference(order.delivery_address, order.quote_description);
                      const customerRef =
                        typeof order.customer_reference === 'string'
                          ? order.customer_reference
                          : extractCustomerDeliveryReference(order.delivery_address, order.quote_description, deliveryLocation);
                      const { bagNote, importantNote } = splitOrderNotes(order.notes);
                      const hasMeta = bagNote || importantNote || order.receiver_name || order.receiver_phone || deliveryLocation || customerRef;
                      if (!hasMeta) return null;
                      return (
                        <div className="space-y-2" data-testid={`always-meta-${order.id}`}>
                          {deliveryLocation && (
                            <div className="bg-[#501122]/5 border border-[#501122]/15 rounded-xl px-3 py-2 flex items-start gap-1.5" data-testid={`mine-delivery-ref-${order.id}`}>
                              <MapPin className="h-3.5 w-3.5 mt-0.5 text-[#C27A29] shrink-0" />
                              <p className="text-xs text-[#501122] leading-snug">
                                <span className="font-bold">Ubicación:</span> {deliveryLocation}
                              </p>
                            </div>
                          )}
                          {customerRef && (
                            <div className="bg-[#F3EBE0]/80 border border-[#501122]/15 rounded-xl px-3 py-2 flex items-start gap-1.5" data-testid={`mine-customer-ref-${order.id}`}>
                              <FileText className="h-3.5 w-3.5 mt-0.5 text-[#501122] shrink-0" />
                              <p className="text-xs text-[#501122] leading-snug">
                                <span className="font-bold">Referencia:</span> {customerRef}
                              </p>
                            </div>
                          )}
                          {bagNote && (
                            <div className="bg-[#F3EBE0]/80 border border-[#501122]/15 rounded-xl px-3 py-2 flex items-start gap-1.5" data-testid={`mine-notes-${order.id}`}>
                              <Pencil className="h-3.5 w-3.5 mt-0.5 text-[#501122] shrink-0" />
                              <p className="text-xs text-[#501122] leading-snug">{bagNote}</p>
                            </div>
                          )}
                          {importantNote && (
                            <div className="bg-[#FEF3C7]/75 border border-[#FDE68A] rounded-xl px-3 py-2 flex items-start gap-1.5" data-testid={`mine-important-${order.id}`}>
                              <Info className="h-3.5 w-3.5 mt-0.5 text-[#C27A29] shrink-0" />
                              <p className="text-xs text-[#854D0E] leading-snug">{importantNote}</p>
                            </div>
                          )}
                          {(order.receiver_name || order.receiver_phone) && (
                            <div className="bg-[#501122]/5 border border-[#501122]/15 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2" data-testid={`mine-receiver-${order.id}`}>
                              <div className="min-w-0 flex-1 flex items-center gap-1.5">
                                <UserRound className="h-3.5 w-3.5 text-[#501122] shrink-0" />
                                <p className="text-xs font-bold text-[#1F1517] truncate">
                                  {order.receiver_name || ''}
                                  {order.receiver_name && order.receiver_phone ? ' \u00b7 ' : ''}
                                  {order.receiver_phone || ''}
                                </p>
                              </div>
                            {order.receiver_phone ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const includeTrackingLink = true;
                                  const trackingLink = `${window.location.origin}/rastreo/${order.id}`;
                                  const recipientMsg = `*Delivery de Lubo's Tiramisu*\nPedido para ${order.receiver_name || ''}\nHola, un gusto, es ${userName}. Te envian un Tiramisú Lubo's, Ya voy en camino a su ubicación para que estes pendiente, muchas gracias.${includeTrackingLink ? `\n\nPor acá puedes seguir tu pedido en tiempo real🤎\n${trackingLink}` : ''}`;
                                  openWhatsApp(order.receiver_phone, recipientMsg);
                                }}
                                title={`Enviar WhatsApp a ${order.receiver_name || 'quien recibe'}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#25D366] hover:bg-[#20BF5B] text-white text-[11px] font-bold shadow-sm active:scale-95 transition-all shrink-0 cursor-pointer"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                <span>WhatsApp</span>
                              </button>
                            ) : (
                              <span className="text-[10px] font-semibold text-[#501122] bg-[#501122]/10 px-2.5 py-0.5 rounded-full shrink-0">
                                Receptor activo
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                    {/* 4 Circular Icon Buttons Row */}
                    <div className="flex items-center justify-around gap-2 pt-1">
                      {/* 1. Botón En Camino */}
                      <div className="flex flex-col items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const g = (order.customer_gender || '').toUpperCase();
                            const treat = (g === 'F' || g === 'MUJER') ? ' querida' : ((g === 'M' || g === 'HOMBRE') ? ' hermano' : '');
                            const includeTrackingLink = true;
                            const trackingLink = `${window.location.origin}/rastreo/${order.id}`;
                            let msg = '';
                            if (order.receiver_name || order.receiver_phone) {
                              const receiverPerson = order.receiver_name || 'la persona que recibe';
                              msg = `*Delivery de Lubo's Tiramisu*\nPedido de ${order.customer_name || ''}\nHola, un gusto, es ${userName}. ya voy en vía a dejarle el pedido a ${receiverPerson}.${includeTrackingLink ? `\n\nPor acá puedes seguir tu pedido en tiempo real🤎\n${trackingLink}` : ''}`;
                            } else {
                              msg = `*Delivery de Lubo's Tiramisu*\nPedido de ${order.customer_name || ''}\n\nHola${treat}, un gusto, es ${userName}. Ya voy en camino a su ubicación para que estes pendiente.${includeTrackingLink ? `\n\nPor acá puedes seguir tu pedido en tiempo real🤎\n${trackingLink}` : ''}`;
                            }
                            openWhatsApp(order.customer_phone || '', msg);
                            if (order.status !== 'en_camino' && order.status !== 'entregado') {
                              updateStatus(order.id, 'en_camino');
                            }
                          }}
                          title="Avisar que voy en camino por WhatsApp al cliente"
                          data-testid={`btn-en-camino-${order.id}`}
                          className="w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#20BF5B] text-white flex items-center justify-center shadow-md active:scale-90 transition-all cursor-pointer"
                        >
                          <Truck className="h-5 w-5" />
                        </button>
                        <span className="text-[10px] font-bold text-[#78686C] text-center leading-tight">En camino</span>
                      </div>

                      {/* 2. Botón Ver Ruta en Google Maps */}
                      <div className="flex flex-col items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (mapsHref) {
                              try {
                                const win = window.open(mapsHref, '_blank');
                                if (!win || win.closed || typeof win.closed === 'undefined') {
                                  window.location.href = mapsHref;
                                }
                              } catch {
                                window.location.href = mapsHref;
                              }
                            } else {
                              toast.error('No hay dirección ni coordenadas registradas');
                            }
                            if (order.status !== 'en_camino' && order.status !== 'entregado') {
                              updateStatus(order.id, 'en_camino');
                            }
                          }}
                          title="Ver ruta en Google Maps"
                          data-testid={`btn-ver-ruta-${order.id}`}
                          className="w-12 h-12 rounded-full bg-[#4285F4] hover:bg-[#3367D6] text-white flex items-center justify-center shadow-md active:scale-90 transition-all cursor-pointer"
                        >
                          <Navigation className="h-5 w-5 fill-current" />
                        </button>
                        <span className="text-[10px] font-bold text-[#78686C] text-center leading-tight">Ver ruta</span>
                      </div>

                      {/* 3. Botón Llamar */}
                      <div className="flex flex-col items-center gap-1">
                        <button
                          type="button"
                          onClick={() => callCustomer(targetPhone)}
                          title={`Llamar a ${order.receiver_phone ? order.receiver_name || 'receptor' : order.customer_name}`}
                          data-testid={`btn-llamar-${order.id}`}
                          className="w-12 h-12 rounded-full bg-[#501122] hover:bg-[#3D0C19] text-white flex items-center justify-center shadow-md active:scale-90 transition-all cursor-pointer"
                        >
                          <Phone className="h-5 w-5" />
                        </button>
                        <span className="text-[10px] font-bold text-[#78686C] text-center leading-tight">Llamar</span>
                      </div>

                      {/* 4. Botón Avisar Ya Estoy en Ubicación */}
                      <div className="flex flex-col items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const msg = `Listo, ya estoy acá en la ubicación`;
                            const arrivalTargetPhone = order.receiver_phone || order.customer_phone || '';
                            openWhatsApp(arrivalTargetPhone, msg);
                          }}
                          title="Avisar por WhatsApp que ya estoy en la ubicación"
                          data-testid={`btn-ya-llegue-${order.id}`}
                          className="w-12 h-12 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-md active:scale-90 transition-all cursor-pointer"
                        >
                          <MessageCircle className="h-5 w-5" />
                        </button>
                        <span className="text-[10px] font-bold text-[#78686C] text-center leading-tight">Ya llegué</span>
                      </div>
                    </div>
                  </div>

                  {/* Button Entregado Flush at Bottom - Always enabled with 0ms instant 1-click delivery */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateStatus(order.id, 'entregado');
                    }}
                    data-testid={`deliver-order-btn-${order.id}`}
                    className="w-full flex items-center justify-center gap-2 h-12 bg-[#3F634A] hover:bg-[#2E4A37] active:bg-[#233B2B] text-white text-sm font-extrabold uppercase tracking-wider active:scale-[0.99] transition-all cursor-pointer shadow-sm select-none"
                  >
                    <Check className="h-5 w-5 stroke-[3]" />
                    <span>Entregado</span>
                  </button>
                </div>
                );
              })}
            </div>
          )}

          {/* End of active orders */}
        </div>
      )}

      {/* DATA */}
      {activeSection === 'data' && (() => {
        const periodOptions = [
          { id: 'today', label: 'Hoy', icon: Clock },
          { id: 'this_week', label: 'Esta semana', icon: Calendar },
          { id: 'last_week', label: 'Semana pasada', icon: Calendar },
          { id: 'week', label: '7 días', icon: Calendar },
          { id: 'month', label: 'Este mes', icon: TrendingUp },
          { id: 'last_month', label: 'Mes anterior', icon: TrendingUp },
          { id: 'all', label: 'Total', icon: BarChart3 },
        ];

        const formatShortDate = (ymd) => {
          if (!ymd) return '';
          return new Date(ymd + 'T12:00:00').toLocaleDateString('es-VE', {
            day: '2-digit',
            month: 'short',
          });
        };

        const formatMonthLabel = (ym) => {
          if (!ym) return '';
          const d = new Date(ym + '-15T12:00:00');
          if (isNaN(d.getTime())) return ym;
          const str = d.toLocaleDateString('es-VE', { month: 'long', year: 'numeric' });
          return str.charAt(0).toUpperCase() + str.slice(1);
        };

        const activeWeeklyStats =
          dataPeriod === 'this_week'
            ? deliveryStats?.this_week
            : dataPeriod === 'last_week'
            ? deliveryStats?.last_week
            : dataPeriod === 'week'
            ? deliveryStats?.week
            : null;

        const weeklyTitleLabel =
          dataPeriod === 'this_week'
            ? 'Esta semana'
            : dataPeriod === 'last_week'
            ? 'Semana pasada'
            : 'Últimos 7 días';

        const activeMonthlyStats =
          dataPeriod === 'month'
            ? deliveryStats?.month
            : dataPeriod === 'last_month'
            ? deliveryStats?.last_month
            : null;

        const monthlyTitleLabel =
          dataPeriod === 'month' ? 'Este mes' : 'Mes anterior';

        // Orders filtered by the currently selected period
        const periodHistoryOrders = (() => {
          if (dataPeriod === 'today') {
            if (Array.isArray(deliveryStats?.today?.orders)) return deliveryStats.today.orders;
            return completedOrders.filter(o => getCalendarDayDiff(o.delivered_at || o.updated_at) === 0);
          }
          if (dataPeriod === 'this_week' && Array.isArray(deliveryStats?.this_week?.orders)) {
            return deliveryStats.this_week.orders;
          }
          if (dataPeriod === 'last_week' && Array.isArray(deliveryStats?.last_week?.orders)) {
            return deliveryStats.last_week.orders;
          }
          if (dataPeriod === 'week' && Array.isArray(deliveryStats?.week?.orders)) {
            return deliveryStats.week.orders;
          }
          if (dataPeriod === 'month' && Array.isArray(deliveryStats?.month?.orders)) {
            return deliveryStats.month.orders;
          }
          if (dataPeriod === 'last_month' && Array.isArray(deliveryStats?.last_month?.orders)) {
            return deliveryStats.last_month.orders;
          }
          if (dataPeriod === 'all' && Array.isArray(deliveryStats?.all_time?.orders)) {
            return deliveryStats.all_time.orders;
          }
          return completedOrders;
        })();

        const currentPeriodLabel = periodOptions.find(p => p.id === dataPeriod)?.label || 'Periodo';

        return (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h2 className="font-heading text-2xl text-[#501122]" data-testid="data-title">Mi Resumen</h2>
            {activeWeeklyStats?.start_date && activeWeeklyStats?.end_date && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#501122]/8 text-[#501122] text-xs font-semibold w-fit">
                <Calendar className="h-3.5 w-3.5" />
                {formatShortDate(activeWeeklyStats.start_date)} — {formatShortDate(activeWeeklyStats.end_date)}
              </span>
            )}
            {activeMonthlyStats?.month_prefix && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#501122]/8 text-[#501122] text-xs font-semibold w-fit">
                <Calendar className="h-3.5 w-3.5" />
                {formatMonthLabel(activeMonthlyStats.month_prefix)}
              </span>
            )}
          </div>

          {/* Period Selector */}
          <div className="flex flex-wrap gap-1.5 bg-[#F0E4D8] rounded-2xl p-1.5 w-full sm:w-fit">
            {periodOptions.map(p => (
              <button key={p.id} onClick={() => setDataPeriod(p.id)} data-testid={`data-period-${p.id}`}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all duration-200
                  ${dataPeriod === p.id ? 'bg-white text-[#501122] shadow-sm' : 'text-[#78686C] hover:text-[#501122]'}`}>
                <p.icon className="h-3.5 w-3.5 shrink-0" />
                <span>{p.label}</span>
              </button>
            ))}
          </div>

          {/* Stats Grid based on period */}
          {dataPeriod === 'today' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#3F634A] flex items-center justify-center">
                    <CheckCircle2 className="h-6 w-6 text-white" />
                  </div>
                  <div>
                    <p className="font-heading text-3xl text-[#501122]">
                      {deliveryStats?.today ? Math.max(todayStats.delivered, deliveryStats.today.delivered) : todayStats.delivered}
                    </p>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Entregados hoy</p>
                  </div>
                </div>
              </div>
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#C27A29] flex items-center justify-center">
                    <Clock className="h-6 w-6 text-white" />
                  </div>
                  <div>
                    <p className="font-heading text-3xl text-[#501122]">{todayStats.pending}</p>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Pendientes</p>
                  </div>
                </div>
              </div>
              <div className="bg-[#501122] rounded-[1.5rem] p-5 col-span-2 shadow-[0_8px_30px_rgba(80,17,34,0.12)]">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-white/15 flex items-center justify-center">
                      <DollarSign className="h-7 w-7 text-white" />
                    </div>
                    <div>
                      <p className="font-heading text-3xl text-white">
                        {formatUSD(deliveryStats?.today ? Math.max(todayStats.revenue, deliveryStats.today.revenue) : todayStats.revenue)}
                      </p>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/60 mt-0.5">Ganado hoy</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold text-white/90">
                      Bs. {Math.round((deliveryStats?.today ? Math.max(todayStats.revenue, deliveryStats.today.revenue) : todayStats.revenue) * rate).toLocaleString('es-VE')}
                    </p>
                    <p className="text-[10px] text-white/50">Tasa BCV</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {(dataPeriod === 'this_week' || dataPeriod === 'last_week' || dataPeriod === 'week') && activeWeeklyStats && (
            <div className="space-y-4">
              {/* Weekly summary cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-[#501122] rounded-[1.5rem] p-5 shadow-[0_8px_30px_rgba(80,17,34,0.12)] flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/60">
                      Ganado · {weeklyTitleLabel}
                    </p>
                    <p className="font-heading text-3xl text-white mt-1">
                      {formatUSD(activeWeeklyStats.total_revenue)}
                    </p>
                    <p className="text-xs text-white/75 mt-1">
                      Bs. {Math.round((activeWeeklyStats.total_revenue || 0) * rate).toLocaleString('es-VE')}
                    </p>
                  </div>
                  <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                    <DollarSign className="h-6 w-6 text-white" />
                  </div>
                </div>

                <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">
                      Entregas · {weeklyTitleLabel}
                    </p>
                    <p className="font-heading text-3xl text-[#501122] mt-1">
                      {activeWeeklyStats.total_delivered}
                    </p>
                    <p className="text-xs text-[#78686C] mt-1">
                      {activeWeeklyStats.total_delivered > 0
                        ? `Promedio ${formatUSD(activeWeeklyStats.total_revenue / activeWeeklyStats.total_delivered)} / entrega`
                        : 'Sin entregas registradas'}
                    </p>
                  </div>
                  <div className="w-12 h-12 rounded-2xl bg-[#3F634A] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="h-6 w-6 text-white" />
                  </div>
                </div>
              </div>

              {/* Bar chart */}
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mb-4">
                  Entregas por día ({weeklyTitleLabel})
                </p>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={activeWeeklyStats.daily}>
                    <XAxis dataKey="date" tick={{ fill: '#78686C', fontSize: 10 }} tickFormatter={v => { const d = new Date(v + 'T12:00:00'); return d.toLocaleDateString('es-VE', { weekday: 'short' }); }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#78686C', fontSize: 10 }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 16, borderColor: 'rgba(80,17,34,0.1)', fontFamily: 'Outfit' }} formatter={(v) => [v, 'Entregas']} labelFormatter={(v) => new Date(v + 'T12:00:00').toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'short' })} />
                    <Bar dataKey="count" fill="#501122" radius={[8, 8, 0, 0]} name="Entregas" />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Revenue chart */}
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mb-4">
                  Ganado por día (USD)
                </p>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={activeWeeklyStats.daily}>
                    <XAxis dataKey="date" tick={{ fill: '#78686C', fontSize: 10 }} tickFormatter={v => { const d = new Date(v + 'T12:00:00'); return d.toLocaleDateString('es-VE', { weekday: 'short' }); }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#78686C', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 16, borderColor: 'rgba(80,17,34,0.1)', fontFamily: 'Outfit' }} formatter={(v) => [formatUSD(v), 'Ganado']} labelFormatter={(v) => new Date(v + 'T12:00:00').toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'short' })} />
                    <Bar dataKey="revenue" fill="#3F634A" radius={[8, 8, 0, 0]} name="USD" />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Daily breakdown list */}
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mb-3">
                  Desglose diario ({weeklyTitleLabel})
                </p>
                <div className="space-y-2">
                  {[...activeWeeklyStats.daily].reverse().map(day => (
                    <div key={day.date} className="flex items-center justify-between py-2.5 border-b border-[#501122]/5 last:border-0">
                      <div>
                        <p className="text-sm font-medium text-[#1F1517] capitalize">
                          {new Date(day.date + 'T12:00:00').toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'short' })}
                        </p>
                        <p className="text-xs text-[#78686C]">{day.count} {day.count === 1 ? 'entrega' : 'entregas'}</p>
                      </div>
                      <div className="text-right">
                        <span className="font-heading text-[#501122] block">{formatUSD(day.revenue)}</span>
                        {day.revenue > 0 && (
                          <span className="text-[10px] text-[#78686C]">
                            Bs. {Math.round(day.revenue * rate).toLocaleString('es-VE')}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {(dataPeriod === 'month' || dataPeriod === 'last_month') && activeMonthlyStats && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-[#501122] rounded-[1.5rem] p-6 shadow-[0_8px_30px_rgba(80,17,34,0.12)]">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/60">
                    Total ganado · {monthlyTitleLabel}
                  </p>
                  <p className="font-heading text-4xl text-white mt-2">{formatUSD(activeMonthlyStats.revenue)}</p>
                  <p className="text-xs text-white/75 mt-1.5">
                    Bs. {Math.round((activeMonthlyStats.revenue || 0) * rate).toLocaleString('es-VE')} (Tasa BCV)
                  </p>
                </div>
                <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex items-center gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-[#3F634A] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="h-7 w-7 text-white" />
                  </div>
                  <div>
                    <p className="font-heading text-4xl text-[#501122]">{activeMonthlyStats.delivered}</p>
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mt-0.5">
                      Entregas · {monthlyTitleLabel}
                    </p>
                    {activeMonthlyStats.delivered > 0 && (
                      <p className="text-xs text-[#78686C] mt-1">
                        Promedio {formatUSD(activeMonthlyStats.revenue / activeMonthlyStats.delivered)} / entrega
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {Array.isArray(activeMonthlyStats.daily) && activeMonthlyStats.daily.length > 0 && (
                <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mb-3">
                    Días con entregas ({monthlyTitleLabel})
                  </p>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {[...activeMonthlyStats.daily].reverse().map(day => (
                      <div key={day.date} className="flex items-center justify-between py-2.5 border-b border-[#501122]/5 last:border-0">
                        <div>
                          <p className="text-sm font-medium text-[#1F1517] capitalize">
                            {new Date(day.date + 'T12:00:00').toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'short' })}
                          </p>
                          <p className="text-xs text-[#78686C]">{day.count} {day.count === 1 ? 'entrega' : 'entregas'}</p>
                        </div>
                        <div className="text-right">
                          <span className="font-heading text-[#501122] block">{formatUSD(day.revenue)}</span>
                          <span className="text-[10px] text-[#78686C]">
                            Bs. {Math.round(day.revenue * rate).toLocaleString('es-VE')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {dataPeriod === 'all' && deliveryStats && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-[#501122] rounded-[1.5rem] p-6 shadow-[0_8px_30px_rgba(80,17,34,0.12)]">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/60">Total histórico</p>
                <p className="font-heading text-4xl text-white mt-2">{formatUSD(deliveryStats.all_time.revenue)}</p>
                <p className="text-xs text-white/75 mt-1.5">
                  Bs. {Math.round((deliveryStats.all_time.revenue || 0) * rate).toLocaleString('es-VE')} (Tasa BCV)
                </p>
              </div>
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-[#3F634A] flex items-center justify-center">
                    <Package className="h-7 w-7 text-white" />
                  </div>
                  <div>
                    <p className="font-heading text-4xl text-[#501122]">{deliveryStats.all_time.delivered}</p>
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mt-0.5">Entregas totales</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Delivery History filtered by active period */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-base text-[#78686C]">
                Historial de Entregas · {currentPeriodLabel}
              </h3>
              <span className="text-xs font-semibold text-[#501122] bg-[#501122]/8 px-2.5 py-0.5 rounded-full">
                {periodHistoryOrders.length} {periodHistoryOrders.length === 1 ? 'entrega' : 'entregas'}
              </span>
            </div>
            {periodHistoryOrders.length === 0 ? (
              <p className="text-center py-12 text-[#78686C] bg-white/60 rounded-2xl border border-[#501122]/5">
                No hay entregas completadas en este periodo ({currentPeriodLabel.toLowerCase()})
              </p>
            ) : (
              <div className="space-y-2">
                {periodHistoryOrders.map(order => (
                  <div key={order.id} className="bg-white border border-[#501122]/10 rounded-2xl p-4 shadow-[0_4px_15px_rgba(80,17,34,0.02)]" data-testid={`history-order-${order.id}`}>
                    <div className="flex justify-between items-start mb-1.5">
                      <div>
                        <p className="font-medium text-[#501122] text-sm">{order.customer_name}</p>
                        <p className="text-xs text-[#78686C]">{order.items?.map(i => `${i.flavor_name} x${i.quantity}`).join(', ')}</p>
                      </div>
                      <span className="font-heading text-[#3F634A]">{formatDeliveryUSD(order.delivery_fee || 0)}</span>
                    </div>
                    <p className="text-[10px] text-[#78686C]">
                      {new Date(order.delivered_at || order.created_at).toLocaleString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        );
      })()}

      {/* Mobile Fixed Bottom Navigation Bar (Split 50/50: Disponibles & Mis Pedidos) */}
      <div className="fixed bottom-0 left-0 right-0 md:hidden bg-white border-t border-[#501122]/20 shadow-[0_-8px_30px_rgba(0,0,0,0.18)] h-12 flex z-50 overflow-hidden">
        {/* Disponibles Half */}
        <button
          onClick={() => setActiveSection('disponibles')}
          data-testid="mobile-tab-disponibles"
          title="Disponibles"
          className={`flex-1 flex items-center justify-center gap-1.5 relative h-full border-r border-[#501122]/15 font-bold transition-colors ${
            activeSection === 'disponibles'
              ? 'bg-[#501122] text-white'
              : 'bg-white text-[#501122] hover:bg-[#501122]/5'
          }`}
        >
          <Package className="h-5 w-5" />
          {readyAvailableOrdersCount > 0 && (
            <span className={`px-1.5 py-0.2 min-w-[18px] text-[10px] font-extrabold rounded-full text-center ${
              activeSection === 'disponibles' ? 'bg-amber-400 text-[#501122]' : 'bg-[#C27A29] text-white'
            }`}>
              {readyAvailableOrdersCount}
            </span>
          )}
        </button>

        {/* Mis Pedidos Half */}
        <button
          onClick={() => setActiveSection('entregas')}
          data-testid="mobile-tab-entregas"
          title="Mis Pedidos"
          className={`flex-1 flex items-center justify-center gap-1.5 relative h-full font-bold transition-colors ${
            activeSection === 'entregas'
              ? 'bg-[#501122] text-white'
              : 'bg-white text-[#501122] hover:bg-[#501122]/5'
          }`}
        >
          <Truck className="h-5 w-5" />
          {activeOrders.length > 0 && (
            <span className={`px-1.5 py-0.2 min-w-[18px] text-[10px] font-extrabold rounded-full text-center ${
              activeSection === 'entregas' ? 'bg-emerald-400 text-[#501122]' : 'bg-[#3F634A] text-white'
            }`}>
              {activeOrders.length}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
