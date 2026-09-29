import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { SafeMapsLoader } from '@/lib/mapsLoader';
import { deliveryColor, getDistanceMeters } from '@/components/DeliveryMap';
import DeliveryRoomMap from '@/components/DeliveryRoomMap';
import api from '@/lib/api';
import { 
  Truck, 
  Package, 
  MapPin, 
  Lock, 
  Unlock, 
  Maximize, 
  Minimize, 
  Clock, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle,
  Radio,
  User,
  ShieldCheck,
  Hourglass,
  Crosshair,
  Map,
  Plus,
  Minus
} from 'lucide-react';
import { formatTimeCaracas, getCalendarDayDiff, getCaracasDateParts } from '@/lib/scheduleUtils';
import { getStoredCentralPoint, syncCentralPointWithBackend } from '@/lib/centralPoint';

const DELIVERY_ROOM_STORAGE_KEY = 'lubos_delivery_room_auth';
const REQUIRED_PIN = '241198';

// Caracas Live Clock Helper
function useCaracasTime() {
  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');

  useEffect(() => {
    const update = () => {
      const now = new Date();
      // Format in America/Caracas (UTC-4)
      const timeFmt = new Intl.DateTimeFormat('es-VE', {
        timeZone: 'America/Caracas',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });
      const dateFmt = new Intl.DateTimeFormat('es-VE', {
        timeZone: 'America/Caracas',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      setTimeStr(timeFmt.format(now));
      setDateStr(dateFmt.format(now));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  return { timeStr, dateStr };
}

// Helper: checks if an order is scheduled or created for TODAY
function isOrderForToday(order) {
  if (!order) return false;
  // If explicitly scheduled, it must be scheduled for today
  if (order.scheduled_for) {
    return getCalendarDayDiff(order.scheduled_for) === 0;
  }
  // If not scheduled, check created_at or date: only include if created today
  const ref = order.created_at || order.date;
  if (!ref) return true;
  return getCalendarDayDiff(ref) === 0;
}

// Helper: formats scheduled time for today
function getScheduleDisplay(scheduledFor) {
  if (!scheduledFor) return null;
  const d = new Date(scheduledFor);
  if (isNaN(d.getTime())) return null;

  const timeStr = formatTimeCaracas(d);
  if (!timeStr) return null;

  return { timeStr };
}

// Clean, compact dispatch card (Glassmorphism & Gradient Contrast):
// - Translucent gradient background (dark on the left for contrast, fading towards right)
// - No drop shadows
// - Scheduled hour placed at top-right corner in compact size
// - Customer name, fully rounded product chips with quantity circle, and driver bubble if assigned
function OrderDispatchCard({ order, isEnCamino, driver }) {
  const sched = getScheduleDisplay(order.scheduled_for);
  const isReady = order.status === 'listo' || order.prepared;

  // Dark-to-translucent gradient for optimal text contrast without heavy drop-shadows
  const cardThemeClass = isEnCamino
    ? 'bg-gradient-to-r from-sky-950/90 via-sky-950/60 to-sky-950/20 border-sky-400/50 hover:border-sky-300/80 hover:from-sky-950/95'
    : 'bg-gradient-to-r from-[#221217]/90 via-[#221217]/65 to-[#221217]/25 border-amber-500/40 hover:border-amber-400/70 hover:from-[#221217]/95';

  const statusBadgeClass = isEnCamino
    ? 'bg-sky-500/25 text-sky-200 border-sky-400/50'
    : 'bg-amber-500/25 text-amber-200 border-amber-400/50';

  return (
    <div
      className={`relative ${cardThemeClass} backdrop-blur-md border rounded-xl p-2.5 sm:p-3 transition-all duration-200`}
      data-testid={`dispatch-card-${order.id}`}
    >
      {/* Top Row: Left (Status + Esperar Aviso) | Right (Hora en esquina superior derecha) */}
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${statusBadgeClass}`}>
            {isEnCamino && <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse shrink-0" />}
            {isEnCamino ? 'En camino' : isReady ? 'Listo' : 'Pendiente'}
          </span>
          {order.wait_for_notice && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/25 text-amber-200 border border-amber-500/50">
              <Hourglass className="w-3 h-3 shrink-0 text-amber-400" /> Esperar aviso
            </span>
          )}
        </div>

        {/* Scheduled time badge - Esquina superior derecha */}
        {sched && (
          <div
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-xs font-black font-mono ${
              isEnCamino
                ? 'bg-sky-900/60 border-sky-400/50 text-sky-200'
                : 'bg-amber-900/60 border-amber-400/50 text-amber-200'
            }`}
            title={`Programado para hoy: ${sched.timeStr}`}
          >
            <Clock className={`w-3 h-3 shrink-0 ${isEnCamino ? 'text-sky-300' : 'text-amber-300'}`} />
            <span>{sched.timeStr}</span>
          </div>
        )}
      </div>

      {/* Main Row: Customer Name + Items on left, Delivery Avatar Bubble on right (if assigned) */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          {/* Customer Name */}
          <p className="font-heading font-extrabold text-sm sm:text-base leading-tight truncate text-white">
            {order.customer_name}
          </p>

          {/* Small Items Summary (Fully rounded pill chips with embedded quantity circle) */}
          {Array.isArray(order.items) && order.items.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {order.items.map((it, idx) => (
                <span
                  key={it.id || idx}
                  className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full text-[10px] font-medium border backdrop-blur-xs ${
                    isEnCamino
                      ? 'bg-sky-950/70 border-sky-400/40 text-sky-100'
                      : 'bg-[#2a171c]/80 border-amber-400/40 text-amber-100'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] font-black shrink-0 ${
                      isEnCamino ? 'bg-sky-400 text-black' : 'bg-amber-400 text-black'
                    }`}
                  >
                    {it.quantity}
                  </span>
                  <span className="truncate max-w-[135px]">{it.flavor_name}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {/* Delivery Driver Avatar Bubble (ONLY IF ASSIGNED - no empty placeholder) */}
        {driver && (
          <div
            className="shrink-0 flex items-center justify-center self-center"
            title={`Repartidor: ${driver.name}`}
            data-testid={`driver-bubble-${order.id}`}
          >
            <div
              className="relative w-11 h-11 sm:w-12 sm:h-12 rounded-full p-0.5 flex items-center justify-center transition-transform hover:scale-105 border border-white/30 ring-1 ring-white/20 shadow-sm"
              style={{
                backgroundColor: driver.color || (isEnCamino ? '#0284c7' : '#F59E0B'),
              }}
            >
              {driver.photo ? (
                <img
                  src={driver.photo}
                  alt={driver.name}
                  className="w-full h-full rounded-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-full h-full rounded-full flex items-center justify-center text-white font-black text-sm sm:text-base uppercase">
                  {(driver.name || 'D')[0]}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// PIN Entry / Lock Screen
function PinLockScreen({ onUnlock }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  const handleSubmit = useCallback(async (pinToTest) => {
    const candidate = pinToTest || pin;
    if (candidate === REQUIRED_PIN) {
      setLoading(true);
      setError(false);
      try {
        // Authenticate with backend to get a valid token for API queries
        const res = await api.post('/delivery-room/auth', { pin: REQUIRED_PIN });
        if (res.data?.token) {
          localStorage.setItem('token', res.data.token);
          if (res.data.user) {
            localStorage.setItem('user', JSON.stringify(res.data.user));
          }
        }
      } catch (err) {
        console.warn('Backend auth warn, continuing with local PIN auth:', err);
      } finally {
        localStorage.setItem(DELIVERY_ROOM_STORAGE_KEY, REQUIRED_PIN);
        setLoading(false);
        onUnlock();
      }
    } else {
      setError(true);
      setPin('');
      if (inputRef.current) inputRef.current.focus();
      setTimeout(() => setError(false), 2500);
    }
  }, [pin, onUnlock]);

  const handleKeyPress = (digit) => {
    if (digit === 'clear') {
      setPin('');
      return;
    }
    if (digit === 'del') {
      setPin(prev => prev.slice(0, -1));
      return;
    }
    if (pin.length < 6) {
      const next = pin + digit;
      setPin(next);
      if (next.length === 6) {
        handleSubmit(next);
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key >= '0' && e.key <= '9') {
        handleKeyPress(e.key);
      } else if (e.key === 'Backspace') {
        handleKeyPress('del');
      } else if (e.key === 'Enter') {
        handleSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pin, handleSubmit]);

  return (
    <div className="fixed inset-0 z-50 bg-[#160E12] flex flex-col items-center justify-center p-4 select-none">
      <div className="w-full max-w-sm flex flex-col items-center">
        {/* Brand & Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#7A1A33] to-[#501122] border-2 border-white/20 shadow-2xl flex items-center justify-center mb-3">
            <Truck className="w-8 h-8 text-amber-300" strokeWidth={2.2} />
          </div>
          <h1 className="text-2xl font-bold tracking-wider text-white uppercase font-heading">
            Lubo's Tiramisú
          </h1>
          <p className="text-xs uppercase tracking-widest font-semibold text-amber-400/90 mt-1">
            Sala de Entregas &bull; Monitor de Despacho
          </p>
          <span className="text-[11px] text-gray-400 mt-2">
            Ingrese la contraseña para iniciar la pantalla de monitoreo
          </span>
        </div>

        {/* PIN Dots Indicator */}
        <div className="flex items-center justify-center gap-3 mb-6">
          {[0, 1, 2, 3, 4, 5].map((idx) => {
            const isFilled = pin.length > idx;
            return (
              <div
                key={idx}
                className={`w-4 h-4 rounded-full border-2 transition-all duration-200 ${
                  error
                    ? 'border-rose-500 bg-rose-500/50 animate-bounce'
                    : isFilled
                    ? 'border-amber-400 bg-amber-400 scale-110 shadow-[0_0_12px_rgba(251,191,36,0.5)]'
                    : 'border-white/20 bg-white/5'
                }`}
              />
            );
          })}
        </div>

        {/* Error Feedback */}
        <div className="h-6 mb-3 text-center">
          {error && (
            <p className="text-xs font-semibold text-rose-400 flex items-center justify-center gap-1.5 animate-pulse">
              <AlertCircle className="w-3.5 h-3.5" />
              Contraseña incorrecta. Intente nuevamente.
            </p>
          )}
          {loading && (
            <p className="text-xs font-semibold text-amber-300 flex items-center justify-center gap-1.5 animate-pulse">
              <ShieldCheck className="w-3.5 h-3.5" />
              Verificando acceso...
            </p>
          )}
        </div>

        {/* Numeric Keypad (touch / mouse / Smart TV remote friendly) */}
        <div className="grid grid-cols-3 gap-2.5 w-full max-w-[280px]">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className="h-14 rounded-xl bg-white/5 hover:bg-white/15 active:bg-amber-400/20 text-white text-xl font-bold font-mono border border-white/10 transition-all flex items-center justify-center active:scale-95 shadow-sm"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleKeyPress('clear')}
            className="h-14 rounded-xl bg-white/5 hover:bg-white/10 active:bg-white/20 text-gray-400 text-xs font-bold uppercase tracking-wider border border-white/10 transition-all flex items-center justify-center active:scale-95"
          >
            Borrar
          </button>
          <button
            type="button"
            onClick={() => handleKeyPress('0')}
            className="h-14 rounded-xl bg-white/5 hover:bg-white/15 active:bg-amber-400/20 text-white text-xl font-bold font-mono border border-white/10 transition-all flex items-center justify-center active:scale-95 shadow-sm"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => handleKeyPress('del')}
            className="h-14 rounded-xl bg-white/5 hover:bg-white/10 active:bg-white/20 text-gray-400 text-xs font-bold uppercase tracking-wider border border-white/10 transition-all flex items-center justify-center active:scale-95"
          >
            &larr;
          </button>
        </div>

        {/* Action Button */}
        <button
          type="button"
          onClick={() => handleSubmit()}
          disabled={pin.length === 0 || loading}
          className="mt-6 w-full max-w-[280px] h-12 rounded-xl bg-gradient-to-r from-[#A32847] to-[#7A1A33] hover:from-[#B83254] hover:to-[#8E203C] active:scale-98 text-white font-bold text-sm tracking-wider uppercase transition-all shadow-lg disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center gap-2 border border-white/15"
        >
          <Unlock className="w-4 h-4" />
          Ingresar al Monitor
        </button>
      </div>
    </div>
  );
}

// Inner delivery room dashboard with map and top-left floating cards
function DeliveryRoomContent({ isLoaded, loadError, onLock }) {
  const [orders, setOrders] = useState([]);
  const [settings, setSettings] = useState({});
  const [deliveryLocations, setDeliveryLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('lubos_delivery_map_view_mode') || 'dynamic';
    } catch {
      return 'dynamic';
    }
  });
  const [staticZoom, setStaticZoom] = useState(() => {
    try {
      const saved = localStorage.getItem('lubos_delivery_map_static_zoom');
      return saved ? parseInt(saved, 10) : 13;
    } catch {
      return 13;
    }
  });
  const { timeStr, dateStr } = useCaracasTime();

  const handleToggleViewMode = (mode) => {
    const nextMode = mode || (viewMode === 'dynamic' ? 'static' : 'dynamic');
    setViewMode(nextMode);
    try {
      localStorage.setItem('lubos_delivery_map_view_mode', nextMode);
    } catch {}
  };

  const handleZoomIn = () => {
    setStaticZoom((prev) => {
      const next = Math.min(prev + 1, 18);
      try {
        localStorage.setItem('lubos_delivery_map_static_zoom', next.toString());
      } catch {}
      return next;
    });
  };

  const handleZoomOut = () => {
    setStaticZoom((prev) => {
      const next = Math.max(prev - 1, 10);
      try {
        localStorage.setItem('lubos_delivery_map_static_zoom', next.toString());
      } catch {}
      return next;
    });
  };

  // Fetch all initial or background data
  const fetchData = useCallback(async () => {
    try {
      // First try specialized endpoint
      const res = await api.get('/delivery-room/data?pin=241198', {
        headers: { 'X-Delivery-Pin': REQUIRED_PIN }
      }).catch(async () => {
        // Fallback to standard endpoints
        const [s, o, dloc] = await Promise.all([
          api.get('/settings').catch(() => ({ data: {} })),
          api.get('/orders').catch(() => ({ data: [] })),
          api.get('/delivery/locations').catch(() => ({ data: [] })),
        ]);
        return {
          data: {
            orders: Array.isArray(o.data) ? o.data : [],
            settings: s.data || {},
            deliveryLocations: Array.isArray(dloc.data) ? dloc.data : [],
          }
        };
      });

      if (res?.data) {
        const rawOrders = Array.isArray(res.data.orders) ? res.data.orders : [];
        setOrders(rawOrders);
        setSettings(res.data.settings || {});
        syncCentralPointWithBackend(res.data.settings || {});
        
        // Merge delivery locations preserving newest timestamps
        const incomingLocs = Array.isArray(res.data.deliveryLocations) ? res.data.deliveryLocations : [];
        setDeliveryLocations(prevLocs => {
          if (!Array.isArray(prevLocs) || prevLocs.length === 0) return incomingLocs;
          // Keep newer state if SSE provided recent packet
          const merged = [...incomingLocs];
          for (const prev of prevLocs) {
            const idx = merged.findIndex(m => String(m.delivery_id) === String(prev.delivery_id));
            if (idx === -1) {
              merged.push(prev);
            } else {
              const prevTime = prev.updated_at ? new Date(prev.updated_at).getTime() : 0;
              const nextTime = merged[idx].updated_at ? new Date(merged[idx].updated_at).getTime() : 0;
              if (prevTime > nextTime) {
                merged[idx] = prev;
              }
            }
          }
          return merged;
        });
      }
    } catch (e) {
      console.warn('[DeliveryRoom] Fetch data warning:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  // ── 1. SCREEN WAKE LOCK (PREVENT MONITOR SLEEP / DISPLAY TIMEOUT) ──
  useEffect(() => {
    let wakeLockSentinel = null;

    const requestWakeLock = async () => {
      if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
        try {
          wakeLockSentinel = await navigator.wakeLock.request('screen');
        } catch (e) {
          // Wake lock may be rejected if tab is hidden or permission denied
        }
      }
    };

    requestWakeLock();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockSentinel) {
        try { wakeLockSentinel.release(); } catch (_) {}
      }
    };
  }, []);

  // ── 2. REAL-TIME KEEP-ALIVE & TAB VISIBILITY SYNC ──
  useEffect(() => {
    // Immediate refresh when tab becomes visible again
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchData();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
    };
  }, [fetchData]);

  // ── 4. REAL-TIME EVENT LISTENERS (SSE & BROADCAST CHANNEL) ──
  useEffect(() => {
    fetchData();

    // Listen to real-time events from dataSync (SSE / BroadcastChannel)
    const onLocationUpdate = (e) => {
      const payload = e?.detail;
      if (!payload || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') return;
      const driverId = String(payload.driver_id || payload.delivery_id);
      setDeliveryLocations(prevLocations => {
        const list = Array.isArray(prevLocations) ? prevLocations : [];
        const existing = list.find(d => String(d.delivery_id) === driverId);

        if (existing && existing.updated_at && payload.updated_at) {
          const existingTime = new Date(existing.updated_at).getTime();
          const incomingTime = new Date(payload.updated_at).getTime();
          if (existingTime > incomingTime) {
            return prevLocations; // Discard older queued packet
          }
        }

        const filtered = list.filter(d => String(d.delivery_id) !== driverId);
        return [...filtered, {
          delivery_id: driverId,
          name: payload.name || payload.driver_name || (existing ? existing.name : 'Repartidor'),
          username: payload.username || (existing ? existing.username : ''),
          lat: payload.lat,
          lng: payload.lng,
          speed: typeof payload.speed === 'number' ? payload.speed : (existing ? existing.speed : 0),
          bearing: typeof payload.bearing === 'number' ? payload.bearing : (existing ? existing.bearing : 0),
          color: (payload.color !== undefined && payload.color !== null) ? payload.color : (existing ? existing.color : null),
          photo_url: (payload.photo_url !== undefined && payload.photo_url !== null) ? payload.photo_url : (existing ? existing.photo_url : null),
          updated_at: payload.updated_at || new Date().toISOString(),
        }];
      });
    };

    const onOrdersSync = (e) => {
      const detail = e?.detail;
      if (detail?.action === 'delete' && detail?.order_id) {
        setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
      } else if (detail?.action === 'status_change' && detail?.order_id && detail?.status) {
        // If marked as entregado or cancelado, immediately remove from display!
        if (detail.status === 'entregado' || detail.status === 'cancelado') {
          setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
        } else {
          setOrders(prev => {
            const list = Array.isArray(prev) ? prev : [];
            return list.map(o => (o.id === detail.order_id ? { ...o, status: detail.status } : o));
          });
        }
      } else {
        // Sync full list
        fetchData();
      }
    };

    // When returning to tab or window gains focus, re-fetch immediately to guarantee fresh state
    const onTabRevisit = () => {
      fetchData();
    };

    window.addEventListener('lubos:location_update', onLocationUpdate);
    window.addEventListener('lubos:orders-changed', onOrdersSync);
    window.addEventListener('lubos:tab_visible', onTabRevisit);
    window.addEventListener('focus', onTabRevisit);
    document.addEventListener('visibilitychange', onTabRevisit);

    return () => {
      window.removeEventListener('lubos:location_update', onLocationUpdate);
      window.removeEventListener('lubos:orders-changed', onOrdersSync);
      window.removeEventListener('lubos:tab_visible', onTabRevisit);
      window.removeEventListener('focus', onTabRevisit);
      document.removeEventListener('visibilitychange', onTabRevisit);
    };
  }, [fetchData]);

  // Central point
  const centralPoint = useMemo(() => {
    if (settings.central_point_lat && settings.central_point_lng) {
      return { lat: settings.central_point_lat, lng: settings.central_point_lng };
    }
    return getStoredCentralPoint();
  }, [settings]);

  // Filter only active delivery orders for TODAY (exclude entregado, cancelado, pickup, and non-today orders)
  const activeDeliveryOrders = useMemo(() => {
    return (Array.isArray(orders) ? orders : []).filter(o => {
      if (o.order_type !== 'delivery') return false;
      if (o.status === 'entregado' || o.status === 'cancelado') return false;
      if (!isOrderForToday(o)) return false;
      return true;
    });
  }, [orders]);

  // SPLIT & ORDER HIERARCHY:
  // 1. "En camino" orders at the very top (first)
  // 2. "Pendientes" orders below them (earliest scheduled or created first)
  const { enCaminoOrders, pendientesOrders } = useMemo(() => {
    const enCamino = [];
    const pendientes = [];

    for (const o of activeDeliveryOrders) {
      if (o.status === 'en_camino') {
        enCamino.push(o);
      } else {
        pendientes.push(o);
      }
    }

    // Sort enCamino by updated_at or created_at
    enCamino.sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
    // Sort pendientes by earliest scheduled time or created_at
    pendientes.sort((a, b) => {
      const timeA = a.scheduled_for ? new Date(a.scheduled_for).getTime() : new Date(a.created_at || 0).getTime();
      const timeB = b.scheduled_for ? new Date(b.scheduled_for).getTime() : new Date(b.created_at || 0).getTime();
      return timeA - timeB;
    });

    return { enCaminoOrders: enCamino, pendientesOrders: pendientes };
  }, [activeDeliveryOrders]);

  // Determine which drivers are active and on the road (outside store >= 60m)
  const driversOnRoad = useMemo(() => {
    const hasCentral = centralPoint && typeof centralPoint.lat === 'number' && typeof centralPoint.lng === 'number';
    const now = Date.now();
    return (deliveryLocations || []).filter(d => {
      if (typeof d.lat !== 'number' || typeof d.lng !== 'number') return false;
      if (d.updated_at) {
        const updatedMs = new Date(d.updated_at).getTime();
        if (now - updatedMs > 15 * 60 * 1000) return false;
      }
      if (hasCentral) {
        const dist = getDistanceMeters(centralPoint.lat, centralPoint.lng, d.lat, d.lng);
        return dist >= 60; // Driver is active outside the store
      }
      return true;
    });
  }, [deliveryLocations, centralPoint]);

  // Is there active delivery action on the map? (Orders to deliver OR drivers on the road)
  const hasActiveAction = useMemo(() => {
    return activeDeliveryOrders.length > 0 || driversOnRoad.length > 0;
  }, [activeDeliveryOrders, driversOnRoad]);

  // Smart effective view mode:
  // - If user manually locked 'static': stays in 'static'
  // - If user has 'dynamic' (auto-adapting):
  //     * hasActiveAction is TRUE (deliverys on road or orders present) -> 'dynamic'
  //     * hasActiveAction is FALSE (all deliverys in store & 0 orders) -> 'static'
  const effectiveViewMode = useMemo(() => {
    if (viewMode === 'static') return 'static';
    return hasActiveAction ? 'dynamic' : 'static';
  }, [viewMode, hasActiveAction]);

  // Toggle fullscreen mode
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
      }
    }
  };

  // Resolve driver color or avatar for an order
  const getDriverDetails = (order) => {
    if (!order.delivery_id && !order.delivery_name) {
      return null;
    }
    const match = (deliveryLocations || []).find(d => String(d.delivery_id) === String(order.delivery_id));
    const name = match?.name || order.delivery_name || 'Repartidor';
    const color = match?.color || order.delivery_color || deliveryColor(order.delivery_id);
    const photo = match?.photo_url || order.delivery_photo_url || null;
    return { name, color, photo };
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#160E12] select-none font-sans" data-testid="delivery-room-page">
      {/* ── TOP RIGHT TV STATUS BAR ── */}
      <div className="absolute top-3 right-3 z-30 flex items-center gap-2 pointer-events-auto">
        {/* Active Drivers Counter */}
        <div className="flex items-center gap-2 bg-[#1A1014]/90 border border-white/15 px-3 py-1.5 rounded-xl shadow-lg backdrop-blur-md">
          <div className="flex items-center -space-x-1.5">
            {(deliveryLocations || []).slice(0, 4).map((d) => (
              <span
                key={d.delivery_id}
                className="w-4 h-4 rounded-full border border-white/80 shadow-xs"
                style={{ backgroundColor: d.color || deliveryColor(d.delivery_id) }}
                title={d.name}
              />
            ))}
          </div>
          <span className="text-[11px] font-bold tracking-wide text-gray-200">
            {deliveryLocations.length} {deliveryLocations.length === 1 ? 'repartidor activo' : 'repartidores activos'}
          </span>
        </div>

        {/* Fullscreen Button */}
        <button
          type="button"
          onClick={toggleFullscreen}
          title="Pantalla Completa"
          className="h-8 px-2.5 rounded-xl bg-[#1A1014]/90 hover:bg-white/15 border border-white/15 text-gray-300 hover:text-white flex items-center gap-1.5 text-xs font-semibold backdrop-blur-md transition-all shadow-lg"
        >
          {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{isFullscreen ? 'Salir' : 'Pantalla Completa'}</span>
        </button>

        {/* Lock / Exit Button */}
        <button
          type="button"
          onClick={onLock}
          title="Bloquear Sala de Entregas"
          className="h-8 w-8 rounded-xl bg-[#1A1014]/90 hover:bg-rose-950/60 hover:text-rose-300 border border-white/15 text-gray-400 flex items-center justify-center backdrop-blur-md transition-all shadow-lg"
        >
          <Lock className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ── TOP-LEFT FLOATING DISPATCH CARDS (OVERLAID ON MAP) ── */}
      <aside className="absolute top-0 left-4 bottom-3 z-30 w-84 sm:w-[410px] md:w-[430px] max-w-[calc(100vw-1.5rem)] flex flex-col pointer-events-none">
        {/* Panel Header - Tab attached to the top */}
        <div className="pointer-events-auto bg-[#1A1014]/90 border-x border-b border-white/20 rounded-b-2xl pt-3.5 pb-3 px-4 shadow-[0_10px_25px_rgba(0,0,0,0.4)] backdrop-blur-xl mb-3.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#7A1A33] to-[#501122] border border-white/20 flex items-center justify-center shadow-md">
                <Truck className="w-4 h-4 text-amber-300" strokeWidth={2.2} />
              </div>
              <div>
                <h2 className="text-sm font-black tracking-wider text-white uppercase font-heading leading-tight">
                  Delivery Lubo's
                </h2>
                <div className="flex items-center gap-1.5 mt-0.5">
                  {settings.tracking_enabled === false ? (
                    <>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400"></span>
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-widest">
                        Rastreo Pausado (Modo Ahorro)
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                      </span>
                      <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest">
                        Monitoreo en Vivo
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Live Clock */}
            <div className="text-right">
              <div className="text-xs font-mono font-bold text-amber-300 tracking-tight">
                {timeStr || '--:--:--'}
              </div>
              <div className="text-[10px] font-semibold text-gray-400 capitalize">
                {dateStr}
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Cards Container */}
        <div className="pointer-events-auto flex-1 overflow-y-auto pr-1 space-y-3 custom-scrollbar min-h-0">
          {/* Empty State */}
          {enCaminoOrders.length === 0 && pendientesOrders.length === 0 && (
            <div className="bg-[#1A1014]/90 border border-white/10 rounded-2xl p-6 text-center backdrop-blur-md shadow-xl">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-sm font-bold text-white tracking-wide">
                ¡Todo al día!
              </p>
              <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                No hay pedidos de delivery pendientes en este momento. Las entregas se han completado.
              </p>
            </div>
          )}

          {/* ── 1. GRUPO: PEDIDOS EN CAMINO (SIEMPRE DE PRIMEROS) ── */}
          {enCaminoOrders.length > 0 && (
            <div className="space-y-2">
              {enCaminoOrders.map((o) => (
                <OrderDispatchCard
                  key={o.id}
                  order={o}
                  isEnCamino={true}
                  driver={getDriverDetails(o)}
                />
              ))}
            </div>
          )}

          {/* ── 2. GRUPO: PEDIDOS PENDIENTES (ABAJO DE LOS QUE ESTÁN EN CAMINO) ── */}
          {pendientesOrders.length > 0 && (
            <div className="space-y-2">
              {pendientesOrders.map((o) => (
                <OrderDispatchCard
                  key={o.id}
                  order={o}
                  isEnCamino={false}
                  driver={getDriverDetails(o)}
                />
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* ── FULL SCREEN DELIVERY MAP (BACKGROUND) ── */}
      <div className="w-full h-full">
        {loading && (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#160E12] text-amber-300">
            <RefreshCw className="w-8 h-8 animate-spin mb-3 text-amber-400" />
            <p className="text-sm font-bold tracking-wider uppercase text-gray-300">
              Cargando mapa y pedidos...
            </p>
          </div>
        )}

        {loadError && (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#160E12] text-gray-300 p-6 text-center">
            <AlertCircle className="w-10 h-10 text-rose-400 mb-2" />
            <p className="text-sm font-bold text-white">Error al cargar Google Maps</p>
            <p className="text-xs text-gray-400 mt-1 max-w-sm">
              Verifique la conexión a internet o la clave de Google Maps configurada.
            </p>
          </div>
        )}

        {isLoaded && !loadError && (
          <DeliveryRoomMap
            orders={activeDeliveryOrders}
            centralPoint={centralPoint}
            deliveryLocations={deliveryLocations}
            viewMode={effectiveViewMode}
            staticZoom={staticZoom}
          />
        )}
      </div>

      {/* ── VERTICAL VIEW MODE TOGGLE (CENTER-RIGHT - ICON ONLY) ── */}
      <div 
        className="absolute right-4 top-1/2 -translate-y-1/2 z-30 pointer-events-auto select-none"
        data-testid="delivery-view-mode-toggle"
      >
        <div className="bg-[#1A1014]/90 border border-white/20 rounded-full p-1 shadow-[0_8px_30px_rgba(0,0,0,0.7)] backdrop-blur-xl flex flex-col items-center gap-1">
          {/* 1. Dynamic / Auto Mode (Crosshair Icon) */}
          <button
            type="button"
            onClick={() => handleToggleViewMode('dynamic')}
            title={
              viewMode === 'dynamic'
                ? hasActiveAction
                  ? "Modo Dinámico Inteligente (En ruta / Siguiendo pedidos)"
                  : "Modo Dinámico Inteligente (Repartidores en tienda: En reposo panorámico)"
                : "Activar Modo Dinámico Inteligente"
            }
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 ${
              viewMode === 'dynamic'
                ? 'bg-[#501122] text-amber-300 shadow-md border border-amber-400/40 scale-105'
                : 'text-white/50 hover:text-white hover:bg-white/10'
            }`}
            data-testid="toggle-view-dynamic"
          >
            <Crosshair className={`w-5 h-5 transition-transform ${viewMode === 'dynamic' ? 'stroke-[2.5]' : 'stroke-2'}`} />
          </button>

          {/* 2. Static / Maracay City Overview Mode (Map Icon) */}
          <button
            type="button"
            onClick={() => handleToggleViewMode('static')}
            title="Vista Estática Fija (Panorámica de Maracay)"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 ${
              viewMode === 'static'
                ? 'bg-[#501122] text-amber-300 shadow-md border border-amber-400/40 scale-105'
                : 'text-white/50 hover:text-white hover:bg-white/10'
            }`}
            data-testid="toggle-view-static"
          >
            <Map className={`w-5 h-5 transition-transform ${viewMode === 'static' ? 'stroke-[2.5]' : 'stroke-2'}`} />
          </button>

          {/* 3. Static Zoom Controls (+ / -) - Visible whenever static view is active */}
          {effectiveViewMode === 'static' && (
            <>
              <div className="w-5 h-px bg-white/20 my-0.5" />
              
              {/* Zoom In (+) */}
              <button
                type="button"
                onClick={handleZoomIn}
                title="Aumentar Zoom (+)"
                disabled={staticZoom >= 18}
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-amber-300 hover:bg-white/15 active:scale-95 disabled:opacity-30 disabled:pointer-events-none transition-all"
                data-testid="toggle-zoom-in"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
              </button>

              {/* Zoom Out (-) */}
              <button
                type="button"
                onClick={handleZoomOut}
                title="Alejar Zoom (-)"
                disabled={staticZoom <= 10}
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-amber-300 hover:bg-white/15 active:scale-95 disabled:opacity-30 disabled:pointer-events-none transition-all"
                data-testid="toggle-zoom-out"
              >
                <Minus className="w-4 h-4 stroke-[2.5]" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Master component exported for /mapaentregas
export default function DeliveryRoomScreen() {
  const [unlocked, setUnlocked] = useState(() => {
    try {
      const stored = localStorage.getItem(DELIVERY_ROOM_STORAGE_KEY);
      return stored === REQUIRED_PIN;
    } catch {
      return false;
    }
  });

  const handleUnlock = () => {
    setUnlocked(true);
  };

  const handleLock = () => {
    try {
      localStorage.removeItem(DELIVERY_ROOM_STORAGE_KEY);
    } catch {}
    setUnlocked(false);
  };

  if (!unlocked) {
    return <PinLockScreen onUnlock={handleUnlock} />;
  }

  return (
    <SafeMapsLoader>
      {({ isLoaded, loadError }) => (
        <DeliveryRoomContent
          isLoaded={isLoaded}
          loadError={loadError}
          onLock={handleLock}
        />
      )}
    </SafeMapsLoader>
  );
}
