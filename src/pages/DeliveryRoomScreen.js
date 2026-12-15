import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { SafeMapsLoader } from '@/lib/mapsLoader';
import { deliveryColor, getDistanceMeters } from '@/components/DeliveryMap';
import DeliveryRoomMap from '@/components/DeliveryRoomMap';
import FloatingMapRecordsBar from '@/components/FloatingMapRecordsBar';
import api from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import { 
  Truck, 
  MapPin, 
  Lock, 
  Unlock, 
  Maximize, 
  Minimize, 
  Clock, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle,
  ShieldCheck,
  Hourglass,
  Crosshair,
  Map as MapIcon,
  Plus,
  Minus,
  Globe
} from 'lucide-react';
import { formatTimeCaracas, getCalendarDayDiff, getCaracasDateParts, isWebOrder } from '@/lib/scheduleUtils';
import { getStoredCentralPoint, syncCentralPointWithBackend } from '@/lib/centralPoint';

const DELIVERY_ROOM_STORAGE_KEY = 'lubos_delivery_room_auth';
const REQUIRED_PIN = '241198';

// Lubo's Official Logo in Ivory Yellow (#FBF6CA)
function LuboLogo({ className = 'h-8 sm:h-9 w-auto' }) {
  return (
    <svg
      viewBox="0 0 1876 703"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Lubo's"
    >
      <path d="M526.034 550.994C526.034 550.994 572.941 702.885 571.824 702.885C552.28 702.885 145.748 545.968 0 540.384V508.554C11.7269 507.437 26.8043 507.437 44.6738 507.437L164.176 124.918C187.071 50.089 251.848 19.3757 310.483 23.8431C488.061 36.6868 410.999 277.367 303.223 169.591C346.222 156.748 381.961 84.1527 345.663 69.0753C330.586 62.9327 306.574 79.1269 289.263 136.644C256.316 246.654 204.383 425.349 179.812 511.346C331.703 519.722 507.606 550.994 526.034 550.994Z" fill="#FBF6CA" />
      <path d="M782.018 298.028C791.511 284.626 808.822 290.769 803.238 306.405C775.317 379.558 736.786 505.203 639.62 503.528C594.946 502.411 557.532 470.581 553.623 425.907C527.377 469.464 492.755 504.086 441.38 503.528C385.538 502.411 340.306 452.153 359.292 388.493C377.72 325.391 409.55 213.148 427.42 150.605H556.974C548.597 179.085 517.884 291.327 515.651 301.379C506.157 344.936 544.688 340.469 568.701 316.456C574.285 310.872 579.311 304.73 583.22 298.587L625.66 150.605H755.214C746.279 179.085 716.124 291.327 713.89 301.379C708.306 325.95 717.799 334.884 731.76 334.326C753.538 333.209 769.733 315.34 782.018 298.028Z" fill="#FBF6CA" />
      <path d="M932.225 334.326C969.639 343.261 1004.82 219.291 969.081 216.499C951.211 215.382 933.342 242.186 923.848 270.666L920.498 280.717C913.797 306.405 915.472 330.417 932.225 334.326ZM1020.46 149.488C1173.46 158.423 1102.54 514.138 933.9 510.229C907.654 509.67 880.292 494.593 864.656 466.672L852.929 503.528H716.674C736.777 440.426 825.008 158.423 856.279 57.3485H988.067C979.132 86.3864 966.289 127.71 952.328 174.617C970.756 158.423 992.534 147.813 1020.46 149.488Z" fill="#FBF6CA" />
      <path d="M1409.2 298.028C1418.69 284.626 1436 290.769 1430.42 306.405C1415.34 345.494 1385.74 359.455 1357.82 358.338C1326.55 440.426 1264.01 514.138 1197 510.229C1043.99 501.294 1115.47 139.437 1284.11 142.787C1376.81 145.021 1393 236.044 1368.43 326.508C1380.72 325.95 1395.24 318.132 1409.2 298.028ZM1286.9 341.585C1293.04 342.144 1299.19 338.793 1305.33 333.209C1295.28 321.482 1291.37 306.405 1296.95 291.327C1300.3 281.276 1309.24 274.575 1320.41 274.575C1325.99 274.575 1331.02 276.25 1334.93 279.042C1341.63 252.796 1340.51 227.667 1323.76 223.758C1286.34 214.824 1251.16 338.793 1286.9 341.585Z" fill="#FBF6CA" />
      <path d="M1503.52 3.18151C1537.02 14.9084 1546.52 43.9463 1542.61 72.4259C1535.91 119.333 1501.84 150.047 1453.82 157.306C1412.49 164.007 1421.99 157.864 1424.22 121.567C1452.14 128.268 1471.69 129.943 1485.65 121.009C1477.83 121.567 1469.45 120.45 1461.64 117.658C1429.25 107.048 1412.49 72.4259 1424.22 41.1542C1435.39 9.32414 1471.13 -7.42851 1503.52 3.18151Z" fill="#FBF6CA" />
      <path d="M1853.49 298.028C1862.98 284.626 1880.29 290.769 1874.71 306.405C1836.18 408.038 1804.91 513.579 1679.26 511.346C1596.06 509.67 1510.62 455.504 1521.23 362.805C1524.58 333.767 1542.45 305.288 1567.58 282.393C1580.42 261.173 1659.72 136.086 1674.8 109.282H1776.43C1773.08 113.749 1771.4 119.333 1770.84 125.476C1766.38 184.11 1803.79 245.537 1831.71 322.599C1840.09 315.898 1847.91 306.963 1853.49 298.028ZM1591.59 296.353C1576.51 356.104 1698.25 348.845 1693.22 287.418C1690.43 258.939 1667.54 217.057 1665.86 172.942C1656.37 186.344 1603.32 278.484 1591.59 296.353Z" fill="#FBF6CA" />
    </svg>
  );
}

// Caracas Live Clock Helper (hora:minuto + fecha)
function useCaracasTime() {
  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');

  useEffect(() => {
    const update = () => {
      const now = new Date();
      const timeFmt = new Intl.DateTimeFormat('es-VE', {
        timeZone: 'America/Caracas',
        hour: '2-digit',
        minute: '2-digit',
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

function isCoordinateOrUrlGarbage(str) {
  if (!str) return true;
  const s = str.trim();
  if (s.length === 0) return true;
  if (/@-?\d+\.\d+/.test(s)) return true;
  if (/data=!|!\d+m|!\d+d|!3d|!4d|entry=ttu|g_ep=/.test(s)) return true;
  if (/https?:|\/maps|\.goo\.gl|goo\.gl|g\.co/.test(s)) return true;
  if (/%22[NSEW]|%C2%B0|[°'\"”][NSEW]|[\d.]+[°'\"”][\d.]+[NSEW]/i.test(s)) return true;
  if (/^[-+0-9.,\s@\/%()]+$/.test(s)) return true;
  const words = s
    .split(/[\s,./\\;:=+_\-()]+/)
    .filter((w) => w.length >= 3 && !/^[0-9]+$/.test(w) && !/^(data|ttu|hl|entry|maps|view|utm|http|https|www)$/i.test(w));
  return words.length === 0;
}

const ROOM_HUMAN_REF_REGEX = /\b(?:frente\s+a|frente\s+al|frente\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]|diagonal\s+a|diagonal\s+al|diagonal\s+la|al\s+lado\s+de|entrando\s+por|cerca\s+de|detr[aá]s\s+de|pasando\s+el|pasando\s+la|casa\s+#?[A-Za-z0-9-]+|apto\.?\s+[A-Za-z0-9-]+|apartamento\s+[A-Za-z0-9-]+|piso\s+\d+|port[oó]n\b|reja\b|estacionamiento\b|exactamente\s+en)\b/i;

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

function extractDeliveryReference(address, quoteDesc) {
  if (!address) return '';
  const cleaned = cleanLocationAddressText(address);
  if (isPlaceholderLocationText(cleaned) || isCoordinateOrUrlGarbage(cleaned)) {
    return '';
  }
  const hasGeocodedSuffix = /,\s*(?:Maracay(?:\s+\d{4})?|(?:Estado\s+)?Aragua(?:\s+\d{4})?|Parroquia\s+[^,]+|Municipio\s+[^,]+|Venezuela)\.?$/i.test(cleaned);
  if (!hasGeocodedSuffix && ROOM_HUMAN_REF_REGEX.test(cleaned)) {
    return '';
  }
  if (quoteDesc && String(quoteDesc).includes('DIR_REF:')) {
    const m = String(quoteDesc).match(/DIR_REF:([^|]*)/);
    const dirRef = cleanLocationAddressText(m?.[1] || '');
    if (dirRef && dirRef.toLowerCase() === cleaned.toLowerCase() && !hasGeocodedSuffix) {
      return '';
    }
  }
  return cleaned
    .replace(/^[2-9CFGHJMPQRVWX]{4}(?:\+|\s+)[2-9CFGHJMPQRVWX]{2,3}\s+/i, '')
    .replace(/\b(?:Urbanizaci[oó]n|Urb\.)\s+/gi, 'Urb ')
    .replace(/\bUrbanizaci[oó]n\b/gi, 'Urb')
    .replace(/(?:,\s*(?:Avenida|Av\.?|Calle|C\.|Carrera|Autopista|Carretera)\s+[^,]+)+/gi, '')
    .replace(/(?:,\s*(?:Parroquia|Municipio)\s+[^,]+)+/gi, '')
    .replace(/(?:,\s*(?:Maracay(?:\s+\d{4})?|(?:Estado\s+)?Aragua(?:\s+\d{4})?|Venezuela))+\.?$/gi, '')
    .replace(/\.+$/, '')
    .trim();
}

// Helper: checks if an active order belongs on today's dispatch board
// Active (undelivered) orders without a future scheduled_for date always appear until delivered or cancelled,
// even if created late the previous evening or approved today.
function isOrderForToday(order) {
  if (!order) return false;
  // If explicitly scheduled, include if scheduled for today or already due (exclude future days > 0)
  if (order.scheduled_for) {
    return getCalendarDayDiff(order.scheduled_for) <= 0;
  }
  // If the order is still active (pendiente, en_camino, en_preparacion, listo), it is pending delivery right now
  if (['pendiente', 'en_camino', 'en_preparacion', 'listo'].includes(order.status)) {
    return true;
  }
  // For delivered orders fallback: check created_at or date for today
  const ref = order.paid_at || order.created_at || order.date;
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

// Minimalist dispatch card:
// - Active orders: subtle circular radial gradient (transparent at top-center 50% 0%, radiating to subtle yellow for pending or characteristic blue for en camino)
// - Delivered orders: smaller, greyed out, with the last 3 at the bottom of the panel in progressive blur & opacity
function OrderDispatchCard({
  order,
  isEnCamino,
  isDelivered = false,
  fadeStyle = null,
  driver,
  flavorLookup = null,
  cardRef = null,
  itemsRowRef = null,
  driverBubbleRef = null,
  highlightMode = null,
}) {
  const sched = getScheduleDisplay(order.scheduled_for);
  const deliveredTime = isDelivered ? getScheduleDisplay(order.delivered_at || order.updated_at) : null;
  const isReady = order.status === 'listo' || order.prepared;
  const deliveryLocation =
    typeof order.delivery_reference === 'string'
      ? order.delivery_reference
      : extractDeliveryReference(order.delivery_address, order.quote_description);

  const renderItemThumb = (it, idx, sizeMode = 'active') => {
    const itemLabel = it.flavor_name || it.name || 'Tiramisú';
    const itemImage = flavorLookup ? flavorLookup.getImage(it) : it.flavor?.image || null;
    const initials =
      itemLabel
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase() || 'T';
    const isTiny = sizeMode === 'delivered';
    const boxSize = isTiny ? 'w-6 h-6' : 'w-8 h-8 sm:w-9 sm:h-9';
    const radius = isTiny ? 'rounded-lg' : 'rounded-xl';
    const badgeSize = isTiny ? 'min-w-[12px] h-[12px] text-[7.5px] -bottom-1.5' : 'min-w-[13px] h-[13px] text-[8px] -bottom-1.5';

    return (
      <div
        key={it.id || `${order.id}-item-${idx}`}
        className={`relative ${boxSize} shrink-0 select-none`}
        title={`${itemLabel} x${it.quantity}`}
        data-testid={`dispatch-item-thumb-${order.id}-${idx}`}
      >
        <div className={`w-full h-full ${radius} border border-white/25 bg-[#FFFEE8] overflow-hidden shadow-2xs flex items-center justify-center`}>
          {itemImage ? (
            <>
              <img
                src={itemImage}
                alt={itemLabel}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  const fb = e.currentTarget.nextElementSibling;
                  if (fb) fb.style.display = 'flex';
                }}
              />
              <span className="hidden w-full h-full items-center justify-center bg-[#2A181E] font-heading text-[8.5px] font-bold text-[#FBF6CA]">
                {initials}
              </span>
            </>
          ) : (
            <span className="w-full h-full flex items-center justify-center bg-[#2A181E] font-heading text-[8.5px] font-bold text-[#FBF6CA]">
              {initials}
            </span>
          )}
        </div>
        <span
          className={`absolute left-1/2 -translate-x-1/2 ${badgeSize} px-[3px] rounded-full bg-[#501122] text-white font-['Outfit',sans-serif] not-italic font-bold tabular-nums leading-none flex items-center justify-center ring-1 ring-white shadow-xs`}
          data-testid={`dispatch-item-qty-${order.id}-${idx}`}
        >
          {it.quantity}
        </span>
      </div>
    );
  };

  if (isDelivered) {
    const deliveredHighlightClass =
      highlightMode === 'to_entregado'
        ? 'ring-1 ring-white/40 shadow-[0_0_20px_rgba(255,255,255,0.18)]'
        : '';
    const deliveredItems = Array.isArray(order.items) ? order.items : [];

    return (
      <div
        ref={cardRef}
        style={fadeStyle || undefined}
        className={`relative bg-white/[0.04] border border-white/10 rounded-xl py-1.5 px-2.5 mx-1 grayscale transition-[opacity,filter,border-color,box-shadow] duration-500 ease-out will-change-transform select-none ${deliveredHighlightClass}`}
        data-testid={`dispatch-card-delivered-${order.id}`}
      >
        <div className="flex items-stretch justify-between gap-2">
          <div className="min-w-0 flex-1 flex flex-col justify-center">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-bold uppercase tracking-wider bg-white/10 text-white/70 border border-white/15 shrink-0">
                <CheckCircle2 className="w-2.5 h-2.5 text-white/70 shrink-0" />
                Entregado
              </span>
              {isWebOrder(order) && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8px] font-semibold bg-white/10 text-white/75 border border-white/15 shrink-0" title={`Pedido hecho en la web a las ${formatTimeCaracas(order.created_at)}`}>
                  <Globe className="w-2 h-2 text-[#FDE047]" />
                  <span>Web {formatTimeCaracas(order.created_at)}</span>
                </span>
              )}
              <p className="font-heading font-bold text-xs sm:text-[12.5px] leading-tight truncate text-white/75">
                {order.customer_name}
              </p>
            </div>

            {deliveryLocation && (
              <div className="mt-1 flex items-center">
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-medium bg-white/[0.06] border border-white/10 text-white/70 max-w-full"
                  title={deliveryLocation}
                  data-testid={`dispatch-location-${order.id}`}
                >
                  <MapPin className="w-2.5 h-2.5 shrink-0 text-white/60" />
                  <span className="truncate">{deliveryLocation}</span>
                </span>
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-col items-end justify-between gap-1">
            {deliveredTime && (
              <span className="text-[9.5px] font-mono font-semibold text-white/50 tabular-nums leading-none">
                {deliveredTime.timeStr}
              </span>
            )}
            <div className={`flex items-center justify-end gap-1.5 ${deliveredTime ? 'mt-auto' : 'my-auto'}`}>
              {deliveredItems.length > 0 && (
                <div
                  ref={itemsRowRef}
                  className="pb-1 flex items-center justify-end gap-1"
                  data-testid={`dispatch-items-visual-${order.id}`}
                >
                  {deliveredItems.slice(0, 3).map((it, idx) => renderItemThumb(it, idx, 'delivered'))}
                  {deliveredItems.length > 3 && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[8.5px] font-bold bg-white/[0.06] border border-white/10 text-white/60 shrink-0">
                      +{deliveredItems.length - 3}
                    </span>
                  )}
                </div>
              )}
              {driver && (
                <div
                  ref={driverBubbleRef}
                  className="w-7 h-7 rounded-full p-0.5 flex items-center justify-center border border-white/25 bg-white/15 shrink-0"
                  title={`Entregado por: ${driver.name}`}
                >
                  {driver.photo ? (
                    <img
                      src={driver.photo}
                      alt={driver.name}
                      className="w-full h-full rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full flex items-center justify-center text-white font-black text-[10px] uppercase">
                      {(driver.name || 'D')[0]}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isWaitNotice = !isEnCamino && Boolean(order.wait_for_notice);

  const statusBadgeClass = isEnCamino
    ? 'bg-blue-500/20 text-blue-200 border-blue-400/35'
    : isWaitNotice
    ? 'bg-slate-200/20 text-slate-100 border-slate-300/35'
    : 'bg-amber-400/20 text-amber-200 border-amber-300/35';

  const cardBorderClass = isEnCamino
    ? 'border-blue-400/25 hover:border-blue-400/40'
    : isWaitNotice
    ? 'border-slate-300/25 hover:border-slate-200/45'
    : 'border-amber-300/25 hover:border-amber-300/40';

  const activeHighlightClass =
    highlightMode === 'new'
      ? isWaitNotice
        ? 'ring-2 ring-slate-200/70 shadow-[0_0_26px_rgba(203,213,225,0.35)]'
        : 'ring-2 ring-amber-300/70 shadow-[0_0_26px_rgba(251,191,36,0.35)]'
      : highlightMode === 'to_en_camino'
      ? 'ring-2 ring-blue-400/75 shadow-[0_0_28px_rgba(59,130,246,0.45)]'
      : '';

  // Circular radial gradient where transparent is at top-center (50% 0%) and transitions outward to subtle yellow, cool slate-white, or characteristic blue
  const cardRadialBackground = isEnCamino
    ? 'radial-gradient(80% 115% at 50% 0%, rgba(255, 255, 255, 0.03) 0%, rgba(59, 130, 246, 0.05) 36%, rgba(59, 130, 246, 0.20) 75%, rgba(37, 99, 235, 0.32) 100%)'
    : isWaitNotice
    ? 'radial-gradient(80% 115% at 50% 0%, rgba(255, 255, 255, 0.03) 0%, rgba(203, 213, 225, 0.06) 36%, rgba(203, 213, 225, 0.19) 75%, rgba(226, 232, 240, 0.28) 100%)'
    : 'radial-gradient(80% 115% at 50% 0%, rgba(255, 255, 255, 0.03) 0%, rgba(251, 191, 36, 0.04) 36%, rgba(251, 191, 36, 0.17) 75%, rgba(245, 158, 11, 0.27) 100%)';

  return (
    <div
      ref={cardRef}
      style={{ background: cardRadialBackground }}
      className={`relative border ${cardBorderClass} rounded-2xl p-2.5 sm:px-3 sm:py-2.5 transition-[opacity,filter,border-color,box-shadow] duration-500 ease-out will-change-transform ${activeHighlightClass}`}
      data-testid={`dispatch-card-${order.id}`}
    >
      <div className="flex items-stretch justify-between gap-2.5">
        {/* Left Column: Status + Customer Name + Location Bubble */}
        <div className="min-w-0 flex-1 flex flex-col justify-center">
          <div className="flex items-center gap-1.5 flex-wrap mb-1">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase tracking-wider border ${statusBadgeClass}`}>
              {isEnCamino ? (
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse shrink-0" />
              ) : isWaitNotice ? (
                <span className="w-1.5 h-1.5 rounded-full bg-slate-200 shrink-0" />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" />
              )}
              {isEnCamino ? 'En camino' : isReady ? 'Listo' : 'Pendiente'}
            </span>
            {isWebOrder(order) && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold bg-white/10 text-white/90 border border-white/15 shrink-0"
                title={`Pedido hecho en la web a las ${formatTimeCaracas(order.created_at)}`}
              >
                <Globe className="w-2.5 h-2.5 text-[#FDE047]" />
                <span>Web · {formatTimeCaracas(order.created_at)}</span>
              </span>
            )}
            {order.wait_for_notice && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-200/15 text-slate-100 border border-slate-300/35">
                <Hourglass className="w-2.5 h-2.5 shrink-0 text-slate-200" /> Esperar aviso
              </span>
            )}
          </div>

          {/* Customer Name */}
          <p className="font-heading font-extrabold text-[13.5px] sm:text-[15px] leading-tight truncate text-white">
            {order.customer_name}
          </p>

          {/* Location Bubble */}
          {deliveryLocation && (
            <div className="mt-1 flex items-center" data-testid={`dispatch-location-wrap-${order.id}`}>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-white/[0.08] border border-white/15 max-w-full ${isWaitNotice ? 'text-slate-200/90' : 'text-[#FBF6CA]/90'}`}
                title={deliveryLocation}
                data-testid={`dispatch-location-${order.id}`}
              >
                <MapPin className={`w-2.5 h-2.5 shrink-0 ${isWaitNotice ? 'text-slate-300' : 'text-amber-300'}`} />
                <span className="truncate">{deliveryLocation}</span>
              </span>
            </div>
          )}
        </div>

        {/* Right Column: Scheduled Time on Top, Right-Aligned Portions + Driver Photo on Right Below */}
        <div className="shrink-0 flex flex-col items-end justify-between gap-1.5 max-w-[54%]">
          {sched && (
            <div
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10.5px] font-bold font-mono text-white/90"
              title={`Programado para hoy: ${sched.timeStr}`}
            >
              <Clock className="w-2.5 h-2.5 shrink-0 text-white/70" />
              <span>{sched.timeStr}</span>
            </div>
          )}

          <div className={`flex items-center justify-end gap-2 ${sched ? 'mt-auto' : 'my-auto'}`}>
            {Array.isArray(order.items) && order.items.length > 0 && (
              <div
                ref={itemsRowRef}
                className="pb-1 flex flex-wrap items-center justify-end gap-1.5"
                data-testid={`dispatch-items-visual-${order.id}`}
              >
                {order.items.map((it, idx) => renderItemThumb(it, idx, 'active'))}
              </div>
            )}

            {driver && (
              <div
                ref={driverBubbleRef}
                className="shrink-0 flex items-center justify-center self-center"
                title={`Repartidor: ${driver.name}`}
                data-testid={`driver-bubble-${order.id}`}
              >
                <div
                  className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full p-0.5 flex items-center justify-center transition-transform hover:scale-105 border border-white/30 ring-1 ring-white/20 shadow-sm"
                  style={{
                    backgroundColor: driver.color || (isEnCamino ? '#0284c7' : isWaitNotice ? '#94A3B8' : '#F59E0B'),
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
                    <div className="w-full h-full rounded-full flex items-center justify-center text-white font-black text-xs sm:text-sm uppercase">
                      {(driver.name || 'D')[0]}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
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
  const [flavors, setFlavors] = useState(() => getLocalCache('delivery_room_flavors') || []);
  const [settings, setSettings] = useState({});
  const [deliveryLocations, setDeliveryLocations] = useState([]);
  const [recordsProgress, setRecordsProgress] = useState(() => getLocalCache('delivery_room_records_progress') || null);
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

  // Cache driver photos in memory so lightweight polls don't re-transfer base64 images
  const driverPhotosRef = useRef(new Map());
  const isFetchingRef = useRef(false);
  const lastSseLocationAtRef = useRef(0);
  const lastOrdersSignatureRef = useRef('');
  const recordsDebounceRef = useRef(null);
  const applyRecordsProgress = useCallback((rp) => {
    if (rp && typeof rp === 'object' && rp.today && rp.month) {
      setLocalCache('delivery_room_records_progress', rp);
      setRecordsProgress(rp);
    }
  }, []);
  const panelBodyRef = useRef(null);
  const activeOrdersRef = useRef(null);
  const deliveredListRef = useRef(null);
  const [maxDeliveredFit, setMaxDeliveredFit] = useState(6);

  // iPhone-style FLIP & status transition animation refs
  const cardElementsRef = useRef(new Map());
  const itemsRowElementsRef = useRef(new Map());
  const driverBubbleElementsRef = useRef(new Map());
  const prevRectsRef = useRef(new Map());
  const prevStatusMapRef = useRef(new Map());
  const prevItemsLeftMapRef = useRef(new Map());
  const prevDriverKeyMapRef = useRef(new Map());
  const hasInitializedAnimRef = useRef(false);
  const [cardHighlights, setCardHighlights] = useState({});

  const registerCardRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      cardElementsRef.current.set(key, el);
    } else {
      cardElementsRef.current.delete(key);
    }
  }, []);

  const registerItemsRowRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      itemsRowElementsRef.current.set(key, el);
    } else {
      itemsRowElementsRef.current.delete(key);
    }
  }, []);

  const registerDriverBubbleRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      driverBubbleElementsRef.current.set(key, el);
    } else {
      driverBubbleElementsRef.current.delete(key);
    }
  }, []);

  // Merge incoming locations into state while preserving cached driver photos and newest timestamps
  const mergeIncomingLocations = useCallback((incomingLocs) => {
    const list = Array.isArray(incomingLocs) ? incomingLocs : [];
    list.forEach(loc => {
      if (loc.delivery_id && loc.photo_url) {
        driverPhotosRef.current.set(String(loc.delivery_id), loc.photo_url);
      }
    });

    setDeliveryLocations(prevLocs => {
      const prevList = Array.isArray(prevLocs) ? prevLocs : [];
      const prevMap = new Map(prevList.map(p => [String(p.delivery_id), p]));

      const merged = list.map(inc => {
        const idStr = String(inc.delivery_id);
        const prev = prevMap.get(idStr);
        const cachedPhoto = inc.photo_url || prev?.photo_url || driverPhotosRef.current.get(idStr) || null;
        if (!prev) {
          return { ...inc, photo_url: cachedPhoto };
        }
        const prevTime = prev.updated_at ? new Date(prev.updated_at).getTime() : 0;
        const nextTime = inc.updated_at ? new Date(inc.updated_at).getTime() : 0;
        if (prevTime > nextTime) {
          return {
            ...inc,
            ...prev,
            photo_url: cachedPhoto,
            color: inc.color || prev.color || null,
          };
        }
        return {
          ...prev,
          ...inc,
          photo_url: cachedPhoto,
          color: inc.color || prev.color || null,
        };
      });

      // Also keep any driver that arrived via SSE in the last 60s if not yet in DB list
      const nowMs = Date.now();
      for (const prev of prevList) {
        const idStr = String(prev.delivery_id);
        if (!merged.some(m => String(m.delivery_id) === idStr)) {
          const prevTime = prev.updated_at ? new Date(prev.updated_at).getTime() : 0;
          if (nowMs - prevTime < 60000) {
            merged.push(prev);
          }
        }
      }

      return merged;
    });
  }, []);

  // Fetch full data (initial mount or when orders/settings change)
  const fetchData = useCallback(async (isLite = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    try {
      const url = `/delivery-room/data?pin=241198${isLite ? '&lite=1' : ''}`;
      const res = await api.get(url, {
        headers: { 'X-Delivery-Pin': REQUIRED_PIN }
      }).catch(async () => {
        const [s, o, dloc] = await Promise.all([
          api.get('/settings').catch(() => ({ data: {} })),
          api.get('/orders').catch(() => ({ data: [] })),
          api.get(`/delivery/locations${isLite ? '?lite=1' : ''}`).catch(() => ({ data: [] })),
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
        if (res.data.orders_signature) {
          lastOrdersSignatureRef.current = res.data.orders_signature;
        }
        const rawOrders = Array.isArray(res.data.orders) ? res.data.orders : [];
        rawOrders.forEach(o => {
          if (o.delivery_id && o.delivery_photo_url) {
            driverPhotosRef.current.set(String(o.delivery_id), o.delivery_photo_url);
          }
        });
        setOrders(rawOrders.map(o => ({
          ...o,
          delivery_photo_url: o.delivery_photo_url || (o.delivery_id ? driverPhotosRef.current.get(String(o.delivery_id)) || null : null),
        })));
        if (Array.isArray(res.data.flavors) && res.data.flavors.length > 0) {
          setLocalCache('delivery_room_flavors', res.data.flavors);
          setFlavors(res.data.flavors);
        }
        if (res.data.settings) {
          setSettings(res.data.settings);
          syncCentralPointWithBackend(res.data.settings);
        }
        if (res.data.recordsProgress) {
          applyRecordsProgress(res.data.recordsProgress);
        }
        mergeIncomingLocations(res.data.deliveryLocations);
      }
    } catch (e) {
      console.warn('[DeliveryRoom] Fetch data warning:', e);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, [mergeIncomingLocations, applyRecordsProgress]);

  // Ultra-lightweight locations + order-signature fallback sync (~350 bytes)
  const fetchLocationsOnly = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    let shouldRefreshOrders = false;
    try {
      const res = await api.get('/delivery-room/data?pin=241198&only_locations=1', {
        headers: { 'X-Delivery-Pin': REQUIRED_PIN }
      });
      if (res?.data) {
        if (typeof res.data.tracking_enabled === 'boolean') {
          setSettings(prev => (prev.tracking_enabled === res.data.tracking_enabled ? prev : { ...prev, tracking_enabled: res.data.tracking_enabled }));
        }
        mergeIncomingLocations(res.data.deliveryLocations);
        if (res.data.recordsProgress) {
          applyRecordsProgress(res.data.recordsProgress);
        }
        if (res.data.orders_signature && res.data.orders_signature !== lastOrdersSignatureRef.current) {
          lastOrdersSignatureRef.current = res.data.orders_signature;
          shouldRefreshOrders = true;
        }
      }
    } catch (_) {
      // silent fallback
    } finally {
      isFetchingRef.current = false;
    }
    if (shouldRefreshOrders) {
      fetchData(true);
    }
  }, [mergeIncomingLocations, fetchData, applyRecordsProgress]);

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

  // ── 2. REAL-TIME EVENT LISTENERS (SSE & BROADCAST CHANNEL) ──
  useEffect(() => {
    fetchData(false);

    // Listen to real-time events from dataSync (SSE / BroadcastChannel)
    const onLocationUpdate = (e) => {
      const payload = e?.detail;
      if (!payload || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') return;
      lastSseLocationAtRef.current = Date.now();
      const driverId = String(payload.driver_id || payload.delivery_id);
      if (payload.photo_url) {
        driverPhotosRef.current.set(driverId, payload.photo_url);
      }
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
          photo_url: (payload.photo_url !== undefined && payload.photo_url !== null)
            ? payload.photo_url
            : (existing?.photo_url || driverPhotosRef.current.get(driverId) || null),
          updated_at: payload.updated_at || new Date().toISOString(),
        }];
      });
    };

    const scheduleRecordsRefresh = () => {
      if (recordsDebounceRef.current) clearTimeout(recordsDebounceRef.current);
      recordsDebounceRef.current = setTimeout(() => {
        fetchLocationsOnly();
      }, 1500);
    };

    const onOrdersSync = (e) => {
      const detail = e?.detail;
      const action = detail?.action;
      const affectsRevenue =
        action === 'create' ||
        action === 'convert_quote' ||
        action === 'delete' ||
        action === 'update' ||
        action === 'edit' ||
        (action === 'status_change' &&
          (detail?.status === 'cancelado' ||
            detail?.previous_status === 'sin_pagar' ||
            detail?.previous_status === 'cancelado'));

      if (affectsRevenue && detail?.action !== 'delete_quote' && detail?.action !== 'update_quote' && !detail?.is_quote) {
        scheduleRecordsRefresh();
      }

      if (detail?.action === 'delete' && detail?.order_id) {
        setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
      } else if (detail?.action === 'status_change' && detail?.order_id && detail?.status) {
        if (detail.status === 'cancelado' || detail.status === 'sin_pagar' || detail.status === 'cotizacion') {
          setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
        } else {
          const nowIso = new Date().toISOString();
          let foundInPrev = false;
          setOrders(prev => {
            const list = Array.isArray(prev) ? prev : [];
            const exists = list.some(o => o.id === detail.order_id);
            foundInPrev = exists;
            if (exists) {
              return list.map(o => (
                o.id === detail.order_id
                  ? {
                      ...o,
                      ...(detail.order || {}),
                      status: detail.status,
                      delivered_at: detail.status === 'entregado' ? (detail.delivered_at || nowIso) : o.delivered_at,
                      updated_at: nowIso,
                    }
                  : o
              ));
            }
            if (detail.order && detail.order.order_type === 'delivery') {
              return [{ ...detail.order, status: detail.status, updated_at: nowIso }, ...list];
            }
            return list;
          });
          if (!foundInPrev && !detail.order) {
            fetchData(true);
          }
        }
      } else if (detail?.action === 'delete_quote' || detail?.action === 'update_quote' || detail?.is_quote) {
        return;
      } else if ((detail?.action === 'create' || detail?.action === 'convert_quote') && detail?.order) {
        // Never add orders in review (sin_pagar) or quotes to /mapaentregas
        if (detail.order.status === 'sin_pagar' || detail.order.status === 'cotizacion' || detail.order.is_quote) {
          return;
        }
        if (detail.order.order_type === 'delivery') {
          setOrders(prev => {
            const list = Array.isArray(prev) ? prev : [];
            if (list.some(o => o.id === detail.order.id)) return list;
            return [detail.order, ...list];
          });
        }
      } else {
        // Sync orders using lite mode (no need to re-download driver photos)
        fetchData(true);
      }
    };

    const onSettingsSync = () => {
      fetchData(true);
    };

    const onFlavorsSync = () => {
      fetchData(false);
    };

    // When SSE reconnects after a drop, re-fetch to guarantee fresh state
    const onTabRevisit = () => {
      fetchData(true);
    };

    window.addEventListener('lubos:location_update', onLocationUpdate);
    window.addEventListener('lubos:orders-changed', onOrdersSync);
    window.addEventListener('lubos:flavors-changed', onFlavorsSync);
    window.addEventListener('lubos:settings-changed', onSettingsSync);
    window.addEventListener('lubos:tab_visible', onTabRevisit);

    return () => {
      window.removeEventListener('lubos:location_update', onLocationUpdate);
      window.removeEventListener('lubos:orders-changed', onOrdersSync);
      window.removeEventListener('lubos:flavors-changed', onFlavorsSync);
      window.removeEventListener('lubos:settings-changed', onSettingsSync);
      window.removeEventListener('lubos:tab_visible', onTabRevisit);
      if (recordsDebounceRef.current) clearTimeout(recordsDebounceRef.current);
    };
  }, [fetchData, fetchLocationsOnly]);

  const flavorLookup = useMemo(() => {
    const byId = new Map();
    const byName = new Map();
    const normalizeKey = (val) =>
      String(val || '')
        .trim()
        .toLowerCase()
        .replace(/^tiramis[uú]\s+/i, '')
        .replace(/\s+/g, ' ');
    for (const f of Array.isArray(flavors) ? flavors : []) {
      if (!f) continue;
      if (f.id != null) byId.set(String(f.id), f);
      if (f.name) byName.set(normalizeKey(f.name), f);
      if (f.raw_name) byName.set(normalizeKey(f.raw_name), f);
    }
    return {
      getImage: (item) => {
        if (!item) return null;
        if (item.flavor?.image) return item.flavor.image;
        const byIdMatch = item.flavor_id != null ? byId.get(String(item.flavor_id)) : null;
        if (byIdMatch?.image) return byIdMatch.image;
        const rawName = item.flavor_name || item.name || item.flavor?.name || '';
        const key = normalizeKey(rawName);
        const byNameMatch = key ? byName.get(key) : null;
        return byNameMatch?.image || null;
      },
    };
  }, [flavors]);

  // Central point
  const centralPoint = useMemo(() => {
    if (settings.central_point_lat && settings.central_point_lng) {
      return { lat: settings.central_point_lat, lng: settings.central_point_lng };
    }
    return getStoredCentralPoint();
  }, [settings]);

  // Filter only active approved delivery orders for TODAY (exclude sin_pagar, cotizacion, entregado, cancelado, pickup, and future-scheduled orders)
  const activeDeliveryOrders = useMemo(() => {
    return (Array.isArray(orders) ? orders : []).filter(o => {
      if (o.order_type !== 'delivery') return false;
      if (o.is_quote || o.status === 'entregado' || o.status === 'cancelado' || o.status === 'sin_pagar' || o.status === 'cotizacion') return false;
      if (!isOrderForToday(o)) return false;
      return true;
    });
  }, [orders]);

  // Delivered delivery orders for TODAY (shown greyed-out & smaller at the bottom of the panel)
  const deliveredTodayOrders = useMemo(() => {
    const list = (Array.isArray(orders) ? orders : []).filter(o => {
      if (o.order_type !== 'delivery') return false;
      if (o.status !== 'entregado') return false;
      const deliveredRef = o.delivered_at || o.updated_at || o.created_at;
      if (deliveredRef && getCalendarDayDiff(deliveredRef) === 0) return true;
      return isOrderForToday(o);
    });
    // Most recently delivered first; older delivered orders sink towards the bottom
    list.sort((a, b) => {
      const tA = new Date(a.delivered_at || a.updated_at || a.created_at || 0).getTime();
      const tB = new Date(b.delivered_at || b.updated_at || b.created_at || 0).getTime();
      return tB - tA;
    });
    return list;
  }, [orders]);

  // SPLIT & ORDER HIERARCHY:
  // 1. "En camino" orders at the very top (first)
  // 2. "Pendientes" orders below them (earliest scheduled or created first)
  // 3. "Entregados" today below them (smaller, greyed out, progressive blur & opacity towards the bottom)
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

  // Dynamically calculate how many delivered cards fit in the remaining height of the left box
  // without leaving any empty gap between active orders and delivered orders
  useEffect(() => {
    const updateFit = () => {
      if (!panelBodyRef.current) return;
      const bodyH = panelBodyRef.current.clientHeight;
      const activeH = activeOrdersRef.current ? activeOrdersRef.current.offsetHeight : 0;
      const firstDeliveredEl = deliveredListRef.current?.firstElementChild;
      const singleCardH = firstDeliveredEl?.offsetHeight || 52;
      const gap = 6; // space-y-1.5 = 6px
      // Subtract vertical padding (18px) and gap between active and delivered sections (8px if active orders exist)
      const availableH = bodyH - 18 - (activeH > 0 ? activeH + 8 : 0);
      const fit = Math.floor((availableH + gap) / (singleCardH + gap));
      const clamped = Math.max(1, fit);
      setMaxDeliveredFit(prev => (prev === clamped ? prev : clamped));
    };

    updateFit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateFit) : null;
    if (ro && panelBodyRef.current) ro.observe(panelBodyRef.current);
    if (ro && activeOrdersRef.current) ro.observe(activeOrdersRef.current);
    window.addEventListener('resize', updateFit);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateFit);
    };
  }, [enCaminoOrders.length, pendientesOrders.length, deliveredTodayOrders.length]);

  const visibleDeliveredOrders = useMemo(() => {
    return deliveredTodayOrders.slice(0, maxDeliveredFit);
  }, [deliveredTodayOrders, maxDeliveredFit]);

  // ── iPhone Notification Center FLIP & Status Transition Animations ──
  useLayoutEffect(() => {
    const allDisplayed = [...enCaminoOrders, ...pendientesOrders, ...visibleDeliveredOrders];
    if (loading && allDisplayed.length === 0) return;

    const currentRects = new Map();
    const currentStatuses = new Map();
    const currentItemsLefts = new Map();
    const currentDriverKeys = new Map();

    allDisplayed.forEach(o => {
      const idStr = String(o.id);
      currentStatuses.set(idStr, o.status);
      currentDriverKeys.set(idStr, o.delivery_id || o.delivery_name || null);
      const el = cardElementsRef.current.get(idStr);
      if (el) {
        currentRects.set(idStr, el.getBoundingClientRect());
      }
      const itemsEl = itemsRowElementsRef.current.get(idStr);
      if (itemsEl) {
        currentItemsLefts.set(idStr, itemsEl.getBoundingClientRect().left);
      }
    });

    // Also keep status memory of delivered orders beyond the visible slice so scrolling/fitting doesn't false-trigger "new"
    deliveredTodayOrders.forEach(o => {
      currentStatuses.set(String(o.id), o.status);
    });

    if (!hasInitializedAnimRef.current) {
      if (allDisplayed.length > 0 || !loading) {
        hasInitializedAnimRef.current = true;
        prevRectsRef.current = currentRects;
        prevStatusMapRef.current = currentStatuses;
        prevItemsLeftMapRef.current = currentItemsLefts;
        prevDriverKeyMapRef.current = currentDriverKeys;
      }
      return;
    }

    const newHighlights = {};
    const springEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';

    allDisplayed.forEach(o => {
      const idStr = String(o.id);
      const el = cardElementsRef.current.get(idStr);
      const nextRect = currentRects.get(idStr);
      if (!el || !nextRect || typeof el.animate !== 'function') return;

      const prevRect = prevRectsRef.current.get(idStr);
      const prevStatus = prevStatusMapRef.current.get(idStr);

      // Horizontal FLIP for portions sliding left when a driver photo appears on the right
      const itemsEl = itemsRowElementsRef.current.get(idStr);
      const prevItemsLeft = prevItemsLeftMapRef.current.get(idStr);
      const nextItemsLeft = currentItemsLefts.get(idStr);
      if (prevStatus && itemsEl && prevItemsLeft !== undefined && nextItemsLeft !== undefined && typeof itemsEl.animate === 'function') {
        const deltaX = prevItemsLeft - nextItemsLeft;
        if (Math.abs(deltaX) > 1.5) {
          itemsEl.animate(
            [
              { transform: `translateX(${deltaX}px)` },
              { transform: 'translateX(0px)' },
            ],
            { duration: 480, easing: springEasing }
          );
        }
      }

      // Driver avatar entrance pop from right when newly assigned
      const prevDriverKey = prevDriverKeyMapRef.current.get(idStr);
      const nextDriverKey = currentDriverKeys.get(idStr);
      const driverEl = driverBubbleElementsRef.current.get(idStr);
      if (prevStatus && !prevDriverKey && nextDriverKey && driverEl && typeof driverEl.animate === 'function') {
        driverEl.animate(
          [
            { opacity: 0, transform: 'translateX(14px) scale(0.72)' },
            { opacity: 1, transform: 'translateX(0px) scale(1.06)', offset: 0.72 },
            { opacity: 1, transform: 'translateX(0px) scale(1)' },
          ],
          { duration: 500, easing: springEasing }
        );
      }

      // 1. Brand-new order arriving (drops & scales in from top like an iOS notification)
      if (!prevStatus) {
        newHighlights[idStr] = 'new';
        el.animate(
          [
            { opacity: 0, transform: 'translateY(-30px) scale(0.90)' },
            { opacity: 1, transform: 'translateY(2px) scale(1.015)', offset: 0.72 },
            { opacity: 1, transform: 'translateY(0px) scale(1)' },
          ],
          { duration: 560, easing: springEasing }
        );
        return;
      }

      // 2. Order status changed to "en_camino" (glides up to #1 spot with characteristic blue pulse)
      if (prevStatus !== 'en_camino' && o.status === 'en_camino') {
        newHighlights[idStr] = 'to_en_camino';
        const deltaY = prevRect ? prevRect.top - nextRect.top : 24;
        el.animate(
          [
            { transform: `translateY(${deltaY}px) scale(0.95)` },
            { transform: 'translateY(-3px) scale(1.03)', offset: 0.7 },
            { transform: 'translateY(0px) scale(1)' },
          ],
          { duration: 600, easing: springEasing }
        );
        return;
      }

      // 3. Order status changed to "entregado" (glides down from active list into compact greyed-out delivered stack)
      if (prevStatus !== 'entregado' && o.status === 'entregado') {
        newHighlights[idStr] = 'to_entregado';
        const deltaY = prevRect ? prevRect.top - nextRect.top : -36;
        el.animate(
          [
            { transform: `translateY(${deltaY}px) scale(1.06)`, filter: 'grayscale(0%) blur(0px)' },
            { transform: 'translateY(2px) scale(0.98)', offset: 0.75 },
            { transform: 'translateY(0px) scale(1)' },
          ],
          { duration: 600, easing: springEasing }
        );
        return;
      }

      // 4. Existing card whose position shifted because another card arrived, moved up, or was delivered
      if (prevRect) {
        const deltaY = prevRect.top - nextRect.top;
        if (Math.abs(deltaY) > 1.5) {
          el.animate(
            [
              { transform: `translateY(${deltaY}px)` },
              { transform: 'translateY(0px)' },
            ],
            { duration: 520, easing: springEasing }
          );
        }
      }
    });

    if (Object.keys(newHighlights).length > 0) {
      setCardHighlights(prev => ({ ...prev, ...newHighlights }));
      const timer = setTimeout(() => {
        setCardHighlights(prev => {
          const copy = { ...prev };
          Object.keys(newHighlights).forEach(k => delete copy[k]);
          return copy;
        });
      }, 1800);
      prevRectsRef.current = currentRects;
      prevStatusMapRef.current = currentStatuses;
      prevItemsLeftMapRef.current = currentItemsLefts;
      prevDriverKeyMapRef.current = currentDriverKeys;
      return () => clearTimeout(timer);
    }

    prevRectsRef.current = currentRects;
    prevStatusMapRef.current = currentStatuses;
    prevItemsLeftMapRef.current = currentItemsLefts;
    prevDriverKeyMapRef.current = currentDriverKeys;
  }, [enCaminoOrders, pendientesOrders, visibleDeliveredOrders, deliveredTodayOrders, loading]);

  // Determine which drivers are active and on the road (outside store >= 60m)
  const driversOnRoad = useMemo(() => {
    const hasCentral = centralPoint && typeof centralPoint.lat === 'number' && typeof centralPoint.lng === 'number';
    const now = Date.now();
    return (deliveryLocations || []).filter(d => {
      if (typeof d.lat !== 'number' || typeof d.lng !== 'number') return false;
      if (d.updated_at) {
        const updatedMs = new Date(d.updated_at).getTime();
        if (now - updatedMs > 5 * 60 * 1000) return false;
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

  // ── 3. ADAPTIVE RESOURCE-SAVING GPS & ORDER SIGNATURE FALLBACK SYNC (/mapaentregas) ──
  // - Checks lightweight (~350B) coordinates + orders_signature so changes made on the published app
  //   or another Cloud Run instance immediately trigger a refresh & animation.
  useEffect(() => {
    const intervalMs = settings.tracking_enabled === false ? 30000 : (hasActiveAction ? 10000 : 25000);
    const interval = setInterval(() => {
      fetchLocationsOnly();
    }, intervalMs);
    return () => clearInterval(interval);
  }, [fetchLocationsOnly, settings.tracking_enabled, hasActiveAction]);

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
    const photo = match?.photo_url || order.delivery_photo_url || (order.delivery_id ? driverPhotosRef.current.get(String(order.delivery_id)) : null) || null;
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

      {/* ── FULL LEFT PANEL BOX WITH SUBTLE BLUR ── */}
      <aside className="absolute top-3 left-3 bottom-3 z-30 w-84 sm:w-[415px] md:w-[435px] max-w-[calc(100vw-1.5rem)] rounded-3xl bg-[#160E12]/60 backdrop-blur-md border border-white/12 shadow-[0_12px_40px_rgba(0,0,0,0.45)] flex flex-col overflow-hidden pointer-events-auto">
        {/* Panel Header: Subtle card matching order cards with ONLY time (hora:minuto) & date */}
        <div className="p-3.5 pb-2.5 shrink-0">
          <div
            className="rounded-2xl border border-white/12 px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[radial-gradient(90%_130%_at_50%_0%,rgba(255,255,255,0.04)_0%,rgba(251,246,202,0.05)_55%,rgba(251,246,202,0.09)_100%)]"
            data-testid="delivery-room-datetime-header"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 text-[#FBF6CA]/65 shrink-0" />
              <span className="font-heading text-lg sm:text-xl font-bold tracking-tight text-[#FBF6CA] tabular-nums whitespace-nowrap">
                {timeStr || '--:--'}
              </span>
            </div>
            <span className="text-xs font-medium text-white/70 capitalize truncate text-right">
              {dateStr}
            </span>
          </div>
        </div>

        {/* Cards Container: Seamless notification stack without empty gap between active and delivered */}
        <div
          ref={panelBodyRef}
          className="relative flex-1 flex flex-col overflow-hidden px-3.5 pt-1 pb-3.5 min-h-0"
        >
          {/* Empty State when no active nor delivered orders */}
          {enCaminoOrders.length === 0 && pendientesOrders.length === 0 && deliveredTodayOrders.length === 0 && (
            <div className="bg-white/[0.06] border border-white/10 rounded-2xl p-6 text-center">
              <CheckCircle2 className="w-9 h-9 text-emerald-400/80 mx-auto mb-2" />
              <p className="text-sm font-bold text-white tracking-wide">
                ¡Todo al día!
              </p>
              <p className="text-xs text-white/60 mt-1 leading-relaxed">
                No hay pedidos de delivery pendientes en este momento.
              </p>
            </div>
          )}

          {/* ── ACTIVE ORDERS WRAPPER (TOP OF PANEL) ── */}
          {(enCaminoOrders.length > 0 || pendientesOrders.length > 0) && (
            <div ref={activeOrdersRef} className="space-y-2.5 shrink-0">
              {/* 1. GRUPO: PEDIDOS EN CAMINO (SIEMPRE DE PRIMEROS) */}
              {enCaminoOrders.length > 0 && (
                <div className="space-y-2">
                  {enCaminoOrders.map((o) => (
                    <OrderDispatchCard
                      key={o.id}
                      order={o}
                      isEnCamino={true}
                      driver={getDriverDetails(o)}
                      flavorLookup={flavorLookup}
                      cardRef={(el) => registerCardRef(o.id, el)}
                      itemsRowRef={(el) => registerItemsRowRef(o.id, el)}
                      driverBubbleRef={(el) => registerDriverBubbleRef(o.id, el)}
                      highlightMode={cardHighlights[String(o.id)] || null}
                    />
                  ))}
                </div>
              )}

              {/* 2. GRUPO: PEDIDOS PENDIENTES (ABAJO DE LOS QUE ESTÁN EN CAMINO) */}
              {pendientesOrders.length > 0 && (
                <div className="space-y-2">
                  {pendientesOrders.map((o) => (
                    <OrderDispatchCard
                      key={o.id}
                      order={o}
                      isEnCamino={false}
                      driver={getDriverDetails(o)}
                      flavorLookup={flavorLookup}
                      cardRef={(el) => registerCardRef(o.id, el)}
                      itemsRowRef={(el) => registerItemsRowRef(o.id, el)}
                      driverBubbleRef={(el) => registerDriverBubbleRef(o.id, el)}
                      highlightMode={cardHighlights[String(o.id)] || null}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── 3. GRUPO: PEDIDOS ENTREGADOS HOY (SEGUIDOS SIN ESPACIO VACÍO, ÚLTIMOS 3 ABAJO EN BLUR PROGRESIVO) ── */}
          {visibleDeliveredOrders.length > 0 && (
            <div
              ref={deliveredListRef}
              className={`${enCaminoOrders.length > 0 || pendientesOrders.length > 0 ? 'mt-2' : ''} space-y-1.5 shrink-0`}
            >
              {visibleDeliveredOrders.map((o, idx, arr) => {
                const total = arr.length;
                const distFromEnd = total - 1 - idx; // 0 = último abajo en el cuadro, 1 = penúltimo, 2 = antepenúltimo
                let opacity = 0.76;
                let blurPx = 0;

                if (distFromEnd === 0) {
                  // Último abajo en el cuadro: mayor blur y menor opacidad
                  opacity = 0.22;
                  blurPx = 3.8;
                } else if (distFromEnd === 1) {
                  // Penúltimo abajo en el cuadro: blur y opacidad intermedios
                  opacity = 0.42;
                  blurPx = 2.2;
                } else if (distFromEnd === 2) {
                  // Antepenúltimo (3ro desde abajo): blur y opacidad sutiles
                  opacity = 0.60;
                  blurPx = 1.1;
                }

                return (
                  <OrderDispatchCard
                    key={o.id}
                    order={o}
                    isEnCamino={false}
                    isDelivered={true}
                    fadeStyle={{
                      opacity,
                      filter: blurPx > 0 ? `grayscale(100%) blur(${blurPx}px)` : 'grayscale(100%)',
                    }}
                    driver={getDriverDetails(o)}
                    flavorLookup={flavorLookup}
                    cardRef={(el) => registerCardRef(o.id, el)}
                    itemsRowRef={(el) => registerItemsRowRef(o.id, el)}
                    driverBubbleRef={(el) => registerDriverBubbleRef(o.id, el)}
                    highlightMode={cardHighlights[String(o.id)] || null}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Centered Brand Logo + Signature Footer */}
        <div className="pt-2.5 pb-3.5 px-4 border-t border-white/10 flex flex-col items-center text-center shrink-0 select-none">
          <LuboLogo className="h-7 sm:h-8 w-auto object-contain mb-1.5 opacity-90" />
          <p className="text-[10px] leading-tight font-medium text-[#FBF6CA]/55 tracking-wide">
            Hecho con mucho amor
            <span className="block text-[9.5px] text-[#FBF6CA]/40 mt-0.5">
              por el equipo de Lubo&apos;s
            </span>
          </p>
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
            <MapIcon className={`w-5 h-5 transition-transform ${viewMode === 'static' ? 'stroke-[2.5]' : 'stroke-2'}`} />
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
      {/* ── FLOATING PERCENTAGE-ONLY RECORDS BAR (BOTTOM OF MAP) ── */}
      <FloatingMapRecordsBar recordsProgress={recordsProgress} />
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
