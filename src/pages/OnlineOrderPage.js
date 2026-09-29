import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import CenterPinMapModal from '@/components/CenterPinMapModal';
import DeliveryRoutePreview from '@/components/DeliveryRoutePreview';
import SalesBannerSlider from '@/components/SalesBannerSlider';
import { toast } from 'sonner';
import { formatUSD } from '@/lib/api';

// Curated high-resolution images for each flavor
const FLAVOR_IMAGES = {
  'Clásico': 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=600&auto=format&fit=crop&q=80',
  'Cacao Denso': 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?w=600&auto=format&fit=crop&q=80',
  'Pistacho Cream': 'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=600&auto=format&fit=crop&q=80',
  'Nutella Crunch': 'https://images.unsplash.com/photo-1541781774459-bb2af2f05b55?w=600&auto=format&fit=crop&q=80',
  'Frutos Rojos': 'https://images.unsplash.com/photo-1563729784474-d77dbb933a9e?w=600&auto=format&fit=crop&q=80',
};

// Prefijos móviles en Venezuela (por defecto 0414, incluye 0422)
const VENEZUELA_MOBILE_PREFIXES = ['0414', '0424', '0412', '0422', '0416', '0426'];

// Lista oficial de bancos en Venezuela para selección en pago
const VENEZUELAN_BANKS = [
  'Banco de Venezuela (0102)',
  'Banesco (0134)',
  'Mercantil (0105)',
  'BBVA Provincial (0108)',
  'Banco Exterior (0115)',
  'Bancamiga (0172)',
  'BNC Banco Nacional de Crédito (0191)',
  'Bancaribe (0114)',
  'Banco Bicentenario (0175)',
  'Banplus (0174)',
  '100% Banco (0156)',
  'Banco Activo (0171)',
  'Banco del Tesoro (0163)',
  'Banco Plaza (0138)',
  'Bancrecer (0168)',
  'Banco Caroní (0128)',
  'BFC Banco Fondo Común (0151)',
  'Banco Venezolano de Crédito (0104)',
  'BANFANB (0177)',
  'Otro Banco',
];

// Da formato a los 7 dígitos venezolanos: 1234567 -> 123 45 67
const formatVenLocalNumber = (val) => {
  const digits = (val || '').replace(/\D/g, '').slice(0, 7);
  if (digits.length <= 3) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5)}`;
};

// Formatea el teléfono celular completo en formato venezolano: 04143128265 -> 0414 312 82 65
const formatFullPhoneVen = (val) => {
  if (!val) return '';
  let raw = val.replace(/\D/g, '');
  if (raw.startsWith('58') && raw.length > 10) {
    raw = '0' + raw.slice(2);
  }
  const digits = raw.slice(0, 11);
  if (digits.length <= 4) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  if (digits.length <= 9) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9)}`;
};

// Horario dinámico para Maracay (hora legal de Venezuela)
// 1pm a 9pm -> "Abiertos" en verde oscuro con texto verde brillante
// 9pm a 8am -> "Cerrados" en rojo oscuro con texto rojo claro
// 8am a 12:59pm -> "Abrimos a la 1pm" en ámbar oscuro con texto amarillo
export function getCaracasScheduleStatus() {
  try {
    const now = new Date();
    const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Caracas',
      weekday: 'short',
    });
    const weekday = weekdayFormatter.format(now).toLowerCase();

    // Los lunes cerrados todo el día
    if (weekday.startsWith('mon')) {
      return {
        text: 'Cerrados',
        isOpen: false,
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

    // 1:00 PM a 8:59 PM (13:00 a 20:59) -> Abiertos en verde oscuro contrastado
    if (timeDec >= 13.0 && timeDec < 21.0) {
      return {
        text: 'Abiertos',
        isOpen: true,
        colorClass: 'bg-[#103816] text-[#86EFAC] border-[#1C5223] shadow-xs',
        dotClass: 'bg-[#4ADE80] animate-pulse',
      };
    }
    // 8:00 AM a 12:59 PM (08:00 a 12:59) -> Abrimos a la 1pm en ámbar oscuro
    if (timeDec >= 8.0 && timeDec < 13.0) {
      return {
        text: 'Abrimos a la 1pm',
        isOpen: false,
        colorClass: 'bg-[#3D2805] text-[#FDE047] border-[#5C3C08] shadow-xs',
        dotClass: 'bg-[#FACC15]',
      };
    }
    // 9:00 PM a 7:59 AM (21:00 a 07:59) -> Cerrados en rojo oscuro
    return {
      text: 'Cerrados',
      isOpen: false,
      colorClass: 'bg-[#3D0C14] text-[#FCA5A5] border-[#5E121E] shadow-xs',
      dotClass: 'bg-[#F87171]',
    };
  } catch {
    return {
      text: 'Abiertos',
      isOpen: true,
      colorClass: 'bg-[#103816] text-[#86EFAC] border-[#1C5223] shadow-xs',
      dotClass: 'bg-[#4ADE80]',
    };
  }
}

// Burbuja de stock centrada en la parte superior (sin colita/triangulito y con colores acordes a la web)
function WhatsAppStockBubble({ text, isSoldOut }) {
  return (
    <div className="absolute top-2.5 inset-x-0 z-10 flex justify-center items-center pointer-events-none px-2">
      <div
        className={`animate-whatsapp-pop inline-flex items-center justify-center px-3 py-1 text-[10px] sm:text-[11px] font-extrabold leading-tight rounded-full shadow-md select-none border backdrop-blur-xs max-w-full truncate ${
          isSoldOut
            ? 'bg-[#501122]/95 text-[#FFFEE8] border-[#FFFEE8]/35 shadow-black/25'
            : 'bg-[#FFFCE8]/95 text-[#501122] border-[#C27A29]/60 shadow-black/15'
        }`}
      >
        {!isSoldOut && (
          <span className="h-1.5 w-1.5 rounded-full bg-[#C27A29] mr-1.5 shrink-0" />
        )}
        <span className="tracking-tight truncate">{text}</span>
      </div>
    </div>
  );
}

export default function OnlineOrderPage() {
  const navigate = useNavigate();
  const location = useLocation();

  // Schedule status in Caracas timezone
  const [scheduleStatus, setScheduleStatus] = useState(() => getCaracasScheduleStatus());
  useEffect(() => {
    const timer = setInterval(() => {
      setScheduleStatus(getCaracasScheduleStatus());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // Track scroll position for dynamic blur on the fixed top header
  const [isScrolled, setIsScrolled] = useState(false);
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Load initial cart from URL or localStorage if available
  const [storeData, setStoreData] = useState(null);
  const [loading, setLoading] = useState(true);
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

  // Step 1: Customer Contact Info
  const [customerName, setCustomerName] = useState('');
  const [countryCode, setCountryCode] = useState('+58');
  const [phonePrefix, setPhonePrefix] = useState('0414');
  const [phoneNumber, setPhoneNumber] = useState('');

  // Step 1: Delivery vs Pickup
  const [orderType, setOrderType] = useState('delivery'); // 'delivery' or 'pickup'
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [customerCoords, setCustomerCoords] = useState(null);
  const [locationMethod, setLocationMethod] = useState(null); // 'gps' or 'manual_map'
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);

  // Delivery fee & zone
  const [zoneCheckLoading, setZoneCheckLoading] = useState(false);
  const [deliveryFee, setDeliveryFee] = useState(2.0);
  const [distanceKm, setDistanceKm] = useState(null);
  const [zoneExplanation, setZoneExplanation] = useState('');

  // Modern switches
  const [velitas, setVelitas] = useState(false);
  const [hasReceiver, setHasReceiver] = useState(false);
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');

  // Step 2: Payment & Verification (Bank Selector + 4-digit Reference)
  const [paymentMethod, setPaymentMethod] = useState('pago_movil'); // 'pago_movil' or 'binance'
  const [paymentBank, setPaymentBank] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderSuccessData, setOrderSuccessData] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  // Flavors Slider & Image Carousel states
  const [flavorImgIndexMap, setFlavorImgIndexMap] = useState({});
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

  const setFlavorImageIndex = (flavorId, index) => {
    setFlavorImgIndexMap((prev) => ({
      ...prev,
      [flavorId]: index,
    }));
  };

  // Load store data
  const loadStoreInfo = async () => {
    try {
      const res = await fetch('/api/public/store-info');
      if (res.ok) {
        const data = await res.json();
        setStoreData(data);
      }
    } catch (err) {
      console.error('Error fetching store info:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStoreInfo();
  }, []);

  // Save cart changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('lubos_cart', JSON.stringify(cart));
    } catch {}
  }, [cart]);

  // Zone calculation whenever delivery coords change
  useEffect(() => {
    if (orderType !== 'delivery' || !customerCoords?.lat || !customerCoords?.lng) return;
    let isCancelled = false;

    const checkZone = async () => {
      setZoneCheckLoading(true);
      try {
        const res = await fetch('/api/public/zones/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: customerCoords.lat,
            lng: customerCoords.lng,
            mode: 'route',
          }),
        });
        if (res.ok && !isCancelled) {
          const data = await res.json();
          if (typeof data.delivery_cost_usd === 'number') {
            setDeliveryFee(data.delivery_cost_usd);
          }
          if (typeof data.distance_km === 'number') {
            setDistanceKm(data.distance_km);
          }
          if (data.applied_rule?.explanation) {
            setZoneExplanation(data.applied_rule.explanation);
          } else if (data.zone?.name) {
            setZoneExplanation(`Zona: ${data.zone.name}`);
          } else {
            setZoneExplanation('');
          }
        }
      } catch (err) {
        console.error('Error checking zone fee:', err);
      } finally {
        if (!isCancelled) setZoneCheckLoading(false);
      }
    };

    const timer = setTimeout(checkZone, 350);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [orderType, customerCoords?.lat, customerCoords?.lng]);

  // Cart operations
  const updateQuantity = (flavorId, delta) => {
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

  const itemsSubtotalUsd = useMemo(() => {
    return Object.entries(cart).reduce((sum, [fId, qty]) => {
      const flavor = flavors.find((f) => f.id === fId);
      return sum + (flavor?.price_usd || 0) * qty;
    }, 0);
  }, [cart, flavors]);

  const finalDeliveryFee = orderType === 'delivery' ? deliveryFee : 0;
  const orderTotalUsd = itemsSubtotalUsd + finalDeliveryFee;
  const orderTotalVes = Math.round(orderTotalUsd * bcvRate);
  const showBottomBar = Boolean(totalItemsCount > 0 && !orderSuccessData);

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

  // Validation for Step 1 -> Unlock "Continuar" button (Minimum requirements: 1 product, location/pickup, name, phone, receiver info if enabled)
  const isStep1Valid = useMemo(() => {
    const hasProducts = totalItemsCount >= 1;
    const hasLocation =
      orderType === 'pickup' ||
      Boolean(customerCoords) ||
      Boolean(deliveryAddress && deliveryAddress.trim().length > 0);
    const hasName = Boolean(customerName && customerName.trim().length >= 2);
    const cleanPhone = phoneNumber.replace(/[^0-9]/g, '');
    const hasValidCountry = Boolean(countryCode && countryCode.length > 1);
    const hasPhone = hasValidCountry && (countryCode === '+58' ? cleanPhone.length === 7 : cleanPhone.length >= 6);

    const receiverValid =
      !hasReceiver ||
      (Boolean(receiverName && receiverName.trim().length >= 2) &&
        Boolean(receiverPhone && receiverPhone.replace(/\D/g, '').length >= 10));

    return hasProducts && hasLocation && hasName && hasPhone && receiverValid;
  }, [totalItemsCount, orderType, customerCoords, deliveryAddress, customerName, phoneNumber, countryCode, hasReceiver, receiverName, receiverPhone]);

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

  // Validation for Step 2 -> Unlock "Confirmar Pedido" button (Requires Bank + 4 reference digits for Pago Móvil)
  const isStep2Valid = useMemo(() => {
    if (paymentMethod === 'pago_movil') {
      const hasBank = Boolean(paymentBank && paymentBank.trim().length > 0);
      const cleanRef = (paymentReference || '').replace(/\D/g, '');
      const has4Digits = cleanRef.length === 4;
      return hasBank && has4Digits;
    }
    return Boolean(paymentReference && paymentReference.trim().length > 0);
  }, [paymentMethod, paymentBank, paymentReference]);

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
    setPhonePrefix('0414');
    setPhoneNumber('');
    setOrderType('delivery');
    setDeliveryAddress('');
    setCustomerCoords(null);
    setLocationMethod(null);
    setVelitas(false);
    setHasReceiver(false);
    setReceiverName('');
    setReceiverPhone('');
    setOrderNotes('');
    setPaymentBank('');
    setPaymentReference('');
    setStep(1);
    toast.success('Pedido reiniciado');
  };

  // Step 1 Validation -> Move to Step 2
  const handleProceedToStep2 = () => {
    if (totalItemsCount === 0) {
      toast.error('Selecciona tus porciones');
      return;
    }
    if (orderType === 'delivery' && !customerCoords && !deliveryAddress.trim()) {
      toast.error('Indica tu ubicación de entrega');
      return;
    }
    if (!customerName.trim()) {
      toast.error('Ingresa tu nombre');
      return;
    }
    const cleanPhone = phoneNumber.replace(/[^0-9]/g, '');
    if (!cleanPhone || (countryCode === '+58' ? cleanPhone.length !== 7 : cleanPhone.length < 7)) {
      toast.error(countryCode === '+58' ? 'Ingresa los 7 dígitos de tu número' : 'Ingresa un número de teléfono válido');
      return;
    }
    if (hasReceiver) {
      if (!receiverName.trim()) {
        toast.error('Ingresa el nombre de la persona que recibe');
        return;
      }
      const cleanRecPhone = receiverPhone.replace(/\D/g, '');
      if (cleanRecPhone.length < 10) {
        toast.error('Ingresa el número celular de la persona que recibe');
        return;
      }
    }

    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Final Order Submission
  const handleConfirmOrder = async () => {
    if (paymentMethod === 'pago_movil') {
      if (!paymentBank) {
        toast.error('Selecciona el banco desde el cual realizaste el pago');
        return;
      }
      const cleanRef = (paymentReference || '').replace(/\D/g, '');
      if (cleanRef.length !== 4) {
        toast.error('Ingresa los últimos 4 dígitos de la referencia');
        return;
      }
    }

    setSubmittingOrder(true);
    try {
      const cleanDigits = phoneNumber.replace(/[^0-9]/g, '');
      const fullPhone = countryCode === '+58'
        ? `${phonePrefix}${cleanDigits}`
        : `${countryCode}${cleanDigits}`;

      // 1. Prepare items payload
      const orderItems = Object.entries(cart).map(([fId, qty]) => {
        const flavor = flavors.find((f) => f.id === fId);
        return {
          flavor_id: fId,
          flavor_name: flavor?.name || 'Tiramisú',
          quantity: qty,
          price_usd: flavor?.price_usd || 0,
        };
      });

      // 2. Create online order in system
      const orderPayload = {
        customer_name: customerName.trim(),
        customer_phone: fullPhone,
        order_type: orderType,
        delivery_address: orderType === 'delivery'
          ? (deliveryAddress.trim() || (customerCoords ? 'Ubicación GPS fijada en mapa' : 'Delivery'))
          : 'Pickup en Tienda',
        lat: orderType === 'delivery' && customerCoords ? customerCoords.lat : null,
        lng: orderType === 'delivery' && customerCoords ? customerCoords.lng : null,
        delivery_fee: finalDeliveryFee,
        items: orderItems,
        notes: orderNotes.trim(),
        velitas,
        receiver_name: hasReceiver ? receiverName.trim() : null,
        receiver_phone: hasReceiver ? receiverPhone.trim() : null,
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
        throw new Error(errData.detail || 'Error al registrar pedido');
      }

      const orderData = await orderRes.json();
      setOrderSuccessData(orderData);
      try {
        localStorage.removeItem('lubos_cart');
      } catch {}
      toast.success('¡Pedido confirmado!');

      // Automatically open WhatsApp with prefilled message
      if (orderData.whatsapp_url) {
        window.open(orderData.whatsapp_url, '_blank');
      }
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
    <div className="min-h-screen bg-[#FBF6CA] text-[#341F23] font-sans selection:bg-[#C27A29]/20 selection:text-[#501122] flex flex-col overflow-x-hidden">
      {/* ── TOP FIXED BAR: LOGO, BURBUJAS (MARACAY + ESTADO HORARIO) Y TASA BCV CON LOGO ── */}
      <header className="fixed top-0 left-0 right-0 z-40 w-full pointer-events-none">
        {/* Layer with fading backdrop-blur & gradient mask */}
        <div
          className={`absolute inset-0 h-22 sm:h-24 transition-all duration-300 pointer-events-none ${
            isScrolled ? 'opacity-100' : 'opacity-85'
          }`}
          style={{
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            background: 'linear-gradient(to bottom, rgba(251, 246, 202, 0.92) 0%, rgba(251, 246, 202, 0.65) 60%, transparent 100%)',
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.9) 45%, rgba(0,0,0,0.3) 80%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.9) 45%, rgba(0,0,0,0.3) 80%, transparent 100%)',
          }}
        />

        <div className="relative max-w-7xl 2xl:max-w-[1440px] mx-auto flex items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6 md:px-8 lg:px-10 xl:px-12 pt-3 pb-3 pointer-events-auto">
          {/* Logo vinotinto y Burbujas al lado derecho del logo */}
          <div className="flex items-center gap-2 sm:gap-3 md:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (orderSuccessData) {
                  setOrderSuccessData(null);
                  setStep(1);
                  setCart({});
                }
              }}
              className="shrink-0 flex items-center group cursor-pointer mr-2 sm:mr-3 md:mr-4 lg:mr-6"
              title="Lubo's Tiramisú"
            >
              <img
                src="/logo.svg"
                alt="Lubo's Tiramisú"
                className="h-6 sm:h-7 md:h-8 lg:h-9 xl:h-10 max-h-6 sm:max-h-7 md:max-h-8 lg:max-h-9 xl:max-h-10 w-auto object-contain transition-transform group-hover:scale-105"
              />
            </button>

            {/* Burbujas pequeñas con fondo oscuro de alto contraste al lado derecho del logo */}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              {/* Burbuja 1: Maracay (Fondo oscuro) */}
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] sm:text-[11px] font-bold bg-[#480E1D] text-white border border-[#3A0A16] shadow-xs shrink-0">
                <MapPin className="h-2.5 w-2.5 text-[#EAD7DC] shrink-0" />
                Maracay
              </span>

              {/* Burbuja 2: Abierto / Cerrado dinámica (Fondo oscuro temático) */}
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] sm:text-[11px] font-bold border shadow-xs shrink-0 ${scheduleStatus.colorClass}`}>
                <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${scheduleStatus.dotClass}`} />
                {scheduleStatus.text}
              </span>
            </div>
          </div>

          {/* Tasa BCV con fondo oscuro de alto contraste */}
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold bg-[#480E1D] text-white border border-[#3A0A16] px-3 py-1 rounded-full shadow-xs shrink-0">
            <span className="text-[#EAD7DC] font-bold tracking-wide">BCV</span>
            <strong className="text-white font-black">{Number(bcvRate || 0).toFixed(1)} Bs</strong>
          </div>
        </div>
      </header>

      {/* ── MAIN CONTENT CONTAINER (AMPLIO Y PROPORCIONAL PARA COMPUTADORA Y MÓVIL) ── */}
      <main className="flex-1 max-w-7xl 2xl:max-w-[1440px] w-full mx-auto px-4 sm:px-6 md:px-8 lg:px-10 xl:px-12 pt-24 sm:pt-20 md:pt-22 pb-16 space-y-8 sm:space-y-10">
        {orderSuccessData ? (
          /* ── ORDER SUCCESS VIEW ── */
          <div className="bg-[#FFFEE8] rounded-[2rem] p-6 sm:p-10 border border-[#501122]/15 shadow-xl text-center space-y-6 animate-in zoom-in-95 duration-300">
            <div className="h-20 w-20 rounded-full bg-[#2E7D32]/15 text-[#2E7D32] flex items-center justify-center mx-auto ring-8 ring-[#2E7D32]/5">
              <CheckCircle2 className="h-12 w-12" />
            </div>

            <div className="space-y-2">
              <h2 className="font-heading font-extrabold text-3xl sm:text-4xl text-[#501122]">
                Pedido confirmado
              </h2>
              <p className="text-xs sm:text-sm text-[#501122] font-medium leading-relaxed max-w-md mx-auto">
                <strong className="font-bold">{customerName.trim() || orderSuccessData.order?.customer_name || 'Cliente'}</strong>, te llegará un mensaje por whatsapp cuando salga tu pedido, Que lo disfrutes.
              </p>
              <p className="text-xs text-[#78686C]">
                Número de Orden: <strong className="text-[#501122] font-mono text-sm font-black">#{orderSuccessData.order_number}</strong>
              </p>
            </div>

            <div className="max-w-md mx-auto bg-[#F5EEB8]/50 rounded-2xl p-5 border border-[#501122]/10 text-left space-y-3 text-xs sm:text-sm shadow-2xs">
              <div className="flex justify-between">
                <span className="text-neutral-500">Cliente:</span>
                <strong className="text-[#501122] font-bold">{orderSuccessData.order?.customer_name || customerName.trim()}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Total a pagar:</span>
                <strong className="text-[#501122] font-black text-base">
                  {formatUSD(orderSuccessData.total_usd)} ({Math.round(orderSuccessData.total_ves || 0).toLocaleString('es-VE')} Bs)
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Modalidad:</span>
                <span className="font-bold text-[#501122] capitalize">
                  {orderSuccessData.order?.order_type === 'delivery' ? '🛵 Delivery' : '🛍️ Retiro en Tienda'}
                </span>
              </div>
              {orderSuccessData.order?.receiver_name && (
                <div className="flex justify-between">
                  <span className="text-neutral-500">Recibe:</span>
                  <span className="font-bold text-[#2E7D32]">
                    🎁 {orderSuccessData.order.receiver_name}
                  </span>
                </div>
              )}
              {paymentBank && (
                <div className="flex justify-between">
                  <span className="text-neutral-500">Banco emisor:</span>
                  <span className="font-medium text-neutral-700">{paymentBank}</span>
                </div>
              )}
              {paymentReference && (
                <div className="flex justify-between">
                  <span className="text-neutral-500">Referencia (4 dígitos):</span>
                  <span className="font-mono font-bold text-[#501122]">{paymentReference}</span>
                </div>
              )}
            </div>

            {/* Google Maps Review CTA Button */}
            <div className="max-w-md mx-auto space-y-3 pt-1">
              <a
                href="https://g.page/r/CSKqQa-tZmdjECE/review"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2.5 bg-gradient-to-r from-[#4285F4] via-[#EA4335] to-[#FBBC05] p-[2px] rounded-2xl shadow-md hover:shadow-lg transition-all group active:scale-98 cursor-pointer"
              >
                <div className="w-full bg-[#FFFEE8] hover:bg-white rounded-[14px] py-3.5 px-4 flex items-center justify-center gap-2.5 transition-colors">
                  <Star className="h-4 w-4 text-amber-500 fill-amber-400 shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-[#501122]">
                    Dejar una reseña en Google Maps
                  </span>
                  <span className="text-xs text-amber-600 font-bold">⭐⭐⭐⭐⭐</span>
                </div>
              </a>

              {orderSuccessData.whatsapp_url && (
                <a
                  href={orderSuccessData.whatsapp_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#20bd5a] text-white font-bold text-xs sm:text-sm py-3 px-5 rounded-full shadow-sm transition-all active:scale-98"
                >
                  <MessageCircle className="h-4 w-4 fill-current" />
                  <span>Abrir WhatsApp con mi Pedido</span>
                </a>
              )}

              <button
                type="button"
                onClick={() => {
                  setOrderSuccessData(null);
                  setStep(1);
                  setCart({});
                }}
                className="block w-full py-2 text-xs text-[#501122] font-bold hover:underline cursor-pointer"
              >
                Volver a la carta de Lubo's
              </button>
            </div>
          </div>
        ) : step === 1 ? (
          /* ── PASO 1: PEDIDO Y UBICACIÓN ── */
          <div className="space-y-8 overflow-visible">
            {/* ── SLIDER DE BANNERS AL COMIENZO ── */}
            <SalesBannerSlider banners={storeData?.banners} />

            {/* ── SECCIÓN: PORCIONES ── */}
            <div id="porciones" className="space-y-4 overflow-visible scroll-mt-24">
              {/* Encabezado: Porciones con flechitas de navegación a los lados */}
              <div className="flex items-center justify-between gap-3 py-1">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <span className="font-heading font-bold text-xs sm:text-[13px] tracking-[0.12em] uppercase text-[#501122]/60 select-none shrink-0">
                    Porciones
                  </span>
                  <div className="flex-1 h-px bg-[#501122]/15" />
                </div>

                {/* Flechas pequeñas para pasar sabores a los lados */}
                <div className="flex items-center gap-1.5 shrink-0 select-none">
                  <button
                    type="button"
                    onClick={() => scrollFlavors('left')}
                    disabled={isAtStart}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#FFFEE8] hover:bg-[#F5EEB8] border border-[#501122]/20 text-[#501122] flex items-center justify-center transition-all shadow-2xs active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Ver sabor anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollFlavors('right')}
                    disabled={isAtEnd}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#FFFEE8] hover:bg-[#F5EEB8] border border-[#501122]/20 text-[#501122] flex items-center justify-center transition-all shadow-2xs active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Ver sabor siguiente"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Slider horizontal de Sabores respetando la cuadrícula del sitio, con overflow visible al rodar */}
              <div ref={containerRef} className="relative w-full overflow-visible py-2 pb-4">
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
                  className="flex gap-3 sm:gap-4 overflow-visible w-max pr-4 sm:pr-8"
                >
                  {loading ? (
                    [1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="w-[68vw] min-w-[215px] max-w-[260px] sm:w-[245px] sm:min-w-[230px] md:w-[260px] lg:w-[285px] xl:w-[305px] 2xl:w-[325px] shrink-0 aspect-[4/5] rounded-2xl sm:rounded-3xl bg-[#EFE8B8] animate-pulse"
                      />
                    ))
                  ) : (
                  flavors.map((flavor, index) => {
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

                    // WhatsApp chat bubble message for low stock / status
                    let whatsAppBubble = null;
                    if (isSoldOut || (!isUnlimited && remaining !== null && remaining <= 0)) {
                      whatsAppBubble = {
                        text: 'Agotado por hoy',
                        isSoldOut: true,
                      };
                    } else if (!isUnlimited && remaining !== null && remaining > 0 && remaining <= 3) {
                      let text = `¡Solo quedan ${remaining}!`;
                      if (remaining === 1) text = '¡Solo queda 1!';
                      whatsAppBubble = {
                        text,
                        isSoldOut: false,
                      };
                    } else if (flavor.is_low_stock && flavor.stock_badge) {
                      whatsAppBubble = {
                        text: flavor.stock_badge,
                        isSoldOut: false,
                      };
                    }

                    const highlightTag = flavor.highlight_text || flavor.web_highlight || null;

                    return (
                      <div
                        key={flavor.id}
                        className={`flavor-card group w-[68vw] min-w-[215px] max-w-[260px] sm:w-[245px] sm:min-w-[230px] md:w-[260px] lg:w-[285px] xl:w-[305px] 2xl:w-[325px] shrink-0 snap-start bg-[#FFFEE8] rounded-2xl sm:rounded-3xl overflow-hidden border transition-all duration-200 flex flex-col justify-between shadow-xs hover:shadow-md select-none ${
                          qtyInCart > 0
                            ? 'border-[#501122] ring-2 ring-[#501122]/15 bg-[#F7F2BE]/40'
                            : 'border-[#501122]/15 hover:border-[#501122]/35'
                        }`}
                      >
                        {/* Slider de Fotos en proporción 3:2 con acomodo para cualquier imagen */}
                        <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#F5EEB8]/50 shrink-0">
                          {/* Capa difuminada de fondo para que las fotos que no sean exactamente 3:2 se acomoden sin huecos */}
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

                          {/* Gradient shadow para contraste */}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none z-2" />

                          {/* Mensaje tipo WhatsApp centrado arriba (sin triangulito) */}
                          {whatsAppBubble && (
                            <WhatsAppStockBubble
                              text={whatsAppBubble.text}
                              isSoldOut={whatsAppBubble.isSoldOut}
                            />
                          )}

                          {/* Flechas pequeñas para pasar fotos del slider de este sabor */}
                          {images.length > 1 && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFlavorImageIndex(
                                    flavor.id,
                                    currentImgIdx <= 0 ? images.length - 1 : currentImgIdx - 1
                                  );
                                }}
                                className="absolute left-1.5 top-1/2 -translate-y-1/2 z-10 w-5 h-5 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-xs"
                                title="Foto anterior"
                              >
                                <ChevronLeft className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFlavorImageIndex(
                                    flavor.id,
                                    currentImgIdx >= images.length - 1 ? 0 : currentImgIdx + 1
                                  );
                                }}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 z-10 w-5 h-5 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-xs"
                                title="Foto siguiente"
                              >
                                <ChevronRight className="w-3 h-3" />
                              </button>

                              {/* Indicadores dots al centro inferior de la foto */}
                              <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 bg-black/45 backdrop-blur-xs px-1.5 py-0.5 rounded-full pointer-events-none">
                                {images.map((_, idx) => (
                                  <div
                                    key={idx}
                                    className={`h-1 rounded-full transition-all ${
                                      idx === currentImgIdx ? 'w-2.5 bg-white' : 'w-1 bg-white/50'
                                    }`}
                                  />
                                ))}
                              </div>
                            </>
                          )}
                        </div>

                        {/* Card Info: Nombre, Texto Destacado/Peso abajo del título, Descripción y Fila de Acción con más espacio a los lados */}
                        <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-3">
                          <div className="space-y-2">
                            {/* Título aumentado de tamaño y visible completo */}
                            <h4 className="font-heading font-extrabold text-sm sm:text-base text-[#501122] leading-snug line-clamp-1">
                              {flavor.name}
                            </h4>

                            {/* Texto destacado / Peso con más espacio interno y sin punto naranja */}
                            {highlightTag && (
                              <div className="flex items-center pt-0.5">
                                <span className="inline-flex items-center text-[10px] sm:text-[11px] font-extrabold text-[#501122] bg-[#F5EEB8] border border-[#501122]/20 px-2.5 py-1 rounded-lg leading-tight shadow-2xs">
                                  {highlightTag}
                                </span>
                              </div>
                            )}

                            <p className="text-[10.5px] sm:text-[11.5px] text-[#6A5357] line-clamp-2 leading-relaxed min-h-[28px]">
                              {flavor.description}
                            </p>
                          </div>

                          {/* Fila de acción abajo: Precio atractivo ($ grande, Bs pequeño) y selector + / - */}
                          <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#501122]/10 mt-auto">
                            {/* Precio muy atractivo: Dólares grandes, Bs sutiles */}
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-baseline gap-0.5">
                                <span className="text-xs sm:text-sm font-black text-[#C27A29] leading-none">$</span>
                                <span className="font-heading font-black text-[#501122] text-base sm:text-lg tracking-tight leading-none">
                                  {Number(flavor.price_usd).toFixed(0) === Number(flavor.price_usd).toString()
                                    ? Number(flavor.price_usd).toFixed(0)
                                    : Number(flavor.price_usd).toFixed(1)}
                                </span>
                                <span className="text-[8px] sm:text-[8.5px] font-extrabold uppercase text-[#78686C] tracking-wider leading-none ml-0.5">
                                  bcv
                                </span>
                              </div>
                              <span className="text-[9px] sm:text-[9.5px] text-[#78686C] font-semibold leading-tight mt-0.5 truncate">
                                ~ {Math.round(flavor.price_ves || (flavor.price_usd * bcvRate)).toLocaleString('es-VE')} Bs
                              </span>
                            </div>

                            {/* Botón de agregar o selector + / - para sumar o restar porciones (Agotado con el mismo tamaño que Agregar) */}
                            <div className="shrink-0">
                              {isCardSoldOut && qtyInCart === 0 ? (
                                <div
                                  className="inline-flex items-center justify-center font-bold text-[10px] sm:text-xs py-1.5 px-2.5 sm:px-3 rounded-full text-neutral-400 bg-[#EFE8B8]/60 border border-[#501122]/15 select-none cursor-not-allowed shadow-2xs shrink-0"
                                  title="Este sabor está agotado por hoy"
                                >
                                  <span>Agotado</span>
                                </div>
                              ) : qtyInCart === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(flavor.id, 1)}
                                  className="inline-flex items-center gap-1 bg-gradient-to-r from-[#2A050E] via-[#521122] to-[#8C1D3B] hover:from-[#1F030A] hover:via-[#420C1B] hover:to-[#73152F] text-white font-bold text-[10px] sm:text-xs py-1.5 px-2.5 sm:px-3 rounded-full transition-all shadow-2xs active:scale-95 cursor-pointer border border-[#FFFEE8]/20 shrink-0"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Agregar</span>
                                </button>
                              ) : (
                                <div className="flex items-center gap-0.5 bg-[#F5EEB8] p-0.5 rounded-full border border-[#501122]/20 shadow-2xs">
                                  <button
                                    type="button"
                                    onClick={() => updateQuantity(flavor.id, -1)}
                                    className="h-6 w-6 rounded-full bg-white hover:bg-neutral-100 text-[#501122] flex items-center justify-center transition-colors active:scale-90 cursor-pointer shadow-2xs"
                                    title="Restar 1 porción"
                                  >
                                    <Minus className="h-2.5 w-2.5" />
                                  </button>
                                  <span className="font-heading font-black text-[#501122] text-[10px] sm:text-xs px-1 min-w-[16px] text-center">
                                    {qtyInCart}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={!isUnlimited && remaining !== null && remaining <= 0}
                                    onClick={() => updateQuantity(flavor.id, 1)}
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
                {/* Espacio de respiro al final para que el último slide nunca se corte */}
                <div className="shrink-0 w-8 sm:w-16 pointer-events-none select-none" aria-hidden="true" />
                </div>
              </div>
            </div>

            {/* ── GRID PRINCIPAL: ENTREGA (IZQUIERDA) Y DATOS/OPCIONES (DERECHA) EN COMPUTADORA ── */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 xl:gap-10 items-start">
              {/* COLUMNA IZQUIERDA (7 cols): SECCIÓN ENTREGA Y RUTA */}
              <div className="lg:col-span-7 space-y-4">
                {/* ── SECCIÓN: ENTREGA ── */}
                <div className="space-y-4">
                  {/* Separador: Entrega - Línea horizontal completa a la derecha */}
                  <div className="flex items-center gap-3 py-1">
                    <span className="font-heading font-bold text-xs sm:text-[13px] tracking-[0.12em] uppercase text-[#501122]/60 select-none">
                      Entrega
                    </span>
                    <div className="flex-1 h-px bg-[#501122]/15" />
                  </div>

                  {/* Delivery / Pickup Toggle Buttons */}
                  <div className="grid grid-cols-2 gap-2 bg-[#EFE8B8] p-1.5 rounded-full">
                    <button
                      type="button"
                      onClick={() => setOrderType('delivery')}
                      className={`flex items-center justify-center gap-2 py-3 rounded-full font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                        orderType === 'delivery'
                          ? 'bg-[#501122] text-white shadow-md'
                          : 'text-[#6A5357] hover:text-[#501122]'
                      }`}
                    >
                      <Truck className="h-4 w-4" />
                      <span>Delivery</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderType('pickup')}
                      className={`flex items-center justify-center gap-2 py-3 rounded-full font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                        orderType === 'pickup'
                          ? 'bg-[#501122] text-white shadow-md'
                          : 'text-[#6A5357] hover:text-[#501122]'
                      }`}
                    >
                      <Store className="h-4 w-4" />
                      <span>Pickup</span>
                    </button>
                  </div>

                  {orderType === 'delivery' ? (
                    <div className="space-y-4 pt-1">
                      <DeliveryRoutePreview
                        origin={storeData?.central_point}
                        destination={customerCoords}
                        distanceKm={distanceKm}
                        deliveryFee={deliveryFee}
                        bcvRate={bcvRate}
                        loadingFee={zoneCheckLoading}
                        zoneExplanation={zoneExplanation}
                        onAdjust={() => setMapModalOpen(true)}
                        onUseGps={handleFetchGpsLocation}
                        locatingGps={locatingGps}
                        onChooseOtherLocation={() => setMapModalOpen(true)}
                      />

                      {/* Campo: Punto de referencia (opcional) */}
                      <div className="pt-1">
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
                  ) : (
                    /* Pickup info */
                    <div className="bg-[#FFFEE8] p-4 rounded-2xl border border-[#501122]/15 flex items-center gap-3 text-xs shadow-2xs">
                      <div className="h-10 w-10 rounded-xl bg-[#501122]/10 text-[#501122] flex items-center justify-center shrink-0">
                        <Store className="h-5 w-5 text-[#C27A29]" />
                      </div>
                      <div>
                        <span className="font-bold text-[#501122] block">Retiro en Tienda (Pickup)</span>
                        <span className="text-neutral-500">
                          Sin costo de envío ($0.00). Te avisaremos por WhatsApp cuando tu pedido esté listo para retirar.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* COLUMNA DERECHA (5 cols): SECCIÓN DATOS DEL CLIENTE, REGALOS Y NOTAS */}
              <div className="lg:col-span-5 space-y-4">
                {/* ── SECCIÓN: DATOS ── */}
                <div className="space-y-4">
                  {/* Separador: Datos - Línea horizontal completa a la derecha */}
                  <div className="flex items-center gap-3 py-1">
                    <span className="font-heading font-bold text-xs sm:text-[13px] tracking-[0.12em] uppercase text-[#501122]/60 select-none">
                      Datos
                    </span>
                    <div className="flex-1 h-px bg-[#501122]/15" />
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="text-xs font-bold text-[#501122] block mb-1.5">
                        Nombre y Apellido *
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Ej: Sofia Morales"
                        className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-[#501122] block mb-1.5">
                        Teléfono Celular (WhatsApp) *
                      </label>
                      {/* Selector y campo de celular en una sola línea horizontal compacta de izquierda a derecha */}
                      <div className="flex items-center gap-1.5 sm:gap-2 w-full flex-nowrap">
                        {/* 1. Prefijo internacional con '+' fijo/inborrable, por defecto +58, editable de forma personalizada */}
                        <input
                          type="text"
                          value={countryCode}
                          onChange={(e) => {
                            const rawDigits = e.target.value.replace(/\D/g, '').slice(0, 4);
                            const newCode = '+' + rawDigits;
                            setCountryCode(newCode);
                            if (newCode === '+58') {
                              setPhoneNumber((prev) => formatVenLocalNumber(prev));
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
                          className="w-[54px] sm:w-16 shrink-0 bg-[#FFFEE8] border border-[#501122]/20 rounded-full py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-[#501122] text-center focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                        />

                        {/* 2. Seleccionador de Prefijos Móviles de Venezuela (solo móviles, incluye 0422, por defecto 0414) */}
                        {countryCode === '+58' && (
                          <select
                            value={phonePrefix}
                            onChange={(e) => setPhonePrefix(e.target.value)}
                            className="w-[72px] sm:w-[80px] shrink-0 bg-[#FFFEE8] border border-[#501122]/20 rounded-full px-1 sm:px-2 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-[#501122] text-center focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs cursor-pointer"
                            title="Prefijo móvil"
                          >
                            {VENEZUELA_MOBILE_PREFIXES.map((prefix) => (
                              <option key={prefix} value={prefix}>
                                {prefix}
                              </option>
                            ))}
                          </select>
                        )}

                        {/* 3. Campo libre de número (se formatea automáticamente a '123 45 67' si es +58) */}
                        <input
                          type="tel"
                          required
                          value={phoneNumber}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (countryCode === '+58') {
                              setPhoneNumber(formatVenLocalNumber(val));
                            } else {
                              setPhoneNumber(val.slice(0, 16));
                            }
                          }}
                          placeholder={countryCode === '+58' ? '123 45 67' : 'Número celular'}
                          maxLength={countryCode === '+58' ? 9 : 16}
                          className="flex-1 min-w-0 bg-[#FFFEE8] border border-[#501122]/20 rounded-full px-3 sm:px-3.5 py-2 sm:py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#501122]/30 font-mono shadow-2xs tracking-wide"
                        />
                      </div>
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
                          : 'bg-[#FFFEE8] border-[#501122]/15 hover:border-[#501122]/30'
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
                            ¿Deseas velitas para cumpleaños?
                          </div>
                          <div className={`text-[11px] ${velitas ? 'text-emerald-800 font-medium' : 'text-[#78686C]'}`}>
                            {velitas ? '✓ Velitas añadidas de cortesía sin costo' : 'Cortesía de Lubo\'s sin costo adicional'}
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

                    {/* Recibe otra persona Switch con campos integrados dentro del mismo cuadro */}
                    <div
                      className={`p-3.5 sm:p-4 rounded-2xl border transition-all duration-200 shadow-2xs ${
                        hasReceiver
                          ? 'bg-emerald-50/70 border-[#2E7D32]/50 ring-1 ring-[#2E7D32]/25'
                          : 'bg-[#FFFEE8] border-[#501122]/15 hover:border-[#501122]/30'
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

                      {/* Formulario integrado DENTRO del mismo cuadro */}
                      {hasReceiver && (
                        <div className="pt-3.5 mt-3.5 border-t border-[#2E7D32]/20 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                          <span className="text-xs font-bold text-[#501122] block">
                            Datos de la persona que recibe:
                          </span>
                          <div className="space-y-3">
                            <div>
                              <label className="text-[11px] font-semibold text-[#501122] block mb-1">
                                Nombre y Apellido *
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
                              <label className="text-[11px] font-semibold text-[#501122] block mb-1">
                                Teléfono Celular *
                              </label>
                              <input
                                type="tel"
                                value={receiverPhone}
                                onChange={(e) => setReceiverPhone(formatFullPhoneVen(e.target.value))}
                                placeholder="0414 312 82 65"
                                maxLength={14}
                                className="w-full bg-[#FFFEE8] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/30 font-mono tracking-wide shadow-2xs"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Extra Notes */}
                    <div className="p-3.5 sm:p-4 bg-[#FFFEE8] rounded-2xl border border-[#501122]/15 space-y-1.5 shadow-2xs">
                      <span className="text-xs font-bold text-[#501122] block">
                        ¿Quieres colocarle una nota a la bolsa? (opcional)
                      </span>
                      <input
                        type="text"
                        value={orderNotes}
                        onChange={(e) => setOrderNotes(e.target.value)}
                        placeholder="Ej: '¡Feliz cumpleaños!', tocar el timbre blanco..."
                        className="w-full bg-[#F5EEB8]/50 border border-[#501122]/20 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#501122]/30"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ── PASO 2: PAGO Y COMPROBANTE (DISTRIBUCIÓN MODERNA DE 2 COLUMNAS EN COMPUTADORA) ── */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 xl:gap-10 items-start animate-in fade-in duration-300">
            {/* COLUMNA IZQUIERDA (7 cols): DATOS OFICIALES DE PAGO Y REPORTE DE TRANSFERENCIA */}
            <div className="lg:col-span-7 space-y-6">
              {/* Payment Methods & Account Details */}
              <div className="bg-[#FFFEE8] rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-heading font-bold text-base text-[#501122]">
                    Información para tu Pago
                  </h3>
                  <span className="text-[10px] uppercase font-bold text-[#2E7D32] bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                    Pago Móvil Directo
                  </span>
                </div>

                {/* Bank details card with clean typography, NO holder name, and 1-click copy */}
                <div className="bg-[#F5EEB8]/60 p-4 sm:p-5 rounded-2xl border border-[#501122]/15 space-y-3.5 text-xs shadow-2xs">
                  <div className="flex items-center justify-between border-b border-[#501122]/10 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[#2E7D32]" />
                      <span className="font-bold text-[#501122] text-xs sm:text-sm">Datos Oficiales de Pago Móvil</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          `Banco: Banco Exterior (0115)\nTeléfono: 04122079909\nCédula: 26534588\nMonto: ${Math.round(orderTotalVes).toLocaleString('es-VE')} Bs`,
                          'all_pm'
                        )
                      }
                      className="text-[#C27A29] hover:text-[#501122] font-bold text-[11px] sm:text-xs flex items-center gap-1.5 transition-colors bg-[#FFFEE8] px-2.5 py-1 rounded-full border border-[#501122]/15 shadow-2xs cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      <span>{copiedKey === 'all_pm' ? '¡Copiado!' : 'Copiar todos los datos'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-neutral-800">
                    {/* Banco */}
                    <div className="bg-[#FFFEE8] p-3 rounded-xl border border-[#501122]/10 flex items-center justify-between shadow-2xs">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-[#78686C] block">Banco Destino</span>
                        <strong className="text-xs sm:text-sm font-extrabold text-[#501122]">Banco Exterior (0115)</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('Banco Exterior', 'bank')}
                        className="text-[#78686C] hover:text-[#501122] p-1.5 rounded-lg hover:bg-black/5 transition-colors"
                        title="Copiar banco"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Teléfono */}
                    <div className="bg-[#FFFEE8] p-3 rounded-xl border border-[#501122]/10 flex items-center justify-between shadow-2xs">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-[#78686C] block">Teléfono</span>
                        <strong className="text-xs sm:text-sm font-extrabold text-[#501122] font-mono tracking-wider">0412 207 99 09</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('04122079909', 'phone')}
                        className="text-[#78686C] hover:text-[#501122] p-1.5 rounded-lg hover:bg-black/5 transition-colors"
                        title="Copiar teléfono"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Cédula */}
                    <div className="bg-[#FFFEE8] p-3 rounded-xl border border-[#501122]/10 flex items-center justify-between shadow-2xs">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-[#78686C] block">Cédula / RIF</span>
                        <strong className="text-xs sm:text-sm font-extrabold text-[#501122] font-mono tracking-wider">26534588</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('26534588', 'id')}
                        className="text-[#78686C] hover:text-[#501122] p-1.5 rounded-lg hover:bg-black/5 transition-colors"
                        title="Copiar cédula"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-[#501122]/10 flex items-center justify-between">
                    <span className="font-bold text-xs sm:text-sm text-[#501122]">Monto exacto a transferir:</span>
                    <span className="font-heading font-black text-base sm:text-lg text-[#501122]">
                      {Math.round(orderTotalVes).toLocaleString('es-VE')} Bs
                    </span>
                  </div>
                </div>
              </div>

              {/* 2 Campos Obligatorios: Banco Utilizado y Últimos 4 dígitos de Referencia */}
              <div className="bg-[#FFFEE8] rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-4">
                <div>
                  <h3 className="font-heading font-bold text-base text-[#501122]">
                    Reportar Datos de tu Transferencia *
                  </h3>
                  <p className="text-xs text-[#78686C] mt-0.5">
                    Completa ambos campos para habilitar la confirmación de tu pedido.
                  </p>
                </div>

                <div className="space-y-4">
                  {/* 1. Banco Utilizado */}
                  <div>
                    <label className="text-xs font-bold text-[#501122] block mb-1.5 flex items-center justify-between">
                      <span>1. ¿Desde qué banco pagaste? *</span>
                      {paymentBank ? (
                        <span className="text-emerald-700 text-[11px] font-bold">✓ Banco seleccionado</span>
                      ) : (
                        <span className="text-amber-700 text-[11px] font-medium">Campo obligatorio</span>
                      )}
                    </label>
                    <select
                      value={paymentBank}
                      onChange={(e) => setPaymentBank(e.target.value)}
                      className="w-full bg-[#F5EEB8]/50 border border-[#501122]/20 rounded-2xl px-3.5 py-3 text-xs sm:text-sm font-medium text-[#341F23] focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/40 shadow-2xs cursor-pointer"
                    >
                      <option value="">-- Selecciona el banco que usaste --</option>
                      {VENEZUELAN_BANKS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 2. Últimos 4 dígitos de la referencia */}
                  <div>
                    <label className="text-xs font-bold text-[#501122] block mb-1.5 flex items-center justify-between">
                      <span>2. Últimos 4 dígitos de la referencia *</span>
                      {paymentReference.replace(/\D/g, '').length === 4 ? (
                        <span className="text-emerald-700 text-[11px] font-bold">✓ 4 dígitos listos</span>
                      ) : (
                        <span className="text-amber-700 text-[11px] font-medium">Exactamente 4 dígitos</span>
                      )}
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
                        className="w-full bg-[#F5EEB8]/50 border border-[#501122]/20 rounded-2xl px-4 py-3 text-base sm:text-lg tracking-widest text-[#501122] font-mono font-bold placeholder:text-neutral-400 placeholder:font-normal placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/40 shadow-2xs"
                      />
                      <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#78686C]">
                        {paymentReference.replace(/\D/g, '').length}/4
                      </div>
                    </div>
                    <p className="text-[11px] text-[#78686C] mt-1.5">
                      Ingresa únicamente los últimos 4 números que aparecen en tu recibo de Pago Móvil.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* COLUMNA DERECHA (5 cols): RESUMEN DE TU PEDIDO (STICKY EN COMPUTADORA) */}
            <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-24">
              {/* Order Review Card */}
              <div className="bg-[#FFFEE8] rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-[#501122]/10 pb-3">
                  <h3 className="font-heading font-bold text-base text-[#501122]">
                    Resumen de tu Pedido
                  </h3>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs font-bold text-[#C27A29] hover:underline cursor-pointer"
                  >
                    Modificar datos
                  </button>
                </div>

                <div className="space-y-2 text-xs sm:text-sm">
                  {Object.entries(cart).map(([fId, qty]) => {
                    const flavor = flavors.find((f) => f.id === fId);
                    return (
                      <div key={fId} className="flex justify-between items-center py-1.5 border-b border-[#501122]/10">
                        <span className="font-medium text-[#341F23]">{qty}x {flavor?.name || 'Tiramisú'}</span>
                        <strong className="text-[#501122] font-bold">
                          {formatUSD((flavor?.price_usd || 0) * qty)}
                        </strong>
                      </div>
                    );
                  })}
                  <div className="flex justify-between items-center py-1.5 text-[#78686C]">
                    <span>Modalidad ({orderType === 'delivery' ? 'Delivery' : 'Pickup'})</span>
                    <span className="font-semibold">{orderType === 'delivery' ? formatUSD(finalDeliveryFee) : 'Gratis'}</span>
                  </div>
                  <div className="pt-2 border-t border-[#501122]/15 flex justify-between items-baseline">
                    <span className="font-bold text-xs uppercase text-[#501122]">Total USD:</span>
                    <strong className="font-heading font-black text-lg text-[#501122]">
                      {formatUSD(orderTotalUsd)}
                    </strong>
                  </div>
                  <div className="flex justify-between items-baseline text-xs text-[#78686C]">
                    <span>Total en Bolívares (BCV):</span>
                    <span className="font-bold text-[#501122] font-mono">
                      ~ {Math.round(orderTotalVes).toLocaleString('es-VE')} Bs
                    </span>
                  </div>
                </div>

                {customerName && (
                  <div className="pt-2 border-t border-[#501122]/10 text-[11px] text-[#78686C] space-y-1">
                    <p>Cliente: <strong className="text-[#501122]">{customerName}</strong> ({countryCode} {phoneNumber})</p>
                    {orderType === 'delivery' && deliveryAddress && (
                      <p>Referencia: <strong className="text-[#501122]">{deliveryAddress}</strong></p>
                    )}
                    {hasReceiver && receiverName && (
                      <p>Recibe regalo: <strong className="text-[#2E7D32]">🎁 {receiverName}</strong> ({receiverPhone})</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Space at the bottom so content does not get hidden by fixed bar */}
        <div className={`transition-all duration-300 ${showBottomBar ? 'h-28' : 'h-10'}`} />
      </main>

      {/* ── FIXED BOTTOM BAR: RESUMEN VINOTINTO CON ANIMACIÓN SUBIENDO / BAJANDO ── */}
      {!orderSuccessData && (
        <footer
          className={`fixed bottom-0 left-0 right-0 z-40 bg-[#501122] text-white border-t border-[#3F0D1B] shadow-[0_-6px_25px_rgba(0,0,0,0.35)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-transform duration-300 ease-out will-change-transform ${
            showBottomBar
              ? 'translate-y-0 opacity-100 pointer-events-auto'
              : 'translate-y-full opacity-0 pointer-events-none'
          }`}
        >
          <div className="max-w-7xl 2xl:max-w-[1440px] mx-auto flex items-center justify-between gap-4 px-4 sm:px-6 md:px-8 lg:px-10 xl:px-12">
            {/* Montos a la izquierda en columna (uno abajo del otro) */}
            <div className="flex flex-col justify-center min-w-0">
              <div className="flex items-center gap-2 text-[11px] sm:text-xs text-[#E5D7DA] leading-snug">
                <span>Porciones:</span>
                <strong className="text-white font-semibold">{formatUSD(itemsSubtotalUsd)}</strong>
              </div>
              <div className="flex items-center gap-2 text-[11px] sm:text-xs text-[#E5D7DA] leading-snug">
                <span>Delivery:</span>
                <strong className="text-white font-semibold">
                  {orderType === 'delivery' ? (finalDeliveryFee > 0 ? formatUSD(finalDeliveryFee) : 'Gratis') : 'Gratis'}
                </strong>
              </div>
              {/* Total solo en Bs, un poco más pequeño pero manteniendo jerarquía */}
              <div className="flex items-baseline gap-1.5 pt-0.5 mt-0.5 border-t border-white/20 leading-none">
                <span className="text-[10px] sm:text-[11px] uppercase font-bold text-[#E5D7DA] tracking-wide">
                  Total:
                </span>
                <span className="font-heading font-black text-sm sm:text-base text-white tracking-tight">
                  {Math.round(orderTotalVes).toLocaleString('es-VE')} Bs
                </span>
              </div>
            </div>

            {/* Lado derecho: botón compacto (no ancho completo) */}
            <div className="shrink-0 flex items-center gap-2">
              {step === 1 ? (
                <>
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
                    disabled={!isStep1Valid}
                    onClick={handleProceedToStep2}
                    className={`flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm py-2.5 px-6 rounded-full transition-all duration-200 ${
                      isStep1Valid
                        ? 'bg-[#2E7D32] hover:bg-[#256829] text-white shadow-md shadow-black/25 active:scale-95 cursor-pointer'
                        : 'bg-white/15 text-white/40 cursor-not-allowed shadow-none'
                    }`}
                  >
                    <span>Continuar</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="py-2.5 px-4 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/20 transition-all shrink-0 cursor-pointer"
                  >
                    ← Volver
                  </button>
                  <button
                    type="button"
                    disabled={!isStep2Valid || submittingOrder}
                    onClick={handleConfirmOrder}
                    className={`flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm py-2.5 px-5 rounded-full transition-all duration-200 ${
                      isStep2Valid && !submittingOrder
                        ? 'bg-[#2E7D32] hover:bg-[#256829] text-white shadow-md shadow-black/25 active:scale-95 cursor-pointer'
                        : 'bg-white/15 text-white/40 cursor-not-allowed shadow-none'
                    }`}
                  >
                    {submittingOrder ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Enviando...</span>
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        <span>Confirmar Pedido</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </footer>
      )}

      {/* ── CENTER-PIN MAP MODAL ── */}
      <CenterPinMapModal
        isOpen={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        initialCoords={customerCoords}
        centralPoint={storeData?.central_point}
        onConfirm={(coords) => {
          setCustomerCoords(coords);
          setLocationMethod('manual_map');
          toast.success('Ubicación guardada con éxito');
        }}
      />
    </div>
  );
}
