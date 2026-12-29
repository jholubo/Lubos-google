import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  ShoppingBag,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Upload,
  X,
  Plus,
  Minus,
  MessageCircle,
  Truck,
  Store,
  Flame,
  Star,
  MapPin,
  Navigation,
  Loader2,
  ShieldCheck,
  Info,
  Gift,
  User,
  CreditCard,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Image as ImageIcon,
  CalendarClock,
  Calendar,
  Clock,
  Search,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import CenterPinMapModal from '@/components/CenterPinMapModal';
import DeliveryRoutePreview from '@/components/DeliveryRoutePreview';
import SalesBannerSlider from '@/components/SalesBannerSlider';
import LubosIntroCurtain from '@/components/LubosIntroCurtain';
import BankLogo from '@/components/BankLogo';
import CartPortionsDock from '@/components/CartPortionsDock';
import { toast } from 'sonner';
import { formatUSD } from '@/lib/api';
import { setBankLogosFromRemote } from '@/lib/bankLogos';

// Curated high-resolution images for each flavor
const FLAVOR_IMAGES = {
  'Clásico': 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=600&auto=format&fit=crop&q=80',
  'Chocolate Denso': 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?w=600&auto=format&fit=crop&q=80',
  'Chocolate denso': 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?w=600&auto=format&fit=crop&q=80',
  'Pistacho Cream': 'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=600&auto=format&fit=crop&q=80',
  'Nutella Crunch': 'https://images.unsplash.com/photo-1541781774459-bb2af2f05b55?w=600&auto=format&fit=crop&q=80',
  'Frutos Rojos': 'https://images.unsplash.com/photo-1563729784474-d77dbb933a9e?w=600&auto=format&fit=crop&q=80',
};

// Lista oficial de bancos en Venezuela para selección directa (con logo, código y nombre)
export const ONLINE_ORDER_BANKS = [
  { id: '0134', code: '0134', name: 'Banesco', fullName: 'Banesco (0134)' },
  { id: '0102', code: '0102', name: 'Banco de Venezuela', fullName: 'Banco de Venezuela (0102)' },
  { id: '0105', code: '0105', name: 'Mercantil', fullName: 'Mercantil (0105)' },
  { id: '0108', code: '0108', name: 'BBVA Provincial', fullName: 'BBVA Provincial (0108)' },
  { id: '0172', code: '0172', name: 'Bancamiga', fullName: 'Bancamiga (0172)' },
  { id: '0191', code: '0191', name: 'BNC', fullName: 'BNC (0191)' },
  { id: '0115', code: '0115', name: 'Banco Exterior', fullName: 'Banco Exterior (0115)' },
  { id: '0174', code: '0174', name: 'Banplus', fullName: 'Banplus (0174)' },
  { id: '0114', code: '0114', name: 'Bancaribe', fullName: 'Bancaribe (0114)' },
  { id: '0163', code: '0163', name: 'Banco del Tesoro', fullName: 'Banco del Tesoro (0163)' },
  { id: '0175', code: '0175', name: 'Banco Bicentenario', fullName: 'Banco Bicentenario (0175)' },
  { id: '0171', code: '0171', name: 'Banco Activo', fullName: 'Banco Activo (0171)' },
  { id: '0138', code: '0138', name: 'Banco Plaza', fullName: 'Banco Plaza (0138)' },
  { id: '0156', code: '0156', name: '100% Banco', fullName: '100% Banco (0156)' },
  { id: '0151', code: '0151', name: 'Banco Fondo Común (BFC)', fullName: 'BFC Banco Fondo Común (0151)' },
  { id: '0128', code: '0128', name: 'Banco Caroní', fullName: 'Banco Caroní (0128)' },
  { id: '0104', code: '0104', name: 'Venezolano de Crédito', fullName: 'Banco Venezolano de Crédito (0104)' },
  { id: '0168', code: '0168', name: 'Bancrecer', fullName: 'Bancrecer (0168)' },
  { id: '0137', code: '0137', name: 'Banco Sofitasa', fullName: 'Banco Sofitasa (0137)' },
  { id: '0157', code: '0157', name: 'Delsur', fullName: 'Delsur (0157)' },
  { id: '0166', code: '0166', name: 'Banco Agrícola', fullName: 'Banco Agrícola (0166)' },
  { id: '0177', code: '0177', name: 'BANFANB', fullName: 'BANFANB (0177)' },
  { id: '0178', code: '0178', name: 'N58 Banco Digital', fullName: 'N58 Banco Digital (0178)' },
  { id: 'otro', code: '9999', name: 'Otro Banco', fullName: 'Otro Banco' },
];

const VENEZUELAN_BANKS = ONLINE_ORDER_BANKS.map((b) => b.fullName);

// Extrae los 10 dígitos móviles de Venezuela (sin 0 inicial ni código 58): 04122079909 / 4122079909 -> 4122079909
const extractVenMobile10 = (val) => {
  let digits = String(val || '').replace(/\D/g, '');
  if (digits.startsWith('580') && digits.length >= 13) {
    digits = digits.slice(3);
  } else if (digits.startsWith('58') && digits.length >= 12) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0')) {
    digits = digits.replace(/^0+/, '');
  }
  return digits.slice(0, 10);
};

const isValidVenMobile10 = (digits10) => /^4(?:12|14|24|16|26|22)\d{7}$/.test(String(digits10 || ''));

// Formatea el teléfono celular venezolano completo:
// - Sin cero inicial: 4122079909 -> 412 207 99 09
// - Con cero inicial mientras escribe: 04122079909 -> 0412 207 99 09
const formatFullPhoneVen = (val, { stripLeadingZero = false } = {}) => {
  if (!val) return '';
  let raw = String(val).replace(/\D/g, '');
  if (raw.startsWith('580') && raw.length >= 13) {
    raw = raw.slice(3);
  } else if (raw.startsWith('58') && raw.length >= 12) {
    raw = raw.slice(2);
  }
  if (stripLeadingZero) {
    raw = raw.replace(/^0+/, '');
  }
  if (raw.startsWith('0')) {
    const digits = raw.slice(0, 11);
    if (digits.length <= 4) return digits;
    if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
    if (digits.length <= 9) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9)}`;
  }
  const digits = raw.slice(0, 10);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  if (digits.length <= 8) return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`;
};

// Horario dinámico para Maracay (hora legal de Venezuela)
// 10am a 7pm -> "Abiertos" en verde oscuro con texto verde brillante
// 7pm a 7am -> "Cerrados" en rojo oscuro con texto rojo claro
// 7am a 9:59am -> "Abrimos a las 10am" en ámbar oscuro con texto amarillo
export function getCaracasScheduleStatus(isManuallyClosed = false, manualReason = '') {
  try {
    const now = new Date();
    const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Caracas',
      weekday: 'short',
    });
    const weekday = weekdayFormatter.format(now).toLowerCase();
    const isMonday = weekday.startsWith('mon');
    const isSunday = weekday.startsWith('sun');

    if (isManuallyClosed) {
      return {
        text: 'Cerrados',
        isOpen: false,
        isMonday,
        isSunday,
        isManuallyClosed: true,
        manualReason: manualReason || '',
        colorClass: 'bg-[#3D0C14] text-[#FCA5A5] border-[#5E121E] shadow-xs',
        dotClass: 'bg-[#F87171]',
      };
    }

    // Los lunes cerrados todo el día
    if (isMonday) {
      return {
        text: 'Cerrados',
        isOpen: false,
        isMonday: true,
        isSunday: false,
        isManuallyClosed: false,
        colorClass: 'bg-[#3D0C14] text-[#FCA5A5] border-[#5E121E] shadow-xs',
        dotClass: 'bg-[#F87171]',
      };
    }

    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Caracas',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
    const minute = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
    const timeDec = hour + minute / 60;

    // 10:00 AM a 6:59 PM (10:00 a 18:59) -> Abiertos en verde oscuro contrastado
    if (timeDec >= 10.0 && timeDec < 19.0) {
      return {
        text: 'Abiertos',
        isOpen: true,
        isMonday: false,
        colorClass: 'bg-[#103816] text-[#86EFAC] border-[#1C5223] shadow-xs',
        dotClass: 'bg-[#4ADE80] animate-pulse',
      };
    }
    // 7:00 AM a 9:59 AM (07:00 a 09:59) -> Abrimos a las 10am en ámbar oscuro
    if (timeDec >= 7.0 && timeDec < 10.0) {
      return {
        text: 'Abrimos a las 10am',
        isOpen: false,
        isMonday: false,
        colorClass: 'bg-[#3D2805] text-[#FDE047] border-[#5C3C08] shadow-xs',
        dotClass: 'bg-[#FACC15]',
      };
    }
    // 7:00 PM a 6:59 AM (19:00 a 06:59) -> Cerrados en rojo oscuro
    return {
      text: 'Cerrados',
      isOpen: false,
      isMonday: false,
      isSunday,
      isAfterHours: timeDec >= 19.0,
      colorClass: 'bg-[#3D0C14] text-[#FCA5A5] border-[#5E121E] shadow-xs',
      dotClass: 'bg-[#F87171]',
    };
  } catch {
    return {
      text: 'Abiertos',
      isOpen: true,
      isMonday: false,
      colorClass: 'bg-[#103816] text-[#86EFAC] border-[#1C5223] shadow-xs',
      dotClass: 'bg-[#4ADE80]',
    };
  }
}

// Horarios disponibles para programar pedidos: Martes a Domingo de 10:00 AM a 7:00 PM cada 30 minutos
export const ALL_SCHEDULE_TIME_SLOTS = [
  { value: '10:00', label: '10:00 AM', timeDec: 10.0 },
  { value: '10:30', label: '10:30 AM', timeDec: 10.5 },
  { value: '11:00', label: '11:00 AM', timeDec: 11.0 },
  { value: '11:30', label: '11:30 AM', timeDec: 11.5 },
  { value: '12:00', label: '12:00 PM', timeDec: 12.0 },
  { value: '12:30', label: '12:30 PM', timeDec: 12.5 },
  { value: '13:00', label: '1:00 PM', timeDec: 13.0 },
  { value: '13:30', label: '1:30 PM', timeDec: 13.5 },
  { value: '14:00', label: '2:00 PM', timeDec: 14.0 },
  { value: '14:30', label: '2:30 PM', timeDec: 14.5 },
  { value: '15:00', label: '3:00 PM', timeDec: 15.0 },
  { value: '15:30', label: '3:30 PM', timeDec: 15.5 },
  { value: '16:00', label: '4:00 PM', timeDec: 16.0 },
  { value: '16:30', label: '4:30 PM', timeDec: 16.5 },
  { value: '17:00', label: '5:00 PM', timeDec: 17.0 },
  { value: '17:30', label: '5:30 PM', timeDec: 17.5 },
  { value: '18:00', label: '6:00 PM', timeDec: 18.0 },
  { value: '18:30', label: '6:30 PM', timeDec: 18.5 },
  { value: '19:00', label: '7:00 PM', timeDec: 19.0 },
];

// Obtiene la fecha y hora actual en zona horaria de Venezuela (America/Caracas)
export function getCaracasNow() {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  });
  const parts = formatter.formatToParts(now);
  const year = parseInt(parts.find((p) => p.type === 'year')?.value || '2026', 10);
  const month = parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10);
  const day = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);
  const hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
  const minute = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
  const weekday = (parts.find((p) => p.type === 'weekday')?.value || '').toLowerCase();

  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    weekday,
    dateStr,
    timeDecimal: hour + minute / 60,
  };
}

export function formatScheduleDayHuman(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(Date.UTC(y, m - 1, d));
  const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const dayName = days[dateObj.getUTCDay()];
  const monthName = months[dateObj.getUTCMonth()];
  return `${dayName} ${d} de ${monthName}`;
}

// Obtiene el aviso del próximo momento en que abre el negocio para la página de gracias
// "Recuerda que el pedido será procesado apenas abramos hoy a las 10" o "mañana a las 10", etc.
export function getNextOpeningNotice(isManuallyClosed = false) {
  try {
    const caracas = getCaracasNow();
    const weekday = caracas.weekday; // 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'
    const timeDec = caracas.timeDecimal;

    // Si el negocio está cerrado manualmente por administración (ej. hoy que no vamos a trabajar):
    if (isManuallyClosed) {
      if (weekday.startsWith('sun')) {
        return {
          subtitle: 'Cerrados por hoy',
          message: 'Recuerda que el pedido será procesado apenas abramos el martes a las 10:00 AM',
        };
      }
      return {
        subtitle: 'Cerrados por hoy',
        message: 'Recuerda que el pedido será procesado apenas abramos mañana a las 10:00 AM',
      };
    }

    // Lunes (cerrado todo el día) -> abrimos mañana martes a las 10:00 AM
    if (weekday.startsWith('mon')) {
      return {
        subtitle: 'Lunes no laborable',
        message: 'Recuerda que el pedido será procesado apenas abramos mañana a las 10:00 AM',
      };
    }

    // Domingo en la noche después de cerrar (>= 19.0) -> mañana lunes estamos cerrados, abrimos el martes a las 10:00 AM
    if (weekday.startsWith('sun') && timeDec >= 19.0) {
      return {
        subtitle: 'Fuera de horario de despacho',
        message: 'Recuerda que el pedido será procesado apenas abramos el martes a las 10:00 AM',
      };
    }

    // Martes a Sábado en la noche después de cerrar (>= 19.0) -> abrimos mañana a las 10:00 AM
    if (timeDec >= 19.0) {
      return {
        subtitle: 'Fuera de horario de despacho',
        message: 'Recuerda que el pedido será procesado apenas abramos mañana a las 10:00 AM',
      };
    }

    // Martes a Domingo antes de abrir (< 10.0) -> abrimos hoy a las 10:00 AM
    if (timeDec < 10.0) {
      return {
        subtitle: 'Fuera de horario de despacho',
        message: 'Recuerda que el pedido será procesado apenas abramos hoy a las 10:00 AM',
      };
    }

    // Dentro del horario habitual (10:00 a 18:59 de martes a domingo), tienda abierta
    return null;
  } catch {
    return null;
  }
}

// Obtiene el aviso y descripción cuando estamos cerrados (para el cuadro debajo del resumen y en rastreo)
// Varía según el momento:
// - Lunes o Domingo en la noche tras cerrar: "Te lo llevamos el martes apenas abramos."
// - Martes a Sábado en la noche tras cerrar: "Te lo llevamos mañana apenas abramos."
// - Temprano antes de abrir: "Te lo llevamos apenas abramos."
export function getClosedNoticeInfo(isManuallyClosed = false) {
  try {
    const caracas = getCaracasNow();
    const weekday = caracas.weekday; // 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'
    const timeDec = caracas.timeDecimal;

    // 1. Lunes (cerrado todo el día) o Domingo de noche tras cerrar (>= 19.0) o domingo con cierre manual
    if (weekday.startsWith('mon') || (weekday.startsWith('sun') && timeDec >= 19.0) || (isManuallyClosed && weekday.startsWith('sun'))) {
      return {
        title: 'Recuerda que en este momento estamos cerrados',
        description: 'Te lo llevamos el martes apenas abramos.',
      };
    }

    // 2. Martes a Sábado de noche tras cerrar (>= 19.0) o día con cierre manual
    if (timeDec >= 19.0 || isManuallyClosed) {
      return {
        title: 'Recuerda que en este momento estamos cerrados',
        description: 'Te lo llevamos mañana apenas abramos.',
      };
    }

    // 3. Temprano antes de abrir (< 10.0 de martes a domingo)
    return {
      title: 'Recuerda que en este momento estamos cerrados',
      description: 'Te lo llevamos apenas abramos.',
    };
  } catch {
    return {
      title: 'Recuerda que en este momento estamos cerrados',
      description: 'Te lo llevamos apenas abramos.',
    };
  }
}

// Burbuja de stock centrada en la parte superior (mitad adentro y mitad afuera, gris para agotado, vinotinto para bajo pedido)
function WhatsAppStockBubble({ text, isSoldOut, isCustomOrder }) {
  return (
    <div className="absolute -top-3.5 inset-x-0 z-20 flex justify-center items-center pointer-events-none px-1">
      <div
        className={`animate-whatsapp-pop inline-flex items-center justify-center px-3 sm:px-3.5 py-1 sm:py-1.2 text-[9.5px] sm:text-[11px] font-black leading-tight rounded-full shadow-md select-none border backdrop-blur-xs max-w-[95%] truncate ${
          isSoldOut
            ? 'bg-[#4B4345] text-neutral-100 border-[#7A7072]/50 shadow-black/25'
            : isCustomOrder
            ? 'bg-[#501122] text-[#FFFEE8] border-[#8C2D46]/60 shadow-black/25'
            : 'bg-[#FFFCE8] text-[#501122] border-[#C27A29]/70 shadow-black/15'
        }`}
      >
        {!isSoldOut && !isCustomOrder && (
          <span className="h-1.5 w-1.5 rounded-full bg-[#C27A29] mr-1.5 shrink-0" />
        )}
        <span className="tracking-tight truncate">{text}</span>
      </div>
    </div>
  );
}

// Formatea cualquier título para que se distribuya armoniosamente en 2 líneas
function renderTwoLineTitle(name) {
  if (!name) return <span>Tiramisú</span>;
  const trimmed = name.trim();
  const words = trimmed.split(/\s+/);

  if (words.length <= 1) {
    return <span className="block truncate">{trimmed}</span>;
  }

  if (words.length === 2) {
    return (
      <>
        <span className="block truncate">{words[0]}</span>
        <span className="block truncate">{words[1]}</span>
      </>
    );
  }

  // 3 o más palabras: divide equilibradamente en 2 líneas
  const mid = Math.ceil(words.length / 2);
  const line1 = words.slice(0, mid).join(' ');
  const line2 = words.slice(mid).join(' ');

  return (
    <>
      <span className="block truncate">{line1}</span>
      <span className="block truncate">{line2}</span>
    </>
  );
}

// Componente individual de carrusel de sabores para soportar múltiples carruseles ordenables (ej. Normales y Grandes)
function SingleFlavorCarousel({
  carouselId,
  title,
  flavors,
  cart,
  updateQuantity,
  bcvRate,
  flavorImgIndexMap,
  setFlavorImageIndex,
  loading,
}) {
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [touchStartX, setTouchStartX] = useState(null);
  const [touchDiffX, setTouchDiffX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [cardStepPx, setCardStepPx] = useState(215);
  const [maxTranslatePx, setMaxTranslatePx] = useState(0);
  const containerRef = useRef(null);
  const trackRef = useRef(null);

  useEffect(() => {
    const measureStep = () => {
      if (!trackRef.current || !containerRef.current) return;
      const card = trackRef.current.querySelector('.flavor-card');
      if (card) {
        const style = window.getComputedStyle(trackRef.current);
        const gap = parseFloat(style.columnGap || style.gap || '12') || 12;
        const width = card.getBoundingClientRect().width;
        if (width > 50) {
          setCardStepPx(width + gap);
        }
      }
      const clientW = containerRef.current.clientWidth;
      const lastChild = trackRef.current.lastElementChild;
      let totalContentWidth = 0;
      if (lastChild) {
        totalContentWidth = lastChild.offsetLeft + lastChild.offsetWidth;
      }
      const scrollW = Math.max(trackRef.current.scrollWidth, totalContentWidth);
      const maxT = Math.max(0, scrollW - clientW);
      setMaxTranslatePx(maxT);
    };

    measureStep();
    window.addEventListener('resize', measureStep);

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current && trackRef.current) {
      resizeObserver = new ResizeObserver(() => {
        measureStep();
      });
      resizeObserver.observe(containerRef.current);
      resizeObserver.observe(trackRef.current);
    }

    const t1 = setTimeout(measureStep, 100);
    const t2 = setTimeout(measureStep, 350);

    return () => {
      window.removeEventListener('resize', measureStep);
      if (resizeObserver) resizeObserver.disconnect();
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [flavors, loading]);

  const targetTranslate = currentSlideIndex * cardStepPx;
  const currentTranslate = Math.max(
    0,
    Math.min(targetTranslate - (isDragging ? touchDiffX : 0), maxTranslatePx)
  );

  const isAtStart = currentTranslate <= 4;
  const isAtEnd = maxTranslatePx > 0 && currentTranslate >= maxTranslatePx - 6;

  const handleTouchStart = (e) => {
    setTouchStartX(e.touches[0].clientX);
    setTouchDiffX(0);
    setIsDragging(true);
  };

  const handleTouchMove = (e) => {
    if (touchStartX === null) return;
    const currentX = e.touches[0].clientX;
    const diff = currentX - touchStartX;
    if ((isAtStart && diff > 0) || (isAtEnd && diff < 0)) {
      setTouchDiffX(diff * 0.25);
    } else {
      setTouchDiffX(diff);
    }
  };

  const handleTouchEnd = () => {
    if (touchStartX === null) return;
    const threshold = 35;
    const totalFlavors = flavors?.length || 1;
    if (touchDiffX < -threshold && !isAtEnd) {
      setCurrentSlideIndex((prev) => Math.min(totalFlavors - 1, prev + 1));
    } else if (touchDiffX > threshold && !isAtStart) {
      setCurrentSlideIndex((prev) => Math.max(0, prev - 1));
    }
    setTouchStartX(null);
    setTouchDiffX(0);
    setIsDragging(false);
  };

  const scrollFlavors = (direction) => {
    if (direction === 'left') {
      setCurrentSlideIndex((prev) => Math.max(prev - 1, 0));
    } else {
      if (!isAtEnd) {
        const totalFlavors = flavors?.length || 1;
        setCurrentSlideIndex((prev) => Math.min(totalFlavors - 1, prev + 1));
      }
    }
  };

  return (
    <div className="space-y-2 sm:space-y-2.5 overflow-visible" data-testid={`carousel-section-${carouselId}`}>
      {/* Encabezado: Título del carrusel con tipografía Pradis Retro y flechas */}
      <div className="flex items-center justify-between gap-3 py-0.5">
        <h2 className="font-pradis text-xl sm:text-2xl md:text-3xl text-[#501122] leading-[1.2] sm:leading-[1.25] select-none">
          {title || 'Porciones'}
        </h2>

        {/* Flechas para pasar sabores a los lados del carrusel */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 select-none">
          <button
            type="button"
            onClick={() => scrollFlavors('left')}
            disabled={isAtStart}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#FFFEE8] hover:bg-[#F5EEB8] border border-[#501122]/20 text-[#501122] flex items-center justify-center transition-all shadow-xs hover:shadow-sm active:scale-90 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            title="Ver porción anterior"
            aria-label="Ver porción anterior"
          >
            <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />
          </button>
          <button
            type="button"
            onClick={() => scrollFlavors('right')}
            disabled={isAtEnd}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#FFFEE8] hover:bg-[#F5EEB8] border border-[#501122]/20 text-[#501122] flex items-center justify-center transition-all shadow-xs hover:shadow-sm active:scale-90 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            title="Ver porción siguiente"
            aria-label="Ver porción siguiente"
          >
            <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />
          </button>
        </div>
      </div>

      {/* Slider horizontal de Sabores respetando la cuadrícula del sitio, con overflow visible al rodar */}
      <div ref={containerRef} className="relative w-full overflow-visible py-1 pb-1 sm:pb-1.5">
        <div
          ref={trackRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            transform: `translateX(-${currentTranslate}px)`,
            transition: isDragging ? 'none' : 'transform 320ms cubic-bezier(0.2, 0.9, 0.3, 1)',
            touchAction: 'pan-y',
          }}
          className="flex gap-2.5 sm:gap-4 overflow-visible w-max pr-4 sm:pr-8"
        >
          {loading ? (
            [1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="w-[42vw] min-w-[142px] max-w-[190px] sm:w-[245px] sm:min-w-[230px] md:w-[260px] lg:w-[285px] xl:w-[305px] 2xl:w-[325px] shrink-0 aspect-[4/5] rounded-[22px] sm:rounded-3xl bg-[#EFE8B8] animate-pulse"
              />
            ))
          ) : (
            flavors.map((flavor) => {
              const qtyInCart = cart[flavor.id] || 0;
              const images = Array.isArray(flavor.images) && flavor.images.length > 0
                ? flavor.images
                : [flavor.image || FLAVOR_IMAGES[flavor.name] || FLAVOR_IMAGES['Clásico']];

              const currentImgIdx = flavorImgIndexMap[flavor.id] || 0;
              const currentImageUrl = images[currentImgIdx] || images[0];

              const isUnlimited = !!flavor.stock_unlimited;
              const rawStock = flavor.stock != null ? flavor.stock : null;
              const remaining = isUnlimited ? null : (rawStock != null ? Math.max(0, rawStock - qtyInCart) : null);
              const isSoldOut = Boolean(flavor.is_sold_out || (!isUnlimited && rawStock !== null && rawStock <= 0));
              const isCardSoldOut = isSoldOut || (!isUnlimited && remaining !== null && remaining <= 0);

              let whatsAppBubble = null;
              if (isUnlimited) {
                whatsAppBubble = {
                  text: 'Bajo pedido',
                  isSoldOut: false,
                  isCustomOrder: true,
                };
              } else if (isSoldOut || (!isUnlimited && remaining !== null && remaining <= 0)) {
                whatsAppBubble = {
                  text: 'Agotado por hoy',
                  isSoldOut: true,
                };
              } else if (!isUnlimited && remaining !== null && remaining > 0 && remaining <= 3) {
                let text = remaining === 1 ? 'Queda 1' : `Quedan ${remaining}`;
                whatsAppBubble = {
                  text,
                  isSoldOut: false,
                };
              } else if (flavor.is_low_stock && flavor.stock_badge) {
                let cleanBadge = flavor.stock_badge.replace(/¡|!|\./g, '').trim();
                if (cleanBadge.toLowerCase().includes('1') || cleanBadge.toLowerCase().includes('última 1')) cleanBadge = 'Queda 1';
                else if (cleanBadge.toLowerCase().includes('últimas')) cleanBadge = `Quedan ${remaining || 2}`;
                whatsAppBubble = {
                  text: cleanBadge,
                  isSoldOut: false,
                };
              }

              const highlightTag = flavor.highlight_text || flavor.web_highlight || null;

              return (
                <div
                  key={flavor.id}
                  className={`flavor-card group relative w-[42vw] min-w-[142px] max-w-[190px] sm:w-[245px] sm:min-w-[230px] md:w-[260px] lg:w-[285px] xl:w-[305px] 2xl:w-[325px] shrink-0 snap-start bg-[#FFFEE8] rounded-[22px] sm:rounded-3xl border transition-all duration-300 ease-out flex flex-col justify-between select-none ${
                    isCardSoldOut
                      ? 'opacity-75 border-[#501122]/15 bg-[#F8F6E0] shadow-2xs z-0'
                      : qtyInCart > 0
                      ? 'border-[#501122] ring-2 ring-[#501122]/25 bg-[#F7F2BE]/55 shadow-[0_12px_28px_-5px_rgba(80,17,34,0.18),0_6px_14px_-3px_rgba(0,0,0,0.08)] -translate-y-1 sm:-translate-y-1.5 z-10'
                      : 'border-[#501122]/15 hover:border-[#501122]/35 shadow-2xs hover:shadow-md hover:-translate-y-0.5 z-1'
                  }`}
                >
                  {/* Mensaje tipo WhatsApp centrado en el borde superior (mitad adentro y mitad afuera) */}
                  {whatsAppBubble && (
                    <WhatsAppStockBubble
                      text={whatsAppBubble.text}
                      isSoldOut={whatsAppBubble.isSoldOut}
                      isCustomOrder={whatsAppBubble.isCustomOrder}
                    />
                  )}

                  {/* Slider de Fotos en proporción 3:2 con esquinas superiores redondeadas */}
                  <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#F5EEB8]/50 rounded-t-[21px] sm:rounded-t-[23px] shrink-0">
                    <div
                      className="absolute inset-0 bg-cover bg-center filter blur-md scale-110 opacity-35 pointer-events-none"
                      style={{ backgroundImage: `url(${currentImageUrl})` }}
                    />

                    <img
                      src={currentImageUrl}
                      alt={flavor.name}
                      referrerPolicy="no-referrer"
                      className="relative z-1 w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                    />

                    <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none z-2" />

                    {images.length > 1 && (
                      <>
                        <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1 bg-black/55 backdrop-blur-xs px-1.5 py-0.5 rounded-full pointer-events-none">
                          {images.map((_, idx) => (
                            <div
                              key={idx}
                              className={`h-1 rounded-full transition-all ${
                                idx === currentImgIdx ? 'w-2.5 bg-white' : 'w-1 bg-white/50'
                              }`}
                            />
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFlavorImageIndex(
                              flavor.id,
                              currentImgIdx >= images.length - 1 ? 0 : currentImgIdx + 1
                            );
                          }}
                          className="absolute right-2 bottom-2 z-10 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/60 hover:bg-black/85 text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-md backdrop-blur-xs border border-white/20"
                          title="Foto siguiente"
                          aria-label="Foto siguiente"
                        >
                          <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Card Info: Nombre completo, Texto Destacado/Peso en Mayúsculas, Descripción y Fila de Acción */}
                  <div className="p-2.5 sm:p-4 flex-1 flex flex-col justify-between gap-2 sm:gap-3">
                    <div className="space-y-1.5 sm:space-y-2">
                      <h4 className="font-heading font-extrabold text-[12px] sm:text-[15px] text-[#501122] leading-[1.12] sm:leading-[1.15] min-h-[2.3em] sm:min-h-[2.35em] flex flex-col justify-start">
                        {renderTwoLineTitle(flavor.name)}
                      </h4>

                      {highlightTag && (
                        <div className="flex items-center pt-0.5">
                          <span className="inline-flex items-center text-[8.5px] sm:text-[10.5px] font-black uppercase tracking-wider text-[#501122] bg-[#F5EEB8] border border-[#501122]/25 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg leading-tight shadow-2xs">
                            {highlightTag}
                          </span>
                        </div>
                      )}

                      <p className="text-[9.5px] sm:text-[11.5px] text-[#6A5357] line-clamp-2 leading-[1.22] sm:leading-snug min-h-[24px] sm:min-h-[28px]">
                        {flavor.description}
                      </p>
                    </div>

                    {/* Fila de acción abajo: Precio en vinotinto más grande y botón "+" circular espacioso */}
                    <div className="flex items-center justify-between gap-1 sm:gap-2 pt-2 sm:pt-2.5 border-t border-[#501122]/10 mt-auto">
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-baseline gap-0.5">
                          <span className="text-xs sm:text-base font-black text-[#501122] leading-none">$</span>
                          <span className="font-heading font-black text-[#501122] text-base sm:text-xl tracking-tight leading-none">
                            {Number(flavor.price_usd).toFixed(0) === Number(flavor.price_usd).toString()
                              ? Number(flavor.price_usd).toFixed(0)
                              : Number(flavor.price_usd).toFixed(1)}
                          </span>
                          <span className="text-[7.5px] sm:text-[8.5px] font-extrabold uppercase text-[#78686C] tracking-wider leading-none ml-0.5">
                            bcv
                          </span>
                        </div>
                        <span className="text-[8.5px] sm:text-[9.5px] text-[#78686C] font-semibold leading-tight mt-0.5 truncate">
                          ~ {Math.round(flavor.price_ves || (flavor.price_usd * bcvRate)).toLocaleString('es-VE')} Bs
                        </span>
                      </div>

                      <div className="shrink-0">
                        {isCardSoldOut && qtyInCart === 0 ? (
                          <div
                            className="inline-flex items-center justify-center font-bold text-[8.5px] sm:text-xs py-1 px-2.5 sm:px-3 rounded-full text-neutral-400 bg-neutral-200/70 border border-neutral-300 select-none cursor-not-allowed shadow-2xs shrink-0"
                            title="Este sabor está agotado por hoy"
                          >
                            <span>Agotado</span>
                          </div>
                        ) : qtyInCart === 0 ? (
                          <button
                            type="button"
                            onClick={(e) => updateQuantity(flavor.id, 1, e)}
                            className="h-6 w-6 sm:h-6.5 sm:w-6.5 rounded-full flex items-center justify-center transition-colors shadow-2xs active:scale-90 bg-gradient-to-br from-[#380A15] via-[#501122] to-[#741932] hover:from-[#2B0610] hover:to-[#611328] text-white cursor-pointer shrink-0"
                            title="Agregar porción"
                            aria-label="Agregar porción"
                          >
                            <Plus className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                          </button>
                        ) : (
                          <div className="flex items-center gap-0.5 bg-[#F5EEB8] p-0.5 rounded-full border border-[#501122]/20 shadow-2xs">
                            <button
                              type="button"
                              onClick={(e) => updateQuantity(flavor.id, -1, e)}
                              className="h-6 w-6 rounded-full bg-white hover:bg-neutral-100 text-[#501122] flex items-center justify-center transition-colors active:scale-90 cursor-pointer shadow-2xs"
                              title="Restar 1 porción"
                            >
                              <Minus className="h-2.5 w-2.5" />
                            </button>
                            <span className="font-heading font-black text-[#501122] text-[9.5px] sm:text-xs px-1 min-w-[16px] text-center">
                              {qtyInCart}
                            </span>
                            <button
                              type="button"
                              disabled={!isUnlimited && remaining !== null && remaining <= 0}
                              onClick={(e) => updateQuantity(flavor.id, 1, e)}
                              className={`h-6 w-6 rounded-full flex items-center justify-center transition-colors shadow-2xs active:scale-90 ${
                                !isUnlimited && remaining !== null && remaining <= 0
                                  ? 'bg-neutral-200 text-neutral-400 cursor-not-allowed'
                                  : 'bg-gradient-to-br from-[#380A15] via-[#501122] to-[#741932] hover:from-[#2B0610] hover:to-[#611328] text-white cursor-pointer'
                              }`}
                              title="Sumar 1 porción"
                            >
                              <Plus className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div className="shrink-0 w-8 sm:w-16 pointer-events-none select-none" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

export default function OnlineOrderPage() {
  const navigate = useNavigate();
  const location = useLocation();

  // Scope sales-page notification styles (centered, full text on mobile) exclusively to /lubos
  useEffect(() => {
    document.body.setAttribute('data-lubos-sales-page', 'true');
    return () => {
      document.body.removeAttribute('data-lubos-sales-page');
    };
  }, []);

  const triggerErrorVibration = () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([45, 40, 65]);
      }
    } catch {}
  };

  // Load initial cart from URL or localStorage if available
  const [storeData, setStoreData] = useState(null);
  const [loading, setLoading] = useState(true);

  // Estado de cierre manual desde configuración (ej. hoy que no vamos a trabajar)
  const isManuallyClosed = Boolean(
    storeData?.store_is_open === false || storeData?.schedule?.isManuallyClosed === true
  );
  const manualReason = storeData?.store_closed_reason || storeData?.schedule?.closedReason || '';

  // Schedule status in Caracas timezone (event-driven on visibility change and remote settings sync)
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setClockTick((t) => t + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const scheduleStatus = useMemo(() => {
    return getCaracasScheduleStatus(isManuallyClosed, manualReason);
  }, [isManuallyClosed, manualReason, clockTick]);

  // Aviso dinámico para la pantalla de agradecimiento según el próximo momento de apertura
  const nextOpeningNotice = useMemo(() => {
    return getNextOpeningNotice(isManuallyClosed);
  }, [isManuallyClosed, scheduleStatus]);

  // Aviso dinámico cuando estamos cerrados (para el cuadro debajo del resumen)
  const closedNotice = useMemo(() => {
    if (scheduleStatus.isOpen) return null;
    return getClosedNoticeInfo(isManuallyClosed);
  }, [scheduleStatus.isOpen, isManuallyClosed, clockTick]);

  // Track scroll position so fixed 4-step bar only floats when scrolling, keeping logo and business status bar fully visible at the top
  const [isScrolled, setIsScrolled] = useState(false);
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 40);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Recargar información pública de la tienda inmediatamente cuando cambian las configuraciones
  useEffect(() => {
    const onSettingsChanged = () => {
      loadStoreInfo(false);
    };
    window.addEventListener('lubos:settings-changed', onSettingsChanged);
    return () => window.removeEventListener('lubos:settings-changed', onSettingsChanged);
  }, []);
  // Intro curtain state: 'showing' -> 'lifting' -> 'done'
  const [introPhase, setIntroPhase] = useState('showing');
  const [minIntroElapsed, setMinIntroElapsed] = useState(false);
  const [introProgress, setIntroProgress] = useState(0);
  const bcvRate = storeData?.exchange_rate_ves || 36.5;
  const flavors = storeData?.flavors || [];
  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem('lubos_cart');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Current Step: 1 = Pedido y Ubicación, 2 = Pago y Comprobante
  const [step, setStep] = useState(1);
  // Step transition curtain ('idle' | 'dropping' | 'lifting')
  const [curtainPhase, setCurtainPhase] = useState('idle');
  const curtainTimersRef = useRef([]);

  useEffect(() => {
    return () => {
      curtainTimersRef.current.forEach(clearTimeout);
    };
  }, []);

  const triggerStepTransition = (targetStep, afterLiftCallback = null) => {
    curtainTimersRef.current.forEach(clearTimeout);
    curtainTimersRef.current = [];

    setCurtainPhase('dropping');

    const tSwitch = setTimeout(() => {
      setStep(targetStep);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }, 450);

    const tLift = setTimeout(() => {
      setCurtainPhase('lifting');
      if (afterLiftCallback) {
        setTimeout(afterLiftCallback, 250);
      }
    }, 820);

    const tDone = setTimeout(() => {
      setCurtainPhase('idle');
    }, 1300);

    curtainTimersRef.current.push(tSwitch, tLift, tDone);
  };

  // Step 2: Customer Contact Info (Persisted in localStorage for autocompletion)
  const [customerName, setCustomerName] = useState(() => {
    try {
      return localStorage.getItem('lubos_customer_name') || '';
    } catch {
      return '';
    }
  });
  const [countryCode, setCountryCode] = useState(() => {
    try {
      return localStorage.getItem('lubos_customer_country_code') || '+58';
    } catch {
      return '+58';
    }
  });
  const [phoneNumber, setPhoneNumber] = useState(() => {
    try {
      const savedCountry = localStorage.getItem('lubos_customer_country_code') || '+58';
      const savedNumber = localStorage.getItem('lubos_customer_phone_number') || '';
      const savedPrefix = localStorage.getItem('lubos_customer_phone_prefix') || '';
      if (savedCountry === '+58') {
        const numDigits = savedNumber.replace(/\D/g, '');
        if (numDigits.length === 7 && savedPrefix) {
          return formatFullPhoneVen(`${savedPrefix}${numDigits}`, { stripLeadingZero: true });
        }
        if (numDigits.length >= 10) {
          return formatFullPhoneVen(numDigits, { stripLeadingZero: true });
        }
        return '';
      }
      return savedNumber;
    } catch {
      return '';
    }
  });

  // Saved recurrent delivery locations (Persisted in localStorage)
  const [savedLocations, setSavedLocations] = useState(() => {
    try {
      const saved = localStorage.getItem('lubos_customer_saved_locations');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Automatically upgrade existing saved locations in customer localStorage to clean zone names
  useEffect(() => {
    if (!Array.isArray(savedLocations) || savedLocations.length === 0) return;
    let cancelled = false;
    const normalizeSaved = async () => {
      try {
        const res = await fetch('/api/public/locations/normalize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locations: savedLocations }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!Array.isArray(data?.locations) || data.locations.length === 0 || cancelled) return;

        setSavedLocations((prev) => {
          if (!Array.isArray(prev) || prev.length === 0) return prev;
          let changed = false;
          const updated = prev.map((loc) => {
            const match = data.locations.find(
              (n) =>
                (n.id && loc.id && String(n.id) === String(loc.id)) ||
                (n.lat != null &&
                  n.lng != null &&
                  loc.lat != null &&
                  loc.lng != null &&
                  Math.abs(Number(n.lat) - Number(loc.lat)) < 0.0002 &&
                  Math.abs(Number(n.lng) - Number(loc.lng)) < 0.0002)
            );
            if (!match) return loc;
            const nextLabel = match.formatted_address || match.label || match.short_address || loc.label;
            const nextShort = match.short_address || nextLabel;
            if (
              String(loc.label || '') !== String(nextLabel || '') ||
              String(loc.short_address || '') !== String(nextShort || '') ||
              String(loc.full_address || '') !== String(nextLabel || '')
            ) {
              changed = true;
              return {
                ...loc,
                label: nextLabel,
                short_address: nextShort,
                full_address: nextLabel,
                formatted_address: nextLabel,
              };
            }
            return loc;
          });
          if (!changed) return prev;
          try {
            localStorage.setItem('lubos_customer_saved_locations', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      } catch {
        // ignore silent background normalization errors
      }
    };
    void normalizeSaved();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectSavedLocation = (loc) => {
    if (loc && loc.lat != null && loc.lng != null) {
      const coords = { lat: Number(loc.lat), lng: Number(loc.lng) };
      const savedFull = String(loc.full_address || loc.formatted_address || loc.label || loc.short_address || '').trim();
      const savedShort = String(loc.short_address || savedFull || '').trim();
      const isPlaceholderOrCoord =
        !savedFull ||
        savedFull === 'Ubicación guardada' ||
        /^(Pin\s*\(|Ubicaci[oó]n\s*\(?|-?\d{1,2}\.\d{2,}\s*,\s*-?\d{1,3}\.\d{2,})/i.test(savedFull);
      savedLocationMetaRef.current = !isPlaceholderOrCoord
        ? { lat: coords.lat, lng: coords.lng, formatted_address: savedFull, short_address: savedShort }
        : null;
      setCustomerCoords(coords);
      setLocationMethod('saved');
      if (savedShort || savedFull) {
        setResolvedGpsAddress(savedShort || savedFull);
      }
      if (loc.reference || loc.delivery_address) {
        setDeliveryAddress(loc.reference || loc.delivery_address || '');
      }
      toast.success('Ubicación fijada desde tus frecuentes');
    }
  };

  const handleDeleteSavedLocation = (id, e) => {
    e.stopPropagation();
    setSavedLocations((prev) => {
      const updated = prev.filter((loc) => loc.id !== id);
      try {
        localStorage.setItem('lubos_customer_saved_locations', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    toast.info('Ubicación eliminada');
  };

  // Step 1: Delivery vs Pickup (null = unselected so map only downloads if Delivery is chosen)
  const [orderType, setOrderType] = useState(null); // null | 'delivery' | 'pickup'
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [customerCoords, setCustomerCoords] = useState(null);
  const [locationMethod, setLocationMethod] = useState(null); // 'gps' or 'manual_map' or 'saved'
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);

  // Delivery fee & zone
  const [zoneCheckLoading, setZoneCheckLoading] = useState(false);
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [distanceKm, setDistanceKm] = useState(null);
  const [zoneExplanation, setZoneExplanation] = useState('');
  const [isZoneBlocked, setIsZoneBlocked] = useState(false);
  const [blockedZoneReason, setBlockedZoneReason] = useState('');
  const [resolvedGpsAddress, setResolvedGpsAddress] = useState('');
  const savedLocationMetaRef = useRef(null);

  // Modern switches
  const [velitas, setVelitas] = useState(false);
  const [hasReceiver, setHasReceiver] = useState(false);
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderExtraNotes, setOrderExtraNotes] = useState('');

  // Programar pedido
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');

  // Step 2: Payment & Verification (Bank Selector + 4-digit Reference)
  const [paymentMethod, setPaymentMethod] = useState('pago_movil'); // 'pago_movil' or 'binance'
  const [paymentBank, setPaymentBank] = useState('');
  const [bankSearch, setBankSearch] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderSuccessData, setOrderSuccessData] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  // Animación interactiva de partículas de humo al presionar "+" o "-"
  const [smokeParticles, setSmokeParticles] = useState([]);

  const triggerSmokeEffect = (e, type = 'add') => {
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    if (e && e.currentTarget) {
      const rect = e.currentTarget.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    } else if (e && typeof e.clientX === 'number') {
      x = e.clientX;
      y = e.clientY;
    }
    const jitterX = (Math.random() - 0.5) * 12;
    const jitterY = (Math.random() - 0.5) * 6;
    const id = `${Date.now()}-${Math.random()}`;
    setSmokeParticles((prev) => [...prev, { id, x: x + jitterX, y: y + jitterY, type }]);
    setTimeout(() => {
      setSmokeParticles((prev) => prev.filter((p) => p.id !== id));
    }, 700);
  };

  // Flavors Slider & Image Carousel photo state
  const [flavorImgIndexMap, setFlavorImgIndexMap] = useState({});

  const setFlavorImageIndex = (flavorId, index) => {
    setFlavorImgIndexMap((prev) => ({
      ...prev,
      [flavorId]: index,
    }));
  };

  // Carruseles configurados desde Admin (Web de Ventas)
  const effectiveCarousels = useMemo(() => {
    const rawCarousels = storeData?.carousels;
    if (Array.isArray(rawCarousels) && rawCarousels.length > 0) {
      const activeCarousels = rawCarousels.filter(
        (c) => c && c.active !== false && Array.isArray(c.flavor_ids) && c.flavor_ids.length > 0
      );
      if (activeCarousels.length > 0) {
        return activeCarousels;
      }
    }
    // Fallback: carrusel único con todas las porciones si aún no se han configurado carruseles
    return [
      {
        id: 'default-all-porciones',
        title: 'Agrega porciones y arma tu pedido',
        flavor_ids: flavors.map((f) => f.id),
      },
    ];
  }, [storeData?.carousels, flavors]);

  const META_PIXEL_ID = '2181007426012997';
  const metaCheckoutTrackedRef = useRef(false);
  const metaPaymentTrackedRef = useRef(false);

  const trackMetaPixel = useCallback((eventName, params = undefined) => {
    if (typeof window === 'undefined') return;
    try {
      if (typeof window.fbq !== 'function') return;
      if (params && typeof params === 'object') {
        window.fbq('track', eventName, params);
      } else {
        window.fbq('track', eventName);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (typeof window.fbq !== 'function') {
        /* eslint-disable */
        !(function (f, b, e, v, n, t, s) {
          if (f.fbq) return;
          n = f.fbq = function () {
            n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
          };
          if (!f._fbq) f._fbq = n;
          n.push = n;
          n.loaded = true;
          n.version = '2.0';
          n.queue = [];
          t = b.createElement(e);
          t.async = true;
          t.src = v;
          s = b.getElementsByTagName(e)[0];
          s.parentNode.insertBefore(t, s);
        })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
        /* eslint-enable */
        window.fbq('init', META_PIXEL_ID);
      }
      if (!window.__fbPixelPageViewTracked) {
        window.fbq('track', 'PageView');
        window.__fbPixelPageViewTracked = true;
      }
    } catch {}
  }, []);

  // Track customer funnel events (zero overhead beacon: 1 event per session per day, excludes staff)
  const trackWebFunnelEvent = useCallback((eventName) => {
    if (typeof window === 'undefined') return;
    try {
      const hasStaffSession = Boolean(
        window.localStorage.getItem('token') ||
        window.localStorage.getItem('user') ||
        window.localStorage.getItem('lubos_delivery_room_session')
      );
      if (hasStaffSession) return;

      const todayCaracas = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Caracas',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const storageKey = `lubos_tracked_${eventName}_date`;
      const lastTracked = window.sessionStorage.getItem(storageKey);
      if (lastTracked === todayCaracas) return;
      window.sessionStorage.setItem(storageKey, todayCaracas);

      const payload = JSON.stringify({ event: eventName });
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/public/web-event', blob);
      } else {
        fetch('/api/public/web-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}
  }, []);

  // Load store data (banners + flavor stock)
  const loadStoreInfo = async (isInitialLoad = false) => {
    try {
      let shouldCountVisit = false;
      if (isInitialLoad && typeof window !== 'undefined') {
        try {
          const hasStaffSession = Boolean(
            window.localStorage.getItem('token') ||
            window.localStorage.getItem('user') ||
            window.localStorage.getItem('lubos_delivery_room_session')
          );
          if (!hasStaffSession) {
            const todayCaracas = new Intl.DateTimeFormat('en-CA', {
              timeZone: 'America/Caracas',
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(new Date());
            const lastSalesVisitDate =
              window.localStorage.getItem('lubos_visited_sales_date') ||
              window.sessionStorage.getItem('lubos_visited_sales_date');
            if (lastSalesVisitDate !== todayCaracas) {
              window.localStorage.setItem('lubos_visited_sales_date', todayCaracas);
              window.sessionStorage.setItem('lubos_visited_sales_date', todayCaracas);
              shouldCountVisit = true;
            }
          }
        } catch {
          shouldCountVisit = false;
        }
      }
      const res = await fetch(shouldCountVisit ? '/api/public/store-info?visit=1' : '/api/public/store-info');
      if (res.ok) {
        const data = await res.json();
        setStoreData(data);
        if (data?.bank_logos && typeof data.bank_logos === 'object') {
          setBankLogosFromRemote(data.bank_logos);
        }
        if (data?.social_share && typeof document !== 'undefined') {
          const { title, description, updated_at } = data.social_share;
          if (title) {
            document.title = title;
            const ogTitle = document.querySelector('meta[property="og:title"]');
            if (ogTitle) ogTitle.setAttribute('content', title);
            const twTitle = document.querySelector('meta[name="twitter:title"]');
            if (twTitle) twTitle.setAttribute('content', title);
          }
          if (description) {
            const descMeta = document.querySelector('meta[name="description"]');
            if (descMeta) descMeta.setAttribute('content', description);
            const ogDesc = document.querySelector('meta[property="og:description"]');
            if (ogDesc) ogDesc.setAttribute('content', description);
            const twDesc = document.querySelector('meta[name="twitter:description"]');
            if (twDesc) twDesc.setAttribute('content', description);
          }
          const ogImg = document.querySelector('meta[property="og:image"]');
          const twImg = document.querySelector('meta[name="twitter:image"]');
          const ogUrl = `${window.location.origin}/api/public/og-image.jpg${updated_at ? `?v=${updated_at}` : ''}`;
          if (ogImg) ogImg.setAttribute('content', ogUrl);
          if (twImg) twImg.setAttribute('content', ogUrl);
        }

        if (isInitialLoad) {
          // Preload active banner images and flavor images so banners & stock are ready behind the curtain
          const activeBanners = Array.isArray(data?.banners)
            ? data.banners.filter((b) => b && b.active !== false)
            : [];
          const bannerUrls = activeBanners
            .flatMap((b) => [b.image_mobile, b.image_tablet, b.image_desktop, b.image])
            .filter(Boolean);
          const flavorUrls = Array.isArray(data?.flavors)
            ? data.flavors
                .filter((f) => f && f.is_visible !== false)
                .map((f) => f.image_url)
                .filter(Boolean)
            : [];
          const urlsToPreload = Array.from(new Set([...bannerUrls, ...flavorUrls])).filter(
            (u) => typeof u === 'string' && !u.startsWith('data:')
          );

          if (urlsToPreload.length > 0) {
            await Promise.race([
              Promise.all(
                urlsToPreload.map(
                  (src) =>
                    new Promise((resolve) => {
                      const img = new window.Image();
                      img.onload = resolve;
                      img.onerror = resolve;
                      img.src = src;
                    })
                )
              ),
              new Promise((resolve) => setTimeout(resolve, 1200)),
            ]);
          }
        }
      }
    } catch (err) {
      console.error('Error fetching store info:', err);
    } finally {
      setLoading(false);
    }
  };

  // Animate loading percentage from 0% to 99% in 1.5s and hold at 99% until banners & stock load
  useEffect(() => {
    const durationMs = 1500;
    const startTime = performance.now();
    let rafId = null;
    let holdTimer = null;

    const tick = (now) => {
      const elapsed = now - startTime;
      const ratio = Math.min(1, elapsed / durationMs);
      const currentPct = Math.min(99, Math.floor(ratio * 99));
      setIntroProgress(currentPct);

      if (ratio < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setIntroProgress(99);
        holdTimer = setTimeout(() => {
          setMinIntroElapsed(true);
        }, 120);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    // Safety fallback only if network completely fails
    const maxTimer = setTimeout(() => {
      setIntroPhase((prev) => (prev === 'showing' ? 'lifting' : prev));
    }, 8000);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (holdTimer) clearTimeout(holdTimer);
      clearTimeout(maxTimer);
    };
  }, []);

  // Lift the yellow curtain once the reading pause has elapsed AND banners + stock have loaded
  useEffect(() => {
    if (minIntroElapsed && !loading && storeData && introPhase === 'showing') {
      setIntroPhase('lifting');
    }
  }, [minIntroElapsed, loading, storeData, introPhase]);

  useEffect(() => {
    if (introPhase !== 'lifting') return;
    const doneTimer = setTimeout(() => {
      setIntroPhase('done');
    }, 550);
    return () => clearTimeout(doneTimer);
  }, [introPhase]);

  useEffect(() => {
    loadStoreInfo(true);
    const onVisChange = () => {
      if (document.visibilityState === 'visible') {
        loadStoreInfo(false);
      }
    };
    const onFlavorsChanged = () => {
      loadStoreInfo(false);
    };
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('lubos:flavors-changed', onFlavorsChanged);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('lubos:flavors-changed', onFlavorsChanged);
    };
  }, []);

  // Save cart changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('lubos_cart', JSON.stringify(cart));
    } catch {}
  }, [cart]);

  // Zone calculation whenever delivery coords change (OBLIGATORIAMENTE por carretera, con reintento inmediato si falla)
  useEffect(() => {
    if (orderType !== 'delivery') {
      setIsZoneBlocked(false);
      setBlockedZoneReason('');
      return;
    }
    if (!customerCoords?.lat || !customerCoords?.lng) return;
    let isCancelled = false;
    let retryTimer = null;

    const checkZone = async (attempt = 1) => {
      if (isCancelled) return;
      setZoneCheckLoading(true);
      try {
        const meta = savedLocationMetaRef.current;
        const metaMatchesCoords =
          meta &&
          meta.formatted_address &&
          Math.abs(Number(meta.lat) - Number(customerCoords.lat)) < 0.0002 &&
          Math.abs(Number(meta.lng) - Number(customerCoords.lng)) < 0.0002;
        const res = await fetch('/api/public/zones/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: customerCoords.lat,
            lng: customerCoords.lng,
            mode: 'route',
            ...(metaMatchesCoords
              ? {
                  formatted_address: meta.formatted_address,
                  short_address: meta.short_address || meta.formatted_address,
                }
              : {}),
          }),
        });
        if (isCancelled) return;

        if (res.ok) {
          const data = await res.json();

          // Si el servidor indica que no cargó por ruta, reintentar seguidamente (NUNCA cálculo lineal)
          if (data.route_failed) {
            console.warn(`[ZoneCheck] Reintentando consulta de ruta por carretera intento ${attempt + 1}...`);
            if (attempt < 8) {
              retryTimer = setTimeout(() => {
                if (!isCancelled) checkZone(attempt + 1);
              }, 300);
              return;
            }
          }

          // Detección de zonas bloqueadas
          const blocked = Boolean(data.blocked || data.zone?.rule_type === 'blocked');
          setIsZoneBlocked(blocked);
          if (blocked) {
            setBlockedZoneReason(data.blocked_reason || data.applied_rule?.explanation || 'No llegamos hasta esa zona.');
            setDeliveryFee(0);
          } else {
            setBlockedZoneReason('');
            if (typeof data.delivery_cost_usd === 'number') {
              setDeliveryFee(Math.max(0.5, data.delivery_cost_usd));
            } else if (typeof data.base_cost_usd === 'number') {
              setDeliveryFee(Math.max(0.5, data.base_cost_usd));
            } else {
              setDeliveryFee(1.5);
            }
          }

          if (typeof data.distance_km === 'number' && !data.route_failed) {
            setDistanceKm(data.distance_km);
          }
          if (data.formatted_address) {
            setResolvedGpsAddress(data.formatted_address);
            setSavedLocations((prev) => {
              if (!Array.isArray(prev) || prev.length === 0) return prev;
              let changed = false;
              const updated = prev.map((loc) => {
                if (
                  loc &&
                  loc.lat != null &&
                  loc.lng != null &&
                  Math.abs(Number(loc.lat) - customerCoords.lat) < 0.0004 &&
                  Math.abs(Number(loc.lng) - customerCoords.lng) < 0.0004
                ) {
                  const nextShort = data.short_address || data.formatted_address;
                  if (
                    String(loc.label || '') !== String(data.formatted_address) ||
                    String(loc.short_address || '') !== String(nextShort)
                  ) {
                    changed = true;
                    return {
                      ...loc,
                      label: data.formatted_address,
                      short_address: nextShort,
                      full_address: data.formatted_address,
                      formatted_address: data.formatted_address,
                    };
                  }
                }
                return loc;
              });
              if (changed) {
                try {
                  localStorage.setItem('lubos_customer_saved_locations', JSON.stringify(updated));
                } catch {}
                return updated;
              }
              return prev;
            });
          }
          // Las zonas bosteadas no deben verse en la página de ventas: se muestra el costo y ya está
          setZoneExplanation('');
        } else if (attempt < 8) {
          // Reintentar seguidamente si hubo error en respuesta
          retryTimer = setTimeout(() => {
            if (!isCancelled) checkZone(attempt + 1);
          }, 350);
          return;
        }
      } catch (err) {
        if (!isCancelled && attempt < 8) {
          retryTimer = setTimeout(() => {
            if (!isCancelled) checkZone(attempt + 1);
          }, 350);
          return;
        }
        console.error('Error checking zone fee:', err);
      } finally {
        if (!isCancelled) setZoneCheckLoading(false);
      }
    };

    const timer = setTimeout(() => checkZone(1), 350);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [orderType, customerCoords?.lat, customerCoords?.lng]);

  // Cart operations
  const updateQuantity = (flavorId, delta, e = null) => {
    if (e) {
      if (delta > 0) {
        triggerSmokeEffect(e, 'add');
      } else if (delta < 0) {
        triggerSmokeEffect(e, 'remove');
      }
    }
    const targetFlavor = flavors.find((f) => f.id === flavorId);
    const currentQty = cart[flavorId] || 0;
    const nextQty = Math.max(0, currentQty + delta);
    if (delta > 0 && targetFlavor && (targetFlavor.stock_unlimited || nextQty <= targetFlavor.stock)) {
      trackMetaPixel('AddToCart', {
        content_ids: [targetFlavor.id],
        content_name: targetFlavor.name,
        content_type: 'product',
        value: Number(targetFlavor.price_usd || 0) * delta,
        currency: 'USD',
      });
    }
    setCart((prev) => {
      const current = prev[flavorId] || 0;
      const flavor = flavors.find((f) => f.id === flavorId);
      const next = Math.max(0, current + delta);

      if (flavor && !flavor.stock_unlimited && next > flavor.stock) {
        toast.error(`Solo quedan ${flavor.stock} de ${flavor.name}`);
        return prev;
      }

      if (next === 0) {
        const copy = { ...prev };
        delete copy[flavorId];
        return copy;
      }
      return { ...prev, [flavorId]: next };
    });
  };

  const totalItemsCount = useMemo(() => {
    return Object.values(cart).reduce((sum, qty) => sum + qty, 0);
  }, [cart]);

  const resolveFlavorImage = useCallback((flavor) => {
    if (!flavor) return FLAVOR_IMAGES['Clásico'];
    if (Array.isArray(flavor.images) && flavor.images.length > 0 && flavor.images[0]) {
      return flavor.images[0];
    }
    return flavor.image || FLAVOR_IMAGES[flavor.name] || FLAVOR_IMAGES['Clásico'];
  }, []);

  const removeFlavorFromCart = (flavorId, e = null) => {
    if (e) {
      triggerSmokeEffect(e, 'remove');
    }
    setCart((prev) => {
      if (!(flavorId in prev)) return prev;
      const copy = { ...prev };
      delete copy[flavorId];
      return copy;
    });
  };

  const itemsSubtotalUsd = useMemo(() => {
    return Object.entries(cart).reduce((sum, [fId, qty]) => {
      const flavor = flavors.find((f) => f.id === fId);
      return sum + (flavor?.price_usd || 0) * qty;
    }, 0);
  }, [cart, flavors]);

  const finalDeliveryFee =
    orderType === 'delivery' && !isZoneBlocked
      ? (typeof deliveryFee === 'number' && deliveryFee > 0 ? deliveryFee : 1.5)
      : 0;
  const orderTotalUsd = itemsSubtotalUsd + finalDeliveryFee;
  const orderTotalVes = Math.round(orderTotalUsd * bcvRate);

  const hasDeliveryAdded = Boolean(
    orderType === 'delivery' && (
      Boolean(customerCoords?.lat && customerCoords?.lng && !isZoneBlocked) ||
      (typeof deliveryFee === 'number' && deliveryFee > 0 && !isZoneBlocked)
    )
  );
  const hasActiveSelection = totalItemsCount > 0 || hasDeliveryAdded;

  // Track customer funnel events (1 event per session per day, excludes staff)
  useEffect(() => {
    if (hasActiveSelection) {
      trackWebFunnelEvent('cart_started');
    }
  }, [hasActiveSelection, trackWebFunnelEvent]);

  useEffect(() => {
    if (step === 2) {
      trackWebFunnelEvent('details_reached');
      if (!metaCheckoutTrackedRef.current) {
        metaCheckoutTrackedRef.current = true;
        trackMetaPixel('InitiateCheckout', {
          content_ids: Object.keys(cart),
          content_type: 'product',
          num_items: totalItemsCount,
          value: Number(orderTotalUsd || 0),
          currency: 'USD',
        });
      }
    } else if (step === 3) {
      trackWebFunnelEvent('payment_reached');
      if (!metaPaymentTrackedRef.current) {
        metaPaymentTrackedRef.current = true;
        trackMetaPixel('AddPaymentInfo', {
          content_ids: Object.keys(cart),
          content_type: 'product',
          num_items: totalItemsCount,
          value: Number(orderTotalUsd || 0),
          currency: 'USD',
        });
      }
    }
  }, [step, trackWebFunnelEvent, trackMetaPixel, cart, totalItemsCount, orderTotalUsd]);

  const showBottomBar = Boolean(step === 1 && hasActiveSelection && !orderSuccessData);
  const showStep2BottomBar = Boolean(step === 2 && !orderSuccessData);
  const showStep3BottomBar = Boolean(step === 3 && !orderSuccessData);

  // Preserve last non-zero amounts while the bottom bar slides down on close/reset
  const lastBarTotalsRef = useRef({ itemsSubtotalUsd: 0, orderTotalVes: 0, finalDeliveryFee: 0 });
  if (hasActiveSelection) {
    lastBarTotalsRef.current = { itemsSubtotalUsd, orderTotalVes, finalDeliveryFee };
  }
  const barSubtotalUsd = hasActiveSelection ? itemsSubtotalUsd : lastBarTotalsRef.current.itemsSubtotalUsd;
  const barTotalVes = hasActiveSelection ? orderTotalVes : lastBarTotalsRef.current.orderTotalVes;
  const barDeliveryFee = hasActiveSelection ? finalDeliveryFee : lastBarTotalsRef.current.finalDeliveryFee;

  // Selected products for compact summary tags (matching OrderForm aesthetics)
  const selectedProductsList = useMemo(() => {
    return Object.entries(cart)
      .filter(([_, qty]) => qty > 0)
      .map(([id, qty]) => {
        const flavor = flavors.find((f) => f.id === id);
        return {
          id,
          qty,
          name: flavor ? flavor.name : 'Tiramisú',
          price_usd: flavor?.price_usd || 0,
        };
      });
  }, [cart, flavors]);

  // Match current cart combination with configured combination images in sales web config (strictly exact match)
  const matchingCombinationImage = useMemo(() => {
    const combos = storeData?.order_combinations || [];
    if (!combos || combos.length === 0) return null;

    const cartEntries = Object.entries(cart || {}).filter(([_, qty]) => qty > 0);
    if (cartEntries.length === 0) return null;

    const norm = (s) =>
      (s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\bcacao\s+denso\b/g, 'chocolate denso')
        .replace(/\b(tiramisu|porcion)\b/g, ' ')
        .replace(/\bind\b/g, 'pequeno')
        .replace(/\bmed\b/g, 'mediano')
        .replace(/\b(grd|grn)\b/g, 'grande')
        .replace(/[^a-z0-9]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const webParts = [];
    const rawParts = [];
    const normParts = [];
    cartEntries.forEach(([fId, qty]) => {
      const flavor = flavors.find((f) => f.id === fId);
      const webName = (flavor?.name || 'Tiramisú').trim();
      const rawName = (flavor?.raw_name || flavor?.name || 'Tiramisú').trim();
      webParts.push(`${qty} ${webName}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim());
      rawParts.push(`${qty} ${rawName}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim());
      normParts.push(`${qty} ${norm(webName)}`);
    });
    webParts.sort();
    rawParts.sort();
    normParts.sort();
    const cartWebKey = webParts.join(' + ');
    const cartRawKey = rawParts.join(' + ');
    const cartNormKey = normParts.join(' + ');

    // 1. Exact match by flavor_id map (combo.items)
    for (const c of combos) {
      if (!c || c.active === false || !c.image) continue;
      if (c.items && typeof c.items === 'object' && !Array.isArray(c.items)) {
        const comboEntries = Object.entries(c.items).filter(([_, q]) => Number(q) > 0);
        if (comboEntries.length > 0 && comboEntries.length === cartEntries.length) {
          const allMatch = cartEntries.every(([fId, qty]) => Number(c.items[fId]) === Number(qty));
          if (allMatch) {
            return { image: c.image, name: c.name };
          }
        }
      }
    }

    // 2. Exact match by combination name parts (order-independent, exact quantities and flavors)
    for (const c of combos) {
      if (!c || c.active === false || !c.image) continue;
      const rawComboName = (c.name || c.combination_key || '').trim();
      if (!rawComboName) continue;

      const parts = rawComboName.split('+').map((p) => p.trim()).filter(Boolean);
      if (parts.length !== cartEntries.length) continue;

      const cDirectKey = parts
        .map((p) => p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim())
        .sort()
        .join(' + ');

      if (cDirectKey === cartWebKey || cDirectKey === cartRawKey) {
        return { image: c.image, name: rawComboName };
      }

      const cNormKey = parts
        .map((p) => {
          const m = p.match(/^(\d+)\s+(.+)$/);
          if (!m) return norm(p);
          return `${parseInt(m[1], 10)} ${norm(m[2])}`;
        })
        .sort()
        .join(' + ');

      if (cNormKey === cartNormKey) {
        return { image: c.image, name: rawComboName };
      }
    }

    return null;
  }, [cart, flavors, storeData]);

  // Clean formatted phone for display
  const displayCustomerPhone = useMemo(() => {
    if (countryCode === '+58') {
      const ven10 = extractVenMobile10(phoneNumber);
      return ven10 ? `${countryCode} ${formatFullPhoneVen(ven10, { stripLeadingZero: true })}` : '';
    }
    return `${countryCode} ${phoneNumber}`.trim();
  }, [countryCode, phoneNumber]);

  // Detect if cart has any "bajo pedido" portion (only flavors configured as por pedido / stock_unlimited)
  const hasFamiliarPortion = useMemo(() => {
    return Object.entries(cart).some(([fId, qty]) => {
      if (qty <= 0) return false;
      const flavor = flavors.find((f) => f.id === fId);
      if (!flavor) return false;
      return Boolean(flavor.stock_unlimited);
    });
  }, [cart, flavors]);

  // Caracas current time calculation
  const caracasNow = useMemo(() => {
    return getCaracasNow();
  }, [scheduleStatus]);

  // Available days for scheduling (Martes a Domingo, excluyendo Lunes)
  const availableScheduleDays = useMemo(() => {
    const days = [];
    const baseDate = new Date(Date.UTC(caracasNow.year, caracasNow.month - 1, caracasNow.day));

    for (let offset = 0; offset <= 14; offset++) {
      const d = new Date(baseDate);
      d.setUTCDate(baseDate.getUTCDate() + offset);
      const dayOfWeek = d.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat

      // Regla: Los lunes no se labora (cerrados)
      if (dayOfWeek === 1) continue;

      // Regla: Porciones familiares por pedido requieren mínimo 48h de anticipación (a partir de pasado mañana)
      if (hasFamiliarPortion && offset < 2) continue;

      // Regla: Para hoy (offset 0), solo se puede programar si es antes de las 6:30 PM (18.5)
      if (offset === 0 && caracasNow.timeDecimal >= 18.5) continue;

      const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
      const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dayNum = String(d.getUTCDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${dayNum}`;

      let label = `${dayNames[dayOfWeek]} ${dayNum} ${months[d.getUTCMonth()]}`;
      if (offset === 0) label = 'Hoy';
      else if (offset === 1) label = 'Mañana';
      else if (offset === 2) label = 'Pasado mañana';

      days.push({
        dateStr,
        offset,
        label,
        dayName: dayNames[dayOfWeek],
      });
    }
    return days;
  }, [hasFamiliarPortion, caracasNow]);

  const minScheduleDateStr = useMemo(() => {
    return availableScheduleDays[0]?.dateStr || caracasNow.dateStr;
  }, [availableScheduleDays, caracasNow]);

  const maxScheduledDeliveriesPerSlot = storeData?.max_scheduled_deliveries_per_slot || 5;
  const scheduledDeliveryCounts = storeData?.scheduled_delivery_counts || {};

  // Available time slots (10:00 AM a 7:00 PM), marking slots with >= 5 scheduled deliveries as full when orderType is 'delivery'
  const availableTimeSlots = useMemo(() => {
    const isToday = scheduledDate === caracasNow.dateStr;
    const dayCounts = (scheduledDate && scheduledDeliveryCounts[scheduledDate]) || {};

    return ALL_SCHEDULE_TIME_SLOTS.filter((slot) => {
      // Si es para hoy: solo turnos más tarde (mínimo 30 minutos de preparación)
      if (isToday) {
        return slot.timeDec >= caracasNow.timeDecimal + 0.5;
      }
      return true;
    }).map((slot) => {
      const deliveryCount = Number(dayCounts[slot.value] || 0);
      const isFull =
        orderType === 'delivery' &&
        Boolean(scheduledDate) &&
        deliveryCount >= maxScheduledDeliveriesPerSlot;
      return {
        ...slot,
        deliveryCount,
        isFull,
      };
    });
  }, [scheduledDate, caracasNow, scheduledDeliveryCounts, orderType, maxScheduledDeliveriesPerSlot]);

  // Auto-activar switch si hay porciones bajo pedido en el carrito (requieren anticipación)
  // y desactivar automáticamente si se quitan todas las porciones bajo pedido
  const prevHasCustomPortionRef = useRef(false);
  useEffect(() => {
    if (hasFamiliarPortion && !isScheduled) {
      setIsScheduled(true);
      setScheduledDate('');
      setScheduledTime('');
    } else if (!hasFamiliarPortion && prevHasCustomPortionRef.current && isScheduled) {
      setIsScheduled(false);
      setScheduledDate('');
      setScheduledTime('');
    }
    prevHasCustomPortionRef.current = hasFamiliarPortion;
  }, [hasFamiliarPortion, isScheduled]);

  // Si había una fecha seleccionada que deja de ser válida (ej. al agregar porción bajo pedido),
  // limpiarla sin preseleccionar ninguna otra opción automáticamente
  useEffect(() => {
    if (!isScheduled || !scheduledDate) return;
    const [y, m, d] = scheduledDate.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d));
    const isDateStillValid =
      scheduledDate >= minScheduleDateStr &&
      dateObj.getUTCDay() !== 1 &&
      !(scheduledDate === caracasNow.dateStr && caracasNow.timeDecimal >= 18.5);
    if (!isDateStillValid) {
      setScheduledDate('');
      setScheduledTime('');
    }
  }, [isScheduled, scheduledDate, minScheduleDateStr, caracasNow]);

  // Si había una hora seleccionada que deja de ser válida o está llena para la fecha/modo elegido, limpiarla sin preseleccionar otra
  useEffect(() => {
    if (!isScheduled || !scheduledTime) return;
    const matchingSlot = availableTimeSlots.find((s) => s.label === scheduledTime);
    if (!matchingSlot || matchingSlot.isFull) {
      setScheduledTime('');
    }
  }, [isScheduled, availableTimeSlots, scheduledTime]);

  const handleToggleScheduled = (val) => {
    if (!val && hasFamiliarPortion) {
      toast.error('Las porciones bajo pedido requieren programarse con anticipación (mínimo a partir de pasado mañana).');
      return;
    }
    setIsScheduled(val);
    if (!val) {
      setScheduledDate('');
      setScheduledTime('');
    }
  };

  const handleGoToSchedule = () => {
    if (!isScheduled) {
      handleToggleScheduled(true);
    }
    setTimeout(() => {
      const el = document.getElementById('programar-pedido');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  };

  const handleSelectDate = (newDateStr) => {
    if (!newDateStr) return;
    const [y, m, d] = newDateStr.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d));
    if (dateObj.getUTCDay() === 1) {
      toast.error('Los días lunes no laboramos. Por favor selecciona de martes a domingo.');
      return;
    }
    if (hasFamiliarPortion && newDateStr < minScheduleDateStr) {
      toast.error('Las porciones bajo pedido requieren mínimo 48h de anticipación (a partir de pasado mañana).');
      return;
    }
    if (newDateStr === caracasNow.dateStr && caracasNow.timeDecimal >= 18.5) {
      toast.error('Para hoy ya no quedan horarios disponibles entre 10:00 AM y 7:00 PM. Por favor selecciona a partir de mañana.');
      return;
    }
    setScheduledDate(newDateStr);
  };

  // Validation for Step 1 -> Unlock "Continuar" button (Minimum requirements: 1 product and valid delivery/pickup selection)
  const isStep1Valid = useMemo(() => {
    const hasProducts = totalItemsCount >= 1;
    const hasLocation =
      orderType === 'pickup' ||
      (orderType === 'delivery' &&
        !isZoneBlocked &&
        Boolean(customerCoords?.lat && customerCoords?.lng));

    return hasProducts && hasLocation;
  }, [totalItemsCount, orderType, customerCoords, isZoneBlocked]);

  // GPS fetcher
  const handleFetchGpsLocation = () => {
    if (!navigator.geolocation) {
      toast.error('GPS no soportado');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        savedLocationMetaRef.current = null;
        setResolvedGpsAddress('');
        setCustomerCoords(userPos);
        setLocationMethod('gps');
        toast.success('Ubicación fijada');
      },
      (err) => {
        setLocatingGps(false);
        console.warn('GPS error:', err);
        toast.error('No se pudo obtener GPS');
        setMapModalOpen(true);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Validation for Step 2 (Customer details) -> Unlocks "Continuar con el pago"
  const isStep2DetailsValid = useMemo(() => {
    const hasName = Boolean(customerName && customerName.trim().length >= 2);
    const cleanPhone = phoneNumber.replace(/[^0-9]/g, '');
    const ven10 = countryCode === '+58' ? extractVenMobile10(phoneNumber) : '';
    const hasValidCountry = Boolean(countryCode && countryCode.length > 1);
    const hasPhone = hasValidCountry && (countryCode === '+58' ? isValidVenMobile10(ven10) : cleanPhone.length >= 6);

    const receiverValid =
      !hasReceiver ||
      (Boolean(receiverName && receiverName.trim().length >= 2) &&
        Boolean(receiverPhone && extractVenMobile10(receiverPhone).length === 10));

    const selectedSlotObj = availableTimeSlots.find((s) => s.label === scheduledTime);
    const isSelectedTimeValid = Boolean(scheduledTime) && Boolean(selectedSlotObj) && !selectedSlotObj.isFull;

    const scheduledValid =
      hasFamiliarPortion
        ? isScheduled && Boolean(scheduledDate) && isSelectedTimeValid && scheduledDate >= minScheduleDateStr
        : !isScheduled || (Boolean(scheduledDate) && isSelectedTimeValid);

    return hasName && hasPhone && receiverValid && scheduledValid;
  }, [
    customerName,
    phoneNumber,
    countryCode,
    hasReceiver,
    receiverName,
    receiverPhone,
    availableTimeSlots,
    scheduledTime,
    hasFamiliarPortion,
    isScheduled,
    scheduledDate,
    minScheduleDateStr,
  ]);

  // Validation for Step 3 (Payment) -> Unlocks "Finalizar el pedido."
  const isStep3PaymentValid = useMemo(() => {
    const hasBank = Boolean(paymentBank && paymentBank.trim().length > 0);
    const cleanRef = (paymentReference || '').replace(/\D/g, '');
    const has4Digits = cleanRef.length === 4;
    return paymentMethod === 'pago_movil'
      ? hasBank && has4Digits
      : Boolean(paymentReference && paymentReference.trim().length > 0);
  }, [paymentMethod, paymentBank, paymentReference]);

  const isStep2Valid = isStep2DetailsValid && isStep3PaymentValid;

  // Bancos filtrados en el buscador rápido del paso 3
  const filteredBanks = useMemo(() => {
    if (!bankSearch.trim()) return ONLINE_ORDER_BANKS;
    const q = bankSearch.toLowerCase().trim();
    return ONLINE_ORDER_BANKS.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.fullName.toLowerCase().includes(q) ||
        b.code.includes(q)
    );
  }, [bankSearch]);

  // Objeto del banco seleccionado actualmente
  const selectedBankObj = useMemo(() => {
    if (!paymentBank) return null;
    return (
      ONLINE_ORDER_BANKS.find(
        (b) =>
          b.fullName === paymentBank ||
          b.name === paymentBank ||
          (b.code !== '9999' && paymentBank.includes(b.code))
      ) || { id: 'otro', code: '9999', name: paymentBank, fullName: paymentBank }
    );
  }, [paymentBank]);

  // Copy helper
  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success('¡Copiado al portapapeles!');
    setTimeout(() => setCopiedKey(null), 2500);
  };

  // Clear order and restart from scratch
  const handleResetOrder = () => {
    setCart({});
    try {
      localStorage.removeItem('lubos_cart');
    } catch {}
    setCustomerName('');
    setCountryCode('+58');
    setPhoneNumber('');
    setOrderType(null);
    setDeliveryAddress('');
    setResolvedGpsAddress('');
    setCustomerCoords(null);
    setLocationMethod(null);
    setVelitas(false);
    setHasReceiver(false);
    setReceiverName('');
    setReceiverPhone('');
    setOrderNotes('');
    setOrderExtraNotes('');
    setIsScheduled(false);
    setScheduledDate('');
    setScheduledTime('');
    setPaymentBank('');
    setPaymentReference('');
    metaCheckoutTrackedRef.current = false;
    metaPaymentTrackedRef.current = false;
    setStep(1);
    toast.success('Pedido reiniciado');
  };

  // Step 1 Validation -> Move to Step 2 (or scroll to missing section like an anchor link when clicked in gray state)
  const scrollToSection = (sectionId) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleProceedToStep2 = () => {
    const failStep1 = (sectionId, message) => {
      triggerErrorVibration();
      scrollToSection(sectionId);
      toast.error(message);
    };

    if (totalItemsCount === 0) {
      failStep1('porciones', 'Selecciona tus porciones');
      return;
    }
    if (!orderType) {
      failStep1('entrega', 'Selecciona si prefieres Delivery o Pickup para continuar');
      return;
    }
    if (orderType === 'delivery' && isZoneBlocked) {
      failStep1('entrega', 'No llegamos hasta esa zona. Escríbanos al WhatsApp para consultar o cambia tu ubicación.');
      return;
    }
    if (orderType === 'delivery' && (!customerCoords?.lat || !customerCoords?.lng)) {
      failStep1('entrega', 'Selecciona tu ubicación en el mapa para continuar');
      return;
    }

    triggerStepTransition(2);
  };

  const handleProceedToStep3 = () => {
    const failStep2 = (sectionId, message) => {
      triggerErrorVibration();
      scrollToSection(sectionId);
      toast.error(message);
    };

    if (!customerName.trim()) {
      failStep2('datos-cliente', 'Ingresa tu nombre y apellido');
      return;
    }
    const cleanPhone = phoneNumber.replace(/[^0-9]/g, '');
    const ven10 = countryCode === '+58' ? extractVenMobile10(phoneNumber) : '';
    if (countryCode === '+58' ? !isValidVenMobile10(ven10) : cleanPhone.length < 7) {
      failStep2(
        'datos-cliente',
        countryCode === '+58'
          ? 'Ingresa tu número celular completo válido (ej: 4122079909)'
          : 'Ingresa un número de teléfono válido'
      );
      return;
    }
    if (hasReceiver) {
      if (!receiverName.trim()) {
        failStep2('datos-receptor', 'Ingresa el nombre de la persona que recibe');
        return;
      }
      const cleanRec10 = extractVenMobile10(receiverPhone);
      if (!isValidVenMobile10(cleanRec10) && receiverPhone.replace(/\D/g, '').length < 10) {
        failStep2('datos-receptor', 'Ingresa el número celular completo de la persona que recibe (ej: 4122079909)');
        return;
      }
    }
    if (hasFamiliarPortion && !isScheduled) {
      setIsScheduled(true);
      failStep2('programar-pedido', 'Tu pedido incluye porciones bajo pedido. Debes programar la entrega o retiro a partir de pasado mañana.');
      return;
    }
    if (isScheduled) {
      if (!scheduledDate) {
        failStep2('programar-pedido', 'Selecciona la fecha para programar tu pedido');
        return;
      }
      if (!scheduledTime) {
        failStep2('programar-pedido', 'Selecciona la hora estimada de entrega');
        return;
      }
    }

    triggerStepTransition(3);
  };

  // ── ESTADOS DE LOS 4 PASOS DE COMPRA ──
  // Paso 1: Agregar productos
  const isStep1ProductsDone = totalItemsCount >= 1;

  // Paso 2: Definir entrega si es delivery o pickup
  const isStep2DeliveryDone =
    orderType === 'pickup' ||
    (orderType === 'delivery' &&
      !isZoneBlocked &&
      Boolean(customerCoords?.lat && customerCoords?.lng));

  // Paso 3: Colocar datos de cliente y opciones
  const isStep3CustomerDone = isStep2DetailsValid;

  // Paso 4: Realizar el pago
  const isStep4PaymentDone = isStep3PaymentValid;

  // Paso activo actual para iluminar el círculo en progreso (1 al 4)
  const currentStepNum = useMemo(() => {
    if (step === 1) {
      if (!isStep1ProductsDone) return 1;
      return 2;
    }
    if (step === 2) {
      return 3;
    }
    return 4;
  }, [step, isStep1ProductsDone]);

  // Mostrar la barra fija superior de 4 pasos
  const showTopStepsBar = Boolean(
    ((step === 1 && hasActiveSelection && isScrolled) || step === 2 || step === 3) && !orderSuccessData
  );

  // Acción interactiva al hacer clic en cualquiera de los 4 pasos
  const handleStepClick = (stepNum) => {
    if (stepNum === 1) {
      if (step !== 1) {
        triggerStepTransition(1);
      }
      scrollToSection('porciones');
      if (!isStep1ProductsDone) {
        triggerErrorVibration();
        toast.info('Paso 1: Selecciona tus porciones para armar el pedido');
      } else {
        toast.success('Paso 1 completado: Porciones seleccionadas');
      }
    } else if (stepNum === 2) {
      if (step !== 1) {
        triggerStepTransition(1);
      }
      if (!isStep1ProductsDone) {
        triggerErrorVibration();
        scrollToSection('porciones');
        toast.error('Primero selecciona tus porciones');
        return;
      }
      scrollToSection('entrega');
      if (!isStep2DeliveryDone) {
        triggerErrorVibration();
        if (orderType === 'delivery' && isZoneBlocked) {
          toast.error('No llegamos hasta esa zona. Escríbanos al WhatsApp o cambia tu ubicación.');
        } else if (orderType === 'delivery') {
          toast.info('Paso 2: Selecciona tu ubicación en el mapa');
        } else {
          toast.info('Paso 2: Define si tu pedido es por delivery o pickup');
        }
      } else {
        toast.success('Paso 2 completado: Método de entrega definido');
      }
    } else if (stepNum === 3) {
      if (step === 1) {
        handleProceedToStep2();
      } else if (step === 3) {
        triggerStepTransition(2);
      }
      scrollToSection('datos-cliente');
      if (!isStep3CustomerDone) {
        triggerErrorVibration();
        toast.info('Paso 3: Ingresa tu nombre y teléfono celular');
      } else {
        toast.success('Paso 3 completado: Datos de cliente registrados');
      }
    } else if (stepNum === 4) {
      if (step === 1) {
        handleProceedToStep2();
      } else if (step === 2) {
        handleProceedToStep3();
      } else {
        scrollToSection('info-pago');
        if (!isStep4PaymentDone) {
          triggerErrorVibration();
          toast.info('Paso 4: Realiza el pago e ingresa el banco y referencia');
        } else {
          toast.success('Paso 4 completado: Pago registrado');
        }
      }
    }
  };

  // Final Order Submission
  const handleConfirmOrder = async () => {
    const failStep2 = (sectionId, message) => {
      triggerErrorVibration();
      scrollToSection(sectionId);
      toast.error(message);
    };

    if (!orderType) {
      triggerErrorVibration();
      triggerStepTransition(1, () => scrollToSection('entrega'));
      toast.error('Selecciona si prefieres Delivery o Pickup para continuar');
      return;
    }
    if (orderType === 'delivery' && (!customerCoords?.lat || !customerCoords?.lng)) {
      triggerErrorVibration();
      triggerStepTransition(1, () => scrollToSection('entrega'));
      toast.error('Selecciona tu ubicación en el mapa para continuar');
      return;
    }
    if (!customerName.trim()) {
      failStep2('datos-cliente', 'Ingresa tu nombre y apellido');
      return;
    }
    const cleanPhone = phoneNumber.replace(/[^0-9]/g, '');
    const ven10 = countryCode === '+58' ? extractVenMobile10(phoneNumber) : '';
    if (countryCode === '+58' ? !isValidVenMobile10(ven10) : cleanPhone.length < 7) {
      failStep2(
        'datos-cliente',
        countryCode === '+58'
          ? 'Ingresa tu número celular completo válido (ej: 4122079909)'
          : 'Ingresa un número de teléfono válido'
      );
      return;
    }
    if (hasReceiver) {
      if (!receiverName.trim()) {
        failStep2('datos-receptor', 'Ingresa el nombre de la persona que recibe');
        return;
      }
      const cleanRec10 = extractVenMobile10(receiverPhone);
      if (!isValidVenMobile10(cleanRec10) && receiverPhone.replace(/\D/g, '').length < 10) {
        failStep2('datos-receptor', 'Ingresa el número celular completo de la persona que recibe (ej: 4122079909)');
        return;
      }
    }
    if (hasFamiliarPortion && !isScheduled) {
      setIsScheduled(true);
      failStep2('programar-pedido', 'Tu pedido incluye porciones bajo pedido. Debes programar la entrega o retiro a partir de pasado mañana.');
      return;
    }
    if (isScheduled) {
      if (!scheduledDate) {
        failStep2('programar-pedido', 'Selecciona la fecha para programar tu pedido');
        return;
      }
      if (!scheduledTime) {
        failStep2('programar-pedido', 'Selecciona la hora para programar tu pedido');
        return;
      }
      const selectedSlotObj = availableTimeSlots.find((s) => s.label === scheduledTime);
      if (!selectedSlotObj || selectedSlotObj.isFull) {
        failStep2('programar-pedido', `El horario de las ${scheduledTime} ya alcanzó el máximo de ${maxScheduledDeliveriesPerSlot} deliverys programados. Selecciona otro horario disponible.`);
        return;
      }
      const [y, m, d] = scheduledDate.split('-').map(Number);
      const dateObj = new Date(Date.UTC(y, m - 1, d));
      if (dateObj.getUTCDay() === 1) {
        failStep2('programar-pedido', 'Los días lunes no laboramos. Por favor selecciona de martes a domingo.');
        return;
      }
      if (hasFamiliarPortion && scheduledDate < minScheduleDateStr) {
        failStep2('programar-pedido', 'Las porciones bajo pedido requieren mínimo 48h de anticipación (a partir de pasado mañana).');
        return;
      }
    }

    if (paymentMethod === 'pago_movil') {
      const cleanRef = (paymentReference || '').replace(/\D/g, '');
      if (!paymentBank) {
        failStep2('info-pago', 'Selecciona el banco desde donde pagaste');
        return;
      }
      if (cleanRef.length !== 4) {
        failStep2('info-pago', 'Ingresa los 4 dígitos de la referencia');
        return;
      }
    } else if (!paymentReference || !paymentReference.trim()) {
      failStep2('info-pago', 'Ingresa la referencia de pago');
      return;
    }

    setSubmittingOrder(true);
    try {
      const cleanDigits = phoneNumber.replace(/[^0-9]/g, '');
      const fullPhone = countryCode === '+58'
        ? `${countryCode}${ven10}`
        : `${countryCode}${cleanDigits}`;

      // 1. Prepare items payload
      const orderItems = Object.entries(cart).map(([fId, qty]) => {
        const flavor = flavors.find((f) => f.id === fId);
        return {
          flavor_id: fId,
          flavor_name: flavor?.raw_name || flavor?.name || 'Tiramisú',
          web_flavor_name: flavor?.name || flavor?.raw_name || 'Tiramisú',
          quantity: qty,
          price_usd: flavor?.price_usd || 0,
        };
      });

      const bagNoteClean = orderNotes.trim().slice(0, 150);
      const extraNotesClean = orderExtraNotes.trim();
      const combinedNotes = [
        bagNoteClean ? `Nota para la bolsa: "${bagNoteClean}"` : '',
        extraNotesClean ? `Detalle importante: "${extraNotesClean}"` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const orderPayload = {
        customer_name: customerName.trim(),
        customer_phone: fullPhone,
        order_type: orderType,
        delivery_address: orderType === 'delivery'
          ? (deliveryAddress.trim() || (customerCoords ? 'Ubicación GPS fijada en mapa' : 'Delivery'))
          : 'Pickup en Tienda',
        delivery_reference: orderType === 'delivery' ? deliveryAddress.trim() : '',
        formatted_address: orderType === 'delivery' ? (resolvedGpsAddress || '') : '',
        lat: orderType === 'delivery' && customerCoords ? customerCoords.lat : null,
        lng: orderType === 'delivery' && customerCoords ? customerCoords.lng : null,
        delivery_fee: finalDeliveryFee,
        items: orderItems,
        notes: combinedNotes,
        velitas,
        receiver_name: hasReceiver ? receiverName.trim() : null,
        receiver_phone: hasReceiver
          ? (() => {
              const rec10 = extractVenMobile10(receiverPhone);
              return isValidVenMobile10(rec10) ? `+58${rec10}` : receiverPhone.trim();
            })()
          : null,
        is_scheduled: isScheduled,
        scheduled_date: isScheduled ? scheduledDate : null,
        scheduled_time: isScheduled ? scheduledTime : null,
        payment_method: paymentMethod,
        payment_bank: paymentBank,
        payment_reference: paymentReference.trim(),
      };

      const orderRes = await fetch('/api/public/online-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderPayload),
      });

      if (!orderRes.ok) {
        const errData = await orderRes.json();
        if (errData.slot_full) {
          setScheduledTime('');
          loadStoreInfo(false);
          scrollToSection('programar-pedido');
        }
        throw new Error(errData.detail || 'Error al registrar pedido');
      }

      const orderData = await orderRes.json();
      trackMetaPixel('Purchase', {
        value: Number(orderTotalUsd || 0),
        currency: 'USD',
        content_type: 'product',
        content_ids: orderItems.map((i) => i.flavor_id),
        contents: orderItems.map((i) => ({
          id: i.flavor_id,
          quantity: i.quantity,
          item_price: Number(i.price_usd || 0),
        })),
        num_items: totalItemsCount,
        order_id: orderData?.order_id || orderData?.order_number || undefined,
      });
      metaCheckoutTrackedRef.current = false;
      metaPaymentTrackedRef.current = false;
      loadStoreInfo(false);

      // Persistir datos del cliente y ubicación en localStorage para autocompletar futuros pedidos
      try {
        if (customerName.trim()) {
          localStorage.setItem('lubos_customer_name', customerName.trim());
        }
        if (countryCode) {
          localStorage.setItem('lubos_customer_country_code', countryCode);
        }
        localStorage.removeItem('lubos_customer_phone_prefix');
        if (countryCode === '+58' && ven10) {
          localStorage.setItem('lubos_customer_phone_number', formatFullPhoneVen(ven10, { stripLeadingZero: true }));
        } else if (phoneNumber.trim()) {
          localStorage.setItem('lubos_customer_phone_number', phoneNumber.trim());
        }

        if (orderType === 'delivery' && customerCoords?.lat && customerCoords?.lng) {
          const rawSaved = localStorage.getItem('lubos_customer_saved_locations');
          const existing = rawSaved ? JSON.parse(rawSaved) : [];
          const isDuplicate = existing.some(
            (l) =>
              Math.abs(Number(l.lat) - customerCoords.lat) < 0.0005 &&
              Math.abs(Number(l.lng) - customerCoords.lng) < 0.0005
          );
          if (!isDuplicate) {
            const locLabel = resolvedGpsAddress || deliveryAddress.trim() || 'Mi ubicación';
            const newLoc = {
              id: `loc_${Date.now()}`,
              lat: customerCoords.lat,
              lng: customerCoords.lng,
              label: locLabel,
              short_address: resolvedGpsAddress || locLabel,
              full_address: resolvedGpsAddress || deliveryAddress.trim() || '',
              reference: deliveryAddress.trim() || '',
              maps_url: `https://www.google.com/maps?q=${customerCoords.lat},${customerCoords.lng}`,
              created_at: new Date().toISOString(),
            };
            const updated = [newLoc, ...existing].slice(0, 6);
            localStorage.setItem('lubos_customer_saved_locations', JSON.stringify(updated));
            setSavedLocations(updated);
          }
        }
      } catch (saveErr) {
        console.warn('No se pudo guardar en localStorage:', saveErr);
      }

      try {
        localStorage.removeItem('lubos_cart');
      } catch {}
      toast.success('¡Pedido confirmado!');
      if (orderType === 'delivery' && orderData?.order_id) {
        navigate(`/rastreo/${orderData.order_id}`);
        return;
      }
      setOrderSuccessData(orderData);
      window.scrollTo({ top: 0 });
    } catch (err) {
      console.error('Error submitting online order:', err);
      toast.error(err.message || 'Error al enviar pedido');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const paymentMethodsConfig = storeData?.payment_methods || {
    pago_movil: {
      bank_name: 'Banesco (0134)',
      phone: '0412-4563406',
      id_number: 'V-19876543',
      holder: "Lubo's Tiramisú C.A.",
    },
    binance: {
      pay_id: '52189342',
      email: 'jhonnylubo9@gmail.com',
      holder: 'Jhonny Lubo',
      currency: 'USDT',
    },
  };

  return (
    <div
      className={`${
        orderSuccessData ? 'min-h-dvh overflow-y-auto' : 'min-h-screen'
      } bg-[#FBF6CA] text-[#341F23] font-sans selection:bg-[#C27A29]/20 selection:text-[#501122] flex flex-col overflow-x-hidden`}
    >
      {/* ── ANIMACIÓN DE ENTRADA EN VECTORES SVG ── */}
      <LubosIntroCurtain phase={introPhase} progress={introProgress} />

      {/* ── TELÓN VINOTINTO DE TRANSICIÓN ENTRE PASOS (CONTINUAR / VOLVER ATRÁS) ── */}
      <div
        className={`fixed inset-0 z-[95] bg-[#501122] flex flex-col items-center justify-center gap-6 select-none transition-transform duration-[450ms] ease-[cubic-bezier(0.65,0,0.35,1)] will-change-transform ${
          curtainPhase === 'dropping'
            ? 'translate-y-0 pointer-events-auto shadow-2xl'
            : '-translate-y-full pointer-events-none'
        }`}
        aria-hidden={curtainPhase === 'idle'}
      >
        {/* Logo de Lubo's centrado en color crema sobre el telón vinotinto */}
        <svg
          viewBox="0 0 1876 703"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-11 sm:h-13 md:h-15 w-auto object-contain"
          aria-label="Lubo's Tiramisú"
        >
          <path d="M526.034 550.994C526.034 550.994 572.941 702.885 571.824 702.885C552.28 702.885 145.748 545.968 0 540.384V508.554C11.7269 507.437 26.8043 507.437 44.6738 507.437L164.176 124.918C187.071 50.089 251.848 19.3757 310.483 23.8431C488.061 36.6868 410.999 277.367 303.223 169.591C346.222 156.748 381.961 84.1527 345.663 69.0753C330.586 62.9327 306.574 79.1269 289.263 136.644C256.316 246.654 204.383 425.349 179.812 511.346C331.703 519.722 507.606 550.994 526.034 550.994Z" fill="#FBF6CA" />
          <path d="M782.018 298.028C791.511 284.626 808.822 290.769 803.238 306.405C775.317 379.558 736.786 505.203 639.62 503.528C594.946 502.411 557.532 470.581 553.623 425.907C527.377 469.464 492.755 504.086 441.38 503.528C385.538 502.411 340.306 452.153 359.292 388.493C377.72 325.391 409.55 213.148 427.42 150.605H556.974C548.597 179.085 517.884 291.327 515.651 301.379C506.157 344.936 544.688 340.469 568.701 316.456C574.285 310.872 579.311 304.73 583.22 298.587L625.66 150.605H755.214C746.279 179.085 716.124 291.327 713.89 301.379C708.306 325.95 717.799 334.884 731.76 334.326C753.538 333.209 769.733 315.34 782.018 298.028Z" fill="#FBF6CA" />
          <path d="M932.225 334.326C969.639 343.261 1004.82 219.291 969.081 216.499C951.211 215.382 933.342 242.186 923.848 270.666L920.498 280.717C913.797 306.405 915.472 330.417 932.225 334.326ZM1020.46 149.488C1173.46 158.423 1102.54 514.138 933.9 510.229C907.654 509.67 880.292 494.593 864.656 466.672L852.929 503.528H716.674C736.777 440.426 825.008 158.423 856.279 57.3485H988.067C979.132 86.3864 966.289 127.71 952.328 174.617C970.756 158.423 992.534 147.813 1020.46 149.488Z" fill="#FBF6CA" />
          <path d="M1409.2 298.028C1418.69 284.626 1436 290.769 1430.42 306.405C1415.34 345.494 1385.74 359.455 1357.82 358.338C1326.55 440.426 1264.01 514.138 1197 510.229C1043.99 501.294 1115.47 139.437 1284.11 142.787C1376.81 145.021 1393 236.044 1368.43 326.508C1380.72 325.95 1395.24 318.132 1409.2 298.028ZM1286.9 341.585C1293.04 342.144 1299.19 338.793 1305.33 333.209C1295.28 321.482 1291.37 306.405 1296.95 291.327C1300.3 281.276 1309.24 274.575 1320.41 274.575C1325.99 274.575 1331.02 276.25 1334.93 279.042C1341.63 252.796 1340.51 227.667 1323.76 223.758C1286.34 214.824 1251.16 338.793 1286.9 341.585Z" fill="#FBF6CA" />
          <path d="M1503.52 3.18151C1537.02 14.9084 1546.52 43.9463 1542.61 72.4259C1535.91 119.333 1501.84 150.047 1453.82 157.306C1412.49 164.007 1421.99 157.864 1424.22 121.567C1452.14 128.268 1471.69 129.943 1485.65 121.009C1477.83 121.567 1469.45 120.45 1461.64 117.658C1429.25 107.048 1412.49 72.4259 1424.22 41.1542C1435.39 9.32414 1471.13 -7.42851 1503.52 3.18151Z" fill="#FBF6CA" />
          <path d="M1853.49 298.028C1862.98 284.626 1880.29 290.769 1874.71 306.405C1836.18 408.038 1804.91 513.579 1679.26 511.346C1596.06 509.67 1510.62 455.504 1521.23 362.805C1524.58 333.767 1542.45 305.288 1567.58 282.393C1580.42 261.173 1659.72 136.086 1674.8 109.282H1776.43C1773.08 113.749 1771.4 119.333 1770.84 125.476C1766.38 184.11 1803.79 245.537 1831.71 322.599C1840.09 315.898 1847.91 306.963 1853.49 298.028ZM1591.59 296.353C1576.51 356.104 1698.25 348.845 1693.22 287.418C1690.43 258.939 1667.54 217.057 1665.86 172.942C1656.37 186.344 1603.32 278.484 1591.59 296.353Z" fill="#FBF6CA" />
        </svg>

        {/* Icono de carga dando vueltas debajo del logo */}
        <Loader2 className="h-7 w-7 sm:h-8 sm:w-8 text-[#FBF6CA] animate-spin" />
      </div>

      {/* ── BARRA FIJA SUPERIOR CON LOS 4 PASOS CENTRADOS (FONDO MARFIL CON DEGRADADO BLUR) ── */}
      {!orderSuccessData && (
        <header
          aria-hidden={!showTopStepsBar}
          style={{
            transform: showTopStepsBar ? 'translateY(0%)' : 'translateY(-120%)',
            transition: 'transform 360ms cubic-bezier(0.32, 0.72, 0, 1), opacity 280ms ease',
          }}
          className={`fixed top-0 left-0 right-0 z-40 px-4 pt-[max(0.6rem,env(safe-area-inset-top))] pb-3 sm:pb-3.5 will-change-transform pointer-events-none transition-opacity duration-300 ${
            showTopStepsBar ? 'pointer-events-auto opacity-100' : 'opacity-0'
          }`}
        >
          {/* Layer con fading backdrop-blur & degradado marfil tal cual como estaba la barra anterior */}
          <div
            className="absolute inset-0 h-20 sm:h-22 pointer-events-none -z-10"
            style={{
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              background:
                'linear-gradient(to bottom, rgba(251, 246, 202, 0.96) 0%, rgba(251, 246, 202, 0.8) 55%, transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 45%, rgba(0,0,0,0.35) 80%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 45%, rgba(0,0,0,0.35) 80%, transparent 100%)',
            }}
          />

          <div className="relative max-w-7xl 2xl:max-w-[1440px] mx-auto flex items-center justify-between gap-2 sm:gap-4 px-1 sm:px-4">
            {/* Burbuja "Proceso de compra" a la izquierda (con el visual de la burbuja "quedan 3") */}
            <div className="shrink-0 flex items-center">
              <span className="inline-flex items-center px-3 sm:px-3.5 py-1 sm:py-1.2 rounded-full text-[10.5px] sm:text-xs font-black bg-[#FFFCE8] text-[#501122] border border-[#C27A29]/70 shadow-md select-none whitespace-nowrap tracking-tight sm:tracking-normal">
                <span className="h-1.5 w-1.5 rounded-full bg-[#C27A29] mr-1.5 shrink-0" />
                <span>Proceso de compra</span>
              </span>
            </div>

            {/* Los 4 pasos a la derecha (solo círculos e iconos) */}
            <nav aria-label="Progreso del pedido" className="flex items-center justify-end gap-1.5 sm:gap-2.5 select-none shrink-0">
              {/* Paso 1: Agregar productos */}
              <button
                type="button"
                onClick={() => handleStepClick(1)}
                title="1. Agregar productos"
                aria-label="Paso 1: Agregar productos"
                className={`w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 shrink-0 ${
                  isStep1ProductsDone
                    ? 'bg-[radial-gradient(circle_at_50%_0%,#358E3A_0%,#29702D_55%,#1E5622_100%)] text-white border-2 border-[#52B758] shadow-[0_2px_8px_rgba(53,142,58,0.35)] ring-1 ring-[#52B758]/30'
                    : currentStepNum === 1
                    ? 'bg-[#501122] text-[#FBF6CA] border-2 border-[#8C2D46] shadow-[0_3px_10px_rgba(80,17,34,0.35)] ring-2 ring-[#501122]/20 scale-105'
                    : 'bg-white/85 text-[#501122]/40 border border-[#501122]/15 shadow-2xs'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4]" />
              </button>

              {/* Conector 1 -> 2 */}
              <div
                className={`w-3 sm:w-6 md:w-8 h-0.5 sm:h-1 rounded-full transition-colors duration-300 ${
                  isStep1ProductsDone ? 'bg-[#358E3A]' : 'bg-[#501122]/20'
                }`}
              />

              {/* Paso 2: Definir entrega si es por delivery o pickup */}
              <button
                type="button"
                onClick={() => handleStepClick(2)}
                title="2. Definir entrega (Delivery o Pickup)"
                aria-label="Paso 2: Definir entrega (Delivery o Pickup)"
                className={`w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 shrink-0 ${
                  isStep2DeliveryDone
                    ? 'bg-[radial-gradient(circle_at_50%_0%,#358E3A_0%,#29702D_55%,#1E5622_100%)] text-white border-2 border-[#52B758] shadow-[0_2px_8px_rgba(53,142,58,0.35)] ring-1 ring-[#52B758]/30'
                    : currentStepNum === 2
                    ? 'bg-[#501122] text-[#FBF6CA] border-2 border-[#8C2D46] shadow-[0_3px_10px_rgba(80,17,34,0.35)] ring-2 ring-[#501122]/20 scale-105'
                    : 'bg-white/85 text-[#501122]/40 border border-[#501122]/15 shadow-2xs'
                }`}
              >
                {orderType === 'pickup' ? (
                  <Store className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4]" />
                ) : (
                  <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4]" />
                )}
              </button>

              {/* Conector 2 -> 3 */}
              <div
                className={`w-3 sm:w-6 md:w-8 h-0.5 sm:h-1 rounded-full transition-colors duration-300 ${
                  isStep2DeliveryDone ? 'bg-[#52B758]' : 'bg-[#501122]/20'
                }`}
              />

              {/* Paso 3: Colocar sus datos de cliente */}
              <button
                type="button"
                onClick={() => handleStepClick(3)}
                title="3. Colocar datos de cliente"
                aria-label="Paso 3: Colocar datos de cliente"
                className={`w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 shrink-0 ${
                  isStep3CustomerDone
                    ? 'bg-[radial-gradient(circle_at_50%_0%,#358E3A_0%,#29702D_55%,#1E5622_100%)] text-white border-2 border-[#52B758] shadow-[0_2px_8px_rgba(53,142,58,0.35)] ring-1 ring-[#52B758]/30'
                    : currentStepNum === 3
                    ? 'bg-[#501122] text-[#FBF6CA] border-2 border-[#8C2D46] shadow-[0_3px_10px_rgba(80,17,34,0.35)] ring-2 ring-[#501122]/20 scale-105'
                    : 'bg-white/85 text-[#501122]/40 border border-[#501122]/15 shadow-2xs'
                }`}
              >
                <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4]" />
              </button>

              {/* Conector 3 -> 4 */}
              <div
                className={`w-3 sm:w-6 md:w-8 h-0.5 sm:h-1 rounded-full transition-colors duration-300 ${
                  isStep3CustomerDone ? 'bg-[#52B758]' : 'bg-[#501122]/20'
                }`}
              />

              {/* Paso 4: Realizar el pago */}
              <button
                type="button"
                onClick={() => handleStepClick(4)}
                title="4. Realizar el pago"
                aria-label="Paso 4: Realizar el pago"
                className={`w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 shrink-0 ${
                  isStep4PaymentDone
                    ? 'bg-[radial-gradient(circle_at_50%_0%,#358E3A_0%,#29702D_55%,#1E5622_100%)] text-white border-2 border-[#52B758] shadow-[0_2px_8px_rgba(53,142,58,0.35)] ring-1 ring-[#52B758]/30'
                    : currentStepNum === 4
                    ? 'bg-[#501122] text-[#FBF6CA] border-2 border-[#8C2D46] shadow-[0_3px_10px_rgba(80,17,34,0.35)] ring-2 ring-[#501122]/20 scale-105'
                    : 'bg-white/85 text-[#501122]/40 border border-[#501122]/15 shadow-2xs'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4]" />
              </button>
            </nav>
          </div>
        </header>
      )}

      {/* ── MAIN CONTENT CONTAINER (AMPLIO Y PROPORCIONAL PARA COMPUTADORA Y MÓVIL) ── */}
      <main
        className={
          orderSuccessData
            ? 'flex-1 w-full flex flex-col items-center justify-center px-4 sm:px-6 text-center py-6 sm:py-8'
            : `flex-1 max-w-7xl 2xl:max-w-[1440px] w-full mx-auto px-4 sm:px-6 md:px-8 lg:px-10 xl:px-12 pb-2 sm:pb-3 space-y-6 sm:space-y-8 ${
                step === 2 || step === 3 ? 'pt-16 sm:pt-20' : 'pt-3 sm:pt-6'
              }`
        }
      >
        {orderSuccessData ? (
          /* ── ORDER SUCCESS VIEW (PÁGINA LIMPIA CON AVISO DE DESPACHO) ── */
          <div className="flex flex-col items-center justify-center text-center space-y-5 sm:space-y-6 max-w-md w-full mx-auto animate-in zoom-in-95 duration-300 py-6 sm:py-8">
            <div className="h-20 w-20 rounded-full bg-[#2E7D32]/15 text-[#2E7D32] flex items-center justify-center mx-auto ring-8 ring-[#2E7D32]/5">
              <CheckCircle2 className="h-12 w-12" />
            </div>

            <div className="space-y-2">
              <h2 className="font-pradis text-3xl sm:text-4xl text-[#501122]">
                Pedido confirmado
              </h2>
              <p className="text-sm sm:text-base text-[#501122] font-medium leading-relaxed max-w-sm mx-auto">
                Cuando busques tu pedido menciona el nombre y el apellido de quién creó el pedido. ¡Que lo disfrutes!
              </p>
            </div>

            {/* ── VENTANA DE AVISO FUERA DE HORARIO EN LA PÁGINA DE GRACIAS ── */}
            {nextOpeningNotice && !orderSuccessData?.is_scheduled && !isScheduled && (
              <div
                className="w-full rounded-3xl sm:rounded-[2rem] bg-[#5E3A0B] border border-[#8C5712] px-3.5 py-3 sm:px-5 sm:py-4 shadow-xs flex items-center gap-2.5 sm:gap-3.5 transition-all text-left"
                data-testid="success-after-hours-notice"
              >
                <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-2xl bg-[#7D4D0F] text-[#FDE047] border border-[#9D6317] flex items-center justify-center shrink-0 shadow-xs">
                  <Clock className="h-4.5 w-4.5 sm:h-5.5 sm:w-5.5 stroke-[2.2]" />
                </div>
                <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1 text-left">
                  <p className="text-[10px] sm:text-[11px] font-bold text-[#FDE047] tracking-wider uppercase select-none">
                    {nextOpeningNotice.subtitle}
                  </p>
                  <h3 className="font-heading font-extrabold text-[#FFFEE8] text-xs sm:text-sm md:text-base leading-snug">
                    {nextOpeningNotice.message}
                  </h3>
                </div>
              </div>
            )}

            {/* Si el pedido fue programado explícitamente */}
            {(orderSuccessData?.is_scheduled || isScheduled) && (
              <div
                className="w-full rounded-3xl sm:rounded-[2rem] bg-[#5E3A0B] border border-[#8C5712] px-3.5 py-3 sm:px-5 sm:py-4 shadow-xs flex items-center gap-2.5 sm:gap-3.5 transition-all text-left"
                data-testid="success-scheduled-notice"
              >
                <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-2xl bg-[#7D4D0F] text-[#FDE047] border border-[#9D6317] flex items-center justify-center shrink-0 shadow-xs">
                  <Clock className="h-4.5 w-4.5 sm:h-5.5 sm:w-5.5 stroke-[2.2]" />
                </div>
                <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1 text-left">
                  <p className="text-[10px] sm:text-[11px] font-bold text-[#FDE047] tracking-wider uppercase select-none">
                    Pedido programado
                  </p>
                  <h3 className="font-heading font-extrabold text-[#FFFEE8] text-xs sm:text-sm md:text-base leading-snug">
                    Tu pedido será procesado para entrega el{' '}
                    {formatScheduleDayHuman(scheduledDate || orderSuccessData?.scheduled_date)} a las{' '}
                    {scheduledTime || orderSuccessData?.scheduled_time}.
                  </h3>
                </div>
              </div>
            )}

            {/* Cuadro "¿Necesitas decirnos algo?" con botón de WhatsApp a la derecha */}
            <div className="w-full bg-[#FFFEE8] rounded-2xl px-5 py-3.5 border border-[#501122]/15 shadow-2xs flex items-center justify-between gap-3 mt-1 sm:mt-2">
              <span className="font-heading font-extrabold text-sm sm:text-base text-[#501122] text-left">
                ¿Necesitas decirnos algo?
              </span>
              <a
                href="https://wa.me/584221013580"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Contactar por WhatsApp"
                title="WhatsApp"
                className="h-11 w-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-white flex items-center justify-center shadow-md hover:shadow-lg transition-transform hover:scale-105 active:scale-95 shrink-0 cursor-pointer"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6" aria-hidden="true">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                </svg>
              </a>
            </div>
          </div>
        ) : step === 1 ? (
          /* ── PASO 1: PEDIDO Y UBICACIÓN ── */
          <div className="space-y-8 overflow-visible">
            {/* ── SLIDER DE BANNERS Y AVISO DE HORARIO ── */}
            <div className="space-y-2.5 sm:space-y-3.5">
              {/* ── BARRA DE MARACAY, ESTADO DEL NEGOCIO Y TASA BCV (ARRIBA DE LOS BANNERS, NO FIJA) ── */}
              <div className="w-full flex items-center justify-between gap-1.5 sm:gap-4 pb-1 sm:pb-2 pt-0.5">
                {/* Logo vinotinto y Burbujas horizontales */}
                <div className="flex items-center gap-1.5 sm:gap-3 md:gap-4 min-w-0 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (orderSuccessData) {
                        setOrderSuccessData(null);
                        setStep(1);
                        setCart({});
                      }
                    }}
                    className="shrink-0 flex items-center group cursor-pointer mr-1 sm:mr-2 md:mr-3 lg:mr-4"
                    title="Lubo's Tiramisú"
                  >
                    <img
                      src="/logo.svg"
                      alt="Lubo's Tiramisú"
                      className="h-6 sm:h-7 md:h-8 lg:h-9 max-h-6 sm:max-h-7 md:max-h-8 w-auto max-w-[70px] sm:max-w-none object-contain transition-transform group-hover:scale-105"
                    />
                  </button>

                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap">
                    {/* Burbuja 1: Maracay */}
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold bg-[#480E1D] text-white border border-[#3A0A16] shadow-xs shrink-0 whitespace-nowrap">
                      <MapPin className="h-2.5 w-2.5 text-[#EAD7DC] shrink-0" />
                      Maracay
                    </span>

                    {/* Burbuja 2: Abierto / Cerrado dinámica */}
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold border shadow-xs shrink-0 whitespace-nowrap ${scheduleStatus.colorClass}`}>
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${scheduleStatus.dotClass}`} />
                      {scheduleStatus.text}
                    </span>
                  </div>
                </div>

                {/* Tasa BCV */}
                <div className="flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-xs font-semibold bg-[#480E1D] text-white border border-[#3A0A16] px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full shadow-xs shrink-0 whitespace-nowrap">
                  <span className="text-[#EAD7DC] font-bold tracking-tight sm:tracking-wide text-[9.5px] sm:text-[11px]">BCV</span>
                  <strong className="text-white font-black text-[10px] sm:text-xs">{Number(bcvRate || 0).toFixed(1)} Bs</strong>
                </div>
              </div>

              <SalesBannerSlider banners={storeData?.banners} loading={loading} />

              {/* ── CUADRO DE AVISO FUERA DE HORARIO (ABAJO DE LOS BANNERS) ── */}
              {!scheduleStatus.isOpen && (
                <div
                  className="w-full rounded-3xl sm:rounded-[2rem] bg-[#5E3A0B] border border-[#8C5712] px-3.5 py-3 sm:px-5 sm:py-4 shadow-xs flex items-center gap-2.5 sm:gap-3.5 transition-all"
                  data-testid="after-hours-banner-notice"
                >
                  <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-2xl bg-[#7D4D0F] text-[#FDE047] border border-[#9D6317] flex items-center justify-center shrink-0 shadow-xs">
                    <Clock className="h-4.5 w-4.5 sm:h-5.5 sm:w-5.5 stroke-[2.2]" />
                  </div>
                  <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1">
                    <p className="text-[10px] sm:text-[11px] font-bold text-[#FDE047] tracking-wider uppercase select-none">
                      {scheduleStatus.isManuallyClosed
                        ? (scheduleStatus.manualReason || 'Cerrados por hoy')
                        : scheduleStatus.isMonday
                        ? 'Lunes no laborable'
                        : 'Fuera de horario de despacho'}
                    </p>
                    <h3 className="font-heading font-extrabold text-[#FFFEE8] text-xs sm:text-sm md:text-base leading-snug">
                      {scheduleStatus.isSunday && (scheduleStatus.isManuallyClosed || scheduleStatus.isAfterHours)
                        ? 'Realiza tu pedido ahora mismo y te despachamos el martes apenas abramos.'
                        : scheduleStatus.isManuallyClosed || scheduleStatus.isMonday || scheduleStatus.isAfterHours
                        ? 'Realiza tu pedido ahora mismo y te despachamos mañana apenas abramos.'
                        : 'Realiza tu pedido ahora mismo y te despachamos hoy apenas abramos.'}
                    </h3>
                  </div>
                </div>
              )}
            </div>

            {/* ── SECCIÓN: PORCIONES (CARRUSELES ORDENABLES) ── */}
            <div id="porciones" className="space-y-3.5 sm:space-y-4.5 overflow-visible scroll-mt-24">
              {effectiveCarousels.map((carousel) => {
                const carouselFlavors = (carousel.flavor_ids || [])
                  .map((id) => flavors.find((f) => f.id === id))
                  .filter(Boolean);

                if (!loading && carouselFlavors.length === 0) return null;

                return (
                  <SingleFlavorCarousel
                    key={carousel.id}
                    carouselId={carousel.id}
                    title={carousel.title}
                    flavors={loading ? [] : carouselFlavors}
                    cart={cart}
                    updateQuantity={updateQuantity}
                    bcvRate={bcvRate}
                    flavorImgIndexMap={flavorImgIndexMap}
                    setFlavorImageIndex={setFlavorImageIndex}
                    loading={loading}
                  />
                );
              })}
            </div>

            {/* ── SECCIÓN: ENTREGA (DELIVERY O PICKUP) ── */}
            <div className="max-w-3xl mx-auto w-full space-y-4">
              <div id="entrega" className="space-y-3 sm:space-y-3.5 scroll-mt-24">
                {/* Encabezado: Te lo llevamos o vienes? */}
                <div className="space-y-0.5 py-1">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <h3 className="font-pradis text-xl sm:text-2xl md:text-3xl text-[#501122] leading-[1.2] sm:leading-[1.25] select-none">
                      ¿Te lo llevamos o vienes?
                    </h3>
                    <span className="text-[10px] font-bold text-red-600 select-none">
                      obligatorio
                    </span>
                  </div>
                  {!orderType && (
                    <p className="text-xs sm:text-sm text-[#6A5357] font-medium select-none">
                      Elige una de las dos opciones para continuar
                    </p>
                  )}
                </div>

                {/* 2 Botones Grandes: Delivery y Pickup (sin preselección para ahorrar descargas del mapa) */}
                <div className="grid grid-cols-2 gap-3 sm:gap-4 select-none" role="group" aria-label="Modalidad de entrega">
                  <button
                    type="button"
                    data-testid="select-order-type-delivery"
                    aria-pressed={orderType === 'delivery'}
                    onClick={() => setOrderType('delivery')}
                    className={`group relative flex items-center justify-between gap-2.5 sm:gap-3.5 min-h-[88px] sm:min-h-[104px] p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border-2 text-left transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#501122] focus-visible:ring-offset-2 ${
                      orderType === 'delivery'
                        ? 'bg-gradient-to-br from-[#2A050E] via-[#521122] to-[#8C1D3B] text-white border-[#501122] shadow-[0_10px_24px_rgba(80,17,34,0.28)]'
                        : 'bg-[#FFFEE8] hover:bg-[#FFF9D6] text-[#501122] border-[#501122]/20 hover:border-[#501122]/50 shadow-xs hover:shadow-md hover:-translate-y-0.5'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                      <div
                        className={`h-11 w-11 sm:h-12 sm:w-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 ${
                          orderType === 'delivery'
                            ? 'bg-[#EFE8B8]/20 border border-[#EFE8B8]/30 text-[#FBF6CA] scale-105'
                            : 'bg-[#EFE8B8] border border-[#501122]/15 text-[#501122] group-hover:scale-105'
                        }`}
                      >
                        <Truck className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.2]" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-heading font-black text-sm sm:text-lg block leading-tight">
                          Delivery
                        </span>
                        <span
                          className={`text-[11px] sm:text-xs font-medium block mt-0.5 leading-snug ${
                            orderType === 'delivery' ? 'text-[#EFE8B8]' : 'text-[#6A5357]'
                          }`}
                        >
                          Te lo llevamos
                        </span>
                      </div>
                    </div>

                    <span
                      aria-hidden="true"
                      className={`h-5 w-5 sm:h-6 sm:w-6 rounded-full flex items-center justify-center shrink-0 border-2 transition-all duration-200 ${
                        orderType === 'delivery'
                          ? 'bg-[#358E3A] border-[#52B758] text-white scale-105 shadow-sm'
                          : 'border-[#501122]/25 bg-white/70 group-hover:border-[#501122]/50'
                      }`}
                    >
                      {orderType === 'delivery' && <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5 stroke-[3]" />}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="select-order-type-pickup"
                    aria-pressed={orderType === 'pickup'}
                    onClick={() => setOrderType('pickup')}
                    className={`group relative flex items-center justify-between gap-2.5 sm:gap-3.5 min-h-[88px] sm:min-h-[104px] p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl border-2 text-left transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#501122] focus-visible:ring-offset-2 ${
                      orderType === 'pickup'
                        ? 'bg-gradient-to-br from-[#2A050E] via-[#521122] to-[#8C1D3B] text-white border-[#501122] shadow-[0_10px_24px_rgba(80,17,34,0.28)]'
                        : 'bg-[#FFFEE8] hover:bg-[#FFF9D6] text-[#501122] border-[#501122]/20 hover:border-[#501122]/50 shadow-sm hover:shadow-md hover:-translate-y-0.5'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                      <div
                        className={`h-11 w-11 sm:h-12 sm:w-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 ${
                          orderType === 'pickup'
                            ? 'bg-[#EFE8B8]/20 border border-[#EFE8B8]/30 text-[#FBF6CA] scale-105'
                            : 'bg-[#EFE8B8] border border-[#501122]/15 text-[#501122] group-hover:scale-105'
                        }`}
                      >
                        <Store className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.2]" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-heading font-black text-sm sm:text-lg block leading-tight">
                          Pickup
                        </span>
                        <span
                          className={`text-[11px] sm:text-xs font-medium block mt-0.5 leading-snug ${
                            orderType === 'pickup' ? 'text-[#EFE8B8]' : 'text-[#6A5357]'
                          }`}
                        >
                          Retiro en tienda
                        </span>
                      </div>
                    </div>

                    <span
                      aria-hidden="true"
                      className={`h-5 w-5 sm:h-6 sm:w-6 rounded-full flex items-center justify-center shrink-0 border-2 transition-all duration-200 ${
                        orderType === 'pickup'
                          ? 'bg-[#358E3A] border-[#52B758] text-white scale-105 shadow-xs'
                          : 'border-[#501122]/25 bg-white/70 group-hover:border-[#501122]/50'
                      }`}
                    >
                      {orderType === 'pickup' && <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5 stroke-[3]" />}
                    </span>
                  </button>
                </div>

                {/* Contenedor animado: el mapa SOLO se monta cuando el usuario selecciona Delivery */}
                {orderType === 'delivery' && (
                  <div
                    key="delivery-panel"
                    className="animate-delivery-reveal pt-1 space-y-2.5"
                  >
                    {/* ── UBICACIONES RECURRENTES GUARDADAS (JUSTO ARRIBA DEL MAPA) ── */}
                    {savedLocations.length > 0 && (
                      <div className="bg-[#FFFEE8] rounded-2xl p-3 sm:p-3.5 border border-[#501122]/15 space-y-2 shadow-2xs" data-testid="customer-saved-locations">
                        <span className="text-xs font-bold text-[#501122] flex items-center gap-1.5 select-none">
                          <MapPin className="h-3.5 w-3.5 text-[#C27A29]" />
                          <span>Tus ubicaciones frecuentes:</span>
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {savedLocations.map((loc, idx) => {
                            const isSelected = Boolean(
                              customerCoords &&
                              Math.abs(customerCoords.lat - Number(loc.lat)) < 0.0004 &&
                              Math.abs(customerCoords.lng - Number(loc.lng)) < 0.0004
                            );
                            const rawLabel = loc.label || loc.short_address || loc.full_address || `Ubicación ${idx + 1}`;
                            const label = String(rawLabel)
                              .replace(/(?:,\s*(?:Avenida|Av\.?|Calle|C\.|Carrera|Autopista|Carretera)\s+[^,]+)+/gi, '')
                              .replace(/(?:,\s*(?:Maracay|(?:Estado\s+)?Aragua))+\.?$/gi, '')
                              .replace(/\.+$/, '')
                              .trim() || `Ubicación ${idx + 1}`;
                            return (
                              <div
                                key={loc.id || `${loc.lat}_${loc.lng}_${idx}`}
                                onClick={() => handleSelectSavedLocation(loc)}
                                title={label}
                                className={`group inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-full text-xs font-semibold transition-all border text-left max-w-full cursor-pointer active:scale-95 ${
                                  isSelected
                                    ? 'bg-[#501122] text-white border-[#501122] shadow-xs'
                                    : 'bg-[#FBF6CA]/80 hover:bg-[#501122]/10 text-[#501122] border-[#501122]/20 hover:border-[#501122]/35'
                                }`}
                              >
                                <MapPin className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-[#FBF6CA]' : 'text-[#C27A29]'}`} />
                                <span className="truncate max-w-[200px] sm:max-w-[280px]">{label}</span>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteSavedLocation(loc.id, e)}
                                  className={`ml-0.5 p-0.5 rounded-full hover:bg-black/10 transition-colors ${
                                    isSelected ? 'text-white/70 hover:text-white' : 'text-[#78686C] hover:text-[#501122]'
                                  }`}
                                  title="Eliminar de frecuentes"
                                  aria-label="Eliminar ubicación guardada"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <DeliveryRoutePreview
                      origin={storeData?.central_point}
                      destination={customerCoords}
                      distanceKm={distanceKm}
                      deliveryFee={deliveryFee}
                      bcvRate={bcvRate}
                      loadingFee={zoneCheckLoading}
                      zoneExplanation={zoneExplanation}
                      isZoneBlocked={isZoneBlocked}
                      blockedZoneReason={blockedZoneReason}
                      whatsappPhone={storeData?.whatsapp_number || '584221013580'}
                      onAdjust={() => setMapModalOpen(true)}
                      onUseGps={handleFetchGpsLocation}
                      locatingGps={locatingGps}
                      onChooseOtherLocation={() => setMapModalOpen(true)}
                      onAddressResolved={(addr) => {
                        setResolvedGpsAddress((prev) => prev || addr);
                      }}
                    />

                    {/* Campo: Punto de referencia (opcional) */}
                    <div className="pt-0.5">
                      <label className="text-xs font-bold text-[#501122] block mb-1.5">
                        Punto de referencia (opcional)
                      </label>
                      <input
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Ej: Urb. Las Delicias, frente al bodegón, portón blanco..."
                        className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                      />
                    </div>
                  </div>
                )}

                {orderType === 'pickup' && (
                  <div
                    key="pickup-panel"
                    className="animate-delivery-reveal pt-1"
                  >
                    <div className="bg-[#FFFEE8] p-4 rounded-2xl border border-[#501122]/15 flex items-center justify-between gap-3.5 text-xs shadow-2xs">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#2A050E] to-[#501122] text-white flex items-center justify-center shrink-0 shadow-xs">
                          <Store className="h-5 w-5 text-[#EFE8B8]" />
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-[#501122] text-sm block">Retiro en Tienda (Pickup)</span>
                          <span className="text-[#6A5357] text-xs block">Sin costo de delivery · Si prefieres envío, selecciona Delivery arriba</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : step === 2 ? (
          /* ── PASO 2: RESUMEN Y DATOS DE CONTACTO ── */
          <div className="max-w-2xl mx-auto space-y-8 animate-in fade-in duration-300">
            {/* 1. SECCIÓN: RESUMEN DEL PEDIDO (SIN NOMBRE NI NÚMERO) */}
            <div className="space-y-3">
              <h2 className="font-pradis text-xl sm:text-2xl md:text-3xl text-[#501122] leading-[1.2] sm:leading-[1.25] select-none">
                Resumen del pedido
              </h2>

              <div className="bg-[#FFFEE8] rounded-3xl border border-[#501122]/15 shadow-sm overflow-hidden flex flex-col">
                <div className={`p-4 sm:p-5 ${matchingCombinationImage?.image ? 'pb-0' : ''} space-y-2.5`}>
                  {/* Porciones y modalidad en lista simple y ordenada */}
                  <div className="space-y-1.5 text-xs sm:text-sm">
                    {Object.entries(cart).map(([fId, qty]) => {
                      const flavor = flavors.find((f) => f.id === fId);
                      return (
                        <div
                          key={fId}
                          className="flex justify-between items-center gap-3 py-0.5"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-extrabold text-[#501122] shrink-0">
                              {qty}x
                            </span>
                            <span className="font-semibold text-[#341F23] truncate">
                              {flavor?.name || 'Tiramisú'}
                            </span>
                          </div>
                          <strong className="text-[#501122] font-bold shrink-0">
                            {formatUSD((flavor?.price_usd || 0) * qty)}
                          </strong>
                        </div>
                      );
                    })}

                    {/* Entrega / Retiro sin línea arriba */}
                    <div className="flex items-baseline justify-between gap-3 py-0.5 text-[#6A5357]">
                      <span className="font-medium min-w-0 leading-snug">
                        {orderType === 'delivery' ? (
                          <>
                            <span>Delivery</span>
                            {resolvedGpsAddress && (
                              <span className="text-xs font-normal text-[#78686C] ml-1.5">
                                ({resolvedGpsAddress})
                              </span>
                            )}
                          </>
                        ) : (
                          'Retiro en tienda'
                        )}
                      </span>
                      <span className="font-bold text-[#501122] shrink-0">
                        {orderType === 'delivery'
                          ? customerCoords && finalDeliveryFee > 0
                            ? formatUSD(finalDeliveryFee)
                            : '$0.00'
                          : 'Gratis'}
                      </span>
                    </div>
                  </div>

                  {/* Total */}
                  <div className="pt-2.5 border-t border-[#501122]/15 flex items-baseline justify-between gap-3">
                    <span className="font-bold text-xs sm:text-sm uppercase tracking-wider text-[#501122]">
                      Total
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <strong className="font-heading font-black text-lg sm:text-xl text-[#501122]">
                        {formatUSD(orderTotalUsd)}
                      </strong>
                      <span className="text-xs font-bold text-[#78686C] font-mono">
                        (~ {Math.round(orderTotalVes).toLocaleString('es-VE')} Bs)
                      </span>
                    </div>
                  </div>
                </div>

                {/* ── FOTO DEL PEDIDO (SOLO SE MUESTRA SI EXISTE IMAGEN PARA ESTE PEDIDO EXACTO) ── */}
                {matchingCombinationImage?.image && (
                  <div className="mt-4 sm:mt-5 w-full block overflow-hidden leading-none">
                    <div className="relative aspect-video w-full overflow-hidden bg-[#FAF7F2] flex items-center justify-center">
                      <img
                        src={matchingCombinationImage.image}
                        alt=""
                        aria-hidden="true"
                        className="absolute inset-0 w-full h-full object-cover blur-md scale-110 opacity-25 select-none pointer-events-none"
                      />
                      <img
                        src={matchingCombinationImage.image}
                        alt="Foto del pedido"
                        referrerPolicy="no-referrer"
                        className="relative z-10 w-full h-full object-contain object-center select-none block"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ── CUADRO FUERA DE HORARIO DEBAJO DEL RESUMEN DE PEDIDO (CUANDO ESTAMOS CERRADOS) ── */}
            {!scheduleStatus.isOpen && closedNotice && (
              <div
                className="w-full rounded-3xl bg-[#5E3A0B] border border-[#8C5712] p-4 sm:p-5 shadow-xs text-[#FFFEE8] transition-all"
                data-testid="after-hours-summary-notice"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-2xl bg-[#7D4D0F] text-[#FDE047] border border-[#9D6317] flex items-center justify-center shrink-0 shadow-xs">
                      <Clock className="h-4.5 w-4.5 sm:h-5 sm:w-5 stroke-[2.2]" />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <h4 className="font-heading font-extrabold text-xs sm:text-sm text-[#FDE047] leading-snug">
                        {closedNotice.title}
                      </h4>
                      <p className="text-xs sm:text-sm font-bold text-[#FFFEE8] leading-tight">
                        {closedNotice.description}
                      </p>
                    </div>
                  </div>

                  {/* Botón pequeño de programar para la página de pago */}
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#8C5712]/40 shrink-0">
                    <span className="text-[11px] text-[#FDE047]/90 font-medium sm:hidden">
                      ¿Deseas elegir la hora?
                    </span>
                    <button
                      type="button"
                      onClick={handleGoToSchedule}
                      className="px-3.5 py-1.5 rounded-full bg-[#FDE047] hover:bg-[#FACC15] active:scale-95 text-[#422204] font-extrabold text-xs inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer whitespace-nowrap ml-auto sm:ml-0"
                      title="Programar hora de entrega"
                    >
                      <CalendarClock className="h-3.5 w-3.5 text-[#422204]" />
                      <span>Programar</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 2. SECCIÓN: DATOS DE CONTACTO Y OPCIONES ADICIONALES (ABAJO DEL RESUMEN) */}
            <div id="datos-cliente" className="space-y-4 scroll-mt-24">
              <div className="flex items-center gap-2 py-1">
                <h3 className="font-pradis text-xl sm:text-2xl md:text-3xl text-[#501122] leading-[1.2] sm:leading-[1.25] select-none">
                  <span>Detalles para finalizar</span>
                  <span className="ml-1 text-[0.85em]">🤎</span>
                </h3>
              </div>

              <div className="bg-[#FFFEE8] rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-4">
                <div>
                  <label className="text-xs font-bold text-[#501122] flex items-baseline gap-1.5 mb-1.5">
                    <span>Nombre y Apellido</span>
                    <span className="text-[10px] font-bold text-red-600">obligatorio</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ej: Sofia Morales"
                    className="w-full bg-[#F5EEB8]/50 border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-[#501122] flex items-baseline gap-1.5 mb-1.5">
                    <span>WhatsApp</span>
                    <span className="text-[10px] font-bold text-red-600">obligatorio</span>
                  </label>
                  {/* Selector y campo de celular en una sola línea horizontal compacta de izquierda a derecha */}
                  <div className="flex items-center gap-1.5 sm:gap-2 w-full flex-nowrap">
                    {/* 1. Prefijo internacional con '+' fijo/inborrable */}
                    <input
                      type="text"
                      value={countryCode}
                      onChange={(e) => {
                        const rawDigits = e.target.value.replace(/\D/g, '').slice(0, 4);
                        const newCode = '+' + rawDigits;
                        setCountryCode(newCode);
                        if (newCode === '+58') {
                          setPhoneNumber((prev) => formatFullPhoneVen(prev, { stripLeadingZero: true }));
                        }
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Backspace' || e.key === 'Delete') && countryCode === '+') {
                          e.preventDefault();
                        }
                      }}
                      maxLength={5}
                      placeholder="+58"
                      title="Código de país"
                      className="w-[58px] sm:w-16 shrink-0 bg-[#F5EEB8]/50 border border-[#501122]/20 rounded-full py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-[#501122] text-center focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                    />

                    {/* 2. Campo unificado de número completo */}
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      value={phoneNumber}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (countryCode === '+58') {
                          setPhoneNumber(formatFullPhoneVen(val));
                        } else {
                          setPhoneNumber(val.slice(0, 16));
                        }
                      }}
                      onBlur={() => {
                        if (countryCode === '+58' && phoneNumber) {
                          setPhoneNumber((prev) => formatFullPhoneVen(prev, { stripLeadingZero: true }));
                        }
                      }}
                      placeholder={countryCode === '+58' ? 'Ej: 412 207 99 09' : 'Número celular'}
                      maxLength={countryCode === '+58' ? 15 : 16}
                      className="flex-1 min-w-0 bg-[#F5EEB8]/50 border border-[#501122]/20 rounded-full px-3.5 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#501122]/30 font-mono shadow-2xs tracking-wide"
                    />
                  </div>
                </div>

                {/* Switches y Opciones Adicionales */}
                <div className="space-y-3 pt-1">
                  {/* Velitas Switch */}
                  <div
                    onClick={() => setVelitas((v) => !v)}
                    className={`p-3.5 sm:p-4 rounded-2xl border transition-all duration-200 shadow-2xs flex items-center justify-between cursor-pointer select-none ${
                      velitas
                        ? 'bg-emerald-50/70 border-[#2E7D32]/50 ring-1 ring-[#2E7D32]/25'
                        : 'bg-[#FBF6CA]/60 border-[#501122]/15 hover:border-[#501122]/30'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`h-9 w-9 rounded-xl flex items-center justify-center transition-all duration-200 shrink-0 ${
                          velitas
                            ? 'bg-[#2E7D32] text-white shadow-xs'
                            : 'bg-[#501122]/10 text-[#501122]'
                        }`}
                      >
                        <Flame className="h-4 w-4" />
                      </div>
                      <div>
                        <div className={`font-bold text-xs sm:text-sm transition-colors ${velitas ? 'text-emerald-950 font-extrabold' : 'text-[#501122]'}`}>
                          ¿Velitas de cumpleaños?
                        </div>
                        <div className={`text-[11px] ${velitas ? 'text-emerald-800 font-medium' : 'text-[#78686C]'}`}>
                          Sin costo adicional
                        </div>
                      </div>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Switch
                        checked={velitas}
                        onCheckedChange={setVelitas}
                        className="data-[state=checked]:bg-[#2E7D32] cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Recibe otra persona Switch con campos integrados */}
                  <div
                    id="datos-receptor"
                    className={`p-3.5 sm:p-4 rounded-2xl border transition-all duration-200 shadow-2xs scroll-mt-24 ${
                      hasReceiver
                        ? 'bg-emerald-50/70 border-[#2E7D32]/50 ring-1 ring-[#2E7D32]/25'
                        : 'bg-[#FBF6CA]/60 border-[#501122]/15 hover:border-[#501122]/30'
                    }`}
                  >
                    <div
                      onClick={() => setHasReceiver((v) => !v)}
                      className="flex items-center justify-between cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`h-9 w-9 rounded-xl flex items-center justify-center transition-all duration-200 shrink-0 ${
                            hasReceiver
                              ? 'bg-[#2E7D32] text-white shadow-xs'
                              : 'bg-[#501122]/10 text-[#501122]'
                          }`}
                        >
                          <Gift className="h-4 w-4" />
                        </div>
                        <div>
                          <div className={`font-bold text-xs sm:text-sm transition-colors ${hasReceiver ? 'text-emerald-950 font-extrabold' : 'text-[#501122]'}`}>
                            ¿Recibe otra persona?
                          </div>
                          <div className={`text-[11px] ${hasReceiver ? 'text-emerald-800 font-medium' : 'text-[#78686C]'}`}>
                            Agrega el contacto de esa persona.
                          </div>
                        </div>
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <Switch
                          checked={hasReceiver}
                          onCheckedChange={setHasReceiver}
                          className="data-[state=checked]:bg-[#2E7D32] cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Formulario integrado DENTRO del mismo cuadro con animación fluida de apertura */}
                    <div className={`accordion-collapse ${hasReceiver ? 'accordion-open' : ''}`}>
                      <div className="accordion-inner">
                        <div className="accordion-inner-content pt-3.5 mt-3.5 border-t border-[#2E7D32]/20 space-y-3">
                          <span className="text-xs font-bold text-[#501122] block">
                            Datos de la persona que recibe:
                          </span>
                          <div className="space-y-3">
                            <div>
                              <label className="text-[11px] font-semibold text-[#501122] flex items-baseline gap-1.5 mb-1">
                                <span>Nombre y Apellido</span>
                                <span className="text-[9.5px] font-bold text-red-600">obligatorio</span>
                              </label>
                              <input
                                type="text"
                                value={receiverName}
                                onChange={(e) => setReceiverName(e.target.value)}
                                placeholder="Ej: Andrés Silva"
                                className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/30 shadow-2xs"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] font-semibold text-[#501122] flex items-baseline gap-1.5 mb-1">
                                <span>Teléfono Celular</span>
                                <span className="text-[9.5px] font-bold text-red-600">obligatorio</span>
                              </label>
                              <input
                                type="tel"
                                inputMode="numeric"
                                value={receiverPhone}
                                onChange={(e) => setReceiverPhone(formatFullPhoneVen(e.target.value))}
                                onBlur={() => {
                                  if (receiverPhone) {
                                    setReceiverPhone((prev) => formatFullPhoneVen(prev, { stripLeadingZero: true }));
                                  }
                                }}
                                placeholder="Ej: 412 207 99 09"
                                maxLength={15}
                                className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/30 font-mono tracking-wide shadow-2xs"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Programar pedido Switch con selector de fecha y hora integrados */}
                  <div
                    id="programar-pedido"
                    className={`p-3.5 sm:p-4 rounded-2xl border transition-all duration-200 shadow-2xs scroll-mt-24 ${
                      isScheduled
                        ? 'bg-emerald-50/70 border-[#2E7D32]/50 ring-1 ring-[#2E7D32]/25'
                        : 'bg-[#FBF6CA]/60 border-[#501122]/15 hover:border-[#501122]/30'
                    }`}
                  >
                    <div
                      onClick={() => handleToggleScheduled(!isScheduled)}
                      className="flex items-center justify-between cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`h-9 w-9 rounded-xl flex items-center justify-center transition-all duration-200 shrink-0 ${
                            isScheduled
                              ? 'bg-[#2E7D32] text-white shadow-xs'
                              : 'bg-[#501122]/10 text-[#501122]'
                          }`}
                        >
                          <CalendarClock className="h-4 w-4" />
                        </div>
                        <div>
                          <div className={`font-bold text-xs sm:text-sm transition-colors flex items-center flex-wrap gap-1.5 ${isScheduled ? 'text-emerald-950 font-extrabold' : 'text-[#501122]'}`}>
                            <span>Programar pedido</span>
                            {hasFamiliarPortion && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200/90 text-amber-900 border border-amber-300">
                                Requerido (Bajo pedido)
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] ${isScheduled ? 'text-emerald-800 font-medium' : 'text-[#78686C]'}`}>
                            Elige el día y la hora
                          </div>
                        </div>
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <Switch
                          checked={isScheduled}
                          onCheckedChange={handleToggleScheduled}
                          className="data-[state=checked]:bg-[#2E7D32] cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Formulario integrado DENTRO del mismo cuadro al activarse con animación fluida de apertura */}
                    <div className={`accordion-collapse ${isScheduled ? 'accordion-open' : ''}`}>
                      <div className="accordion-inner">
                        <div className="accordion-inner-content pt-3.5 mt-3.5 border-t border-[#2E7D32]/20 space-y-3.5">
                          {/* Banner informativo de porción bajo pedido si aplica */}
                          {hasFamiliarPortion && (
                            <div className="flex items-start gap-2 bg-amber-100/90 text-amber-950 p-2.5 rounded-xl border border-amber-300 text-[11px] leading-snug font-medium">
                              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                              <span>
                                <strong>Porción bajo pedido:</strong> Esta presentación requiere preparación previa, por lo que la entrega o retiro se programa con un <strong>mínimo de 48 horas de anticipación</strong> (a partir de pasado mañana).
                              </span>
                            </div>
                          )}

                          {/* Selector de Fecha */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-bold text-[#501122] flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-[#2E7D32]" />
                                <span>Fecha de entrega / retiro *</span>
                              </label>
                              <span className="text-[10px] text-[#78686C] font-semibold">
                                Martes a Domingo (Lunes cerrado)
                              </span>
                            </div>

                            {/* Chips rápidos de fecha */}
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {availableScheduleDays.slice(0, 4).map((day) => {
                                const isSelected = scheduledDate === day.dateStr;
                                return (
                                  <button
                                    key={day.dateStr}
                                    type="button"
                                    onClick={() => handleSelectDate(day.dateStr)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer active:scale-95 ${
                                      isSelected
                                        ? 'bg-[#2E7D32] text-white border-[#2E7D32] shadow-2xs'
                                        : 'bg-[#FFFEE8] text-[#501122] border-[#501122]/20 hover:border-[#501122]/40'
                                    }`}
                                  >
                                    {day.label}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Input de fecha libre con minDate */}
                            <div className="pt-1">
                              <input
                                type="date"
                                value={scheduledDate}
                                min={minScheduleDateStr}
                                onChange={(e) => handleSelectDate(e.target.value)}
                                className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-[#501122] font-semibold focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/30 shadow-2xs cursor-pointer"
                              />
                            </div>
                          </div>

                          {/* Selector de Hora */}
                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-bold text-[#501122] flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[#2E7D32]" />
                                <span>Hora estimada *</span>
                              </label>
                              <span className="text-[10px] text-[#78686C] font-semibold">
                                Horario: 10:00 AM a 7:00 PM
                              </span>
                            </div>

                            {availableTimeSlots.length > 0 ? (
                              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-1.5 max-h-[160px] overflow-y-auto p-1.5 bg-[#FFFEE8]/80 rounded-xl border border-[#501122]/15">
                                {availableTimeSlots.map((slot) => {
                                  const isSelected = scheduledTime === slot.label;
                                  const isFull = Boolean(slot.isFull);
                                  return (
                                    <button
                                      key={slot.value}
                                      type="button"
                                      aria-disabled={isFull}
                                      onClick={() => {
                                        if (isFull) {
                                          toast.error(
                                            `El horario de las ${slot.label} ya tiene el máximo de ${maxScheduledDeliveriesPerSlot} deliverys programados. Elige otro horario disponible.`
                                          );
                                          return;
                                        }
                                        setScheduledTime(slot.label);
                                      }}
                                      title={
                                        isFull
                                          ? `Horario lleno (máx. ${maxScheduledDeliveriesPerSlot} deliverys)`
                                          : undefined
                                      }
                                      className={`py-1.5 px-2 rounded-lg text-center text-xs font-bold transition-all border ${
                                        isFull
                                          ? 'bg-neutral-200/80 text-neutral-400 border-neutral-300 cursor-not-allowed opacity-70 select-none'
                                          : isSelected
                                          ? 'bg-[#2E7D32] text-white border-[#2E7D32] shadow-xs cursor-pointer active:scale-95'
                                          : 'bg-white text-[#501122] border-[#501122]/15 hover:border-[#501122]/30 cursor-pointer active:scale-95'
                                      }`}
                                    >
                                      <span className={`block leading-tight ${isFull ? 'line-through' : ''}`}>
                                        {slot.label}
                                      </span>
                                      {isFull && (
                                        <span className="block text-[9px] font-extrabold uppercase tracking-tight text-red-700/80 leading-none mt-0.5">
                                          Lleno
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="text-[11px] text-amber-900 bg-amber-100/80 p-2.5 rounded-xl border border-amber-300 font-medium">
                                Para la fecha seleccionada ya no quedan horarios disponibles entre 10:00 AM y 7:00 PM. Por favor selecciona a partir de mañana de martes a domingo.
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Nota para la bolsa */}
                  <div className="p-3.5 sm:p-4 bg-[#FBF6CA]/60 rounded-2xl border border-[#501122]/15 space-y-1.5 shadow-2xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#501122] block">
                        ¿Quieres colocarle una nota a la bolsa? (opcional)
                      </span>
                      <span
                        className={`text-[10px] sm:text-xs font-mono font-bold shrink-0 transition-colors ${
                          orderNotes.length >= 150
                            ? 'text-red-600 font-extrabold'
                            : orderNotes.length >= 130
                            ? 'text-amber-700'
                            : 'text-[#78686C]'
                        }`}
                      >
                        {orderNotes.length}/150
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={150}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value.slice(0, 150))}
                      placeholder="Ej: Feliz cumpleaños, Te amo."
                      className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2 text-sm text-[#341F23] placeholder:text-[#78686C]/70 focus:outline-none focus:ring-2 focus:ring-[#501122]/30 resize-none shadow-2xs"
                    />
                  </div>

                  {/* Referencia o detalle adicional importante */}
                  <div className="p-3.5 sm:p-4 bg-[#FBF6CA]/60 rounded-2xl border border-[#501122]/15 space-y-1.5 shadow-2xs">
                    <span className="text-xs font-bold text-[#501122] block">
                      ¿Algo más que sea importante para el pedido?
                    </span>
                    <input
                      type="text"
                      value={orderExtraNotes}
                      onChange={(e) => setOrderExtraNotes(e.target.value)}
                      placeholder="Escribe alguna referencia o idea adicional..."
                      className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#501122]/30"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ── PASO 3: REALIZA EL PAGO Y DEJA LA REFERENCIA PARA TERMINAR. ── */
          <div className="max-w-2xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-300">
            {/* SECCIÓN UNIFICADA: PAGO MÓVIL Y COMPROBANTE DE PAGO */}
            <div id="info-pago" className="space-y-3 scroll-mt-24">
              <h2 className="font-pradis text-xl sm:text-2xl md:text-3xl text-[#501122] leading-[1.2] sm:leading-[1.25] select-none">
                Realiza el pago y deja la referencia para terminar.
              </h2>

              <div className="bg-[#FFFEE8] rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-5">
                {/* Monto exacto a transferir */}
                <div className="bg-[#F5EEB8]/60 p-4 rounded-2xl border border-[#501122]/15">
                  <span className="text-[10px] uppercase font-bold text-[#78686C] block">
                    Monto exacto a transferir
                  </span>
                  <div className="flex items-baseline gap-2">
                    <strong className="font-heading font-black text-xl sm:text-2xl text-[#501122]">
                      {Math.round(orderTotalVes).toLocaleString('es-VE')} Bs
                    </strong>
                    <span className="text-xs font-bold text-[#78686C]">
                      ({formatUSD(orderTotalUsd)})
                    </span>
                  </div>
                </div>

                {/* Lista de datos bancarios de Lubo's para transferir */}
                <div>
                  <span className="text-sm sm:text-base font-extrabold text-[#501122] block mb-2.5">
                    Datos de Lubo&apos;s para el Pago Móvil:
                  </span>
                  <div className="divide-y divide-[#501122]/10 text-xs sm:text-sm bg-[#FAF7F2]/70 rounded-2xl border border-[#501122]/10 px-4">
                    {/* Banco */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-[#78686C] block">Banco Destino</span>
                        <strong className="font-bold text-[#501122]">Banco Exterior (0115)</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('Banco Exterior', 'bank')}
                        className="text-[#78686C] hover:text-[#501122] p-1.5 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
                        title="Copiar banco"
                      >
                        {copiedKey === 'bank' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>

                    {/* Teléfono */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-[#78686C] block">Teléfono</span>
                        <strong className="font-bold text-[#501122] font-mono tracking-wide">0412 207 99 09</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('04122079909', 'phone')}
                        className="text-[#78686C] hover:text-[#501122] p-1.5 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
                        title="Copiar teléfono"
                      >
                        {copiedKey === 'phone' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>

                    {/* Cédula */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-[#78686C] block">Cédula / RIF</span>
                        <strong className="font-bold text-[#501122] font-mono tracking-wide">26534588</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('26534588', 'id')}
                        className="text-[#78686C] hover:text-[#501122] p-1.5 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
                        title="Copiar cédula"
                      >
                        {copiedKey === 'id' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Datos del pago realizado integrados en la misma tarjeta sin línea divisoria */}
                <div className="pt-1 sm:pt-1.5">
                  <span className="text-sm sm:text-base font-extrabold text-[#501122] block mb-2">
                    Coloca los datos del pago
                  </span>

                  <div className="space-y-4">
                    {/* 1. Banco Utilizado con Selección Directa (Logo + Nombre) */}
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-[#501122] flex items-baseline gap-1.5">
                        <span>Banco desde donde realizaste el pago</span>
                        <span className="text-[10px] font-bold text-red-600">obligatorio</span>
                      </label>

                      {/* Buscador rápido de bancos */}
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#78686C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={bankSearch}
                          onChange={(e) => setBankSearch(e.target.value)}
                          placeholder="Buscar banco por nombre o código (ej: Banesco, BDV, 0102)..."
                          className="w-full bg-[#FFFEE8] border border-[#501122]/15 rounded-xl pl-8 pr-7 py-2 text-xs text-[#501122] placeholder:text-[#78686C]/70 focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/30 shadow-2xs"
                        />
                        {bankSearch && (
                          <button
                            type="button"
                            onClick={() => setBankSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78686C] hover:text-[#501122] p-0.5 cursor-pointer"
                            title="Limpiar búsqueda"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Parrilla de selección directa de bancos (4.5 filas visibles + degradado inferior sutil para indicar scroll) */}
                      <div className="relative rounded-2xl border border-[#501122]/15 bg-[#FFFEE8]/80 overflow-hidden">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[280px] sm:max-h-[318px] overflow-y-auto p-1.5 sm:p-2 pb-5 sm:pb-6">
                          {filteredBanks.map((bank) => {
                            const isSelected =
                              paymentBank === bank.fullName ||
                              paymentBank === bank.name ||
                              (paymentBank && bank.code !== '9999' && paymentBank.includes(bank.code));
                            const hasAnyBankSelected = Boolean(paymentBank);
                            return (
                              <button
                                key={bank.id}
                                type="button"
                                onClick={() => {
                                  if (isSelected) {
                                    setPaymentBank('');
                                  } else {
                                    setPaymentBank(bank.fullName);
                                  }
                                }}
                                className={`flex items-center gap-2.5 p-2 sm:p-2.5 rounded-xl text-left transition-all duration-200 border cursor-pointer active:scale-95 select-none ${
                                  isSelected
                                    ? 'bg-[#2E7D32] text-white border-[#2E7D32] shadow-xs ring-1 ring-[#2E7D32]/30 opacity-100'
                                    : hasAnyBankSelected
                                    ? 'bg-white text-[#501122] border-[#501122]/15 opacity-40 hover:opacity-75 shadow-2xs'
                                    : 'bg-white text-[#501122] border-[#501122]/15 hover:border-[#501122]/35 hover:bg-[#FFFCE8] shadow-2xs'
                                }`}
                              >
                                <BankLogo
                                  bank={bank.fullName}
                                  size="md"
                                  className="!w-9 !h-9 sm:!w-10 sm:!h-10 !rounded-xl shrink-0"
                                />
                                <div className="min-w-0 flex-1">
                                  <span className="block text-xs sm:text-[13px] font-bold truncate leading-tight">
                                    {bank.name}
                                  </span>
                                  <span
                                    className={`block text-[10px] leading-tight font-medium mt-0.5 ${
                                      isSelected ? 'text-white/80' : 'text-[#78686C]'
                                    }`}
                                  >
                                    {bank.code !== '9999' ? bank.code : 'Pago Móvil'}
                                  </span>
                                </div>
                                {isSelected && (
                                  <Check className="w-4 h-4 text-white stroke-[3] shrink-0 ml-auto" />
                                )}
                              </button>
                            );
                          })}
                          {filteredBanks.length === 0 && (
                            <div className="col-span-2 sm:col-span-3 text-center py-5 text-xs text-[#78686C]">
                              No se encontró ningún banco con &quot;{bankSearch}&quot;.
                            </div>
                          )}
                        </div>

                        {/* Degradado inferior sutil del color del fondo para indicar que se puede hacer scroll */}
                        {filteredBanks.length > 8 && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-0 left-0 right-0 h-8 sm:h-9 bg-gradient-to-t from-[#FFFEE8] via-[#FFFEE8]/80 to-transparent"
                          />
                        )}
                      </div>
                    </div>

                    {/* 2. Últimos 4 dígitos de la referencia */}
                    <div>
                      <label className="text-xs font-bold text-[#501122] flex items-baseline gap-1.5 mb-1.5">
                        <span>Últimos 4 dígitos de la referencia</span>
                        <span className="text-[10px] font-bold text-red-600">obligatorio</span>
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={paymentReference}
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                            setPaymentReference(val);
                          }}
                          placeholder="Ej: 4892"
                          className="w-full bg-[#F5EEB8]/50 border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-base sm:text-lg tracking-widest text-[#501122] font-mono font-bold placeholder:text-neutral-400 placeholder:font-normal placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                        />
                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#78686C]">
                          {paymentReference.replace(/\D/g, '').length}/4
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── FOOTER DE LA PÁGINA (BRANDING & LEGAL) ── */}
        {!orderSuccessData && (
          <>
            <div className="pt-5 pb-2 mt-6 border-t border-[#501122]/15 text-[#501122]">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 sm:gap-6">
                {/* En celular: redes (1º) y luego logo (2º). En ordenador: logo a la izquierda y redes a su lado derecho */}
                <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4 shrink-0">
                  {/* Redes sociales: 1º en celular (order-1), al lado DERECHO del logo en ordenador (sm:order-2) */}
                  <div className="order-1 sm:order-2 flex items-center gap-2.5">
                    <a
                      href="https://www.instagram.com/lubos.ve/"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Instagram de Lubo's (@lubos.ve)"
                      title="Instagram @lubos.ve"
                      className="h-10 w-10 rounded-full bg-[#E1306C]/10 hover:bg-[#E1306C] text-[#E1306C] hover:text-white border border-[#E1306C]/30 flex items-center justify-center transition-all duration-200 shadow-xs hover:scale-110 active:scale-95 cursor-pointer"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                      </svg>
                    </a>
                    <a
                      href="https://wa.me/584221013580"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="WhatsApp de Lubo's (+58 422 1013580)"
                      title="WhatsApp +58 422 1013580"
                      className="h-10 w-10 rounded-full bg-[#25D366]/15 hover:bg-[#25D366] text-[#25D366] hover:text-white border border-[#25D366]/35 flex items-center justify-center transition-all duration-200 shadow-xs hover:scale-110 active:scale-95 cursor-pointer"
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden="true">
                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                      </svg>
                    </a>
                  </div>

                  {/* Logo Lubo's: 2º en celular (order-2), 1º a la izquierda en ordenador (sm:order-1) */}
                  <div className="order-2 sm:order-1 flex items-center shrink-0">
                    <img
                      src="/logo.svg"
                      alt="Lubo's Tiramisú"
                      className="h-7 sm:h-8 w-auto object-contain"
                    />
                  </div>
                </div>

                {/* Textos: 3º en celular (al fondo), alineados a la derecha en ordenador */}
                <div className="flex flex-col items-center sm:items-end text-center sm:text-right gap-0.5 sm:gap-1">
                  <p className="text-xs sm:text-sm font-semibold text-[#501122] flex items-center justify-center sm:justify-end gap-1.5 flex-wrap">
                    <span>Hecho con mucho amor por el equipo de Lubo's</span>
                    <span>🤎</span>
                  </p>
                  <p className="text-[10px] sm:text-[11px] text-[#78686C] font-mono tracking-wide font-medium">
                    © 2026 LUBOCH BROS, C.A. RIF: J-508754166
                  </p>
                </div>
              </div>
            </div>

            {/* Espacio suficiente en el fondo para que nunca quede tapado por la barra fija, sin exceso vacío */}
            <div className={`transition-all duration-300 ${showBottomBar || showStep2BottomBar ? 'h-20 sm:h-20' : 'h-3 sm:h-4'}`} />
          </>
        )}
      </main>

      {/* ── PASO 1 FIXED BOTTOM BAR: RESUMEN VINOTINTO CON ANIMACIÓN SUBIENDO / BAJANDO ── */}
      <footer
        aria-hidden={!showBottomBar}
        style={{
          transform: showBottomBar ? 'translateY(0%)' : 'translateY(120%)',
          transition: 'transform 380ms cubic-bezier(0.32, 0.72, 0, 1)',
        }}
        className={`fixed bottom-0 left-0 right-0 z-40 bg-[#501122] text-white border-t border-[#3F0D1B] shadow-[0_-6px_25px_rgba(0,0,0,0.35)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] will-change-transform ${
          showBottomBar ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* ── CUADRO VERTICAL FLOTANTE DE PORCIONES (PEGADO A LA IZQUIERDA, MISMA DISTANCIA AL COSTADO Y A LA BARRA) ── */}
        <div className="absolute bottom-full left-2.5 mb-2.5 sm:left-3 sm:mb-3 pointer-events-none">
          <CartPortionsDock
            cart={cart}
            flavors={flavors}
            resolveFlavorImage={resolveFlavorImage}
            onRemoveFlavor={removeFlavorFromCart}
            visible={showBottomBar}
          />
        </div>

        <div className="max-w-7xl 2xl:max-w-[1440px] mx-auto flex items-center justify-between gap-4 px-4 sm:px-6 md:px-8 lg:px-10 xl:px-12">
          {/* Montos a la izquierda en columna (uno abajo del otro) */}
          <div className="flex flex-col justify-center min-w-0">
            <div className="flex items-center gap-2 text-[11px] sm:text-xs text-[#E5D7DA] leading-snug">
              <span>Porciones:</span>
              <strong className="text-white font-semibold">{formatUSD(barSubtotalUsd)}</strong>
            </div>
            <div className="flex items-center gap-2 text-[11px] sm:text-xs text-[#E5D7DA] leading-snug">
              <span>Delivery:</span>
              <strong className="text-white font-semibold">
                {zoneCheckLoading ? (
                  <span className="inline-flex items-center gap-1 text-[11px] opacity-85 font-medium">
                    <Loader2 className="w-3 h-3 animate-spin inline" /> Calculando...
                  </span>
                ) : orderType === 'delivery' ? (
                  customerCoords ? (
                    barDeliveryFee > 0 ? formatUSD(barDeliveryFee) : 'Gratis'
                  ) : (
                    '$0.00'
                  )
                ) : orderType === 'pickup' ? (
                  'Gratis'
                ) : (
                  'Por elegir'
                )}
              </strong>
            </div>
            {/* Total solo en Bs, un poco más pequeño pero manteniendo jerarquía */}
            <div className="flex items-baseline gap-1.5 pt-0.5 mt-0.5 border-t border-white/20 leading-none">
              <span className="text-[10px] sm:text-[11px] uppercase font-bold text-[#E5D7DA] tracking-wide">
                Total:
              </span>
              <span className="font-heading font-black text-sm sm:text-base text-white tracking-tight">
                {zoneCheckLoading && totalItemsCount === 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs opacity-85 font-normal">
                    <Loader2 className="w-3 h-3 animate-spin inline" /> Calculando...
                  </span>
                ) : (
                  `${Math.round(barTotalVes).toLocaleString('es-VE')} Bs`
                )}
              </span>
            </div>
          </div>

          {/* Lado derecho: botón compacto (no ancho completo) */}
          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetOrder}
              title="Limpiar pedido y empezar de cero"
              aria-label="Limpiar pedido y empezar de cero"
              className="h-9 w-9 sm:h-10 sm:w-10 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-[#E5D7DA] hover:text-white border border-white/20 transition-all shadow-2xs active:scale-95 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={curtainPhase !== 'idle'}
              onClick={handleProceedToStep2}
              className={`flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm py-2.5 px-6 rounded-full transition-all duration-300 cursor-pointer active:scale-95 ${
                isStep1Valid
                  ? 'bg-[radial-gradient(circle_at_50%_0%,#358E3A_0%,#29702D_55%,#1E5622_100%)] hover:brightness-110 text-white border border-[#52B758]/45 shadow-[0_0_15px_rgba(53,142,58,0.5),0_4px_12px_rgba(0,0,0,0.3)]'
                  : 'bg-white/15 text-white/40 hover:bg-white/20 border border-transparent shadow-none'
              }`}
            >
              <span>Continuar</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </footer>

      {/* ── PASO 2 FIXED BOTTOM GRADIENT: BOTÓN ATRÁS Y CONTINUAR CON EL PAGO ── */}
      {showStep2BottomBar && (
        <div className="fixed bottom-0 left-0 right-0 z-40 w-full pointer-events-none">
          {/* Layer with fading backdrop-blur & yellow gradient mask */}
          <div
            className="absolute inset-0 h-24 sm:h-28 pointer-events-none"
            style={{
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              background:
                'linear-gradient(to top, rgba(251, 246, 202, 0.95) 0%, rgba(251, 246, 202, 0.72) 60%, transparent 100%)',
              maskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 45%, rgba(0,0,0,0.35) 80%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 45%, rgba(0,0,0,0.35) 80%, transparent 100%)',
            }}
          />

          <div className="relative max-w-7xl 2xl:max-w-[1440px] mx-auto flex items-center justify-center gap-3 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-auto">
            <button
              type="button"
              disabled={submittingOrder || curtainPhase !== 'idle'}
              onClick={() => triggerStepTransition(1)}
              title="Volver a modificar porciones y entrega"
              aria-label="Volver a modificar porciones y entrega"
              className="h-10 w-10 sm:h-11 sm:w-11 flex items-center justify-center rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-[#FBF6CA] border border-[#3F0D1B] transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <button
              type="button"
              disabled={submittingOrder || curtainPhase !== 'idle'}
              onClick={handleProceedToStep3}
              className={`flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm py-2.5 sm:py-3 px-7 sm:px-8 rounded-full transition-all duration-300 cursor-pointer active:scale-95 ${
                isStep2DetailsValid
                  ? 'bg-[radial-gradient(circle_at_50%_0%,#358E3A_0%,#29702D_55%,#1E5622_100%)] hover:brightness-110 text-white border border-[#52B758]/45 shadow-[0_0_15px_rgba(53,142,58,0.5),0_4px_12px_rgba(0,0,0,0.25)]'
                  : 'bg-[#DED7BE] hover:bg-[#D5CDAE] text-[#7D6E72] border border-[#C6BEA2] shadow-xs'
              }`}
            >
              <span>Continuar con el pago</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── PASO 3 FIXED BOTTOM GRADIENT: BOTÓN ATRÁS Y FINALIZAR EL PEDIDO ── */}
      {showStep3BottomBar && (
        <div className="fixed bottom-0 left-0 right-0 z-40 w-full pointer-events-none">
          {/* Layer with fading backdrop-blur & yellow gradient mask */}
          <div
            className="absolute inset-0 h-24 sm:h-28 pointer-events-none"
            style={{
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              background:
                'linear-gradient(to top, rgba(251, 246, 202, 0.95) 0%, rgba(251, 246, 202, 0.72) 60%, transparent 100%)',
              maskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 45%, rgba(0,0,0,0.35) 80%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 45%, rgba(0,0,0,0.35) 80%, transparent 100%)',
            }}
          />

          <div className="relative max-w-7xl 2xl:max-w-[1440px] mx-auto flex items-center justify-center gap-3 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-auto">
            <button
              type="button"
              disabled={submittingOrder || curtainPhase !== 'idle'}
              onClick={() => triggerStepTransition(2)}
              title="Volver a datos y detalles"
              aria-label="Volver a datos y detalles"
              className="h-10 w-10 sm:h-11 sm:w-11 flex items-center justify-center rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-[#FBF6CA] border border-[#3F0D1B] transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <button
              type="button"
              disabled={submittingOrder || curtainPhase !== 'idle'}
              onClick={handleConfirmOrder}
              className={`flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm py-2.5 sm:py-3 px-7 sm:px-8 rounded-full transition-all duration-300 cursor-pointer active:scale-95 ${
                isStep3PaymentValid && !submittingOrder
                  ? 'bg-[radial-gradient(circle_at_50%_0%,#358E3A_0%,#29702D_55%,#1E5622_100%)] hover:brightness-110 text-white border border-[#52B758]/45 shadow-[0_0_15px_rgba(53,142,58,0.5),0_4px_12px_rgba(0,0,0,0.25)]'
                  : 'bg-[#DED7BE] hover:bg-[#D5CDAE] text-[#7D6E72] border border-[#C6BEA2] shadow-xs'
              }`}
            >
              {submittingOrder ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Enviando...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 stroke-[3]" />
                  <span>Finalizar el pedido.</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ── CENTER-PIN MAP MODAL ── */}
      <CenterPinMapModal
        isOpen={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        initialCoords={customerCoords}
        centralPoint={storeData?.central_point}
        onConfirm={(coords) => {
          savedLocationMetaRef.current = null;
          setResolvedGpsAddress('');
          setCustomerCoords(coords);
          setLocationMethod('manual_map');
          toast.success('Ubicación guardada con éxito');
        }}
      />

      {/* ── SMOKE FLOATING ICONS OVERLAY ── */}
      <div className="fixed inset-0 pointer-events-none z-[99999] overflow-hidden" aria-hidden="true">
        {smokeParticles.map((particle) => {
          const isRemove = particle.type === 'remove';
          return (
            <div
              key={particle.id}
              className={`fixed pointer-events-none select-none ${isRemove ? 'animate-smoke-minus' : 'animate-smoke-plus'}`}
              style={{ left: particle.x, top: particle.y }}
            >
              {/* Humo difuminado alrededor */}
              <div
                className={`absolute inset-0 -m-3.5 rounded-full blur-md pointer-events-none ${
                  isRemove
                    ? 'bg-gradient-to-t from-red-600/50 via-rose-500/40 to-transparent'
                    : 'bg-gradient-to-t from-[#501122]/45 via-[#C27A29]/35 to-transparent'
                }`}
              />

              {/* Ícono de humo circular */}
              <div
                className={`relative flex items-center justify-center w-8 h-8 rounded-full shadow-lg border transition-transform ${
                  isRemove
                    ? 'bg-gradient-to-br from-[#991B1B] via-[#DC2626] to-[#EF4444] border-rose-200/80 text-white shadow-rose-950/40 ring-1 ring-red-400/50'
                    : 'bg-gradient-to-br from-[#380A15] via-[#501122] to-[#741932] border-[#FDE047]/70 text-[#FDE047] shadow-[#501122]/40 ring-1 ring-[#FDE047]/40'
                }`}
              >
                {isRemove ? (
                  <Minus className="w-4 h-4 stroke-[3.2] text-white" />
                ) : (
                  <Plus className="w-4 h-4 stroke-[3.2] text-[#FDE047]" />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
