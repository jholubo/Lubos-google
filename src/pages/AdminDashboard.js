import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { useBackButtonClose } from '@/hooks/useBackButtonClose';
import { toast } from 'sonner';
import api, { formatUSD, formatDeliveryUSD, formatVES } from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import { getStoredCentralPoint, syncCentralPointWithBackend } from '@/lib/centralPoint';
import { notifyLocalChange } from '@/lib/dataSync';
import { setBankLogosFromRemote } from '@/lib/bankLogos';
import { useNotifications, playNotificationSound, isOrderScheduledForFutureVeDay } from '@/hooks/useNotifications';
import usePushSubscription from '@/hooks/usePushSubscription';
import { fuzzyMatch, fuzzyCommandFilter } from '@/lib/searchUtils';
import { fileToCompressedDataUrl } from '@/lib/imageUtils';
import Avatar from '@/components/Avatar';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger, PopoverClose } from '@/components/ui/popover';
import { BarChart, Bar, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LabelList } from 'recharts';
import { LayoutDashboard, ShoppingBag, Store, IceCream2, Users, Settings, Plus, Pencil, Info, Trash2, CalendarDays, DollarSign, Package, Box, TrendingUp, RefreshCw, Loader2, UserCheck, Phone, MessageCircle, Code2, Check, ThumbsUp, Download, Clock, Target, Percent, UserPlus, Repeat, Award, MapPin, ExternalLink, Flame, Truck, ImagePlus, X, PlusCircle, FileText, History, Plus as PlusIcon, Minus, Wallet, Hourglass, Undo2, ChevronDown, PackageCheck, ChevronUp, ChevronDown as ChevronDownIcon, ChevronLeft, ChevronRight, Bell, Camera, Cake, Frame, Layers, CalendarClock, UserRound, User, MoreVertical, Upload, Sparkles, Factory, Send, Calculator, Landmark, Globe } from 'lucide-react';
import SalesHeatmap from '@/components/SalesHeatmap';
import DeliveryMapRules from '@/components/DeliveryMapRules';
import AddressSectorsMap from '@/components/AddressSectorsMap';
import ErrorBoundary from '@/components/ErrorBoundary';
import OrderForm from '@/components/OrderForm';
import DeliveryMap from '@/components/DeliveryMap';
import { DEFAULT_CENTER } from '@/lib/mapsLoader';
import PasswordConfirmDialog from '@/components/PasswordConfirmDialog';
import EditOrderDialog from '@/components/EditOrderDialog';
import UnassignedGenderDialog from '@/components/UnassignedGenderDialog';
import WidgetsSection from '@/pages/admin/WidgetsSection';
import ConfigSection from '@/pages/admin/ConfigSection';
import BankLogosConfig from '@/components/BankLogosConfig';
import SalesWebConfig from '@/components/SalesWebConfig';
import FinanceManager from '@/components/FinanceManager';
import ProductionManager from '@/components/ProductionManager';
import FormulasCalculator from '@/components/FormulasCalculator';
import Sidebar, { useSidebarCollapsed } from '@/components/Sidebar';
import { formatScheduledDate, getCalendarDayDiff, getCaracasTodayStr, getCaracasDateParts, formatCaracasDateTime, formatTimeCaracas } from '@/lib/scheduleUtils';

function isOrderToday(order) {
  if (!order) return false;
  const ref = order.scheduled_for || order.created_at || order.date;
  if (!ref) return false;
  return getCalendarDayDiff(ref) === 0;
}

function isOrderFuture(order) {
  if (!order) return false;
  if (!order.scheduled_for) return false;
  return getCalendarDayDiff(order.scheduled_for) > 0;
}

function getScheduledTimestampMs(scheduledFor) {
  if (!scheduledFor) return null;
  const parts = getCaracasDateParts(scheduledFor);
  if (parts?.dateObj && !isNaN(parts.dateObj.getTime())) {
    return parts.dateObj.getTime();
  }
  const d = new Date(scheduledFor);
  return isNaN(d.getTime()) ? null : d.getTime();
}

function getOrderPriorityMeta(order, nowMs) {
  const status = order?.status || 'pendiente';
  // 1. Estatus: en_camino (0) -> pendiente (1) -> entregado (2) -> cancelado (3)
  const statusRank =
    status === 'en_camino' ? 0
    : status === 'pendiente' || status === 'listo' || status === 'en_preparacion' ? 1
    : status === 'entregado' ? 2
    : 3;

  const createdMs = order?.created_at ? (new Date(order.created_at).getTime() || 0) : 0;

  // Cuando se entregan (o cancelan), vuelven a su orden inicial (created_at descendente)
  if (statusRank >= 2) {
    return {
      statusRank,
      urgencyBucket: 9,
      waitRank: 0,
      dayDiff: 0,
      typeRank: 0,
      preparedRank: 0,
      targetTimeMs: createdMs,
      createdMs,
    };
  }

  // 2. Tipo: primero delivery (0), luego pickup (1), luego tienda (2)
  const typeRank =
    order?.order_type === 'delivery' ? 0
    : order?.order_type === 'pickup' ? 1
    : 2;

  const schedMs = getScheduledTimestampMs(order?.scheduled_for);
  const dayDiff = order?.scheduled_for ? getCalendarDayDiff(order.scheduled_for, new Date(nowMs)) : 0;
  const isWaitNotice = Boolean(order?.wait_for_notice && order?.order_type === 'delivery');

  // 3. Urgencia temporal:
  //    0 = listos para salir ahora (de hoy o vencidos, sin hora futura ni esperar aviso)
  //    1 = horas de entrega después hoy o esperar aviso
  //    2 = días después (futuros)
  let urgencyBucket = 0;
  if (dayDiff > 0) {
    urgencyBucket = 2;
  } else if (isWaitNotice || (schedMs !== null && schedMs > nowMs + 15 * 60 * 1000)) {
    urgencyBucket = 1;
  }

  const waitRank = isWaitNotice ? 1 : 0;
  const preparedRank = order?.prepared ? 0 : 1;
  const targetTimeMs = schedMs !== null ? schedMs : createdMs;

  return {
    statusRank,
    urgencyBucket,
    waitRank,
    dayDiff,
    typeRank,
    preparedRank,
    targetTimeMs,
    createdMs,
  };
}

function compareOrdersByPriority(a, b, nowMs) {
  const pa = getOrderPriorityMeta(a, nowMs);
  const pb = getOrderPriorityMeta(b, nowMs);

  // 1. Estatus: primero en camino, luego pendiente, luego entregados
  if (pa.statusRank !== pb.statusRank) return pa.statusRank - pb.statusRank;

  // 2. Entregados / cancelados: vuelven a su orden inicial (created_at descendente)
  if (pa.statusRank >= 2) {
    return pb.createdMs - pa.createdMs;
  }

  // 3. Listos para salir (0) -> horas después hoy (1) -> días después (2)
  if (pa.urgencyBucket !== pb.urgencyBucket) return pa.urgencyBucket - pb.urgencyBucket;

  // Listos para salir ahora: primero delivery, luego pickup, luego preparados, luego más antiguo
  if (pa.urgencyBucket === 0) {
    if (pa.typeRank !== pb.typeRank) return pa.typeRank - pb.typeRank;
    if (pa.preparedRank !== pb.preparedRank) return pa.preparedRank - pb.preparedRank;
    return pa.targetTimeMs - pb.targetTimeMs;
  }

  // Horas después hoy / esperar aviso: programados más tempranos primero, esperar aviso después; a igual hora, delivery antes que pickup
  if (pa.urgencyBucket === 1) {
    if (pa.waitRank !== pb.waitRank) return pa.waitRank - pb.waitRank;
    if (pa.waitRank === 0 && pa.targetTimeMs !== pb.targetTimeMs) {
      return pa.targetTimeMs - pb.targetTimeMs;
    }
    if (pa.typeRank !== pb.typeRank) return pa.typeRank - pb.typeRank;
    return pa.createdMs - pb.createdMs;
  }

  // Días después: día y hora más cercana primero; a igual fecha/hora, delivery antes que pickup
  if (pa.dayDiff !== pb.dayDiff) return pa.dayDiff - pb.dayDiff;
  if (pa.targetTimeMs !== pb.targetTimeMs) return pa.targetTimeMs - pb.targetTimeMs;
  if (pa.typeRank !== pb.typeRank) return pa.typeRank - pb.typeRank;
  return pa.createdMs - pb.createdMs;
}

function isWebOrder(order) {
  if (!order) return false;
  return Boolean(
    order.created_by === 'public_online' ||
    String(order.order_number || '').startsWith('WEB-') ||
    String(order.quote_description || '').startsWith('ONLINE_ORDER') ||
    String(order.notes || '').includes('[PEDIDO EN LÍNEA')
  );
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

const ADMIN_HUMAN_REF_REGEX = /\b(?:frente\s+a|frente\s+al|frente\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]|diagonal\s+a|diagonal\s+al|diagonal\s+la|al\s+lado\s+de|entrando\s+por|cerca\s+de|detr[aá]s\s+de|pasando\s+el|pasando\s+la|casa\s+#?[A-Za-z0-9-]+|apto\.?\s+[A-Za-z0-9-]+|apartamento\s+[A-Za-z0-9-]+|piso\s+\d+|port[oó]n\b|reja\b|estacionamiento\b|exactamente\s+en)\b/i;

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
  if (!hasGeocodedSuffix && ADMIN_HUMAN_REF_REGEX.test(cleaned)) {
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

function extractCustomerDeliveryReference(address, quoteDesc, resolvedLocation = '') {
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
      ADMIN_HUMAN_REF_REGEX.test(cleaned)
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

function cleanBankDisplayName(rawBank) {
  if (!rawBank) return '';
  let s = String(rawBank).trim();
  s = s.replace(/\(\s*(?:0\d{3}|9999)\s*\)/g, ' ');
  s = s.replace(/^\s*(?:0\d{3}|9999)\s*[-–·:/|]?\s*/g, '');
  s = s.replace(/\s*[-–·:/|]?\s*(?:0\d{3}|9999)\s*$/g, '');
  return s.replace(/\s{2,}/g, ' ').trim();
}

function parseWebOrderDetails(order) {
  if (!order) {
    return {
      bankName: '',
      ref4: '',
      cleanNotes: '',
      importantNote: '',
      deliveryReference: '',
      customerReference: '',
      isExistingCustomer: false,
      prevOrdersCount: 0,
      inputCustomerName: '',
      existingCustomerId: '',
      existingCustomerName: '',
      scheduledLabel: '',
    };
  }
  let bankName = '';
  let ref4 = '';
  let isExistingCustomer = false;
  let prevOrdersCount = 0;
  let inputCustomerName = '';
  let existingCustomerId = '';
  let existingCustomerName = '';
  let scheduledLabel = '';
  const qd = String(order.quote_description || '');
  const rawNotes = String(order.notes || '');
  const deliveryReference =
    typeof order.delivery_reference === 'string'
      ? order.delivery_reference
      : extractDeliveryReference(order.delivery_address, order.quote_description);
  const customerReference =
    typeof order.customer_reference === 'string'
      ? order.customer_reference
      : extractCustomerDeliveryReference(order.delivery_address, order.quote_description, deliveryReference);

  if (qd.includes('BANK:')) {
    const mBank = qd.match(/BANK:([^|]*)/);
    if (mBank && mBank[1]) bankName = mBank[1].trim();
    const mRef = qd.match(/REF:([^|]*)/);
    if (mRef && mRef[1]) ref4 = mRef[1].trim();
  }
  if (qd.includes('STATUS:EXISTING_CUSTOMER')) {
    isExistingCustomer = true;
  }
  const mPrev = qd.match(/PREV_ORDERS:(\d+)/);
  if (mPrev && mPrev[1]) {
    prevOrdersCount = parseInt(mPrev[1], 10) || 0;
  }
  const mInputName = qd.match(/INPUT_NAME:([^|]*)/);
  if (mInputName && mInputName[1]) {
    inputCustomerName = mInputName[1].trim();
  }
  const mExistingId = qd.match(/EXISTING_ID:([^|]*)/);
  if (mExistingId && mExistingId[1]) {
    existingCustomerId = mExistingId[1].trim();
  }
  const mExistingName = qd.match(/EXISTING_NAME:([^|]*)/);
  if (mExistingName && mExistingName[1]) {
    existingCustomerName = mExistingName[1].trim();
  }
  const mScheduled = qd.match(/PROGRAMADO:([^|]*)/);
  if (mScheduled && mScheduled[1]) {
    scheduledLabel = mScheduled[1].trim();
  }
  if (!scheduledLabel && rawNotes) {
    const mNoteSched = rawNotes.match(/📅\s*PEDIDO PROGRAMADO:\s*([^\n\r]+)/i);
    if (mNoteSched && mNoteSched[1]) {
      scheduledLabel = mNoteSched[1].trim();
    }
  }

  if ((!bankName || !ref4) && rawNotes) {
    if (!bankName) {
      const mBank = rawNotes.match(/Banco(?: emisor)?:?\s*([^\n\r|]+)/i);
      if (mBank && mBank[1]) bankName = mBank[1].trim();
    }
    if (!ref4) {
      const mRef = rawNotes.match(/Ref(?:erencia)?(?:\s*\(últimos 4\))?:?\s*([^\n\r)|]+)/i);
      if (mRef && mRef[1]) ref4 = mRef[1].trim();
    }
  }
  if (!isExistingCustomer && rawNotes.includes('Registrado previamente')) {
    isExistingCustomer = true;
    const mReg = rawNotes.match(/Registrado previamente\s*\(([^,)]+)(?:,\s*(\d+)\s*pedidos?)?\)/i);
    if (mReg) {
      if (!existingCustomerName && mReg[1]) existingCustomerName = mReg[1].trim();
      if (!prevOrdersCount && mReg[2]) prevOrdersCount = parseInt(mReg[2], 10) || 1;
    }
  }

  let filteredNotes = rawNotes;
  if (isWebOrder(order) && rawNotes) {
    const lines = rawNotes.split(/\r?\n/);
    const keptLines = [];
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith('[PEDIDO EN LÍNEA')) continue;
      if (t.startsWith('📅 PEDIDO PROGRAMADO:')) continue;
      if (/^Banco(?: emisor)?:/i.test(t)) continue;
      if (/^Ref(?:erencia)?(?:\s*\(últimos 4\))?:/i.test(t)) continue;
      if (/^Cliente:/i.test(t)) continue;
      if (/^Capture de pago:/i.test(t)) continue;
      if (/^Retiro en tienda$/i.test(t)) continue;
      if (/^Método de pago:/i.test(t)) continue;
      if (/^Productos:$/i.test(t)) continue;
      if (/^Total USD:/i.test(t)) continue;
      keptLines.push(t);
    }
    filteredNotes = keptLines.join('\n');
  }

  const { bagNote: cleanNotes, importantNote } = splitOrderNotes(filteredNotes);

  const cleanedBankName = cleanBankDisplayName(bankName);

  return {
    bankName: cleanedBankName,
    ref4,
    cleanNotes,
    importantNote,
    deliveryReference,
    customerReference,
    isExistingCustomer,
    prevOrdersCount,
    inputCustomerName,
    existingCustomerId,
    existingCustomerName,
    scheduledLabel,
  };
}

function formatOnlineScheduledText(scheduledFor, scheduledLabel) {
  if (scheduledFor) {
    return formatScheduledDate(scheduledFor);
  }
  const raw = String(scheduledLabel || '').trim();
  if (!raw) return '';
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})\s+a\s+las\s+(\d{1,2}):(\d{2})\s*(AM|PM|a\.\s*m\.|p\.\s*m\.)?/i);
  if (match) {
    let h = parseInt(match[2], 10);
    const m = match[3];
    const ap = (match[4] || '').toLowerCase().replace(/[^ap]/g, '');
    if (ap === 'p' && h < 12) h += 12;
    if (ap === 'a' && h === 12) h = 0;
    const hh = String(h).padStart(2, '0');
    const formatted = formatScheduledDate(`${match[1]}T${hh}:${m}:00-04:00`);
    if (formatted) return formatted;
  }
  return raw;
}

function getGoogleMapsUrl(order) {
  if (!order) return null;
  if (order.lat != null && order.lng != null && !isNaN(Number(order.lat)) && !isNaN(Number(order.lng))) {
    return `https://www.google.com/maps?q=${Number(order.lat)},${Number(order.lng)}`;
  }
  if (order.delivery_address) {
    const raw = String(order.delivery_address);
    const all3d4d = [...raw.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
    if (all3d4d.length > 0) {
      const last = all3d4d[all3d4d.length - 1];
      return `https://www.google.com/maps?q=${last[1]},${last[2]}`;
    }
    const mq = raw.match(/[?&](?:q|query|ll|center|destination)=(-?\d+\.\d+)\s*(?:,|%2C)\s*(-?\d+\.\d+)/i);
    if (mq) return `https://www.google.com/maps?q=${mq[1]},${mq[2]}`;
    const mPath = raw.match(/\/maps\/(?:search|place|dir\/[^/]*)\/\s*(-?\d+\.\d+)\s*(?:,|%2C|\+|\s)\s*\+?(-?\d+\.\d+)/i);
    if (mPath) return `https://www.google.com/maps?q=${mPath[1]},${mPath[2]}`;
    const mAt = raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (mAt) return `https://www.google.com/maps?q=${mAt[1]},${mAt[2]}`;
    const coordsMatch = raw.match(/(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/);
    if (coordsMatch) return `https://www.google.com/maps?q=${coordsMatch[1]},${coordsMatch[2]}`;
    const urlMatch = raw.match(/https?:\/\/[^\s)]+/);
    if (urlMatch) return urlMatch[0];
    if (raw.trim() && raw.trim() !== 'Ubicación GPS fijada en mapa') {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(raw.trim())}`;
    }
  }
  return null;
}

function formatDateToYYYYMMDD(date) {
  if (!date) return '';
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    return date.trim();
  }
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatReportDayLabel(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr.slice(5);
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const wd = dayNames[dt.getUTCDay()] || '';
  const mn = monthNames[(m || 1) - 1] || '';
  return `${wd} ${String(d).padStart(2, '0')} ${mn}`;
}

const statusColors = {
  sin_pagar: 'bg-[#C27A29]/15 text-[#C27A29]',
  pendiente: 'bg-[#C27A29]/10 text-[#C27A29]',
  en_camino: 'bg-blue-100 text-blue-700',
  entregado: 'bg-[#3F634A]/15 text-[#3F634A]',
  cancelado: 'bg-red-100 text-red-700',
};
const statusLabels = { sin_pagar: 'Sin Pagar', pendiente: 'Pendiente', en_camino: 'En Camino', entregado: 'Entregado', cancelado: 'Cancelado' };
const roleLabels = { admin: 'Administrador', operador: 'Operador', vendedor: 'Operador', delivery: 'Repartidor' };

export const ORDER_FREQUENCY_BUCKETS = [
  { key: '1', label: '1 o más pedidos', display: '1+' },
  { key: '2', label: '2 o más pedidos', display: '2+' },
  { key: '3', label: '3 o más pedidos', display: '3+' },
  { key: '4', label: '4 o más pedidos', display: '4+' },
  { key: '5', label: '5 o más pedidos', display: '5+' },
  { key: '6', label: '6 o más pedidos', display: '6+' },
  { key: '7', label: '7 o más pedidos', display: '7+' },
  { key: '8', label: '8 o más pedidos', display: '8+' },
  { key: '9', label: '9 o más pedidos', display: '9+' },
  { key: '10', label: '10 o más pedidos', display: '10+' },
  { key: '10+', label: 'Más de 10 pedidos', display: '+10' },
];

export const OPERATOR_PANELS = [
  { id: 'nuevo-pedido', label: 'Crear Pedido', icon: PlusCircle, desc: 'Formulario de nuevos pedidos y cotizaciones' },
  { id: 'formulas', label: 'Fórmulas', icon: Calculator, desc: 'Calculadora de recetas e ingredientes por kg' },
  { id: 'pedidos', label: 'Pedidos', icon: ShoppingBag, desc: 'Gestión y estado de pedidos y despachos' },
  { id: 'clientes', label: 'Clientes', icon: UserCheck, desc: 'Directorio y registro de clientes' },
  { id: 'produccion', label: 'Producción', icon: Factory, desc: 'Inventario, stock de sabores y lotes' },
  { id: 'finanzas', label: 'Finanzas', icon: Wallet, desc: 'Cierre diario, cuentas y caja' },
  { id: 'resumen', label: 'Resumen', icon: LayoutDashboard, desc: 'Métricas generales y estadísticas' },
];

export default function AdminDashboard({ role = 'admin' } = {}) {
  const isAdmin = role === 'admin';
  usePushSubscription();
  const { user: authUser, refreshUser } = useAuth();
  const sidebarCollapsed = useSidebarCollapsed();
  const [mapColWidth, setMapColWidth] = useState(() => {
    try { const v = parseInt(localStorage.getItem('lubos-pedmap-w') || '520', 10); return Math.max(360, Math.min(900, v)); } catch { return 520; }
  });
  const mapResizeRef = useRef(null); // { startX, startW }
  useEffect(() => {
    const onMove = (e) => {
      const st = mapResizeRef.current;
      if (!st) return;
      const clientX = e.touches ? (e.touches[0]?.clientX ?? st.startX) : e.clientX;
      // Handle is on the LEFT edge → dragging left widens map, dragging right narrows.
      const delta = st.startX - clientX;
      const next = Math.max(360, Math.min(900, st.startW + delta));
      setMapColWidth(next);
      if (e.cancelable && e.touches) e.preventDefault();
    };
    const stop = () => {
      if (mapResizeRef.current) {
        try { localStorage.setItem('lubos-pedmap-w', String(mapColWidth)); } catch { /* ignore */ }
      }
      mapResizeRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', stop);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', stop);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', stop);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', stop);
    };
  }, [mapColWidth]);

  const userAllowedPanels = useMemo(() => {
    if (isAdmin) {
      return ['resumen', 'pedidos', 'nuevo-pedido', 'finanzas', 'clientes', 'produccion', 'formulas', 'config'];
    }
    const raw = authUser?.allowed_panels;
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.filter(p => p !== 'config');
    }
    // Default fallback for operator without explicit allowed_panels
    return ['nuevo-pedido', 'pedidos', 'clientes', 'formulas'];
  }, [isAdmin, authUser?.allowed_panels]);

  const [activeSection, setActiveSection] = useState(() => {
    if (isAdmin) return 'resumen';
    const raw = authUser?.allowed_panels;
    const allowed = Array.isArray(raw) && raw.length > 0 ? raw.filter(p => p !== 'config') : ['nuevo-pedido', 'pedidos', 'clientes', 'formulas'];
    return allowed[0] || 'nuevo-pedido';
  });

  // Automatically adjust activeSection if user does not have permission for the current section
  useEffect(() => {
    if (!isAdmin) {
      if (activeSection === 'config' || !userAllowedPanels.includes(activeSection)) {
        if (userAllowedPanels.length > 0) {
          setActiveSection(userAllowedPanels[0]);
        }
      }
    }
  }, [isAdmin, userAllowedPanels, activeSection]);
  const [configSubSection, setConfigSubSection] = useState('general');
  const [mapSubTab, setMapSubTab] = useState('reglas'); // 'reglas' | 'direcciones' | 'calor'
  const [stats, setStats] = useState(() => getLocalCache('admin_stats') || null);
  const [orders, setOrders] = useState(() => (getLocalCache('admin_orders') || []).filter(o => o && !String(o.id).startsWith('temp_')));
  const [flavors, setFlavors] = useState(() => getLocalCache('flavors') || []);
  const [users, setUsers] = useState(() => getLocalCache('users') || []);
  const [deliveryLocations, setDeliveryLocations] = useState([]);
  const [settings, setSettings] = useState(() => getLocalCache('settings') || { exchange_rate_ves: 36.5 });
  const [statusFilter, setStatusFilter] = useState(['all']);
  const [timeFilter, setTimeFilter] = useState(['all']);

  // Optimistic override lock to prevent polling / SSE race condition flickering
  const pendingOptimisticOrdersRef = useRef(new Map());

  const applyOptimisticOrderUpdate = useCallback((orderId, patch) => {
    pendingOptimisticOrdersRef.current.set(orderId, { patch, timestamp: Date.now() });
    setOrders(prev => {
      const updated = (Array.isArray(prev) ? prev : []).map(o => (o.id === orderId ? { ...o, ...patch } : o));
      setLocalCache('admin_orders', updated);
      return updated;
    });
  }, []);

  const clearOptimisticOrderUpdate = useCallback((orderId) => {
    pendingOptimisticOrdersRef.current.delete(orderId);
  }, []);

  const toggleStatusFilter = (id) => {
    if (id === 'all') {
      setStatusFilter(['all']);
    } else {
      setStatusFilter(prev => {
        const withoutAll = (Array.isArray(prev) ? prev : []).filter(x => x !== 'all');
        if (withoutAll.includes(id)) {
          const next = withoutAll.filter(x => x !== id);
          return next.length === 0 ? ['all'] : next;
        } else {
          return [...withoutAll, id];
        }
      });
    }
  };

  const toggleTimeFilter = (id) => {
    if (id === 'all') {
      setTimeFilter(['all']);
    } else {
      setTimeFilter(prev => {
        const withoutAll = (Array.isArray(prev) ? prev : []).filter(x => x !== 'all');
        if (withoutAll.includes(id)) {
          const next = withoutAll.filter(x => x !== id);
          return next.length === 0 ? ['all'] : next;
        } else {
          return [...withoutAll, id];
        }
      });
    }
  };
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'delivery' | 'pickup'
  const [pedidosLimit, setPedidosLimit] = useState(20);
  const [openAssignPopoverId, setOpenAssignPopoverId] = useState(null);
  const [selectingDeliveryTarget, setSelectingDeliveryTarget] = useState(null);
  const [justAssignedOrderId, setJustAssignedOrderId] = useState(null);

  const STATUS_CHIPS = [
    { id: 'all', label: 'Todos', icon: Layers, cls: 'bg-[#501122] text-white' },
    { id: 'pendiente', label: 'Pendiente', icon: Hourglass, cls: 'bg-[#C27A29] text-white' },
    { id: 'en_camino', label: 'En Camino', icon: Truck, cls: 'bg-blue-500 text-white' },
    { id: 'entregado', label: 'Entregado', icon: PackageCheck, cls: 'bg-[#3F634A] text-white' },
    { id: 'cancelado', label: 'Cancelado', icon: X, cls: 'bg-red-500 text-white' },
  ];
  const [showFlavorDialog, setShowFlavorDialog] = useState(false);
  const [editingFlavor, setEditingFlavor] = useState(null);
  const [flavorForm, setFlavorForm] = useState({ name: '', price_usd: '', available: true, stock: '', stock_unlimited: false, image: '', description: '' });
  const [showUserDialog, setShowUserDialog] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [userForm, setUserForm] = useState({ name: '', username: '', password: '', phone: '', role: 'operador', color: '#501122', allowed_panels: ['nuevo-pedido', 'pedidos', 'clientes', 'formulas'], whatsapp_access: false });
  const [exchangeRate, setExchangeRate] = useState('');
  const { notifications } = useNotifications();

  const [clientStats, setClientStats] = useState(null);
  const [clientPeriod, setClientPeriod] = useState('all');
  const [clientSearch, setClientSearch] = useState('');
  const [selectedOrderBucket, setSelectedOrderBucket] = useState(null);
  const [loadingClientStats, setLoadingClientStats] = useState(false);
  const [showClientDialog, setShowClientDialog] = useState(false);
  const [selectedClient, setSelectedClient] = useState(null);
  const [clientHistory, setClientHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Create/edit customer
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [customerForm, setCustomerForm] = useState({ name: '', prefix: '+58', phone: '', gender: null });
  const [onlineOrderGenders, setOnlineOrderGenders] = useState({}); // { [orderId]: 'M' | 'F' }
  const [onlineOrderCustomerModes, setOnlineOrderCustomerModes] = useState({}); // { [orderId]: 'recurring' | 'new' }

  // Mobile back button closes dialogs instead of exiting the app
  useBackButtonClose(showFlavorDialog, () => setShowFlavorDialog(false));
  useBackButtonClose(showUserDialog, () => setShowUserDialog(false));
  useBackButtonClose(showClientDialog, () => setShowClientDialog(false));
  useBackButtonClose(showCustomerForm, () => setShowCustomerForm(false));

  // Widget settings
  const [widgetSettings, setWidgetSettings] = useState(null);

  // Report state
  const [report, setReport] = useState(null);
  const [reportPreset, setReportPreset] = useState('today');
  const [reportDateFrom, setReportDateFrom] = useState(() => `${getCaracasTodayStr().slice(0, 7)}-01`);
  const [reportDateTo, setReportDateTo] = useState(() => getCaracasTodayStr());
  const [loadingReport, setLoadingReport] = useState(false);
  const [hiddenRotationFlavors, setHiddenRotationFlavors] = useState({});
  const reportStaleRef = useRef(false);
  const lastReportParamsRef = useRef('');

  // CSV Import state
  const [showImportCustomersDialog, setShowImportCustomersDialog] = useState(false);
  const [importedNewCustomers, setImportedNewCustomers] = useState([]);
  const [savingImportGenders, setSavingImportGenders] = useState(false);
  const fileInputRef = useRef(null);
  const [isImporting, setIsImporting] = useState(false);
  useBackButtonClose(showImportCustomersDialog, () => setShowImportCustomersDialog(false));

  // Modal para clasificar clientes sin sexo asignado
  const [showUnassignedGenderDialog, setShowUnassignedGenderDialog] = useState(false);
  useBackButtonClose(showUnassignedGenderDialog, () => setShowUnassignedGenderDialog(false));

  // Online orders receipt modal
  const [viewingReceiptOrder, setViewingReceiptOrder] = useState(null);
  useBackButtonClose(!!viewingReceiptOrder, () => setViewingReceiptOrder(null));

  // Reject online order confirmation modal
  const [rejectingOnlineOrder, setRejectingOnlineOrder] = useState(null);
  useBackButtonClose(Boolean(rejectingOnlineOrder), () => setRejectingOnlineOrder(null));

  // Quotes (cotizaciones ficticias)
  const [quotes, setQuotes] = useState([]);
  const [resumingQuote, setResumingQuote] = useState(null);
  const [selectedCustomerForOrder, setSelectedCustomerForOrder] = useState(null);

  // Stock movements
  const [showStockDialog, setShowStockDialog] = useState(false);
  const [stockFlavor, setStockFlavor] = useState(null);
  const [stockMovements, setStockMovements] = useState([]);
  const [stockDelta, setStockDelta] = useState('');
  const [stockDesc, setStockDesc] = useState('');
  useBackButtonClose(showStockDialog, () => setShowStockDialog(false));

  const clientStatsStaleRef = useRef(false);
  const lastClientParamsRef = useRef('');
  const widgetSettingsLoadedRef = useRef(false);
  const quotesLoadedRef = useRef(false);

  const applyRawOrders = useCallback((rawOrdersList) => {
    const now = Date.now();
    const rawOrders = Array.isArray(rawOrdersList) ? rawOrdersList : [];

    // Preserve newly created optimistic orders that haven't landed in rawOrders yet
    const pendingNewOrders = [];
    for (const [id, value] of pendingOptimisticOrdersRef.current.entries()) {
      if (value.isNew && value.order && now - value.timestamp < 15000) {
        const alreadyInRaw = rawOrders.some(ro => ro.id === id || (ro.id && value.order.id && ro.id === value.order.id));
        if (!alreadyInRaw) {
          pendingNewOrders.push(value.order);
        }
      }
    }

    const mergedOrders = [
      ...pendingNewOrders,
      ...rawOrders
        .filter(o => {
          const pending = pendingOptimisticOrdersRef.current.get(o.id);
          if (pending && pending.deleted && now - pending.timestamp < 15000) return false;
          return true;
        })
        .map(o => {
          const pending = pendingOptimisticOrdersRef.current.get(o.id);
          if (pending && !pending.deleted && !pending.isNew) {
            if (pending.patch?.status && o.status === pending.patch.status) {
              pendingOptimisticOrdersRef.current.delete(o.id);
              return o;
            }
            if (now - pending.timestamp < 15000) {
              return { ...o, ...pending.patch };
            }
          }
          return o;
        })
    ];

    for (const [id, value] of pendingOptimisticOrdersRef.current.entries()) {
      if (now - value.timestamp >= 15000) {
        pendingOptimisticOrdersRef.current.delete(id);
      }
    }

    setOrders(mergedOrders);
    setLocalCache('admin_orders', mergedOrders);
  }, []);

  const loadFast = useCallback(async () => {
    try {
      const [ord, locs] = await Promise.all([
        api.get('/orders'),
        api.get('/delivery/locations').catch(() => ({ data: [] })),
      ]);
      applyRawOrders(ord.data || []);
      setDeliveryLocations(locs.data || []);
    } catch { /* silencio en polling */ }
  }, [applyRawOrders]);

  const loadFlavorsOnly = useCallback(async () => {
    try {
      const fl = await api.get('/flavors');
      if (Array.isArray(fl.data)) {
        setFlavors(fl.data);
        setLocalCache('flavors', fl.data);
      }
    } catch { /* ignore */ }
  }, []);

  const loadSettingsOnly = useCallback(async () => {
    try {
      const se = await api.get('/settings');
      if (se.data) {
        setSettings(se.data);
        setLocalCache('settings', se.data);
        syncCentralPointWithBackend(se.data);
        setExchangeRate(String(se.data.exchange_rate_ves || 36.5));
      }
    } catch { /* ignore */ }
  }, []);

  const loadSlow = useCallback(async () => {
    try {
      const usersEndpoint = isAdmin ? '/users' : '/users/deliveries';
      const [fl, us, se] = await Promise.all([
        api.get('/flavors'), api.get(usersEndpoint), api.get('/settings'),
      ]);
      setFlavors(fl.data); setLocalCache('flavors', fl.data);
      setUsers(us.data); setLocalCache('users', us.data);
      setSettings(se.data); setLocalCache('settings', se.data);
      syncCentralPointWithBackend(se.data);
      setExchangeRate(String(se.data.exchange_rate_ves || 36.5));
    } catch { toast.error('Error cargando datos'); }
  }, [isAdmin]);

  const loadBootstrap = useCallback(async () => {
    try {
      const { data } = await api.get('/dashboard/bootstrap');
      if (!data) return;
      if (Array.isArray(data.orders)) {
        applyRawOrders(data.orders);
      }
      if (Array.isArray(data.delivery_locations)) {
        setDeliveryLocations(data.delivery_locations);
      }
      if (Array.isArray(data.flavors)) {
        setFlavors(data.flavors);
        setLocalCache('flavors', data.flavors);
      }
      if (Array.isArray(data.users)) {
        setUsers(data.users);
        setLocalCache('users', data.users);
      }
      if (data.settings) {
        setSettings(data.settings);
        setLocalCache('settings', data.settings);
        syncCentralPointWithBackend(data.settings);
        setExchangeRate(String(data.settings.exchange_rate_ves || 36.5));
      }
      if (data.records) {
        setLocalCache('dashboard_records', data.records);
        setTopDays(data.records.top_days || []);
      }
      if (data.bank_logos && typeof data.bank_logos === 'object') {
        setBankLogosFromRemote(data.bank_logos);
      }
      window.dispatchEvent(new CustomEvent('lubos:bootstrap-ready', { detail: data }));
    } catch {
      // Fallback if bootstrap fails
      loadFast();
      loadSlow();
    }
  }, [applyRawOrders, loadFast, loadSlow]);

  const loadAll = useCallback(async () => {
    await loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    loadBootstrap();

    const onVisible = () => {
      loadFast();
    };
    window.addEventListener('lubos:tab_visible', onVisible);
    // Refresco instantaneo cuando se crea/modifica un pedido o recurso
    const onLocationUpdate = (e) => {
      const payload = e.detail;
      if (!payload || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') return;
      setDeliveryLocations(prev => {
        const driverId = payload.driver_id;
        const existing = (prev || []).find(d => d.delivery_id === driverId);
        if (existing && existing.updated_at && payload.updated_at) {
          const existingTime = new Date(existing.updated_at).getTime();
          const incomingTime = new Date(payload.updated_at).getTime();
          if (existingTime >= incomingTime) {
            // Discard older queued locations to stay perfectly updated on the latest position
            return prev;
          }
        }
        const filtered = (prev || []).filter(d => d.delivery_id !== driverId);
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
    };
    window.addEventListener('lubos:location_update', onLocationUpdate);
    const onOrdersSync = (e) => {
      const detail = e?.detail;
      if (detail?.self) return; // Prevent local self-optimistic double trigger

      if (detail?.action === 'delete' && detail?.order_id) {
        pendingOptimisticOrdersRef.current.set(detail.order_id, { deleted: true, timestamp: Date.now() });
        setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
        setLocalCache('admin_orders', (getLocalCache('admin_orders') || []).filter(o => o.id !== detail.order_id));
      } else if (detail?.action === 'delete_quote') {
        const idsToDelete = new Set(
          [
            detail.quote_id,
            detail.order_id,
            ...(Array.isArray(detail.deleted_ids) ? detail.deleted_ids : []),
          ].filter(Boolean)
        );
        const codeToDelete = detail.order_number || detail.previous_quote_code || null;
        if (idsToDelete.size > 0 || codeToDelete) {
          setQuotes(prev =>
            (Array.isArray(prev) ? prev : []).filter(
              q => !idsToDelete.has(q.id) && !(codeToDelete && q.order_number === codeToDelete)
            )
          );
        } else if (quotesLoadedRef.current) {
          loadQuotes();
        }
      } else if (detail?.action === 'update_quote' && detail?.order) {
        setQuotes(prev => {
          const list = Array.isArray(prev) ? prev : [];
          const updated = list.map(q => (q.id === detail.order.id ? detail.order : q));
          if (!list.some(q => q.id === detail.order.id)) {
            return [detail.order, ...list];
          }
          return updated;
        });
      } else if (detail?.action === 'status_change' && detail?.order_id && detail?.status) {
        const patch = {
          ...(detail.order || {}),
          status: detail.status,
          delivered_at: detail.status === 'entregado' ? (detail.delivered_at || new Date().toISOString()) : (detail.status !== 'entregado' ? null : undefined),
          route_polyline: detail.route_polyline !== undefined ? detail.route_polyline : undefined,
          route_origin_lat: detail.route_origin_lat !== undefined ? detail.route_origin_lat : undefined,
          route_origin_lng: detail.route_origin_lng !== undefined ? detail.route_origin_lng : undefined,
          updated_at: detail.updated_at || new Date().toISOString(),
        };
        // Lock this status in memory so background polling / racing loadFast never downgrades it
        pendingOptimisticOrdersRef.current.set(detail.order_id, { patch, timestamp: Date.now() });
        setOrders(prev => {
          const list = Array.isArray(prev) ? prev : [];
          const updated = list.map(o => {
            if (o.id === detail.order_id) {
              return {
                ...o,
                ...patch,
                delivered_at: patch.delivered_at !== undefined ? patch.delivered_at : o.delivered_at,
                route_polyline: patch.route_polyline !== undefined ? patch.route_polyline : o.route_polyline,
                route_origin_lat: patch.route_origin_lat !== undefined ? patch.route_origin_lat : o.route_origin_lat,
                route_origin_lng: patch.route_origin_lng !== undefined ? patch.route_origin_lng : o.route_origin_lng,
              };
            }
            return o;
          });
          setLocalCache('admin_orders', updated);
          return updated;
        });
      } else if (detail?.action === 'convert_quote') {
        const idsToRemove = new Set(
          [
            detail.quote_id,
            ...(Array.isArray(detail.deleted_ids) ? detail.deleted_ids : []),
          ].filter(Boolean)
        );
        const prevQuoteCode = detail.previous_quote_code || null;
        if (idsToRemove.size > 0 || prevQuoteCode) {
          setQuotes(prev =>
            (Array.isArray(prev) ? prev : []).filter(
              q => !idsToRemove.has(q.id) && !(prevQuoteCode && q.order_number === prevQuoteCode)
            )
          );
        } else if (quotesLoadedRef.current) {
          loadQuotes();
        }

        if (detail?.order && !detail.order.is_quote && detail.order.status !== 'cotizacion') {
          setOrders(prev => {
            const list = Array.isArray(prev) ? prev : [];
            const withoutTemps = list.filter(o => !String(o.id).startsWith('temp_') && o.id !== detail.order.id);
            const updated = [detail.order, ...withoutTemps];
            setLocalCache('admin_orders', updated);
            return updated;
          });
        } else {
          loadFast();
        }
      } else if (detail?.action === 'create' && detail?.order) {
        if (detail.is_quote || detail.order.is_quote || detail.order.status === 'cotizacion') {
          setQuotes(prev => {
            const list = Array.isArray(prev) ? prev : [];
            const withoutTemps = list.filter(q => !String(q.id).startsWith('temp_') && q.id !== detail.order.id);
            return [detail.order, ...withoutTemps];
          });
        } else {
          setOrders(prev => {
            const list = Array.isArray(prev) ? prev : [];
            const withoutTemps = list.filter(o => !String(o.id).startsWith('temp_') && o.id !== detail.order.id);
            const updated = [detail.order, ...withoutTemps];
            setLocalCache('admin_orders', updated);
            return updated;
          });
        }
      } else if (detail?.is_quote) {
        if (quotesLoadedRef.current) loadQuotes();
      } else {
        loadFast();
      }

      // Mark other background sections as stale so they refresh when user switches to them
      reportStaleRef.current = true;
      clientStatsStaleRef.current = true;
    };
    const onFlavorsSync = () => loadFlavorsOnly();
    const onSettingsSync = () => loadSettingsOnly();

    window.addEventListener('lubos:orders-changed', onOrdersSync);
    window.addEventListener('lubos:flavors-changed', onFlavorsSync);
    window.addEventListener('lubos:settings-changed', onSettingsSync);
    return () => {
      window.removeEventListener('lubos:tab_visible', onVisible);
      window.removeEventListener('lubos:location_update', onLocationUpdate);
      window.removeEventListener('lubos:orders-changed', onOrdersSync);
      window.removeEventListener('lubos:flavors-changed', onFlavorsSync);
      window.removeEventListener('lubos:settings-changed', onSettingsSync);
    };
  }, [loadBootstrap, loadFast, loadFlavorsOnly, loadSettingsOnly]);

  const loadClientStats = useCallback(async (searchQuery = clientSearch) => {
    const cached = getLocalCache('admin_client_stats');
    if (cached && !searchQuery.trim() && !clientStats) setClientStats(cached);

    setLoadingClientStats(true);
    try {
      const params = { limit: 50 };
      if (clientPeriod !== 'all') params.period = clientPeriod;
      if (searchQuery.trim()) params.q = searchQuery.trim();

      const { data } = await api.get('/dashboard/client-stats', { params });
      setClientStats(data);
      if (!searchQuery.trim()) setLocalCache('admin_client_stats', data);
      clientStatsStaleRef.current = false;
      lastClientParamsRef.current = `${clientPeriod}_${searchQuery.trim()}`;
    } catch { toast.error('Error cargando estadisticas'); }
    setLoadingClientStats(false);
  }, [clientPeriod, clientSearch, clientStats]);

  useEffect(() => {
    if (activeSection === 'clientes') {
      const currentParamsStr = `${clientPeriod}_${clientSearch.trim()}`;
      if (!clientStats || clientStatsStaleRef.current || currentParamsStr !== lastClientParamsRef.current) {
        const timer = setTimeout(() => {
          loadClientStats(clientSearch);
        }, clientSearch ? 300 : 0);
        return () => clearTimeout(timer);
      }
    }
  }, [activeSection, clientPeriod, clientSearch, loadClientStats, clientStats]);

  useEffect(() => {
    const handleSync = () => {
      if (activeSection === 'clientes') {
        loadClientStats(clientSearch);
      } else {
        clientStatsStaleRef.current = true;
      }
    };
    window.addEventListener('lubos:customers-changed', handleSync);
    window.addEventListener('lubos:orders-changed', handleSync);
    return () => {
      window.removeEventListener('lubos:customers-changed', handleSync);
      window.removeEventListener('lubos:orders-changed', handleSync);
    };
  }, [activeSection, clientSearch, loadClientStats]);

  const loadReport = useCallback(async () => {
    setLoadingReport(true);
    try {
      const params = {};
      if (reportPreset === 'custom') {
        params.preset = 'custom';
        const fromStr = formatDateToYYYYMMDD(reportDateFrom) || getCaracasTodayStr();
        const toStr = formatDateToYYYYMMDD(reportDateTo) || getCaracasTodayStr();
        params.date_from = fromStr;
        params.date_to = toStr;
      } else {
        params.preset = reportPreset;
      }
      const { data } = await api.get('/dashboard/report', { params });
      setReport(data);
      reportStaleRef.current = false;
      lastReportParamsRef.current = `${reportPreset}_${reportDateFrom ? formatDateToYYYYMMDD(reportDateFrom) : ''}_${reportDateTo ? formatDateToYYYYMMDD(reportDateTo) : ''}`;
    } catch { toast.error('Error cargando reporte'); }
    setLoadingReport(false);
  }, [reportPreset, reportDateFrom, reportDateTo]);

  useEffect(() => {
    if (activeSection === 'resumen') {
      const currentParamsStr = `${reportPreset}_${reportDateFrom ? formatDateToYYYYMMDD(reportDateFrom) : ''}_${reportDateTo ? formatDateToYYYYMMDD(reportDateTo) : ''}`;
      if (!report || reportStaleRef.current || currentParamsStr !== lastReportParamsRef.current) {
        loadReport();
      }
    }
  }, [activeSection, reportPreset, reportDateFrom, reportDateTo, loadReport, report]);

  useEffect(() => {
    if (activeSection !== 'resumen') return;
    let debounceTimer = null;
    const onOrdersSyncForReport = (e) => {
      const detail = e?.detail || {};
      const action = detail.action;
      const affectsRevenue =
        action === 'create' ||
        action === 'convert_quote' ||
        action === 'delete' ||
        action === 'update' ||
        action === 'edit' ||
        (action === 'status_change' &&
          (detail.status === 'cancelado' ||
            detail.previous_status === 'sin_pagar' ||
            detail.previous_status === 'cancelado'));
      if (!affectsRevenue) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        loadReport();
      }, 1600);
    };
    window.addEventListener('lubos:orders-changed', onOrdersSyncForReport);
    return () => {
      window.removeEventListener('lubos:orders-changed', onOrdersSyncForReport);
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [activeSection, loadReport]);

  // Actualización en memoria vía SSE de visitas a páginas de clientes (0 consultas extra al servidor)
  useEffect(() => {
    const onPageVisitsUpdated = (e) => {
      const payload = e?.detail;
      if (!payload || !payload.date) return;
      setReport((prev) => {
        if (!prev) return prev;
        const dailyList = Array.isArray(prev.page_visits?.daily) ? [...prev.page_visits.daily] : [];
        const dayIdx = dailyList.findIndex((d) => d.date === payload.date);
        if (dayIdx === -1) {
          // Si el filtro activo no incluye la fecha del evento (ej. "ayer"), no altera el período mostrado
          if (reportPreset !== 'today') return prev;
          dailyList.push({
            date: payload.date,
            sales_visits: Number(payload.sales) || 0,
            tracking_visits: Number(payload.tracking) || 0,
            cart_started: Number(payload.cart_started) || 0,
            details_reached: Number(payload.details_reached) || 0,
            payment_reached: Number(payload.payment_reached) || 0,
            total_visits: (Number(payload.sales) || 0) + (Number(payload.tracking) || 0),
          });
        } else {
          dailyList[dayIdx] = {
            ...dailyList[dayIdx],
            sales_visits: Number(payload.sales) || 0,
            tracking_visits: Number(payload.tracking) || 0,
            cart_started: Number(payload.cart_started ?? dailyList[dayIdx].cart_started) || 0,
            details_reached: Number(payload.details_reached ?? dailyList[dayIdx].details_reached) || 0,
            payment_reached: Number(payload.payment_reached ?? dailyList[dayIdx].payment_reached) || 0,
            total_visits: (Number(payload.sales) || 0) + (Number(payload.tracking) || 0),
          };
        }
        const sales_visits = dailyList.reduce((acc, d) => acc + (Number(d.sales_visits) || 0), 0);
        const tracking_visits = dailyList.reduce((acc, d) => acc + (Number(d.tracking_visits) || 0), 0);
        const cart_started = dailyList.reduce((acc, d) => acc + (Number(d.cart_started) || 0), 0);
        const details_reached = dailyList.reduce((acc, d) => acc + (Number(d.details_reached) || 0), 0);
        const payment_reached = dailyList.reduce((acc, d) => acc + (Number(d.payment_reached) || 0), 0);
        const total_visits = sales_visits + tracking_visits;
        return {
          ...prev,
          summary: {
            ...(prev.summary || {}),
            sales_visits,
            tracking_visits,
            total_page_visits: total_visits,
            cart_started,
            details_reached,
            payment_reached,
          },
          page_visits: {
            sales_visits,
            tracking_visits,
            cart_started,
            details_reached,
            payment_reached,
            total_visits,
            daily: dailyList,
          },
        };
      });
    };
    window.addEventListener('lubos:page-visits-updated', onPageVisitsUpdated);
    return () => window.removeEventListener('lubos:page-visits-updated', onPageVisitsUpdated);
  }, [reportPreset]);

  const exportReport = async () => {
    try {
      const params = {};
      if (reportPreset === 'custom') {
        params.preset = 'custom';
        if (reportDateFrom) params.date_from = formatDateToYYYYMMDD(reportDateFrom);
        if (reportDateTo) params.date_to = formatDateToYYYYMMDD(reportDateTo);
      } else {
        params.preset = reportPreset;
      }
      const resp = await api.get('/dashboard/export', { params, responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([resp.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `reporte_lubos_${reportPreset || 'custom'}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success('Reporte exportado');
    } catch { toast.error('Error exportando'); }
  };

  const triggerImportClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleCsvImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target.result;
        const { data } = await api.post('/dashboard/import-csv', { csvText: text });
        if (data.success) {
          toast.success(`Se importaron ${data.importedCount} pedidos correctamente.`);
          
          // Trigger data reload
          loadFast();
          loadSlow();
          loadReport();

          if (data.newCustomers && data.newCustomers.length > 0) {
            setImportedNewCustomers(data.newCustomers.map(c => ({ ...c, gender: null })));
            setShowImportCustomersDialog(true);
          }
        } else {
          toast.error('Error al importar el archivo CSV.');
        }
      } catch (err) {
        toast.error(err?.response?.data?.detail || 'Error al importar pedidos');
      } finally {
        setIsImporting(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    };
    reader.readAsText(file);
  };

  const saveImportGenders = async () => {
    setSavingImportGenders(true);
    try {
      await api.put('/customers/bulk-gender', { customers: importedNewCustomers });
      toast.success('Géneros de clientes actualizados correctamente.');
      setShowImportCustomersDialog(false);
      loadFast();
      loadSlow();
    } catch (err) {
      toast.error('Error al guardar géneros de clientes.');
    } finally {
      setSavingImportGenders(false);
    }
  };

  const handleImportGenderSelect = (customerId, gender) => {
    setImportedNewCustomers(prev =>
      prev.map(c => (c.id === customerId ? { ...c, gender } : c))
    );
  };

  const loadWidgetSettings = useCallback(async () => {
    try {
      const { data } = await api.get('/widget-settings');
      setWidgetSettings(data);
      widgetSettingsLoadedRef.current = true;
    } catch (e) { console.warn('[Admin] widget settings load failed:', e?.message || e); }
  }, []);

  useEffect(() => {
    if (activeSection === 'config' && configSubSection === 'widgets') {
      if (!widgetSettingsLoadedRef.current || !widgetSettings) {
        loadWidgetSettings();
      }
    }
  }, [activeSection, configSubSection, loadWidgetSettings, widgetSettings]);

  const loadQuotes = useCallback(async () => {
    try {
      setQuotes((await api.get('/quotes')).data);
      quotesLoadedRef.current = true;
    } catch (e) { console.warn('[Admin] quotes load failed:', e?.message || e); }
  }, []);

  useEffect(() => {
    if (activeSection === 'nuevo-pedido' && !quotesLoadedRef.current) {
      loadQuotes();
    }
  }, [activeSection, loadQuotes]);

  // Top 5 historical days for Resumen
  const [topDays, setTopDays] = useState(() => getLocalCache('dashboard_records')?.top_days || []);
  const loadTopDays = useCallback(async () => {
    try {
      const { data } = await api.get('/dashboard/records');
      if (data) setLocalCache('dashboard_records', data);
      setTopDays(data?.top_days || []);
    } catch (e) { console.warn('[Admin] top_days load failed:', e?.message || e); }
  }, []);

  useEffect(() => {
    if (activeSection === 'resumen' && reportStaleRef.current) {
      loadTopDays();
    }
  }, [activeSection, loadTopDays]);

  const deleteQuote = async (qid) => {
    const previousQuotes = quotes;
    // 0ms instant optimistic removal
    setQuotes(prev => (Array.isArray(prev) ? prev : []).filter(q => q.id !== qid));
    toast.success('Cotización eliminada');

    try {
      await api.delete(`/quotes/${qid}`);
      notifyLocalChange('orders_changed', { quote_id: qid, action: 'delete_quote', self: true });
    } catch (err) {
      console.error('Error deleting quote:', err);
      setQuotes(previousQuotes);
      toast.error(err.response?.data?.detail || 'Error al eliminar cotización');
    }
  };

  // Stock movement actions
  const openStockDialog = async (flavor) => {
    setStockFlavor(flavor); setStockDelta(''); setStockDesc('');
    setStockMovements([]); setShowStockDialog(true);
    try {
      const { data } = await api.get(`/flavors/${flavor.id}/stock-movements`);
      setStockMovements(data);
    } catch (e) { console.warn('[Admin] movements load failed:', e?.message || e); }
  };
  const saveStockMovement = async () => {
    const delta = parseInt(stockDelta, 10);
    if (!delta || Number.isNaN(delta)) { toast.error('Cantidad debe ser distinta de 0'); return; }
    try {
      await api.post(`/flavors/${stockFlavor.id}/stock-movement`, { delta, description: stockDesc });
      toast.success(delta > 0 ? `+${delta} agregadas` : `${delta} descontadas`);
      setStockDelta(''); setStockDesc('');
      const { data } = await api.get(`/flavors/${stockFlavor.id}/stock-movements`);
      setStockMovements(data);
      loadAll();
    } catch (err) { toast.error(err.response?.data?.detail || 'Error'); }
  };

  const rate = settings.exchange_rate_ves || 36.5;

  // Flavor CRUD
  const openAddFlavor = () => { setEditingFlavor(null); setFlavorForm({ name: '', price_usd: '', available: true, stock: '', stock_unlimited: false, image: '', description: '' }); setShowFlavorDialog(true); };
  const openEditFlavor = (f) => { setEditingFlavor(f); setFlavorForm({ name: f.name, price_usd: String(f.price_usd), available: f.available, stock: String(f.stock || 0), stock_unlimited: !!f.stock_unlimited, image: f.image || '', description: f.description || '' }); setShowFlavorDialog(true); };
  const saveFlavor = async () => {
    if (!flavorForm.name || !flavorForm.price_usd) { toast.error('Completa los campos'); return; }
    const payload = {
      name: flavorForm.name,
      price_usd: parseFloat(flavorForm.price_usd),
      available: flavorForm.available,
      stock: parseInt(flavorForm.stock || 0),
      stock_unlimited: !!flavorForm.stock_unlimited,
      image: flavorForm.image || null,
      description: flavorForm.description?.trim() || null,
    };
    const prevFlavors = [...flavors];
    const tempId = editingFlavor ? editingFlavor.id : `temp_${Date.now()}`;
    const newFlavor = { id: tempId, ...payload };

    // 0ms Optimistic UI update
    if (editingFlavor) {
      setFlavors(p => p.map(f => f.id === editingFlavor.id ? newFlavor : f));
      toast.success('Sabor actualizado');
    } else {
      setFlavors(p => [...p, newFlavor]);
      toast.success('Sabor creado');
    }
    setShowFlavorDialog(false);
    notifyLocalChange('flavors_changed', { self: true });

    try {
      if (editingFlavor) {
        await api.put(`/flavors/${editingFlavor.id}`, payload);
      } else {
        const res = await api.post('/flavors', payload);
        if (res.data?.id) {
          setFlavors(p => p.map(f => f.id === tempId ? res.data : f));
        }
      }
    } catch (err) {
      setFlavors(prevFlavors);
      toast.error(err.response?.data?.detail || 'Error al guardar sabor');
    }
  };
  const deleteFlavor = async (id) => {
    const prevFlavors = [...flavors];
    setFlavors(p => p.filter(f => f.id !== id));
    toast.success('Eliminado');
    notifyLocalChange('flavors_changed', { self: true });
    try {
      await api.delete(`/flavors/${id}`);
    } catch {
      setFlavors(prevFlavors);
      toast.error('Error al eliminar sabor');
    }
  };

  const moveFlavor = async (index, direction) => {
    const newList = [...flavors];
    const target = index + direction;
    if (target < 0 || target >= newList.length) return;
    [newList[index], newList[target]] = [newList[target], newList[index]];
    setFlavors(newList); // optimistic
    try {
      await api.post('/flavors/reorder', { order: newList.map(f => f.id) });
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al reordenar');
      loadAll();
    }
  };

  const updateStatus = async (orderId, status) => {
    const prev = orders.find(o => o.id === orderId);
    const prevStatus = prev?.status;

    // 0ms Optimistic UI update
    const patch = {
      status,
      delivered_at: status === 'entregado' ? new Date().toISOString() : (status !== 'entregado' ? null : prev?.delivered_at),
      ...(status === 'entregado' ? { route_polyline: null } : {}),
    };
    applyOptimisticOrderUpdate(orderId, patch);
    if (prevStatus === 'sin_pagar' && status === 'pendiente' && !isOrderScheduledForFutureVeDay(prev)) {
      playNotificationSound('new_sale', orderId); // caja registradora instantanea
    }
    notifyLocalChange('orders_changed', {
      order_id: orderId,
      action: 'status_change',
      previous_status: prevStatus,
      status,
      scheduled_for: prev?.scheduled_for || null,
      quote_description: prev?.quote_description || null,
      delivered_at: patch.delivered_at,
      ...(status === 'entregado' ? { route_polyline: null } : {}),
      self: true,
    });
    toast.success(status === 'entregado' ? 'Pedido marcado como entregado' : 'Estado actualizado');

    try {
      const res = await api.patch(`/orders/${orderId}/status`, { status });
      if (res.data?.order) {
        setOrders(p => p.map(o => o.id === orderId ? { ...o, ...res.data.order } : o));
      }
    } catch (err) {
      clearOptimisticOrderUpdate(orderId);
      setOrders(p => p.map(o => o.id === orderId ? { ...o, status: prevStatus, delivered_at: prev?.delivered_at, route_polyline: prev?.route_polyline } : o));
      toast.error(err.response?.data?.detail || 'Error actualizando estado');
    }
  };

  const handleAssignCustomerToOrder = async (orderId, customer) => {
    try {
      const res = await api.post(`/orders/${orderId}/assign-customer`, {
        customer_id: customer.id,
      });
      if (res.data?.success) {
        setOrders(prev => prev.map(o => o.id === orderId ? {
          ...o,
          customer_id: customer.id,
          customer_name: customer.name,
          customer_phone: customer.phone,
        } : o));
        if (clientStats && Array.isArray(clientStats.customers)) {
          setClientStats(prev => ({
            ...prev,
            customers: (prev.customers || []).map(c => c.id === customer.id ? { ...c, order_count: (c.order_count || 0) + 1 } : c),
          }));
        }
        notifyLocalChange('customers_changed', { self: true });
        toast.success(`Pedido agregado al historial de ${customer.name} (Total: ${(customer.order_count || 0) + 1} pedidos)`);
      }
    } catch (err) {
      console.error('Error assigning customer:', err);
      toast.error(err.response?.data?.detail || 'Error al vincular cliente');
    }
  };

  const handleApproveOnlineOrder = async (uo) => {
    const parsedWeb = parseWebOrderDetails(uo);
    const cleanPhone = String(uo.customer_phone || '').replace(/[^0-9]/g, '');
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    const customersList = clientStats?.customers || getLocalCache('customers') || [];
    const rawList = Array.isArray(customersList) ? customersList : (customersList.customers || []);
    const localMatchedCustomer = rawList.find((c) => {
      if (uo.customer_id && c?.id === uo.customer_id) return true;
      const cPhone = String(c?.phone || '').replace(/[^0-9]/g, '');
      if (!cPhone || !cleanPhone) return false;
      const cLast10 = cPhone.length >= 10 ? cPhone.slice(-10) : cPhone;
      return cLast10 === last10 || cPhone === cleanPhone;
    });

    const existingCustomer = uo.matched_customer || localMatchedCustomer || (
      (parsedWeb.isExistingCustomer || uo.customer_id)
        ? {
            id: uo.customer_id || parsedWeb.existingCustomerId || null,
            name: parsedWeb.existingCustomerName || uo.customer_name,
            phone: uo.customer_phone,
            gender: uo.customer_gender || null,
            order_count: Math.max(parsedWeb.prevOrdersCount || 1, 1),
          }
        : null
    );

    const hasExistingCustomer = Boolean(existingCustomer);
    const customerMode = hasExistingCustomer ? (onlineOrderCustomerModes[uo.id] || 'recurring') : 'new';
    const isAssigningToRecurring = hasExistingCustomer && customerMode === 'recurring';
    const inputCustomerName = uo.input_customer_name || parsedWeb.inputCustomerName || uo.customer_name;
    const selectedGender = onlineOrderGenders[uo.id] || (isAssigningToRecurring ? (existingCustomer?.gender || uo.customer_gender) : null) || null;

    const preservedName = isAssigningToRecurring
      ? (existingCustomer?.name || uo.customer_name)
      : (inputCustomerName || uo.customer_name);
    const preservedPhone = isAssigningToRecurring
      ? (existingCustomer?.phone || uo.customer_phone)
      : uo.customer_phone;
    const preservedCustomerId = isAssigningToRecurring
      ? (existingCustomer?.id || uo.customer_id || null)
      : null;
    const preservedGender = selectedGender || (isAssigningToRecurring ? (existingCustomer?.gender || uo.customer_gender || null) : null);
    const nowIso = new Date().toISOString();

    const optimisticPatch = {
      status: 'pendiente',
      paid_at: nowIso,
      updated_at: nowIso,
      customer_id: preservedCustomerId,
      customer_name: preservedName,
      customer_phone: preservedPhone,
      customer_gender: preservedGender,
    };

    applyOptimisticOrderUpdate(uo.id, optimisticPatch);
    if (!isOrderScheduledForFutureVeDay(uo)) {
      playNotificationSound('new_sale', uo.id);
    }
    notifyLocalChange('orders_changed', {
      order_id: uo.id,
      action: 'status_change',
      previous_status: 'sin_pagar',
      status: 'pendiente',
      order: { ...uo, ...optimisticPatch },
      self: true,
    });
    toast.success(
      isAssigningToRecurring
        ? `Pedido aprobado y asignado a ${preservedName}`
        : `Pedido aprobado (nuevo cliente: ${preservedName})`
    );

    try {
      const res = await api.patch(`/orders/${uo.id}/status`, {
        status: 'pendiente',
        customer_mode: customerMode,
        ...(isAssigningToRecurring && preservedCustomerId ? { customer_id: preservedCustomerId } : {}),
        customer_name: preservedName,
        ...(selectedGender ? { gender: selectedGender } : {}),
      });
      if (res.data?.order) {
        const serverOrder = res.data.order;
        applyOptimisticOrderUpdate(uo.id, serverOrder);
        notifyLocalChange('orders_changed', {
          order_id: uo.id,
          action: 'status_change',
          previous_status: 'sin_pagar',
          status: 'pendiente',
          order: serverOrder,
          self: true,
        });
      }
      notifyLocalChange('customers_changed', { self: true });
      if (activeSection === 'clientes') {
        loadClientStats();
      } else {
        clientStatsStaleRef.current = true;
      }
    } catch (err) {
      clearOptimisticOrderUpdate(uo.id);
      setOrders(p => p.map(o => o.id === uo.id ? { ...o, status: 'sin_pagar' } : o));
      toast.error(err.response?.data?.detail || 'Error al aprobar pedido');
    }
  };

  const handleRejectOnlineOrder = async (uo) => {
    if (!uo) return;
    const prevOrder = orders.find((o) => o.id === uo.id);

    pendingOptimisticOrdersRef.current.set(uo.id, { deleted: true, timestamp: Date.now() });
    setOrders((p) => p.filter((o) => o.id !== uo.id));
    notifyLocalChange('orders_changed', {
      order_id: uo.id,
      action: 'delete',
      previous_status: 'sin_pagar',
      status: 'cancelado',
      deleted: true,
      self: true,
    });

    setRejectingOnlineOrder(null);
    toast.success('Pedido rechazado y eliminado');
    try {
      const res = await api.patch(`/orders/${uo.id}/status`, {
        status: 'cancelado',
      });
      if (res.data?.deleted) {
        pendingOptimisticOrdersRef.current.set(uo.id, { deleted: true, timestamp: Date.now() });
        setOrders((p) => p.filter((o) => o.id !== uo.id));
        setLocalCache('admin_orders', (getLocalCache('admin_orders') || []).filter((o) => o.id !== uo.id));
      } else if (res.data?.order) {
        applyOptimisticOrderUpdate(uo.id, res.data.order);
      }
    } catch (err) {
      clearOptimisticOrderUpdate(uo.id);
      if (prevOrder) {
        setOrders((p) => (p.some((o) => o.id === uo.id) ? p.map((o) => (o.id === uo.id ? prevOrder : o)) : [prevOrder, ...p]));
      }
      toast.error(err.response?.data?.detail || 'Error al rechazar pedido');
    }
  };

  // Resize and compress image to a square 256x256 base64 JPEG
  const handleFlavorImage = (file) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast.error('Imagen muy grande (max 8MB)'); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext('2d');
        const ratio = Math.min(img.width, img.height);
        const sx = (img.width - ratio) / 2;
        const sy = (img.height - ratio) / 2;
        ctx.drawImage(img, sx, sy, ratio, ratio, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        setFlavorForm(prev => ({ ...prev, image: dataUrl }));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  };

  // User CRUD
  const openAddUser = () => {
    setEditingUser(null);
    setUserForm({
      name: '',
      username: '',
      password: '',
      phone: '',
      role: 'operador',
      color: '#501122',
      allowed_panels: ['nuevo-pedido', 'pedidos', 'clientes', 'formulas'],
      whatsapp_access: false,
    });
    setShowUserDialog(true);
  };

  const openEditUser = (u) => {
    setEditingUser(u);
    const parsedAllowed = Array.isArray(u.allowed_panels)
      ? u.allowed_panels.filter(p => p !== 'config')
      : (typeof u.allowed_panels === 'string'
          ? (() => { try { return JSON.parse(u.allowed_panels).filter(p => p !== 'config'); } catch { return u.allowed_panels.split(',').map(s => s.trim()).filter(p => p && p !== 'config'); } })()
          : ['nuevo-pedido', 'pedidos', 'clientes', 'formulas']);

    setUserForm({
      name: u.name,
      username: u.username,
      password: '',
      phone: u.phone || '',
      role: u.role === 'vendedor' ? 'operador' : u.role,
      color: u.color || '#501122',
      allowed_panels: parsedAllowed,
      whatsapp_access: Boolean(u.whatsapp_access),
    });
    setShowUserDialog(true);
  };

  const toggleUserPanel = (panelId) => {
    setUserForm(prev => {
      const current = Array.isArray(prev.allowed_panels) ? prev.allowed_panels : [];
      const exists = current.includes(panelId);
      const next = exists ? current.filter(p => p !== panelId) : [...current, panelId];
      return { ...prev, allowed_panels: next };
    });
  };

  const saveUser = async () => {
    if (!userForm.name || !userForm.username) { toast.error('Campos requeridos'); return; }
    if (!editingUser && !userForm.password) { toast.error('Contraseña requerida'); return; }

    const isOp = userForm.role === 'operador' || userForm.role === 'vendedor';
    const allowedPanelsToSave = isOp
      ? (Array.isArray(userForm.allowed_panels) && userForm.allowed_panels.length > 0 ? userForm.allowed_panels.filter(p => p !== 'config') : ['nuevo-pedido', 'pedidos', 'clientes', 'formulas'])
      : (userForm.role === 'admin' ? ['resumen', 'pedidos', 'nuevo-pedido', 'finanzas', 'clientes', 'produccion', 'formulas'] : []);

    const cleanPhone = (userForm.phone || '').trim() || null;

    const payload = {
      name: userForm.name,
      username: userForm.username,
      phone: cleanPhone,
      role: userForm.role,
      color: userForm.color || '#501122',
      allowed_panels: allowedPanelsToSave,
      whatsapp_access: Boolean(userForm.whatsapp_access),
    };
    if (userForm.password) payload.password = userForm.password;

    const prevUsers = [...users];
    const tempId = editingUser ? editingUser.id : `temp_${Date.now()}`;
    const newUser = {
      id: tempId,
      name: userForm.name,
      username: userForm.username,
      phone: cleanPhone,
      role: userForm.role,
      color: userForm.color || '#501122',
      allowed_panels: allowedPanelsToSave,
      whatsapp_access: Boolean(userForm.whatsapp_access),
    };

    // 0ms Optimistic UI update
    if (editingUser) {
      setUsers(p => p.map(u => u.id === editingUser.id ? { ...u, ...newUser } : u));
      toast.success('Usuario actualizado');
    } else {
      setUsers(p => [...p, newUser]);
      toast.success('Usuario creado');
    }
    setShowUserDialog(false);
    notifyLocalChange('users_changed', { self: true });

    try {
      if (editingUser) {
        const res = await api.put(`/users/${editingUser.id}`, payload);
        if (res.data?.id) {
          setUsers(p => p.map(u => u.id === editingUser.id ? res.data : u));
        }
      } else {
        const res = await api.post('/users', { ...payload, password: userForm.password });
        if (res.data?.id) {
          setUsers(p => p.map(u => u.id === tempId ? res.data : u));
        }
      }
    } catch (err) {
      setUsers(prevUsers);
      toast.error(err.response?.data?.detail || 'Error al guardar usuario');
    }
  };
  const toggleUserWhatsappAccess = async (user) => {
    const nextVal = !Boolean(user.whatsapp_access);
    const prevUsers = [...users];
    setUsers(p => p.map(u => u.id === user.id ? { ...u, whatsapp_access: nextVal } : u));
    notifyLocalChange('users_changed', { self: true });
    try {
      const res = await api.patch(`/users/${user.id}/whatsapp-access`, { whatsapp_access: nextVal });
      if (res.data?.id) {
        setUsers(p => p.map(u => u.id === user.id ? res.data : u));
      }
      toast.success(nextVal ? `Acceso al WhatsApp activado para ${user.name}` : `Acceso al WhatsApp desactivado para ${user.name}`);
    } catch (err) {
      setUsers(prevUsers);
      toast.error(err.response?.data?.detail || 'Error al actualizar acceso al WhatsApp');
    }
  };
  const deleteUser = async (id) => {
    const prevUsers = [...users];
    setUsers(p => p.filter(u => u.id !== id));
    toast.success('Eliminado');
    notifyLocalChange('users_changed', { self: true });
    try {
      await api.delete(`/users/${id}`);
    } catch {
      setUsers(prevUsers);
      toast.error('Error al eliminar usuario');
    }
  };

  const updateUserPhoto = async (userId, file) => {
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) { toast.error('Imagen muy grande (max 6 MB)'); return; }
    try {
      const dataUrl = await fileToCompressedDataUrl(file, 240, 0.85);
      await api.put(`/users/${userId}`, { photo_data_url: dataUrl });
      toast.success('Foto actualizada');
      loadAll();
      if (authUser?.id === userId) await refreshUser();
    } catch { toast.error('No se pudo subir la foto'); }
  };
  const clearUserPhoto = async (userId) => {
    try {
      await api.put(`/users/${userId}`, { photo_data_url: '' });
      toast.success('Foto eliminada');
      loadAll();
      if (authUser?.id === userId) await refreshUser();
    } catch { toast.error('Error'); }
  };

  // Client actions
  const openClientHistory = async (client) => {
    setSelectedClient(client); setClientHistory([]); setShowClientDialog(true); setLoadingHistory(true);
    try { setClientHistory((await api.get(`/customers/${client.id}/orders`)).data); } catch { setClientHistory([]); }
    setLoadingHistory(false);
  };
  const deleteClient = async (clientId) => {
    if (!window.confirm('Eliminar este cliente y todos sus pedidos?')) return;
    const prevStats = clientStats;
    if (clientStats && clientStats.customers) {
      setClientStats(p => p ? {
        ...p,
        customers: (p.customers || []).filter(c => c.id !== clientId),
        total_customers: Math.max(0, (p.total_customers || 1) - 1)
      } : p);
    }
    toast.success('Cliente eliminado');
    setShowClientDialog(false);

    try {
      await api.delete(`/customers/${clientId}`);
      notifyLocalChange('customers_changed');
      notifyLocalChange('orders_changed');
      loadClientStats();
    } catch (err) {
      setClientStats(prevStats);
      toast.error(err.response?.data?.detail || 'Error al eliminar cliente');
    }
  };

  // Customer create/edit
  const openCreateCustomer = () => {
    setEditingCustomer(null);
    setCustomerForm({ name: '', prefix: '+58', phone: '', gender: null });
    setShowCustomerForm(true);
  };
  const openEditCustomer = (c) => {
    const phone = c.phone || '';
    const match = phone.match(/^(\+\d{1,3})(.*)/);
    setEditingCustomer(c);
    setCustomerForm({
      name: c.name,
      prefix: match ? match[1] : '+58',
      phone: match ? match[2] : phone,
      gender: c.gender || null,
    });
    setShowCustomerForm(true);
    setShowClientDialog(false);
  };
  const saveCustomer = async () => {
    if (!customerForm.name || !customerForm.phone) { toast.error('Completa nombre y telefono'); return; }
    const fullPhone = `${customerForm.prefix}${customerForm.phone}`;
    const prevStats = clientStats;
    const tempId = editingCustomer ? editingCustomer.id : `temp_${Date.now()}`;
    const newCust = {
      id: tempId,
      name: customerForm.name,
      phone: fullPhone,
      gender: customerForm.gender,
      total_orders: editingCustomer?.total_orders || 0,
      total_spent: editingCustomer?.total_spent || 0
    };

    // 0ms Optimistic UI update
    if (clientStats && clientStats.customers) {
      if (editingCustomer) {
        setClientStats(p => p ? {
          ...p,
          customers: (p.customers || []).map(c => c.id === editingCustomer.id ? { ...c, ...newCust } : c)
        } : p);
        toast.success('Cliente actualizado');
      } else {
        setClientStats(p => p ? {
          ...p,
          customers: [newCust, ...(p.customers || []).filter(c => c.id !== tempId)],
          total_customers: (p.total_customers || 0) + 1
        } : p);
        toast.success('Cliente creado');
      }
    }
    setShowCustomerForm(false);

    try {
      if (editingCustomer) {
        await api.put(`/customers/${editingCustomer.id}`, { name: customerForm.name, phone: fullPhone, gender: customerForm.gender });
      } else {
        const { data } = await api.post('/customers', { name: customerForm.name, phone: fullPhone, gender: customerForm.gender });
        if (data && data.id) {
          setClientStats(p => p ? {
            ...p,
            customers: (p.customers || []).map(c => c.id === tempId ? { ...c, ...data } : c)
          } : p);
        }
      }
      notifyLocalChange('customers_changed', { self: true });
      loadClientStats();
    } catch (err) {
      setClientStats(prevStats);
      toast.error(err.response?.data?.detail || 'Error al guardar cliente');
    }
  };

  const cancelOrder = async (orderId) => {
    const prevOrder = orders.find(o => o.id === orderId);
    applyOptimisticOrderUpdate(orderId, { status: 'cancelado' });
    notifyLocalChange('orders_changed', { self: true });
    toast.success('Pedido cancelado');
    try {
      const res = await api.patch(`/orders/${orderId}/status`, { status: 'cancelado' });
      if (res.data?.deleted) {
        pendingOptimisticOrdersRef.current.set(orderId, { deleted: true, timestamp: Date.now() });
        setOrders(p => p.filter(o => o.id !== orderId));
        setLocalCache('admin_orders', (getLocalCache('admin_orders') || []).filter(o => o.id !== orderId));
        notifyLocalChange('customers_changed', { self: true });
      }
    } catch (err) {
      clearOptimisticOrderUpdate(orderId);
      if (prevOrder) setOrders(p => p.map(o => o.id === orderId ? prevOrder : o));
      toast.error(err.response?.data?.detail || 'Error al cancelar');
    }
  };

  const togglePrepared = async (orderId, prepared) => {
    // Optimistic update for instant UI feedback
    const target = orders.find(o => o.id === orderId);
    applyOptimisticOrderUpdate(orderId, { prepared, prepared_by_name: prepared ? (target?.prepared_by_name || 'Admin') : null });
    notifyLocalChange('orders_changed', { self: true });
    try {
      const res = await api.patch(`/orders/${orderId}/prepared`, { prepared });
      // Sync server fields (prepared_by_name, prepared_at)
      if (res.data) {
        applyOptimisticOrderUpdate(orderId, { ...res.data });
      }
    } catch (err) {
      clearOptimisticOrderUpdate(orderId);
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, prepared: !prepared } : o));
      toast.error(err.response?.data?.detail || 'Error');
    }
  };

  const toggleWaitNotice = async (orderId, currentVal) => {
    const nextVal = !currentVal;
    applyOptimisticOrderUpdate(orderId, { wait_for_notice: nextVal });
    notifyLocalChange('orders_changed', { self: true });
    try {
      const res = await api.patch(`/orders/${orderId}/toggle-wait-notice`, { wait_for_notice: nextVal });
      if (res.data) {
        applyOptimisticOrderUpdate(orderId, { ...res.data });
      }
      toast.success(nextVal ? 'Pedido marcado como esperar aviso' : 'Esperar aviso desactivado');
    } catch (err) {
      clearOptimisticOrderUpdate(orderId);
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, wait_for_notice: currentVal } : o));
      toast.error(err.response?.data?.detail || 'Error cambiando estado');
    }
  };

  // Password-gated permanent deletion
  const [deletingOrderId, setDeletingOrderId] = useState(null);
  const confirmDeleteOrder = async () => {
    if (!deletingOrderId) return;
    const targetId = deletingOrderId;
    const targetOrder = orders.find(o => o.id === targetId);

    pendingOptimisticOrdersRef.current.set(targetId, { deleted: true, timestamp: Date.now() });
    setOrders(p => (Array.isArray(p) ? p : []).filter(o => o.id !== targetId));
    setLocalCache('admin_orders', (getLocalCache('admin_orders') || []).filter(o => o.id !== targetId));
    notifyLocalChange('orders_changed', { order_id: targetId, action: 'delete', self: true });
    setDeletingOrderId(null);
    toast.success('Pedido eliminado');

    (async () => {
      try {
        await api.delete(`/orders/${targetId}`);
      } catch (err) {
        console.error('Error deleting order:', err);
        clearOptimisticOrderUpdate(targetId);
        if (targetOrder) setOrders(p => [targetOrder, ...p.filter(o => o.id !== targetId)]);
        toast.error(err.response?.data?.detail || 'Error al eliminar pedido del servidor');
      }
    })();
  };

  // Edit order
  const [editingOrder, setEditingOrder] = useState(null);

  // Unassign delivery (return to "Disponibles" pool)
  const unassignDelivery = async (orderId) => {
    const targetOrder = orders.find(o => o.id === orderId);
    const newStatus = targetOrder?.status === 'en_camino' ? 'pendiente' : targetOrder?.status;
    const patch = { delivery_id: null, delivery_name: null, delivery_photo_url: null, status: newStatus };
    applyOptimisticOrderUpdate(orderId, patch);
    notifyLocalChange('orders_changed', { self: true });
    toast.success('Pedido devuelto a Disponibles');

    try {
      await api.post(`/orders/${orderId}/unassign-delivery`);
    } catch (err) {
      clearOptimisticOrderUpdate(orderId);
      if (targetOrder) setOrders(p => p.map(o => o.id === orderId ? targetOrder : o));
      toast.error(err.response?.data?.detail || 'Error');
    }
  };

  // Assign / reassign a delivery user on a pending order
  const assignDelivery = async (orderId, deliveryId) => {
    const targetOrder = orders.find(o => o.id === orderId);
    const delUser = users.find(u => u.id === deliveryId);
    const newStatus = targetOrder?.status === 'en_camino' ? 'pendiente' : targetOrder?.status;
    const patch = { delivery_id: deliveryId, delivery_name: delUser?.name || 'Delivery', delivery_photo_url: delUser?.photo_data_url || null, status: newStatus };
    applyOptimisticOrderUpdate(orderId, patch);
    notifyLocalChange('orders_changed', { self: true });
    toast.success('Delivery asignado');

    try {
      await api.post(`/orders/${orderId}/assign-delivery`, { delivery_id: deliveryId });
    } catch (err) {
      clearOptimisticOrderUpdate(orderId);
      if (targetOrder) setOrders(p => p.map(o => o.id === orderId ? targetOrder : o));
      toast.error(err.response?.data?.detail || 'Error al asignar');
    }
  };

  const handleSelectDeliveryWithAnim = (orderId, deliveryId) => {
    if (selectingDeliveryTarget) return;
    setSelectingDeliveryTarget({ orderId, deliveryId });
    setTimeout(() => {
      setOpenAssignPopoverId(null);
      setSelectingDeliveryTarget(null);
      assignDelivery(orderId, deliveryId);
      setJustAssignedOrderId(orderId);
      setTimeout(() => {
        setJustAssignedOrderId((prev) => (prev === orderId ? null : prev));
      }, 650);
    }, 180);
  };

  const handleUnassignDeliveryWithAnim = (orderId) => {
    if (selectingDeliveryTarget) return;
    setSelectingDeliveryTarget({ orderId, deliveryId: '__unassign__' });
    setTimeout(() => {
      setOpenAssignPopoverId(null);
      setSelectingDeliveryTarget(null);
      unassignDelivery(orderId);
      setJustAssignedOrderId(orderId);
      setTimeout(() => {
        setJustAssignedOrderId((prev) => (prev === orderId ? null : prev));
      }, 650);
    }, 160);
  };

  const formatDate = (iso) => formatCaracasDateTime(iso);

  const formatOrderDateTime = (iso) => {
    if (!iso) return null;
    const parts = formatCaracasDateTime(iso, { multiline: true });
    if (!parts) return null;
    return (
      <div className="leading-tight">
        <p className="whitespace-nowrap text-[10px] text-[#78686C]">{parts.dateStr}</p>
        <p className="whitespace-nowrap text-[11.5px] font-semibold text-[#501122] mt-0.5">{parts.timeStr}</p>
      </div>
    );
  };

  const allPossibleNavItems = [
    { id: 'resumen', icon: LayoutDashboard, label: 'Resumen' },
    { id: 'pedidos', icon: ShoppingBag, label: 'Pedidos' },
    { id: 'nuevo-pedido', icon: PlusCircle, label: 'Nuevo' },
    { id: 'finanzas', icon: Wallet, label: 'Finanzas' },
    { id: 'clientes', icon: UserCheck, label: 'Clientes' },
    { id: 'produccion', icon: Factory, label: 'Producción' },
    { id: 'formulas', icon: Calculator, label: 'Fórmulas' },
    { id: 'config', icon: Settings, label: 'Config' },
  ];

  const navItems = useMemo(() => {
    if (isAdmin) {
      return allPossibleNavItems;
    }
    return allPossibleNavItems.filter(item => item.id !== 'config' && userAllowedPanels.includes(item.id));
  }, [isAdmin, userAllowedPanels]);

  const configTabs = [
    { id: 'general', icon: Settings, label: 'General' },
    { id: 'web-ventas', icon: Globe, label: 'Web de ventas' },
    { id: 'mapa', icon: MapPin, label: 'Mapa' },
    { id: 'equipo', icon: Users, label: 'Equipo' },
    { id: 'widgets', icon: Code2, label: 'Widgets' },
    { id: 'bancos', icon: Landmark, label: 'Bancos' },
  ];

  const filteredClients = clientStats?.customers || [];

  const displayClients = useMemo(() => {
    if (!selectedOrderBucket) return filteredClients;
    if (selectedOrderBucket === '10+') {
      return filteredClients.filter(c => (c.order_count || 0) > 10);
    }
    const minThreshold = Number(selectedOrderBucket);
    return filteredClients.filter(c => (c.order_count || 0) >= minThreshold);
  }, [filteredClients, selectedOrderBucket]);

  const getBucketCount = useCallback((key) => {
    if (clientStats?.order_buckets && typeof clientStats.order_buckets[key] === 'number') {
      return clientStats.order_buckets[key];
    }
    const allList = clientStats?.customers || [];
    if (key === '10+') {
      return allList.filter(c => (c.order_count || 0) > 10).length;
    }
    const minThreshold = Number(key);
    return allList.filter(c => (c.order_count || 0) >= minThreshold).length;
  }, [clientStats]);

  // Memoized derived collections to avoid re-filtering on every render
  const safeOrdersList = Array.isArray(orders) ? orders : [];
  const unpaidOrders = useMemo(() => safeOrdersList.filter(o => o.status === 'sin_pagar'), [safeOrdersList]);
  const pendingPickups = useMemo(() => safeOrdersList.filter(o => o.order_type === 'pickup' && o.status === 'pendiente'), [safeOrdersList]);
  const availableFlavors = useMemo(() => flavors.filter(f => f.available), [flavors]);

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

  // Orden por prioridades en Pedidos + animación FLIP estilo /mapaentregas
  const ordersForList = useMemo(() => {
    const filtered = safeOrdersList.filter(o => {
      if (o.status === 'sin_pagar') return false;

      const isAllStatus = !statusFilter || statusFilter.includes('all') || statusFilter.length === 0;
      if (!isAllStatus && !statusFilter.includes(o.status)) return false;

      if (typeFilter && typeFilter !== 'all' && o.order_type !== typeFilter) return false;

      const isAllTime = !timeFilter || timeFilter.includes('all') || timeFilter.length === 0;
      if (!isAllTime) {
        const isToday = isOrderToday(o);
        const isFuture = isOrderFuture(o);
        const matchToday = timeFilter.includes('hoy') && isToday;
        const matchFuture = timeFilter.includes('futuros') && isFuture;
        if (!matchToday && !matchFuture) return false;
      }

      return true;
    });

    const nowMs = Date.now();
    return [...filtered].sort((a, b) => compareOrdersByPriority(a, b, nowMs));
  }, [safeOrdersList, statusFilter, timeFilter, typeFilter]);

  const visibleOrdersForList = useMemo(() => {
    return ordersForList.slice(0, pedidosLimit);
  }, [ordersForList, pedidosLimit]);

  const orderCardElementsRef = useRef(new Map());
  const orderStatusBadgeElementsRef = useRef(new Map());
  const orderDateTimeElementsRef = useRef(new Map());
  const orderAssignCircleElementsRef = useRef(new Map());
  const orderActionBtnsElementsRef = useRef(new Map());
  const orderWaitBtnElementsRef = useRef(new Map());
  const orderPrevRectsRef = useRef(new Map());
  const orderPrevStatusMapRef = useRef(new Map());
  const orderPrevWaitNoticeMapRef = useRef(new Map());
  const orderPrevDateTimeLeftMapRef = useRef(new Map());
  const orderPrevActionLeftMapRef = useRef(new Map());
  const orderAnimInitializedRef = useRef(false);
  const orderLastFilterSigRef = useRef('');
  const orderHighlightTimersRef = useRef(new Map());
  const [orderCardHighlights, setOrderCardHighlights] = useState({});

  useEffect(() => {
    const timersMap = orderHighlightTimersRef.current;
    return () => {
      timersMap.forEach(t => clearTimeout(t));
      timersMap.clear();
    };
  }, []);

  const registerOrderCardRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      orderCardElementsRef.current.set(key, el);
    } else {
      orderCardElementsRef.current.delete(key);
    }
  }, []);

  const registerOrderStatusBadgeRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      orderStatusBadgeElementsRef.current.set(key, el);
    } else {
      orderStatusBadgeElementsRef.current.delete(key);
    }
  }, []);

  const registerOrderDateTimeRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      orderDateTimeElementsRef.current.set(key, el);
    } else {
      orderDateTimeElementsRef.current.delete(key);
    }
  }, []);

  const registerOrderAssignCircleRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      orderAssignCircleElementsRef.current.set(key, el);
    } else {
      orderAssignCircleElementsRef.current.delete(key);
    }
  }, []);

  const registerOrderActionBtnsRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      orderActionBtnsElementsRef.current.set(key, el);
    } else {
      orderActionBtnsElementsRef.current.delete(key);
    }
  }, []);

  const registerOrderWaitBtnRef = useCallback((orderId, el) => {
    const key = String(orderId);
    if (el) {
      orderWaitBtnElementsRef.current.set(key, el);
    } else {
      orderWaitBtnElementsRef.current.delete(key);
    }
  }, []);

  useLayoutEffect(() => {
    const filterSig = `${activeSection}|${(statusFilter || []).join(',')}|${(timeFilter || []).join(',')}|${typeFilter}|${pedidosLimit}`;

    if (activeSection !== 'pedidos') {
      orderAnimInitializedRef.current = false;
      orderPrevRectsRef.current = new Map();
      orderPrevStatusMapRef.current = new Map();
      orderPrevWaitNoticeMapRef.current = new Map();
      orderPrevDateTimeLeftMapRef.current = new Map();
      orderPrevActionLeftMapRef.current = new Map();
      orderLastFilterSigRef.current = filterSig;
      return;
    }

    const currentRects = new Map();
    const currentStatuses = new Map();
    const currentWaitNotices = new Map();
    const currentDateTimeLefts = new Map();
    const currentActionLefts = new Map();

    visibleOrdersForList.forEach(o => {
      const idStr = String(o.id);
      currentStatuses.set(idStr, o.status);
      currentWaitNotices.set(idStr, Boolean(o.wait_for_notice && o.order_type === 'delivery'));
      const el = orderCardElementsRef.current.get(idStr);
      if (el) {
        currentRects.set(idStr, el.getBoundingClientRect());
      }
      const dtEl = orderDateTimeElementsRef.current.get(idStr);
      if (dtEl) {
        currentDateTimeLefts.set(idStr, dtEl.getBoundingClientRect().left);
      }
      const actEl = orderActionBtnsElementsRef.current.get(idStr);
      if (actEl) {
        currentActionLefts.set(idStr, actEl.getBoundingClientRect().left);
      }
    });

    ordersForList.forEach(o => {
      const idStr = String(o.id);
      currentStatuses.set(idStr, o.status);
      currentWaitNotices.set(idStr, Boolean(o.wait_for_notice && o.order_type === 'delivery'));
    });

    if (!orderAnimInitializedRef.current || orderLastFilterSigRef.current !== filterSig) {
      orderLastFilterSigRef.current = filterSig;
      if (visibleOrdersForList.length > 0 || safeOrdersList.length > 0) {
        orderAnimInitializedRef.current = true;
        orderPrevRectsRef.current = currentRects;
        orderPrevStatusMapRef.current = currentStatuses;
        orderPrevWaitNoticeMapRef.current = currentWaitNotices;
        orderPrevDateTimeLeftMapRef.current = currentDateTimeLefts;
        orderPrevActionLeftMapRef.current = currentActionLefts;
      }
      return;
    }

    const newHighlights = {};
    const springEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';

    visibleOrdersForList.forEach(o => {
      const idStr = String(o.id);
      const el = orderCardElementsRef.current.get(idStr);
      const nextRect = currentRects.get(idStr);
      if (!el || !nextRect || typeof el.animate !== 'function') return;

      if (typeof el.getAnimations === 'function') {
        el.getAnimations().forEach(a => a.cancel());
      }

      const prevRect = orderPrevRectsRef.current.get(idStr);
      const prevStatus = orderPrevStatusMapRef.current.get(idStr);
      const prevWaitNotice = orderPrevWaitNoticeMapRef.current.get(idStr);
      const nextWaitNotice = currentWaitNotices.get(idStr);

      if (prevStatus) {
        if (prevWaitNotice !== undefined && prevWaitNotice !== nextWaitNotice) {
          const badgeEl = orderStatusBadgeElementsRef.current.get(idStr);
          if (badgeEl && typeof badgeEl.animate === 'function') {
            if (typeof badgeEl.getAnimations === 'function') {
              badgeEl.getAnimations().forEach(a => a.cancel());
            }
            badgeEl.animate(
              [
                { opacity: 0.4, transform: 'scale(0.84)' },
                { opacity: 1, transform: 'scale(1.06)', offset: 0.65 },
                { opacity: 1, transform: 'scale(1)' },
              ],
              { duration: 380, easing: springEasing }
            );
          }

          if (prevWaitNotice && !nextWaitNotice) {
            const assignCircleEl = orderAssignCircleElementsRef.current.get(idStr);
            if (assignCircleEl && typeof assignCircleEl.animate === 'function') {
              if (typeof assignCircleEl.getAnimations === 'function') {
                assignCircleEl.getAnimations().forEach(a => a.cancel());
              }
              assignCircleEl.animate(
                [
                  { opacity: 0, transform: 'scale(0.35) translateX(-10px)' },
                  { opacity: 1, transform: 'scale(1.12) translateX(0px)', offset: 0.7 },
                  { opacity: 1, transform: 'scale(1) translateX(0px)' },
                ],
                { duration: 480, easing: springEasing }
              );
            }
          } else if (!prevWaitNotice && nextWaitNotice) {
            const waitBtnEl = orderWaitBtnElementsRef.current.get(idStr);
            if (waitBtnEl && typeof waitBtnEl.animate === 'function') {
              if (typeof waitBtnEl.getAnimations === 'function') {
                waitBtnEl.getAnimations().forEach(a => a.cancel());
              }
              waitBtnEl.animate(
                [
                  { opacity: 0, transform: 'scale(0.35) translateX(8px)' },
                  { opacity: 1, transform: 'scale(1.1) translateX(0px)', offset: 0.7 },
                  { opacity: 1, transform: 'scale(1) translateX(0px)' },
                ],
                { duration: 440, easing: springEasing }
              );
            }
          }
        }

        const dtEl = orderDateTimeElementsRef.current.get(idStr);
        const prevDtLeft = orderPrevDateTimeLeftMapRef.current.get(idStr);
        const nextDtLeft = currentDateTimeLefts.get(idStr);
        if (dtEl && typeof dtEl.animate === 'function' && prevDtLeft !== undefined && nextDtLeft !== undefined) {
          const deltaX = prevDtLeft - nextDtLeft;
          if (Math.abs(deltaX) > 1) {
            if (typeof dtEl.getAnimations === 'function') {
              dtEl.getAnimations().forEach(a => a.cancel());
            }
            dtEl.animate(
              [
                { transform: `translateX(${deltaX}px)` },
                { transform: 'translateX(0px)' },
              ],
              { duration: 460, easing: springEasing }
            );
          }
        }

        const actEl = orderActionBtnsElementsRef.current.get(idStr);
        const prevActLeft = orderPrevActionLeftMapRef.current.get(idStr);
        const nextActLeft = currentActionLefts.get(idStr);
        if (actEl && typeof actEl.animate === 'function' && prevActLeft !== undefined && nextActLeft !== undefined) {
          const deltaX = prevActLeft - nextActLeft;
          if (Math.abs(deltaX) > 1) {
            if (typeof actEl.getAnimations === 'function') {
              actEl.getAnimations().forEach(a => a.cancel());
            }
            actEl.animate(
              [
                { transform: `translateX(${deltaX}px)` },
                { transform: 'translateX(0px)' },
              ],
              { duration: 420, easing: springEasing }
            );
          }
        }
      }

      // 1. Nuevo pedido entrando a la lista
      if (!prevStatus) {
        newHighlights[idStr] = 'new';
        el.animate(
          [
            { opacity: 0, transform: 'translateY(-28px) scale(0.96)' },
            { opacity: 1, transform: 'translateY(2px) scale(1.01)', offset: 0.72 },
            { opacity: 1, transform: 'translateY(0px) scale(1)' },
          ],
          { duration: 560, easing: springEasing }
        );
        return;
      }

      // 2. Pedido pasa a "en_camino" (sube al inicio con resalte azul)
      if (prevStatus !== 'en_camino' && o.status === 'en_camino') {
        newHighlights[idStr] = 'to_en_camino';
        const deltaY = prevRect ? prevRect.top - nextRect.top : 24;
        el.animate(
          [
            { transform: `translateY(${deltaY}px) scale(0.97)` },
            { transform: 'translateY(-3px) scale(1.015)', offset: 0.7 },
            { transform: 'translateY(0px) scale(1)' },
          ],
          { duration: 600, easing: springEasing }
        );
        return;
      }

      // 3. Pedido pasa a "entregado" (baja al grupo de entregados en su orden inicial)
      if (prevStatus !== 'entregado' && o.status === 'entregado') {
        newHighlights[idStr] = 'to_entregado';
        const deltaY = prevRect ? prevRect.top - nextRect.top : -36;
        el.animate(
          [
            { transform: `translateY(${deltaY}px) scale(1.02)` },
            { transform: 'translateY(2px) scale(0.99)', offset: 0.75 },
            { transform: 'translateY(0px) scale(1)' },
          ],
          { duration: 600, easing: springEasing }
        );
        return;
      }

      // 4. Tarjeta existente que cambia de posición por reordenamiento de prioridades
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

    orderPrevRectsRef.current = currentRects;
    orderPrevStatusMapRef.current = currentStatuses;
    orderPrevWaitNoticeMapRef.current = currentWaitNotices;
    orderPrevDateTimeLeftMapRef.current = currentDateTimeLefts;
    orderPrevActionLeftMapRef.current = currentActionLefts;

    if (Object.keys(newHighlights).length > 0) {
      setOrderCardHighlights(prev => ({ ...prev, ...newHighlights }));
      Object.keys(newHighlights).forEach((k) => {
        const prevTimer = orderHighlightTimersRef.current.get(k);
        if (prevTimer) clearTimeout(prevTimer);
        const timer = setTimeout(() => {
          orderHighlightTimersRef.current.delete(k);
          setOrderCardHighlights(prev => {
            if (!prev[k]) return prev;
            const copy = { ...prev };
            delete copy[k];
            return copy;
          });
        }, 1800);
        orderHighlightTimersRef.current.set(k, timer);
      });
    }
  }, [visibleOrdersForList, ordersForList, safeOrdersList.length, activeSection, statusFilter, timeFilter, typeFilter, pedidosLimit]);

  // Accordion & carousel state for pending online orders
  const [unpaidAccordionOpen, setUnpaidAccordionOpen] = useState(false);
  const unpaidCarouselRef = useRef(null);
  const [canScrollUnpaidLeft, setCanScrollUnpaidLeft] = useState(false);
  const [canScrollUnpaidRight, setCanScrollUnpaidRight] = useState(false);

  const updateUnpaidCarouselScroll = useCallback(() => {
    const el = unpaidCarouselRef.current;
    if (!el) {
      setCanScrollUnpaidLeft(false);
      setCanScrollUnpaidRight(false);
      return;
    }
    setCanScrollUnpaidLeft(el.scrollLeft > 4);
    setCanScrollUnpaidRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    if (unpaidAccordionOpen) {
      const t = setTimeout(updateUnpaidCarouselScroll, 60);
      window.addEventListener('resize', updateUnpaidCarouselScroll);
      return () => {
        clearTimeout(t);
        window.removeEventListener('resize', updateUnpaidCarouselScroll);
      };
    }
  }, [unpaidAccordionOpen, unpaidOrders.length, updateUnpaidCarouselScroll]);

  // Auto-abrir la sección de pedidos por aprobar cuando llega un nuevo pedido online
  useEffect(() => {
    const onNewOnline = () => {
      setUnpaidAccordionOpen(true);
    };
    window.addEventListener('lubos:new_online_order', onNewOnline);
    return () => window.removeEventListener('lubos:new_online_order', onNewOnline);
  }, []);

  const scrollUnpaidCarousel = (dir) => {
    const el = unpaidCarouselRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 350, behavior: 'smooth' });
    setTimeout(updateUnpaidCarouselScroll, 320);
  };

  return (
    <div className="pb-20 md:pb-6 md:pl-[4.5rem]">
      <Sidebar items={navItems} activeId={activeSection} onSelect={setActiveSection} testIdPrefix="admin-tab" />
      <div className="min-w-0 space-y-5">

      {/* RESUMEN - PANEL DE ANÁLISIS MAESTRO */}
      {activeSection === 'resumen' && (
        <div className="space-y-6" data-testid="master-analytics-panel">
          {/* Header & Filter Bar */}
          <div className="bg-white rounded-[1.8rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-heading text-2xl text-[#501122]">Panel de Análisis Maestro</h2>
                  <span className="bg-[#3F634A]/10 text-[#3F634A] text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider">
                    Visión 360°
                  </span>
                </div>
                <p className="text-xs text-[#78686C] mt-0.5">Métricas en tiempo real, ingresos, productos, horas pico y logística</p>
              </div>

              <div className="flex items-center gap-2">
                <Button onClick={exportReport} variant="outline" className="border-[#501122]/15 text-[#501122] hover:bg-[#501122]/5 rounded-full h-9 px-4 text-xs font-semibold" data-testid="export-btn">
                  <Download className="h-3.5 w-3.5 mr-1.5" />Exportar CSV
                </Button>
                <Button onClick={triggerImportClick} disabled={isImporting} variant="outline" className="border-[#3F634A]/15 text-[#3F634A] hover:bg-[#3F634A]/5 rounded-full h-9 px-4 text-xs font-semibold" data-testid="import-btn">
                  {isImporting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Upload className="h-3.5 w-3.5 mr-1.5" />}
                  Importar CSV
                </Button>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleCsvImport}
                  accept=".csv"
                  className="hidden"
                />
                <Button onClick={loadReport} variant="outline" className="border-[#501122]/15 text-[#501122] hover:bg-[#501122]/5 rounded-full h-9 px-3 text-xs" data-testid="report-refresh-btn">
                  {loadingReport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>

            {/* Presets & Custom Date Range */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#501122]/5">
              <div className="flex gap-1 bg-[#F0E4D8] rounded-full p-1 flex-wrap">
                {[
                  { id: 'today', label: 'Hoy' },
                  { id: 'yesterday', label: 'Ayer' },
                  { id: 'last7', label: 'Últimos 7 días' },
                  { id: 'this_week', label: 'Semana' },
                  { id: 'last_week', label: 'Semana pasada' },
                  { id: 'this_month', label: 'Mes Actual' },
                  { id: 'last_month', label: 'Mes Anterior' },
                  { id: 'custom', label: 'Personalizado' },
                ].map(p => (
                  <button key={p.id} onClick={() => setReportPreset(p.id)} data-testid={`report-preset-${p.id}`}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all duration-300 ${reportPreset === p.id ? 'bg-[#501122] text-white shadow-sm' : 'text-[#78686C] hover:text-[#501122]'}`}>
                    {p.label}
                  </button>
                ))}
              </div>

              {reportPreset === 'custom' && (
                <div className="flex flex-wrap items-center gap-2 bg-[#FAF6F0] border border-[#501122]/10 rounded-2xl px-3 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#78686C] flex items-center gap-1">
                      <CalendarDays className="h-3.5 w-3.5 text-[#501122]" /> Desde:
                    </span>
                    <input
                      type="date"
                      value={formatDateToYYYYMMDD(reportDateFrom)}
                      onChange={(e) => setReportDateFrom(e.target.value)}
                      data-testid="report-from-btn"
                      className="bg-white border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/20"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#78686C]">Hasta:</span>
                    <input
                      type="date"
                      value={formatDateToYYYYMMDD(reportDateTo)}
                      onChange={(e) => setReportDateTo(e.target.value)}
                      data-testid="report-to-btn"
                      className="bg-white border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/20"
                    />
                  </div>
                  <Button
                    onClick={loadReport}
                    disabled={loadingReport}
                    className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-full h-7 px-3.5 text-xs font-semibold"
                    data-testid="report-apply-btn"
                  >
                    {loadingReport ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Aplicar'}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {report && (
            <>
              {/* Primary KPI Grid (Top 3 Cards) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* 1. Total Revenue Card with Breakdown */}
                <div className={`bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="kpi-revenue-card">
                  {loadingReport ? (
                    <div className="space-y-4 py-1">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#501122]/5 shrink-0"></div>
                        <div className="space-y-2 flex-1">
                          <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                          <div className="h-6 bg-[#501122]/10 rounded w-3/4"></div>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#501122]/5">
                        <div className="h-12 bg-[#501122]/5 rounded-xl"></div>
                        <div className="h-12 bg-[#501122]/5 rounded-xl"></div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#3F634A] flex items-center justify-center shrink-0">
                          <DollarSign className="h-5 w-5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Ingresos Totales</p>
                          <p className="font-heading text-2xl text-[#501122] font-bold" data-testid="kpi-total-revenue">{formatUSD(report.summary.total_revenue)}</p>
                          <p className="text-[10px] text-[#78686C] font-medium">{formatVES(report.summary.total_revenue, rate)}</p>
                        </div>
                      </div>
                      {(() => {
                        const driverPct = settings.delivery_driver_pct ?? 85;
                        const companyPct = 100 - driverPct;
                        const delRev = report.summary.delivery_revenue || 0;
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#501122]/5">
                            <div className="bg-[#C27A29]/10 rounded-xl p-2.5 text-center">
                              <p className="text-[9px] uppercase font-bold text-[#C27A29]">Venta Productos</p>
                              <p className="font-heading text-sm text-[#501122] font-bold">{formatUSD(report.summary.product_revenue || 0)}</p>
                            </div>
                            <div className="bg-[#3F634A]/10 rounded-xl p-2.5 text-center space-y-1">
                              <p className="text-[9px] uppercase font-bold text-[#3F634A]">Cobro Delivery Total</p>
                              <p className="font-heading text-sm text-[#501122] font-bold">{formatUSD(delRev)}</p>
                              <div className="flex justify-around items-center text-[10px] pt-1 border-t border-[#3F634A]/15 font-semibold">
                                <span className="text-[#3F634A]">Repartidores ({driverPct}%): <b>{formatUSD(delRev * (driverPct / 100))}</b></span>
                                <span className="text-[#501122]">Empresa ({companyPct}%): <b>{formatUSD(delRev * (companyPct / 100))}</b></span>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>

                {/* 2. Total Orders & Success Rate */}
                <div className={`bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="kpi-orders-card">
                  {loadingReport ? (
                    <div className="space-y-4 py-1">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#501122]/5 shrink-0"></div>
                        <div className="space-y-2 flex-1">
                          <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                          <div className="h-6 bg-[#501122]/10 rounded w-3/4"></div>
                        </div>
                      </div>
                      <div className="h-8 bg-[#501122]/5 rounded-xl pt-2 border-t border-[#501122]/5"></div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#501122] flex items-center justify-center shrink-0">
                          <Package className="h-5 w-5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Volumen de Pedidos</p>
                          <p className="font-heading text-2xl text-[#501122] font-bold">{report.summary.total_orders} <span className="text-xs font-normal text-[#78686C]">pedidos</span></p>
                          <p className="text-[10px] text-[#3F634A] font-semibold">{report.summary.total_delivered} entregados con éxito</p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs pt-2 border-t border-[#501122]/5">
                        <span className="text-[#78686C]">Cancelaciones: <b className="text-red-600">{report.summary.total_cancelled} ({report.summary.cancellation_rate}%)</b></span>
                        <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          {(100 - (report.summary.cancellation_rate || 0)).toFixed(0)}% Efectivo
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* 3. Ticket Promedio */}
                <div className={`bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="kpi-ticket-card">
                  {loadingReport ? (
                    <div className="space-y-4 py-1">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#501122]/5 shrink-0"></div>
                        <div className="space-y-2 flex-1">
                          <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                          <div className="h-6 bg-[#501122]/10 rounded w-3/4"></div>
                        </div>
                      </div>
                      <div className="h-8 bg-[#501122]/5 rounded-xl pt-2 border-t border-[#501122]/5"></div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#C27A29] flex items-center justify-center shrink-0">
                          <Target className="h-5 w-5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Ticket Promedio</p>
                          <p className="font-heading text-2xl text-[#501122] font-bold">{formatUSD(report.summary.avg_ticket)}</p>
                          <p className="text-[10px] text-[#78686C]">{formatVES(report.summary.avg_ticket, rate)} por venta</p>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-[#501122]/5 text-center">
                        <p className="text-[10px] text-[#78686C]">Promedio calculado sobre pedidos completados</p>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Cuadro Unificado: Métricas y Embudo de la Web de Clientes */}
              <div
                className={`bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-5 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}
                data-testid="customer-pages-visits-card"
              >
                {loadingReport ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="space-y-2 flex-1">
                        <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                        <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                      </div>
                      <div className="h-9 w-64 bg-[#501122]/5 rounded-2xl"></div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div className="h-28 bg-[#501122]/5 rounded-xl"></div>
                      <div className="h-28 bg-[#501122]/5 rounded-xl"></div>
                      <div className="h-28 bg-[#501122]/5 rounded-xl"></div>
                      <div className="h-28 bg-[#501122]/5 rounded-xl"></div>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const salesVisits = Number(report.page_visits?.sales_visits ?? report.summary?.sales_visits ?? 0);
                    const trackingVisits = Number(report.page_visits?.tracking_visits ?? report.summary?.tracking_visits ?? 0);
                    const totalVisits = salesVisits + trackingVisits;
                    const salesPct = totalVisits > 0 ? Math.round((salesVisits / totalVisits) * 100) : 0;
                    const trackingPct = totalVisits > 0 ? Math.max(0, 100 - salesPct) : 0;

                    const webOrdersCount = Number(
                      report.page_visits?.web_orders ??
                      report.summary?.web_orders_count ??
                      (reportPreset === 'today' ? orders.filter(o => isWebOrder(o)).length : 0)
                    );
                    const webOrdersRevenue = Number(
                      report.page_visits?.web_orders_revenue ??
                      report.summary?.web_orders_revenue ??
                      0
                    );

                    // Embudo de conversión en la web (5 etapas)
                    const rawCartStarted = Number(report.page_visits?.cart_started ?? report.summary?.cart_started ?? 0);
                    const rawDetailsReached = Number(report.page_visits?.details_reached ?? report.summary?.details_reached ?? 0);
                    const rawPaymentReached = Number(report.page_visits?.payment_reached ?? report.summary?.payment_reached ?? 0);

                    // Garantiza consistencia lógica entre etapas sucesivas
                    const cartStarted = Math.max(rawCartStarted, rawDetailsReached, rawPaymentReached, webOrdersCount);
                    const detailsReached = Math.max(rawDetailsReached, rawPaymentReached, webOrdersCount);
                    const paymentReached = Math.max(rawPaymentReached, webOrdersCount);

                    const conversionRate = salesVisits > 0 ? Math.round((webOrdersCount / salesVisits) * 100) : 0;
                    const cartRate = salesVisits > 0 ? Math.min(100, Math.round((cartStarted / salesVisits) * 100)) : 0;
                    const detailsRate = salesVisits > 0 ? Math.min(100, Math.round((detailsReached / salesVisits) * 100)) : 0;
                    const paymentRate = salesVisits > 0 ? Math.min(100, Math.round((paymentReached / salesVisits) * 100)) : 0;

                    // Fugas entre etapas
                    const dropBeforeCart = salesVisits > 0 ? Math.max(0, salesVisits - cartStarted) : 0;
                    const dropBeforeDetails = cartStarted > 0 ? Math.max(0, cartStarted - detailsReached) : 0;
                    const dropBeforePayment = detailsReached > 0 ? Math.max(0, detailsReached - paymentReached) : 0;
                    const dropBeforeOrder = paymentReached > 0 ? Math.max(0, paymentReached - webOrdersCount) : 0;

                    const dropBeforeCartPct = salesVisits > 0 ? Math.round((dropBeforeCart / salesVisits) * 100) : 0;
                    const dropBeforeDetailsPct = cartStarted > 0 ? Math.round((dropBeforeDetails / cartStarted) * 100) : 0;
                    const dropBeforePaymentPct = detailsReached > 0 ? Math.round((dropBeforePayment / detailsReached) * 100) : 0;
                    const dropBeforeOrderPct = paymentReached > 0 ? Math.round((dropBeforeOrder / paymentReached) * 100) : 0;

                    return (
                      <>
                        {/* Cabecera del Cuadro: Título y Totales a la Derecha */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#501122]/10">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-[#501122] flex items-center justify-center text-white shrink-0 shadow-sm">
                              <Globe className="h-5 w-5" />
                            </div>
                            <div>
                              <h3 className="font-heading text-lg font-bold text-[#501122]">
                                Métricas y Embudo de la Web
                              </h3>
                              <p className="text-xs text-[#78686C]">
                                Comportamiento de clientes en la tienda online y rastreo · 1 visita por día por dispositivo
                              </p>
                            </div>
                          </div>

                          {/* Totales en la parte derecha: Visitas a Ventas y Visitas a Rastreo */}
                          <div className="flex flex-wrap items-center gap-2">
                            <div
                              className="flex items-center gap-2 bg-[#C27A29]/10 border border-[#C27A29]/20 px-3.5 py-1.5 rounded-2xl shadow-2xs"
                              title="Total de visitas a la página de ventas"
                            >
                              <ShoppingBag className="h-4 w-4 text-[#C27A29]" />
                              <div className="flex items-baseline gap-1.5">
                                <span className="text-xs text-[#C27A29] font-bold">Visitas a Ventas:</span>
                                <span
                                  className="font-heading text-base font-bold text-[#501122] tabular-nums"
                                  data-testid="sales-page-visits-count"
                                >
                                  {salesVisits}
                                </span>
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-2 bg-[#3F634A]/10 border border-[#3F634A]/20 px-3.5 py-1.5 rounded-2xl shadow-2xs"
                              title="Total de visitas a las páginas de rastreo de pedidos"
                            >
                              <MapPin className="h-4 w-4 text-[#3F634A]" />
                              <div className="flex items-baseline gap-1.5">
                                <span className="text-xs text-[#3F634A] font-bold">Visitas a Rastreo:</span>
                                <span
                                  className="font-heading text-base font-bold text-[#501122] tabular-nums"
                                  data-testid="tracking-page-visits-count"
                                >
                                  {trackingVisits}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Los 5 Cuadros del Embudo de Compra */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 relative" data-testid="web-conversion-funnel">
                          {/* Paso 1: Visitaron Tienda */}
                          <div
                            className="bg-white rounded-2xl p-4 border border-[#C27A29]/25 shadow-sm flex flex-col justify-between relative hover:border-[#C27A29]/40 transition-all"
                            data-testid="funnel-step-1"
                          >
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-bold uppercase tracking-wider text-[#C27A29] flex items-center gap-1.5">
                                  <ShoppingBag className="h-4 w-4" />
                                  1. Visitaron Tienda
                                </span>
                                <span className="text-[10px] font-extrabold text-[#C27A29] bg-[#C27A29]/15 px-2.5 py-0.5 rounded-full">
                                  100%
                                </span>
                              </div>
                              <p className="font-heading text-3xl text-[#501122] font-bold tabular-nums">
                                {salesVisits}
                              </p>
                              <p className="text-xs text-[#78686C] mt-0.5">
                                {salesVisits === 1 ? 'visita en la tienda' : 'visitas en la tienda'}
                              </p>
                            </div>
                            <div className="mt-3.5 pt-2.5 border-t border-gray-100 flex items-center justify-between text-xs">
                              <span className="text-[#78686C]">Salieron sin armar:</span>
                              <span className="font-bold text-rose-600 tabular-nums">
                                {dropBeforeCartPct}% ({dropBeforeCart})
                              </span>
                            </div>
                          </div>

                          {/* Paso 2: Armaron Pedido */}
                          <div
                            className="bg-white rounded-2xl p-4 border border-[#C27A29]/25 shadow-sm flex flex-col justify-between relative hover:border-[#C27A29]/40 transition-all"
                            data-testid="funnel-step-2"
                          >
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-bold uppercase tracking-wider text-[#C27A29] flex items-center gap-1.5">
                                  <IceCream2 className="h-4 w-4" />
                                  2. Armaron Pedido
                                </span>
                                <span className="text-[10px] font-extrabold text-[#C27A29] bg-[#C27A29]/15 px-2.5 py-0.5 rounded-full tabular-nums">
                                  {cartRate}%
                                </span>
                              </div>
                              <p className="font-heading text-3xl text-[#501122] font-bold tabular-nums">
                                {cartStarted}
                              </p>
                              <p className="text-xs text-[#78686C] mt-0.5">
                                {cartStarted === 1 ? 'eligió porciones' : 'eligieron porciones'}
                              </p>
                            </div>
                            <div className="mt-3.5 pt-2.5 border-t border-gray-100 flex items-center justify-between text-xs">
                              <span className="text-[#78686C]">Sin poner datos:</span>
                              <span className="font-bold text-rose-600 tabular-nums">
                                {dropBeforeDetailsPct}% ({dropBeforeDetails})
                              </span>
                            </div>
                          </div>

                          {/* Paso 3: Llegaron a los datos */}
                          <div
                            className="bg-white rounded-2xl p-4 border border-[#501122]/20 shadow-sm flex flex-col justify-between relative hover:border-[#501122]/35 transition-all"
                            data-testid="funnel-step-3"
                          >
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-bold uppercase tracking-wider text-[#501122] flex items-center gap-1.5">
                                  <User className="h-4 w-4" />
                                  3. Llegaron a los datos
                                </span>
                                <span className="text-[10px] font-extrabold text-[#501122] bg-[#501122]/15 px-2.5 py-0.5 rounded-full tabular-nums">
                                  {detailsRate}%
                                </span>
                              </div>
                              <p className="font-heading text-3xl text-[#501122] font-bold tabular-nums">
                                {detailsReached}
                              </p>
                              <p className="text-xs text-[#78686C] mt-0.5">
                                pantalla de datos
                              </p>
                            </div>
                            <div className="mt-3.5 pt-2.5 border-t border-gray-100 flex items-center justify-between text-xs">
                              <span className="text-[#78686C]">Antes de pagar:</span>
                              <span className="font-bold text-rose-600 tabular-nums">
                                {dropBeforePaymentPct}% ({dropBeforePayment})
                              </span>
                            </div>
                          </div>

                          {/* Paso 4: Llegaron a Pago */}
                          <div
                            className="bg-white rounded-2xl p-4 border border-[#501122]/20 shadow-sm flex flex-col justify-between relative hover:border-[#501122]/35 transition-all"
                            data-testid="funnel-step-4"
                          >
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-bold uppercase tracking-wider text-[#501122] flex items-center gap-1.5">
                                  <Wallet className="h-4 w-4" />
                                  4. Llegaron a Pago
                                </span>
                                <span className="text-[10px] font-extrabold text-[#501122] bg-[#501122]/15 px-2.5 py-0.5 rounded-full tabular-nums">
                                  {paymentRate}%
                                </span>
                              </div>
                              <p className="font-heading text-3xl text-[#501122] font-bold tabular-nums">
                                {paymentReached}
                              </p>
                              <p className="text-xs text-[#78686C] mt-0.5">
                                pantalla de pago
                              </p>
                            </div>
                            <div className="mt-3.5 pt-2.5 border-t border-gray-100 flex items-center justify-between text-xs">
                              <span className="text-[#78686C]">Sin pagar:</span>
                              <span className="font-bold text-rose-600 tabular-nums">
                                {dropBeforeOrderPct}% ({dropBeforeOrder})
                              </span>
                            </div>
                          </div>

                          {/* Paso 5: Pedidos Hechos */}
                          <div
                            className="bg-[#3F634A]/10 rounded-2xl p-4 border border-[#3F634A]/25 shadow-sm flex flex-col justify-between relative hover:border-[#3F634A]/40 transition-all"
                            data-testid="funnel-step-5"
                          >
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-bold uppercase tracking-wider text-[#3F634A] flex items-center gap-1.5">
                                  <PackageCheck className="h-4 w-4" />
                                  5. Pedidos Hechos
                                </span>
                                <span className="text-[10px] font-extrabold text-[#3F634A] bg-[#3F634A]/20 px-2.5 py-0.5 rounded-full tabular-nums">
                                  {conversionRate}%
                                </span>
                              </div>
                              <p className="font-heading text-3xl text-[#3F634A] font-bold tabular-nums">
                                {webOrdersCount}
                              </p>
                              <p className="text-xs text-[#3F634A] font-bold mt-0.5">
                                {webOrdersRevenue > 0 ? formatUSD(webOrdersRevenue) : `${webOrdersCount} completados`}
                              </p>
                            </div>
                            <div className="mt-3.5 pt-2.5 border-t border-[#3F634A]/15 flex items-center justify-between text-xs">
                              <span className="text-[#3F634A] font-medium">Conversión total:</span>
                              <span className="font-extrabold text-[#3F634A] tabular-nums">
                                {conversionRate}% de visitas
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Barra de Distribución de Tráfico Web */}
                        {totalVisits > 0 && (
                          <div className="pt-2 border-t border-[#501122]/5">
                            <div className="flex justify-between text-xs font-semibold mb-1">
                              <span className="text-[#C27A29]">Página de Ventas ({salesPct}%)</span>
                              <span className="text-[#3F634A]">Páginas de Rastreo ({trackingPct}%)</span>
                            </div>
                            <div className="flex h-2 rounded-full overflow-hidden bg-[#F0E4D8]">
                              <div
                                className="bg-[#C27A29] transition-all duration-500"
                                style={{ width: `${salesPct}%` }}
                                title={`Página de Ventas: ${salesPct}%`}
                              />
                              <div
                                className="bg-[#3F634A] transition-all duration-500"
                                style={{ width: `${trackingPct}%` }}
                                title={`Páginas de Rastreo: ${trackingPct}%`}
                              />
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()
                )}
              </div>

              {/* Full-Width Section: Clientes que Compraron en el Período */}
              <div className={`bg-white rounded-[1.5rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-5 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="kpi-customers-card">
                {loadingReport ? (
                  <div className="space-y-4 py-1">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-[#501122]/5 shrink-0"></div>
                      <div className="space-y-2 flex-1">
                        <div className="h-4 bg-[#501122]/10 rounded w-1/3"></div>
                        <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                      <div className="h-36 bg-[#501122]/5 rounded-2xl"></div>
                      <div className="h-36 bg-[#501122]/5 rounded-2xl"></div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#501122]/10">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-[#501122] flex items-center justify-center text-white shrink-0 shadow-md">
                          <Users className="h-6 w-6" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-heading text-lg font-bold text-[#501122]">Clientes que Compraron en el Período</h3>
                          </div>
                          <p className="text-xs text-[#78686C]">
                            Comportamiento de compra, adquisición de nuevos usuarios y distribución de fidelización
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 bg-[#501122]/5 border border-[#501122]/10 px-4 py-2 rounded-2xl shrink-0">
                        <span className="text-xs text-[#78686C] font-medium">Total Compradores:</span>
                        <span className="font-heading text-xl font-bold text-[#501122]">
                          {report.summary?.total_buyers ?? report.summary?.unique_customers ?? 0}
                        </span>
                        <span className="text-xs text-[#78686C]">
                          ({(report.summary?.agenda_customers ?? ((report.summary?.new_customers || 0) + (report.summary?.repeat_customers || 0)))} agenda + {(report.summary?.tienda_customers ?? report.summary?.tienda_count ?? 0)} tienda)
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Box 1: Captación de Clientes (Nuevos vs Recurrentes vs Tienda) */}
                      {(() => {
                        const totalB = report.summary?.total_buyers ?? report.summary?.unique_customers ?? 0;
                        const newC = report.summary?.new_customers || 0;
                        const repC = report.summary?.repeat_customers || 0;
                        const tienC = report.summary?.tienda_customers ?? report.summary?.tienda_count ?? 0;
                        const pNew = report.summary?.pct_new ?? (totalB > 0 ? Math.round((newC / totalB) * 100) : 0);
                        const pRep = report.summary?.pct_repeat ?? (totalB > 0 ? Math.round((repC / totalB) * 100) : 0);
                        const pTien = report.summary?.pct_tienda ?? (totalB > 0 ? Math.round((tienC / totalB) * 100) : 0);

                        return (
                          <div className="bg-[#501122]/[0.02] border border-[#501122]/10 rounded-2xl p-5 space-y-4">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold uppercase tracking-wider text-[#501122] flex items-center gap-1.5">
                                <Sparkles className="h-4 w-4 text-[#C27A29]" /> Captación y Fidelización
                              </span>
                              <span className="text-[11px] font-medium text-[#78686C]">Filtro Activo</span>
                            </div>

                            {/* Ratio Bar */}
                            {totalB > 0 && (
                              <div className="space-y-1.5">
                                <div className="h-3 w-full bg-[#501122]/10 rounded-full overflow-hidden flex">
                                  <div
                                    className="bg-[#3F634A] h-full transition-all duration-500"
                                    style={{ width: `${pNew}%` }}
                                    title={`Nuevos: ${newC} (${pNew}%)`}
                                  />
                                  <div
                                    className="bg-[#501122] h-full transition-all duration-500"
                                    style={{ width: `${pRep}%` }}
                                    title={`Recurrentes: ${repC} (${pRep}%)`}
                                  />
                                  <div
                                    className="bg-[#C27A29] h-full transition-all duration-500"
                                    style={{ width: `${pTien}%` }}
                                    title={`Tienda: ${tienC} (${pTien}%)`}
                                  />
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#78686C] px-0.5">
                                  <span className="text-[#3F634A] font-semibold flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-[#3F634A]" />
                                    ✨ Nuevos ({pNew}%)
                                  </span>
                                  <span className="text-[#501122] font-semibold flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-[#501122]" />
                                    🔄 Recurrentes ({pRep}%)
                                  </span>
                                  <span className="text-[#C27A29] font-semibold flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-[#C27A29]" />
                                    🏪 Tienda ({pTien}%)
                                  </span>
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              {/* Nuevos */}
                              <div className="bg-white border border-[#3F634A]/30 rounded-xl p-3 space-y-1 shadow-xs flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-bold text-[#3F634A] flex items-center gap-1">
                                    ✨ Nuevos
                                  </p>
                                  <div className="flex items-baseline justify-between mt-1">
                                    <p className="text-xl font-bold text-[#3F634A]" data-testid="new-customers-count">
                                      {newC}
                                    </p>
                                    <span className="text-[11px] font-bold text-[#3F634A] bg-[#3F634A]/10 px-1.5 py-0.5 rounded-md">
                                      {pNew}%
                                    </span>
                                  </div>
                                </div>
                                <p className="text-[10px] text-[#78686C] leading-tight mt-1">
                                  Primera compra en agenda en este período.
                                </p>
                              </div>

                              {/* Recurrentes */}
                              <div className="bg-white border border-[#501122]/20 rounded-xl p-3 space-y-1 shadow-xs flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-bold text-[#501122] flex items-center gap-1">
                                    🔄 Recurrentes
                                  </p>
                                  <div className="flex items-baseline justify-between mt-1">
                                    <p className="text-xl font-bold text-[#501122]" data-testid="recurrents-count">
                                      {repC}
                                    </p>
                                    <span className="text-[11px] font-bold text-white bg-[#501122] px-1.5 py-0.5 rounded-md">
                                      {pRep}%
                                    </span>
                                  </div>
                                </div>
                                <p className="text-[10px] text-[#78686C] leading-tight mt-1">
                                  Fidelizados con compras previas en agenda.
                                </p>
                              </div>

                              {/* Tienda */}
                              <div className="bg-white border border-[#C27A29]/30 rounded-xl p-3 space-y-1 shadow-xs flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-bold text-[#C27A29] flex items-center gap-1">
                                    <Store className="h-3.5 w-3.5" /> Tienda
                                  </p>
                                  <div className="flex items-baseline justify-between mt-1">
                                    <p className="text-xl font-bold text-[#C27A29]" data-testid="tienda-customers-count">
                                      {tienC}
                                    </p>
                                    <span className="text-[11px] font-bold text-[#C27A29] bg-[#C27A29]/10 px-1.5 py-0.5 rounded-md">
                                      {pTien}%
                                    </span>
                                  </div>
                                </div>
                                <p className="text-[10px] text-[#78686C] leading-tight mt-1">
                                  Clientes en tienda física (no van a agenda).
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Box 2: Historial Acumulado de Pedidos con Barras Visuales */}
                      <div className="bg-[#501122]/[0.02] border border-[#501122]/10 rounded-2xl p-5 space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-[#501122] flex items-center gap-1.5">
                            <Package className="h-4 w-4 text-[#501122]" /> Nº Pedidos Acumulados
                          </span>
                          <span className="text-[11px] font-medium text-[#78686C]">Al finalizar período (Agenda)</span>
                        </div>

                        <div className="space-y-3">
                          {/* 1 Pedido */}
                          <div className="space-y-1">
                            <div className="flex justify-between text-xs font-medium">
                              <span className="text-[#501122]">1 Pedido acumulado</span>
                              <span className="font-bold text-[#501122]">
                                {report.summary.customers_1_order || 0} clientes ({report.summary.pct_1_order || 0}%)
                              </span>
                            </div>
                            <div className="h-2 w-full bg-[#501122]/10 rounded-full overflow-hidden">
                              <div
                                className="bg-[#C27A29] h-full rounded-full transition-all duration-500"
                                style={{ width: `${report.summary.pct_1_order || 0}%` }}
                              />
                            </div>
                          </div>

                          {/* 2 Pedidos */}
                          <div className="space-y-1">
                            <div className="flex justify-between text-xs font-medium">
                              <span className="text-[#501122]">2 Pedidos acumulados</span>
                              <span className="font-bold text-[#501122]">
                                {report.summary.customers_2_orders || 0} clientes ({report.summary.pct_2_orders || 0}%)
                              </span>
                            </div>
                            <div className="h-2 w-full bg-[#501122]/10 rounded-full overflow-hidden">
                              <div
                                className="bg-[#4285F4] h-full rounded-full transition-all duration-500"
                                style={{ width: `${report.summary.pct_2_orders || 0}%` }}
                              />
                            </div>
                          </div>

                          {/* 3 Pedidos */}
                          <div className="space-y-1">
                            <div className="flex justify-between text-xs font-medium">
                              <span className="text-[#501122]">3 Pedidos acumulados</span>
                              <span className="font-bold text-[#501122]">
                                {report.summary.customers_3_orders || 0} clientes ({report.summary.pct_3_orders || 0}%)
                              </span>
                            </div>
                            <div className="h-2 w-full bg-[#501122]/10 rounded-full overflow-hidden">
                              <div
                                className="bg-[#3F634A] h-full rounded-full transition-all duration-500"
                                style={{ width: `${report.summary.pct_3_orders || 0}%` }}
                              />
                            </div>
                          </div>

                          {/* 4+ Pedidos */}
                          <div className="space-y-1">
                            <div className="flex justify-between text-xs font-medium">
                              <span className="text-[#501122] font-semibold">4+ Pedidos acumulados (VIP)</span>
                              <span className="font-bold text-[#501122]">
                                {report.summary.customers_4_plus_orders || 0} clientes ({report.summary.pct_4_plus_orders || 0}%)
                              </span>
                            </div>
                            <div className="h-2 w-full bg-[#501122]/10 rounded-full overflow-hidden">
                              <div
                                className="bg-[#501122] h-full rounded-full transition-all duration-500"
                                style={{ width: `${report.summary.pct_4_plus_orders || 0}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Canales de Entrega */}
              <div className="w-full">
                {/* Pickup vs Delivery Card */}
                <div className={`bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="pickup-vs-delivery-card">
                  {loadingReport ? (
                    <div className="space-y-4">
                      {/* Header skeleton */}
                      <div className="space-y-2 mb-3">
                        <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                        <div className="h-3 bg-[#501122]/10 rounded w-1/4"></div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="h-24 bg-[#501122]/5 rounded-2xl"></div>
                        <div className="h-24 bg-[#501122]/5 rounded-2xl"></div>
                        <div className="h-24 bg-[#501122]/5 rounded-2xl"></div>
                      </div>
                      <div className="space-y-2">
                        <div className="flex justify-between">
                          <div className="h-3 bg-[#501122]/10 rounded w-1/4"></div>
                          <div className="h-3 bg-[#501122]/10 rounded w-1/4"></div>
                          <div className="h-3 bg-[#501122]/10 rounded w-1/4"></div>
                        </div>
                        <div className="h-3 bg-[#501122]/5 rounded-full w-full"></div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
                            <ShoppingBag className="h-5 w-5 text-[#C27A29]" />Canales de Entrega (Pickup vs Tienda vs Delivery)
                          </p>
                          <p className="text-xs text-[#78686C]">Distribución de entregas completadas por canal</p>
                        </div>
                      </div>
                      {(() => {
                        const totalEntr = (report.summary.pickup_count || 0) + (report.summary.delivery_count || 0) + (report.summary.tienda_count || 0);
                        const pickPct = totalEntr > 0 ? Math.round((report.summary.pickup_count / totalEntr) * 100) : 0;
                        const tiendaPct = totalEntr > 0 ? Math.round((report.summary.tienda_count / totalEntr) * 100) : 0;
                        const delPct = totalEntr > 0 ? Math.max(0, 100 - pickPct - tiendaPct) : 0;
                        return (
                          <div className="space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div className="bg-[#C27A29]/10 rounded-2xl p-4 border border-[#C27A29]/20" data-testid="pickup-stat">
                                <div className="flex items-center justify-between mb-1.5">
                                  <span className="text-xs font-bold uppercase tracking-wider text-[#C27A29] flex items-center gap-1.5">
                                    <ShoppingBag className="h-4 w-4" />Pickup
                                  </span>
                                  <span className="text-xs font-bold text-[#C27A29] bg-[#C27A29]/15 px-2 py-0.5 rounded-full">{pickPct}%</span>
                                </div>
                                <p className="font-heading text-2xl text-[#501122] font-bold">{report.summary.pickup_count} <span className="text-xs text-[#78686C]">pedidos</span></p>
                                <p className="text-xs font-semibold text-[#501122] mt-1">Total: {formatUSD(report.summary.pickup_revenue || 0)}</p>
                              </div>

                              <div className="bg-emerald-500/10 rounded-2xl p-4 border border-emerald-500/20" data-testid="tienda-stat">
                                <div className="flex items-center justify-between mb-1.5">
                                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                                    <Store className="h-4 w-4" />Tienda
                                  </span>
                                  <span className="text-xs font-bold text-emerald-700 bg-emerald-500/15 px-2 py-0.5 rounded-full">{tiendaPct}%</span>
                                </div>
                                <p className="font-heading text-2xl text-[#501122] font-bold">{report.summary.tienda_count} <span className="text-xs text-[#78686C]">ventas</span></p>
                                <p className="text-xs font-semibold text-[#501122] mt-1">Total: {formatUSD(report.summary.tienda_revenue || 0)}</p>
                              </div>

                              <div className="bg-blue-600/10 rounded-2xl p-4 border border-blue-600/20" data-testid="delivery-stat">
                                <div className="flex items-center justify-between mb-1.5">
                                  <span className="text-xs font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
                                    <Truck className="h-4 w-4" />Delivery
                                  </span>
                                  <span className="text-xs font-bold text-blue-700 bg-blue-600/15 px-2 py-0.5 rounded-full">{delPct}%</span>
                                </div>
                                <p className="font-heading text-2xl text-[#501122] font-bold">{report.summary.delivery_count} <span className="text-xs text-[#78686C]">pedidos</span></p>
                                <p className="text-xs font-semibold text-[#501122] mt-1">Total: {formatUSD(report.summary.delivery_orders_revenue || 0)}</p>
                              </div>
                            </div>

                            {/* Continuous Proportion Bar */}
                            <div>
                              <div className="flex justify-between text-xs font-semibold mb-1">
                                <span className="text-[#C27A29]">Pickup ({pickPct}%)</span>
                                <span className="text-emerald-700">Tienda ({tiendaPct}%)</span>
                                <span className="text-blue-700">Delivery ({delPct}%)</span>
                              </div>
                              <div className="flex h-3 rounded-full overflow-hidden bg-[#F0E4D8]">
                                <div className="bg-[#C27A29] transition-all duration-500" style={{ width: `${pickPct}%` }}></div>
                                <div className="bg-emerald-500 transition-all duration-500" style={{ width: `${tiendaPct}%` }}></div>
                                <div className="bg-blue-600 transition-all duration-500" style={{ width: `${delPct}%` }}></div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              </div>

              {/* Charts - Always Visible Labels (NO HOVER NEEDED) */}
              {/* Daily Sales Trend Chart */}
              {((report?.daily_chart && report.daily_chart.length > 0) || loadingReport) && (
                <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-4 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}>
                  {loadingReport ? (
                    <div className="space-y-4">
                      {/* Header skeleton */}
                      <div className="space-y-2">
                        <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                        <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                      </div>
                      {/* Simulated Chart Silhouette bars */}
                      <div className="flex items-end justify-between h-[240px] pt-10 px-4 border-b border-[#501122]/10">
                        <div className="w-[8%] bg-[#3F634A]/5 rounded-t-lg h-[20%]"></div>
                        <div className="w-[8%] bg-[#3F634A]/10 rounded-t-lg h-[45%]"></div>
                        <div className="w-[8%] bg-[#3F634A]/20 rounded-t-lg h-[70%]"></div>
                        <div className="w-[8%] bg-[#3F634A]/5 rounded-t-lg h-[30%]"></div>
                        <div className="w-[8%] bg-[#3F634A]/15 rounded-t-lg h-[85%]"></div>
                        <div className="w-[8%] bg-[#3F634A]/10 rounded-t-lg h-[60%]"></div>
                        <div className="w-[8%] bg-[#3F634A]/5 rounded-t-lg h-[40%]"></div>
                      </div>
                      {/* Legend skeleton */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 pt-3 border-t border-[#501122]/5 text-center">
                        {[...Array(7)].map((_, i) => (
                          <div key={i} className="bg-[#F3EBE0]/30 rounded-xl p-2 space-y-1.5">
                            <div className="h-2.5 bg-[#501122]/10 rounded mx-auto w-2/3"></div>
                            <div className="h-4 bg-[#501122]/10 rounded mx-auto w-1/2"></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-heading text-xl text-[#501122] flex items-center gap-2">
                            <TrendingUp className="h-5 w-5 text-[#3F634A]" />Evolución de Ingresos por Día ($)
                          </p>
                          <p className="text-xs text-[#78686C]">Desglose diario de ingresos totales, venta de producto y cobro de delivery</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold bg-[#FAF6F0] border border-[#501122]/10 px-3.5 py-1.5 rounded-full">
                          <span className="flex items-center gap-1.5 text-[#501122]">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#3F634A]" />
                            Total Día
                          </span>
                          <span className="text-[#501122]/20">·</span>
                          <span className="flex items-center gap-1.5 text-[#C27A29]">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#C27A29]" />
                            Producto
                          </span>
                          <span className="text-[#501122]/20">·</span>
                          <span className="flex items-center gap-1.5 text-[#3F634A]">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#3F634A]/60" />
                            Delivery
                          </span>
                        </div>
                      </div>

                      <ResponsiveContainer width="100%" height={240}>
                        <BarChart data={report?.daily_chart || []} margin={{ top: 25, right: 10, left: 10, bottom: 5 }}>
                          <XAxis dataKey="date" tick={{ fill: '#501122', fontSize: 11, fontWeight: 600 }} tickFormatter={v => {
                            const parts = (v || '').split('-');
                            return parts.length === 3 ? `${parts[2]}/${parts[1]}` : (v || '');
                          }} axisLine={{ stroke: '#501122', strokeOpacity: 0.1 }} tickLine={false} />
                          <YAxis tick={{ fill: '#78686C', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={v => `$${v}`} />
                          <Tooltip
                            cursor={{ fill: 'rgba(80, 17, 34, 0.04)', radius: 10 }}
                            content={({ active, payload }) => {
                              if (!active || !payload || !payload.length) return null;
                              const d = payload[0]?.payload;
                              if (!d) return null;
                              const totalRev = Number(d.revenue) || 0;
                              const delRev = Number(d.delivery_revenue) || 0;
                              const prodRev = d.product_revenue !== undefined ? Number(d.product_revenue) : Math.max(0, totalRev - delRev);
                              return (
                                <div className="bg-white/95 backdrop-blur-md border border-[#501122]/15 rounded-2xl p-3 shadow-lg text-xs space-y-1.5 min-w-[175px]">
                                  <div className="flex items-center justify-between gap-3 border-b border-[#501122]/10 pb-1">
                                    <span className="font-bold text-[#501122]">{formatReportDayLabel(d.date)}</span>
                                    <span className="text-[10px] font-semibold text-[#78686C]">{d.orders || 0} {d.orders === 1 ? 'pedido' : 'pedidos'}</span>
                                  </div>
                                  <div className="flex items-center justify-between font-bold text-[#501122] text-sm">
                                    <span>Total:</span>
                                    <span className="text-[#3F634A] tabular-nums">{formatUSD(totalRev)}</span>
                                  </div>
                                  <div className="flex items-center justify-between text-[11px] text-[#C27A29] font-semibold">
                                    <span>Producto:</span>
                                    <span className="tabular-nums">{formatUSD(prodRev)}</span>
                                  </div>
                                  <div className="flex items-center justify-between text-[11px] text-[#3F634A] font-semibold">
                                    <span>Delivery:</span>
                                    <span className="tabular-nums">{formatUSD(delRev)}</span>
                                  </div>
                                </div>
                              );
                            }}
                          />
                          <Bar dataKey="revenue" fill="#3F634A" radius={[10, 10, 0, 0]} name="Ingresos USD">
                            <LabelList dataKey="revenue" position="top" formatter={(v) => typeof v === 'number' && v > 0 ? `$${v.toFixed(0)}` : ''} style={{ fill: '#3F634A', fontSize: 12, fontWeight: 700, fontFamily: 'Outfit' }} />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>

                      {/* Desglose Diario Intuitivo: Total, Producto y Delivery por Día */}
                      {(() => {
                        const days = report?.daily_chart || [];
                        const todayCaracas = getCaracasTodayStr();
                        const gridColsClass =
                          days.length === 1
                            ? 'grid-cols-1 max-w-md'
                            : days.length === 2
                            ? 'grid-cols-1 sm:grid-cols-2 max-w-2xl'
                            : days.length <= 4
                            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                            : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7';

                        return (
                          <div className={`grid ${gridColsClass} gap-2.5 pt-4 border-t border-[#501122]/10`}>
                            {days.map(item => {
                              const totalRev = Number(item.revenue) || 0;
                              const delRev = Number(item.delivery_revenue) || 0;
                              const prodRev = item.product_revenue !== undefined
                                ? Number(item.product_revenue)
                                : Math.max(0, Math.round((totalRev - delRev) * 100) / 100);
                              const prodPct = totalRev > 0 ? Math.min(100, Math.max(0, Math.round((prodRev / totalRev) * 100))) : 0;
                              const delPct = totalRev > 0 ? Math.max(0, 100 - prodPct) : 0;
                              const isToday = item.date === todayCaracas;
                              const hasSales = totalRev > 0 || (item.orders || 0) > 0;

                              return (
                                <div
                                  key={item.date}
                                  className={`rounded-2xl p-3 border transition-all flex flex-col justify-between gap-2 ${
                                    hasSales
                                      ? 'bg-[#FAF6F0] border-[#501122]/12 shadow-2xs'
                                      : 'bg-[#F3EBE0]/30 border-[#501122]/5 opacity-65'
                                  }`}
                                >
                                  {/* Cabecera del día: Fecha + Pedidos */}
                                  <div className="flex items-center justify-between gap-1.5 border-b border-[#501122]/8 pb-1.5">
                                    <span className="text-[11px] font-bold text-[#501122] truncate">
                                      {isToday ? `Hoy · ${formatReportDayLabel(item.date).split(' ').slice(1).join(' ')}` : formatReportDayLabel(item.date)}
                                    </span>
                                    <span className="text-[10px] font-semibold text-[#78686C] shrink-0">
                                      {item.orders || 0} {item.orders === 1 ? 'ped.' : 'ped.'}
                                    </span>
                                  </div>

                                  {/* Monto Total del Día */}
                                  <div>
                                    <div className="flex items-baseline justify-between gap-1">
                                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#78686C]">Total</span>
                                      <span className="font-heading text-base font-bold text-[#501122] tabular-nums">
                                        {formatUSD(totalRev)}
                                      </span>
                                    </div>

                                    {/* Barra visual de proporción Producto vs Delivery */}
                                    <div className="h-1.5 w-full bg-[#501122]/10 rounded-full overflow-hidden flex mt-1.5">
                                      {totalRev > 0 && (
                                        <>
                                          <div
                                            className="bg-[#C27A29] h-full transition-all duration-300"
                                            style={{ width: `${prodPct}%` }}
                                          />
                                          <div
                                            className="bg-[#3F634A] h-full transition-all duration-300"
                                            style={{ width: `${delPct}%` }}
                                          />
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  {/* Desglose Producto y Delivery */}
                                  <div className="space-y-1 pt-1 border-t border-[#501122]/8 text-[11px]">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[#78686C] font-medium flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[#C27A29] shrink-0" />
                                        Producto
                                      </span>
                                      <span className="font-bold text-[#C27A29] tabular-nums">
                                        {formatUSD(prodRev)}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[#78686C] font-medium flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[#3F634A] shrink-0" />
                                        Delivery
                                      </span>
                                      <span className="font-bold text-[#3F634A] tabular-nums">
                                        {formatUSD(delRev)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              )}

              {/* Rotación de Sabores (Multi-Day Line Chart) */}
              {(() => {
                const isMultiDaySelected =
                  reportPreset !== 'today' &&
                  reportPreset !== 'yesterday' &&
                  (reportPreset !== 'custom' ||
                    formatDateToYYYYMMDD(reportDateFrom) !== formatDateToYYYYMMDD(reportDateTo) ||
                    (report?.flavor_rotation_chart && report.flavor_rotation_chart.length > 1) ||
                    (report?.daily_chart && report.daily_chart.length > 1));

                if (!isMultiDaySelected) return null;

                const topFlavorsColorLookup = new Map(
                  (report?.top_flavors || []).map((tf) => [tf.name, tf.color])
                );
                const fallbackFlavorColors = ['#501122', '#3F634A', '#C27A29', '#8B4513', '#E11D48', '#4285F4', '#9333EA'];

                const rotationSeries = (report?.flavor_rotation_series || []).map((s, idx) => ({
                  ...s,
                  color: topFlavorsColorLookup.get(s.name) || s.color || fallbackFlavorColors[idx % fallbackFlavorColors.length],
                }));
                const rotationChartData = report?.flavor_rotation_chart || [];

                if (!loadingReport && rotationSeries.length === 0) return null;

                const totalPeriodPortions = rotationSeries.reduce((sum, s) => sum + (Number(s.total_qty) || 0), 0);
                const hasHiddenAny = rotationSeries.some((s) => !!hiddenRotationFlavors[s.key]);

                return (
                  <div
                    className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-5 transition-all duration-300 ${
                      loadingReport ? 'shimmer-loading glow-card-loading' : ''
                    }`}
                    data-testid="flavor-rotation-card"
                  >
                    {loadingReport ? (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                          <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                        </div>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                          {[1, 2, 3, 4].map((i) => (
                            <div key={i} className="h-11 bg-[#F3EBE0]/40 rounded-xl border border-[#501122]/5"></div>
                          ))}
                        </div>
                        <div className="h-[270px] bg-[#FAF6F0] rounded-2xl border border-[#501122]/5"></div>
                      </div>
                    ) : (
                      <>
                        {/* Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-heading text-xl text-[#501122] flex items-center gap-2">
                              <IceCream2 className="h-5 w-5 text-[#501122]" />Rotación de Sabores
                            </p>
                            <p className="text-xs text-[#78686C]">
                              Evolución diaria de porciones vendidas por sabor durante el período seleccionado
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {hasHiddenAny && (
                              <button
                                type="button"
                                onClick={() => setHiddenRotationFlavors({})}
                                className="text-[11px] font-bold text-[#501122] bg-[#501122]/8 hover:bg-[#501122]/15 px-3 py-1 rounded-full transition-colors"
                              >
                                Mostrar todos
                              </button>
                            )}
                            <div className="bg-[#FAF6F0] border border-[#501122]/10 px-3.5 py-1.5 rounded-full flex items-center gap-1.5">
                              <span className="text-[11px] text-[#78686C] font-medium">Total período:</span>
                              <span className="text-xs font-bold text-[#501122] tabular-nums">
                                {totalPeriodPortions} {totalPeriodPortions === 1 ? 'porción' : 'porciones'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Organized Flavor Legend Grid (harmonized with Sabores Más Vendidos colors) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                          {rotationSeries.map((series) => {
                            const isVisible = !hiddenRotationFlavors[series.key];
                            return (
                              <button
                                key={series.key}
                                type="button"
                                onClick={() =>
                                  setHiddenRotationFlavors((prev) => ({
                                    ...prev,
                                    [series.key]: !prev[series.key],
                                  }))
                                }
                                className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl border text-left transition-all cursor-pointer select-none ${
                                  isVisible
                                    ? 'bg-[#FAF6F0] border-[#501122]/12 shadow-2xs hover:bg-[#F3EBE0]/70'
                                    : 'bg-[#F3EBE0]/25 border-[#501122]/5 opacity-45 hover:opacity-75'
                                }`}
                                data-testid={`rotation-legend-${series.key}`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className="w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all"
                                    style={{
                                      backgroundColor: isVisible ? series.color : 'transparent',
                                      border: `2px solid ${series.color}`,
                                    }}
                                  >
                                    {isVisible && <Check className="h-3.5 w-3.5 text-white stroke-[3]" />}
                                  </span>
                                  <span className="text-xs font-bold text-[#501122] truncate">
                                    {series.name}
                                  </span>
                                </div>
                                <span
                                  className="text-[11px] font-bold px-2 py-0.5 rounded-lg shrink-0 tabular-nums bg-white border border-[#501122]/10"
                                  style={{ color: series.color }}
                                >
                                  {series.total_qty} porc.
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Framed Chart Area */}
                        <div className="bg-[#FAF6F0]/55 border border-[#501122]/8 rounded-2xl p-4 pt-5">
                          <ResponsiveContainer width="100%" height={270}>
                            <LineChart data={rotationChartData} margin={{ top: 12, right: 16, left: 0, bottom: 5 }}>
                              <CartesianGrid stroke="#501122" strokeOpacity={0.08} strokeDasharray="3 3" vertical={false} />
                              <XAxis
                                dataKey="date"
                                tick={{ fill: '#501122', fontSize: 11, fontWeight: 600 }}
                                tickFormatter={(v) => {
                                  const parts = (v || '').split('-');
                                  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : (v || '');
                                }}
                                axisLine={{ stroke: '#501122', strokeOpacity: 0.12 }}
                                tickLine={false}
                                dy={6}
                              />
                              <YAxis
                                width={34}
                                allowDecimals={false}
                                tick={{ fill: '#78686C', fontSize: 11, fontWeight: 600 }}
                                axisLine={false}
                                tickLine={false}
                              />
                              <Tooltip
                                cursor={{ stroke: '#501122', strokeOpacity: 0.18, strokeWidth: 1, strokeDasharray: '4 4' }}
                                content={({ active, payload, label }) => {
                                  if (!active || !payload || !payload.length) return null;
                                  const sortedItems = [...payload].sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0));
                                  const dayTotal = sortedItems.reduce((sum, p) => sum + (Number(p.value) || 0), 0);
                                  return (
                                    <div className="bg-white/95 backdrop-blur-md border border-[#501122]/15 rounded-2xl p-3.5 shadow-lg text-xs space-y-2 min-w-[215px]">
                                      <div className="flex items-center justify-between gap-3 border-b border-[#501122]/10 pb-1.5">
                                        <span className="font-bold text-[#501122]">{formatReportDayLabel(label)}</span>
                                        <span className="text-[11px] font-bold text-[#3F634A] bg-[#3F634A]/10 px-2 py-0.5 rounded-md tabular-nums">
                                          Total: {dayTotal} {dayTotal === 1 ? 'porc.' : 'porc.'}
                                        </span>
                                      </div>
                                      <div className="space-y-1.5">
                                        {sortedItems.map((entry) => (
                                          <div key={entry.dataKey} className="flex items-center justify-between gap-3">
                                            <span className="flex items-center gap-2 font-semibold text-[#501122] truncate">
                                              <span
                                                className="w-2.5 h-2.5 rounded-xs border-2 bg-white shrink-0"
                                                style={{ borderColor: entry.color }}
                                              />
                                              <span className="truncate">{entry.name}</span>
                                            </span>
                                            <span
                                              className="font-bold tabular-nums shrink-0"
                                              style={{ color: entry.color }}
                                            >
                                              {entry.value || 0} {Number(entry.value) === 1 ? 'porción' : 'porciones'}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                }}
                              />
                              {rotationSeries.map((series) => {
                                if (hiddenRotationFlavors[series.key]) return null;
                                return (
                                  <Line
                                    key={series.key}
                                    type="linear"
                                    dataKey={series.key}
                                    name={series.name}
                                    stroke={series.color}
                                    strokeWidth={2.5}
                                    dot={(dotProps) => {
                                      const { cx, cy, index } = dotProps;
                                      if (typeof cx !== 'number' || typeof cy !== 'number') return null;
                                      return (
                                        <rect
                                          key={`${series.key}-dot-${index}`}
                                          x={cx - 4}
                                          y={cy - 4}
                                          width={8}
                                          height={8}
                                          rx={2}
                                          fill="#ffffff"
                                          stroke={series.color}
                                          strokeWidth={2.5}
                                        />
                                      );
                                    }}
                                    activeDot={(dotProps) => {
                                      const { cx, cy, index } = dotProps;
                                      if (typeof cx !== 'number' || typeof cy !== 'number') return null;
                                      return (
                                        <rect
                                          key={`${series.key}-activedot-${index}`}
                                          x={cx - 5.5}
                                          y={cy - 5.5}
                                          width={11}
                                          height={11}
                                          rx={2.5}
                                          fill="#ffffff"
                                          stroke={series.color}
                                          strokeWidth={3}
                                        />
                                      );
                                    }}
                                  />
                                );
                              })}
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

              {/* Peak Hours & Orders per Day (2 Columns) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Orders per day chart */}
                {(report.daily_chart.length > 0 || loadingReport) && (
                  <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}>
                    {loadingReport ? (
                      <div className="space-y-4">
                        {/* Header skeleton */}
                        <div className="space-y-2">
                          <div className="h-5 bg-[#501122]/10 rounded w-1/2"></div>
                          <div className="h-3 bg-[#501122]/10 rounded w-2/3"></div>
                        </div>
                        <div className="flex items-end justify-between h-[210px] pt-10 px-4 border-b border-[#501122]/10">
                          <div className="w-[10%] bg-[#501122]/5 rounded-t-lg h-[40%]"></div>
                          <div className="w-[10%] bg-[#501122]/15 rounded-t-lg h-[75%]"></div>
                          <div className="w-[10%] bg-[#501122]/10 rounded-t-lg h-[50%]"></div>
                          <div className="w-[10%] bg-[#501122]/20 rounded-t-lg h-[90%]"></div>
                          <div className="w-[10%] bg-[#501122]/5 rounded-t-lg h-[30%]"></div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
                          <Package className="h-5 w-5 text-[#501122]" />Cantidad de Pedidos por Día
                        </p>
                        <p className="text-xs text-[#78686C]">Número de órdenes atendidas diariamente (etiquetas siempre visibles)</p>
                        <ResponsiveContainer width="100%" height={210}>
                          <BarChart data={report.daily_chart} margin={{ top: 25, right: 10, left: 10, bottom: 5 }}>
                            <XAxis dataKey="date" tick={{ fill: '#501122', fontSize: 10, fontWeight: 600 }} tickFormatter={v => v.slice(5)} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: '#78686C', fontSize: 10 }} allowDecimals={false} axisLine={false} tickLine={false} />
                            <Bar dataKey="orders" fill="#501122" radius={[8, 8, 0, 0]} name="Pedidos">
                              <LabelList dataKey="orders" position="top" formatter={(v) => v > 0 ? `${v}` : ''} style={{ fill: '#501122', fontSize: 12, fontWeight: 700, fontFamily: 'Outfit' }} />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </>
                    )}
                  </div>
                )}

                {/* Peak Hours Distribution */}
                {(report.peak_hours.some(h => h.orders > 0) || loadingReport) && (
                  <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}>
                    {loadingReport ? (
                      <div className="space-y-4">
                        {/* Header skeleton */}
                        <div className="space-y-2">
                          <div className="h-5 bg-[#501122]/10 rounded w-1/2"></div>
                          <div className="h-3 bg-[#501122]/10 rounded w-2/3"></div>
                        </div>
                        <div className="flex items-end justify-between h-[210px] pt-10 px-4 border-b border-[#501122]/10">
                          <div className="w-[6%] bg-[#C27A29]/5 rounded-t h-[15%]"></div>
                          <div className="w-[6%] bg-[#C27A29]/5 rounded-t h-[30%]"></div>
                          <div className="w-[6%] bg-[#C27A29]/15 rounded-t h-[65%]"></div>
                          <div className="w-[6%] bg-[#C27A29]/10 rounded-t h-[80%]"></div>
                          <div className="w-[6%] bg-[#C27A29]/5 rounded-t h-[40%]"></div>
                          <div className="w-[6%] bg-[#C27A29]/20 rounded-t h-[95%]"></div>
                          <div className="w-[6%] bg-[#C27A29]/5 rounded-t h-[50%]"></div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
                              <Clock className="h-5 w-5 text-[#C27A29]" />Horas Pico de Pedidos
                            </p>
                            <p className="text-xs text-[#78686C]">Distribución horaria con conteo visible en cada barra</p>
                          </div>
                          <span className="bg-amber-100 text-amber-900 text-[10px] font-bold px-2.5 py-1 rounded-full">
                            {report.peak_hour}
                          </span>
                        </div>

                        <ResponsiveContainer width="100%" height={210}>
                          <BarChart data={report.peak_hours.filter((_, i) => i >= 8 && i <= 22)} margin={{ top: 25, right: 5, left: 5, bottom: 5 }}>
                            <XAxis dataKey="hour" tick={{ fill: '#78686C', fontSize: 9 }} tickFormatter={v => v.replace(':00', 'h')} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: '#78686C', fontSize: 10 }} allowDecimals={false} axisLine={false} tickLine={false} />
                            <Bar dataKey="orders" fill="#C27A29" radius={[8, 8, 0, 0]} name="Pedidos">
                              <LabelList dataKey="orders" position="top" formatter={(v) => v > 0 ? v : ''} style={{ fill: '#C27A29', fontSize: 11, fontWeight: 700, fontFamily: 'Outfit' }} />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Top Flavors + Status Breakdown Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Top Flavors */}
                {(report.top_flavors.length > 0 || loadingReport) && (
                  <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-4 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}>
                    {loadingReport ? (
                      <div className="space-y-4">
                        {/* Header skeleton */}
                        <div className="space-y-2">
                          <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                          <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                        </div>
                        <div className="space-y-4 pt-2">
                          {[1, 2, 3, 4].map((i) => (
                            <div key={i} className="space-y-2">
                              <div className="flex justify-between items-center">
                                <div className="h-3.5 bg-[#501122]/10 rounded w-1/3"></div>
                                <div className="h-3.5 bg-[#501122]/10 rounded w-1/4"></div>
                              </div>
                              <div className="h-2.5 bg-[#501122]/5 rounded-full w-full"></div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
                            <IceCream2 className="h-5 w-5 text-[#501122]" />Sabores Más Vendidos
                          </p>
                          <p className="text-xs text-[#78686C]">Porciones vendidas, % de cuota e ingresos generados</p>
                        </div>

                        <div className="space-y-3">
                          {report.top_flavors.map((f, i) => (
                            <div key={f.name} className="space-y-1">
                              <div className="flex items-center justify-between text-xs font-semibold">
                                <span className="text-[#501122] flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-[#501122]/10 text-[#501122] text-[10px] flex items-center justify-center font-bold">{i + 1}</span>
                                  {f.name}
                                </span>
                                <span className="text-[#3F634A] font-bold">
                                  {f.quantity} porciones &middot; {formatUSD(f.revenue || 0)} ({f.percentage}%)
                                </span>
                              </div>
                              <div className="h-2.5 w-full bg-[#F0E4D8] rounded-full overflow-hidden">
                                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${f.percentage}%`, backgroundColor: f.color || '#501122' }}></div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Status Breakdown (Donut + Static Legend Grid) */}
                {(report.status_breakdown.length > 0 || loadingReport) && (
                  <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-4 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}>
                    {loadingReport ? (
                      <div className="space-y-4">
                        {/* Header skeleton */}
                        <div className="space-y-2">
                          <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                          <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 pt-2">
                          <div className="relative w-36 h-36 mx-auto rounded-full border-[10px] border-[#3F634A]/10 flex items-center justify-center">
                            <div className="w-20 h-20 rounded-full bg-white border border-[#3F634A]/5"></div>
                          </div>
                          <div className="space-y-2.5">
                            {[1, 2, 3, 4].map((i) => (
                              <div key={i} className="flex justify-between items-center bg-[#F3EBE0]/30 p-2.5 rounded-xl border border-[#501122]/5">
                                <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                                <div className="h-3 bg-[#501122]/15 rounded w-1/6"></div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
                            <PackageCheck className="h-5 w-5 text-[#3F634A]" />Estado de los Pedidos
                          </p>
                          <p className="text-xs text-[#78686C]">Distribución por estado actual (todas las cifras expuestas)</p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
                          <ResponsiveContainer width="100%" height={170}>
                            <PieChart>
                              <Pie data={report.status_breakdown} dataKey="count" nameKey="label" cx="50%" cy="50%" innerRadius={42} outerRadius={70} paddingAngle={4}>
                                {report.status_breakdown.map((s) => <Cell key={s.status} fill={s.color || '#501122'} />)}
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>

                          {/* Always Visible Legend Table */}
                          <div className="space-y-2">
                            {report.status_breakdown.map((s) => (
                              <div key={s.status} className="flex items-center justify-between bg-[#F3EBE0]/50 p-2 rounded-xl border border-[#501122]/5 text-xs">
                                <div className="flex items-center gap-2">
                                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: s.color || '#501122' }}></span>
                                  <span className="font-semibold text-[#501122]">{s.label || statusLabels[s.status] || s.status}</span>
                                </div>
                                <span className="font-heading text-sm text-[#501122] font-bold">
                                  {s.count} <span className="text-[10px] text-[#78686C]">({s.percentage}%)</span>
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Top 5 Combinaciones de Pedidos */}
              {((report.top_combinations && report.top_combinations.length > 0) || loadingReport) && (
                <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-4 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="top-combinations-card">
                  {loadingReport ? (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                        <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                      </div>
                      <div className="space-y-3 pt-2">
                        {[1, 2, 3, 4, 5].map((i) => (
                          <div key={i} className="p-3.5 rounded-2xl bg-[#F3EBE0]/30 border border-[#501122]/5 space-y-2">
                            <div className="h-4 bg-[#501122]/10 rounded w-2/3"></div>
                            <div className="h-2 bg-[#501122]/5 rounded-full w-full"></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
                            <Layers className="h-5 w-5 text-[#501122]" />Top 5 Combinaciones Más Vendidas
                          </p>
                          <p className="text-xs text-[#78686C]">
                            Las mezclas de productos más pedidas juntas en el período seleccionado
                          </p>
                        </div>
                        {report.top_combinations && report.top_combinations.length > 0 && !report.top_combinations[0].is_other && (
                          <div className="bg-[#501122]/5 border border-[#501122]/10 rounded-xl px-3 py-1.5 text-right">
                            <p className="text-[10px] uppercase tracking-wider text-[#78686C] font-semibold">Combinación Más Popular</p>
                            <p className="text-xs font-bold text-[#501122]">{report.top_combinations[0].combination}</p>
                          </div>
                        )}
                      </div>

                      <div className="space-y-3">
                        {report.top_combinations.map((c, i) => (
                          <div
                            key={c.combination}
                            className={`p-3.5 rounded-2xl border transition-all ${
                              c.is_other
                                ? 'bg-[#78686C]/5 border-[#78686C]/15 text-[#78686C]'
                                : i === 0
                                ? 'bg-[#501122]/5 border-[#501122]/15 shadow-sm'
                                : 'bg-[#F3EBE0]/40 border-[#501122]/5 hover:bg-[#F3EBE0]/70'
                            }`}
                            data-testid={`top-combination-row-${i}`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <span
                                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                    c.is_other
                                      ? 'bg-[#78686C]/20 text-[#78686C]'
                                      : i === 0
                                      ? 'bg-[#501122] text-white shadow-xs'
                                      : 'bg-[#501122]/10 text-[#501122]'
                                  }`}
                                >
                                  {c.is_other ? '•' : i + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  {c.is_other ? (
                                    <div>
                                      <p className="text-xs md:text-sm font-bold text-[#78686C]">{c.combination}</p>
                                      <p className="text-[10px] text-[#78686C]">Todas las demás mezclas y pedidos combinados agrupados</p>
                                    </div>
                                  ) : (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {c.items && c.items.length > 0 ? (
                                        c.items.map((it, itemIdx) => (
                                          <span
                                            key={itemIdx}
                                            className="inline-flex items-center gap-1 bg-white/90 text-[#501122] text-[11px] md:text-xs font-semibold px-2 py-0.5 rounded-lg border border-[#501122]/10 shadow-2xs"
                                          >
                                            <span className="font-bold text-[#501122]">{it.quantity}x</span>
                                            <span>{it.name}</span>
                                          </span>
                                        ))
                                      ) : (
                                        <span className="text-xs md:text-sm font-bold text-[#501122]">{c.combination}</span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 text-right shrink-0">
                                <div>
                                  <span className={`text-xs font-bold ${c.is_other ? 'text-[#78686C]' : 'text-[#3F634A]'}`}>
                                    {c.count} {c.count === 1 ? 'pedido' : 'pedidos'}
                                  </span>
                                  <span className="text-[10px] text-[#78686C] ml-1 font-semibold">({c.percentage}%)</span>
                                </div>
                                <div className="bg-white/90 px-2.5 py-0.5 rounded-lg border border-[#501122]/10">
                                  <span className="text-xs font-bold text-[#501122]">{formatUSD(c.revenue)}</span>
                                </div>
                              </div>
                            </div>

                            {/* Progress bar */}
                            <div className="h-2 w-full bg-[#F0E4D8] rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-500"
                                style={{
                                  width: `${Math.min(100, Math.max(2, c.percentage))}%`,
                                  backgroundColor: c.color || (c.is_other ? '#78686C' : '#501122'),
                                }}
                              ></div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Top Customers */}
                {(report.top_customers.length > 0 || loadingReport) && (
                  <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}>
                    {loadingReport ? (
                      <div className="space-y-3">
                        {/* Header skeleton */}
                        <div className="h-5 bg-[#501122]/10 rounded w-1/2"></div>
                        <div className="space-y-2 pt-2">
                          {[1, 2, 3].map((i) => (
                            <div key={i} className="flex items-center gap-3 p-2.5 rounded-2xl bg-[#F3EBE0]/30 border border-[#501122]/5">
                              <span className="w-8 h-8 rounded-full bg-[#501122]/10 shrink-0"></span>
                              <div className="flex-1 space-y-1.5 min-w-0">
                                <div className="h-3.5 bg-[#501122]/10 rounded w-1/2"></div>
                                <div className="h-2.5 bg-[#501122]/10 rounded w-2/3"></div>
                              </div>
                              <div className="space-y-1.5">
                                <div className="h-4 bg-[#3F634A]/10 rounded w-12 ml-auto"></div>
                                <div className="h-2.5 bg-[#501122]/10 rounded w-16 ml-auto"></div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="font-heading text-lg text-[#501122] flex items-center gap-2"><Award className="h-5 w-5 text-amber-600" />Top Clientes del Período</p>
                        <div className="space-y-2">
                          {report.top_customers.map((c, i) => (
                            <div key={c.id || c.name} className="flex items-center gap-3 p-2.5 rounded-2xl bg-[#F3EBE0]/40 border border-[#501122]/5">
                              <span className="w-8 h-8 rounded-full bg-[#501122] text-white flex items-center justify-center text-xs font-bold shrink-0">{i + 1}</span>
                              <div className="flex-1 min-w-0">
                                <p className="font-bold text-[#501122] text-sm truncate">{c.name}</p>
                                <p className="text-[10px] text-[#78686C]">
                                  {(c.orders || c.total_orders || 0)} {(c.orders || c.total_orders) === 1 ? 'pedido realizado' : 'pedidos realizados'} {c.phone ? `· ${c.phone}` : ''}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="font-heading text-base text-[#3F634A] font-bold">{formatUSD(c.revenue || c.total_spent || 0)}</p>
                                <p className="text-[9px] text-[#78686C]">{formatVES((c.revenue || c.total_spent || 0), rate)}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Delivery Driver Performance */}
                {(report.delivery_ranking.length > 0 || loadingReport) && (
                  <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="delivery-ranking-card">
                    {loadingReport ? (
                      <div className="space-y-4">
                        {/* Header skeleton */}
                        <div className="flex items-center justify-between gap-3">
                          <div className="h-5 bg-[#501122]/10 rounded w-1/2"></div>
                          <div className="h-5 bg-[#3F634A]/10 rounded-full w-1/3"></div>
                        </div>
                        <div className="space-y-2.5 pt-2">
                          {[1, 2].map((i) => (
                            <div key={i} className="p-3 rounded-2xl bg-[#F3EBE0]/30 border border-[#501122]/5 space-y-2">
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-9 h-9 rounded-full bg-[#3F634A]/10 shrink-0"></div>
                                  <div className="space-y-1.5 flex-1 min-w-0">
                                    <div className="h-3.5 bg-[#501122]/10 rounded w-24"></div>
                                    <div className="h-2.5 bg-[#501122]/10 rounded w-36"></div>
                                  </div>
                                </div>
                                <div className="space-y-1">
                                  <div className="h-2.5 bg-[#78686C]/10 rounded w-10 ml-auto"></div>
                                  <div className="h-4 bg-[#3F634A]/10 rounded w-14 ml-auto"></div>
                                </div>
                              </div>
                              <div className="flex items-center justify-between pt-2 border-t border-[#501122]/5">
                                <div className="h-3 bg-[#501122]/10 rounded w-1/3"></div>
                                <div className="h-3 bg-[#501122]/10 rounded w-1/4"></div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        {(() => {
                          const totalEarn = report.delivery_ranking.reduce((s, d) => s + (d.earnings || 0), 0);
                          const totalDel = report.delivery_ranking.reduce((s, d) => s + (d.delivered || 0), 0);
                          return (
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-heading text-lg text-[#501122] flex items-center gap-2"><Truck className="h-5 w-5 text-[#3F634A]" />Rendimiento Repartidores</p>
                              <div className="text-right" data-testid="delivery-ranking-total">
                                <span className="text-xs font-bold text-[#3F634A] bg-[#3F634A]/10 px-2.5 py-1 rounded-full">
                                  Ganado: {formatUSD(totalEarn)} ({totalDel} entregas)
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        <div className="space-y-2.5">
                          {report.delivery_ranking.map((d, i) => (
                            <div key={d.id || d.name} className="p-3 rounded-2xl bg-[#F3EBE0]/40 border border-[#501122]/5 space-y-2" data-testid={`delivery-row-${i}`}>
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-9 h-9 rounded-full bg-[#3F634A] text-white flex items-center justify-center font-heading font-bold text-xs">
                                    {(d.name || '?')[0]}
                                  </div>
                                  <div>
                                    <p className="font-bold text-[#501122] text-sm">{d.name}</p>
                                    <p className="text-[10px] text-[#78686C]">{d.delivered}/{d.total} entregados exitosos ({d.success_rate || Math.round(d.delivered / (d.total || 1) * 100)}%)</p>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <p className="text-[9px] uppercase tracking-wider text-[#78686C] font-semibold">Ganancia</p>
                                  <p className="font-heading text-base text-[#3F634A] font-bold" data-testid={`delivery-earnings-${i}`}>{formatUSD(d.earnings || 0)}</p>
                                </div>
                              </div>

                              <div className="flex items-center justify-between text-[11px] text-[#78686C] pt-2 border-t border-[#501122]/5">
                                <span>Ventas generadas: <b className="text-[#501122]">{formatUSD(d.revenue)}</b></span>
                                <span data-testid={`delivery-km-${i}`}>Distancia recorrida: <b className="text-[#501122]">{(d.km_delivered || 0).toFixed(1)} km</b></span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Customer Loyalty Cohorts */}
              {(report.customer_cohorts || loadingReport) && (
                <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`}>
                  {loadingReport ? (
                    <div className="space-y-4">
                      {/* Header skeleton */}
                      <div className="space-y-2">
                        <div className="h-5 bg-[#501122]/10 rounded w-1/3"></div>
                        <div className="h-3 bg-[#501122]/10 rounded w-1/2"></div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                        <div className="h-24 bg-[#3F634A]/5 rounded-2xl animate-pulse"></div>
                        <div className="h-24 bg-[#C27A29]/5 rounded-2xl animate-pulse"></div>
                        <div className="h-24 bg-[#501122]/5 rounded-2xl animate-pulse"></div>
                        <div className="h-24 bg-amber-100/20 rounded-2xl animate-pulse"></div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
                        <Repeat className="h-5 w-5 text-[#3F634A]" />Fidelización y Frecuencia de Compra
                      </p>
                      <p className="text-xs text-[#78686C]">Análisis de recompras, cohorte de clientes y valor promedio de vida (LTV)</p>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-[#3F634A]/10 rounded-2xl p-3.5 border border-[#3F634A]/20">
                          <p className="text-[10px] uppercase font-bold text-[#3F634A]">Clientes Recurrentes</p>
                          <p className="font-heading text-2xl text-[#501122] font-bold">{report.customer_cohorts.repeat_count}</p>
                          <p className="text-[10px] text-[#78686C] mt-0.5">Tasa de retención: {report.customer_cohorts.retention_rate}%</p>
                        </div>

                        <div className="bg-[#C27A29]/10 rounded-2xl p-3.5 border border-[#C27A29]/20">
                          <p className="text-[10px] uppercase font-bold text-[#C27A29]">Frecuencia de Recompra</p>
                          <p className="font-heading text-2xl text-[#501122] font-bold">Cada {report.customer_cohorts.avg_days_between_orders} días</p>
                          <p className="text-[10px] text-[#78686C] mt-0.5">Intervalo prom. entre pedidos</p>
                        </div>

                        <div className="bg-[#501122]/10 rounded-2xl p-3.5 border border-[#501122]/20">
                          <p className="text-[10px] uppercase font-bold text-[#501122]">LTV Promedio Cliente</p>
                          <p className="font-heading text-xl text-[#501122] font-bold">{formatUSD(report.customer_cohorts.avg_customer_ltv)}</p>
                          <p className="text-[10px] text-[#78686C] mt-0.5">Facturación histórica/cliente</p>
                        </div>

                        <div className="bg-amber-100/60 rounded-2xl p-3.5 border border-amber-200">
                          <p className="text-[10px] uppercase font-bold text-amber-900">Clientes VIP (&gt;3 Pedidos)</p>
                          <p className="font-heading text-2xl text-amber-900 font-bold">{report.customer_cohorts.vip_customers_count}</p>
                          <p className="text-[10px] text-amber-800 mt-0.5">Clientes de alto valor constante</p>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {/* Top 5 Historical Days & Records */}
          {topDays.length > 0 && (
            <div className={`bg-white rounded-[1.8rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3 transition-all duration-300 ${loadingReport ? 'shimmer-loading glow-card-loading' : ''}`} data-testid="top-days-card">
              {loadingReport ? (
                <div className="space-y-4">
                  {/* Header skeleton */}
                  <div className="flex items-center justify-between">
                    <div className="h-5 bg-[#501122]/10 rounded w-1/2"></div>
                    <div className="h-3.5 bg-[#78686C]/10 rounded w-20"></div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5 pt-2">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="bg-[#F3EBE0]/30 rounded-2xl p-4 border border-[#501122]/5 text-center space-y-2 animate-pulse">
                        <div className="h-4 bg-[#501122]/10 rounded w-3/4 mx-auto"></div>
                        <div className="h-6 bg-[#3F634A]/10 rounded w-1/2 mx-auto"></div>
                        <div className="h-2.5 bg-[#78686C]/10 rounded w-2/3 mx-auto"></div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <p className="font-heading text-lg text-[#501122] flex items-center gap-2"><Award className="h-5 w-5 text-amber-500" />Récords Históricos (Top 5 Mejores Días)</p>
                    <span className="text-xs font-semibold text-[#78686C]">Facturación histórica</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                    {topDays.map((d, i) => {
                      const dateObj = new Date(`${d.date}T12:00:00`);
                      const label = dateObj.toLocaleDateString('es-VE', { timeZone: 'America/Caracas', weekday: 'short', day: 'numeric', month: 'short' });
                      const medals = ['bg-amber-400 text-amber-950', 'bg-slate-300 text-slate-900', 'bg-amber-700 text-white', 'bg-[#501122] text-white', 'bg-[#501122] text-white'];
                      return (
                        <div key={d.date} className="bg-[#F3EBE0]/60 rounded-2xl p-3 border border-[#501122]/5 text-center space-y-1" data-testid={`top-day-${i + 1}`}>
                          <div className="flex items-center justify-center gap-1.5">
                            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${medals[i]}`}>#{i + 1}</span>
                            <span className="text-xs font-bold text-[#501122] capitalize">{label}</span>
                          </div>
                          <p className="font-heading text-lg text-[#3F634A] font-bold">{formatUSD(d.total)}</p>
                          <p className="text-[9px] text-[#78686C]">{formatVES(d.total, rate)}</p>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {!report && !loadingReport && <p className="text-center py-20 text-[#78686C]">Selecciona un periodo para ver el reporte</p>}
        </div>
      )}

      {/* PRODUCCIÓN & INVENTARIO */}
      {(activeSection === 'produccion' || activeSection === 'sabores') && (isAdmin || userAllowedPanels.includes('produccion')) && (
        <ProductionManager
          flavors={flavors}
          rate={rate}
          openAddFlavor={openAddFlavor}
          openEditFlavor={openEditFlavor}
          deleteFlavor={deleteFlavor}
          openStockDialog={openStockDialog}
          moveFlavor={moveFlavor}
          onRefresh={loadAll}
        />
      )}

      {/* FÓRMULAS & CALCULADORA DE PRODUCCIÓN */}
      {activeSection === 'formulas' && (isAdmin || userAllowedPanels.includes('formulas')) && (
        <FormulasCalculator />
      )}

      {/* FINANZAS */}
      {activeSection === 'finanzas' && (isAdmin || userAllowedPanels.includes('finanzas')) && (
        <FinanceManager
          rate={rate}
          onRateChange={(newRate) => {
            setSettings(prev => ({ ...prev, exchange_rate_ves: newRate }));
          }}
        />
      )}

      {/* NUEVO PEDIDO */}
      {activeSection === 'nuevo-pedido' && (isAdmin || userAllowedPanels.includes('nuevo-pedido')) && (
        <div className="space-y-5">
          {/* Unpaid banner */}
          <OrderForm onSuccess={(newItem, removedQuoteId) => {
            if (removedQuoteId) {
              setQuotes(prev => (Array.isArray(prev) ? prev : []).filter(q => q.id !== removedQuoteId));
            }
            if (newItem) {
              if (newItem.is_quote) {
                setQuotes(prev => {
                  const list = Array.isArray(prev) ? prev : [];
                  const filtered = list.filter(q => q.id !== newItem.id && (newItem.id.startsWith('temp_') ? true : !q.id.startsWith('temp_')));
                  return [newItem, ...filtered];
                });
              } else {
                setOrders(prev => {
                  const list = Array.isArray(prev) ? prev : [];
                  if (!newItem.id.startsWith('temp_')) {
                    // Confirmed server order: replace any temp items
                    const withoutTempsAndDupes = list.filter(o => !o.id.startsWith('temp_') && o.id !== newItem.id);
                    return [newItem, ...withoutTempsAndDupes];
                  }
                  // Optimistic item: add at the very top immediately
                  return [newItem, ...list.filter(o => o.id !== newItem.id)];
                });

                if (newItem.id.startsWith('temp_')) {
                  pendingOptimisticOrdersRef.current.set(newItem.id, {
                    order: newItem,
                    isNew: true,
                    timestamp: Date.now()
                  });
                  setLocalCache('admin_orders', [newItem, ...(getLocalCache('admin_orders') || []).filter(o => o.id !== newItem.id)]);
                } else {
                  // Clean up temporary optimistic refs
                  for (const [id, value] of pendingOptimisticOrdersRef.current.entries()) {
                    if (value.isNew || id.startsWith('temp_')) {
                      pendingOptimisticOrdersRef.current.delete(id);
                    }
                  }
                }
              }
            }
            setResumingQuote(null);
            setSelectedCustomerForOrder(null);
            if (newItem && !newItem.id.startsWith('temp_')) {
              loadFast();
              loadQuotes();
            }
          }}
                     initialQuote={resumingQuote}
                     initialCustomer={selectedCustomerForOrder}
                     onCancelQuote={() => { setResumingQuote(null); setSelectedCustomerForOrder(null); }} />

          {/* Cotizaciones pendientes (solo cuando no se esta retomando una).
              Envuelto en lg:pr-[360px] para respetar el panel derecho fijo del OrderForm
              y no quedar debajo del resumen. */}
          {!resumingQuote && quotes.length > 0 && (
            <div className="space-y-2 lg:pr-[360px]">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-red-600 flex items-center gap-1.5" data-testid="admin-quotes-section">
                <FileText className="h-3.5 w-3.5" />Cotizaciones pendientes ({quotes.length})
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2 max-h-[380px] overflow-y-auto pr-1" data-testid="admin-quotes-grid">
              {quotes.map(q => {
                const itemsTitle = q.items?.map(i => `${i.quantity}x ${i.flavor_name}`).join(', ') || 'Sin items';
                const hasCustomer = q.customer_id && q.customer_name && q.customer_name !== '(Cotización sin cliente)';
                const cardBgClass = hasCustomer ? 'bg-emerald-50 border-emerald-300' : 'bg-red-50 border-red-300';
                const itemsTextClass = hasCustomer ? 'text-emerald-700' : 'text-red-700';
                const priceTextClass = hasCustomer ? 'text-emerald-600' : 'text-red-600';
                const metaTextClass = hasCustomer ? 'text-emerald-500/70' : 'text-red-500/70';
                const buttonBgClass = hasCustomer ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-red-500 hover:bg-red-600';
                const deleteBtnClass = hasCustomer ? 'text-emerald-500' : 'text-red-500';

                return (
                <div key={q.id} className={`border-2 rounded-2xl p-3 flex flex-col justify-between gap-2 min-w-0 ${cardBgClass}`} data-testid={`admin-quote-${q.id}`}>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-1 flex-wrap">
                      {q.customer_name && q.customer_name !== '(Cotización sin cliente)' ? (
                        <p className="text-[11px] font-bold text-emerald-700 truncate flex items-center gap-1" title={q.customer_name}>
                          <UserCheck className="h-3 w-3 shrink-0 text-emerald-600" />
                          <span>{q.customer_name}</span>
                          {q.customer_phone && <span className="text-[10px] text-emerald-600/70 font-normal">({q.customer_phone})</span>}
                        </p>
                      ) : (
                        <span className="text-[10px] font-bold text-red-600 bg-red-100/80 px-1.5 py-0.5 rounded-md">Sin cliente</span>
                      )}
                      <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/70 border border-black/5 text-[#501122]">
                        {q.order_type === 'pickup' ? 'Pickup' : q.order_type === 'tienda' ? 'Tienda' : 'Delivery'}
                      </span>
                    </div>

                    {q.quote_description && (
                      <p className="text-[11px] font-semibold text-red-700 truncate flex items-center gap-1" title={q.quote_description} data-testid={`admin-quote-description-${q.id}`}>
                        <FileText className="h-3 w-3 shrink-0" />{q.quote_description}
                      </p>
                    )}

                    <p className={`font-medium text-xs truncate ${itemsTextClass}`} title={itemsTitle}>{itemsTitle}</p>

                    {/* Scheduled date or Wait for notice indicator */}
                    {q.scheduled_for && (
                      <p className="text-[10px] font-semibold text-amber-700 bg-amber-100/70 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 truncate max-w-full">
                        <Clock className="h-2.5 w-2.5 shrink-0" strokeWidth={2.25} />
                        {formatScheduledDate(q.scheduled_for)}
                      </p>
                    )}
                    {q.wait_for_notice && (
                      <p className="text-[10px] font-bold text-gray-700 bg-gray-200/80 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1">
                        <Hourglass className="h-2.5 w-2.5 shrink-0" />
                        Esperar aviso
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-0.5">
                      <p className={`text-xs font-bold ${priceTextClass}`}>
                        {formatUSD(q.total_usd)}
                        {q.order_type === 'delivery' && q.delivery_fee > 0 && (
                          <span className="text-[10px] font-normal opacity-80 ml-1">(Envío: {formatDeliveryUSD(q.delivery_fee)})</span>
                        )}
                      </p>
                    </div>
                    <p className={`text-[9px] ${metaTextClass}`}>{q.order_number} &middot; {formatDate(q.created_at)}</p>
                  </div>
                  <div className="flex gap-1.5 pt-1">
                    <Button size="sm" onClick={() => setResumingQuote(q)} className={`text-white h-8 rounded-full text-[11px] px-3 font-semibold flex-1 shadow-sm ${buttonBgClass}`} data-testid={`admin-resume-quote-${q.id}`}>
                      Retomar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => deleteQuote(q.id)} className={`h-8 rounded-full text-[11px] w-9 p-0 ${deleteBtnClass}`} data-testid={`admin-delete-quote-${q.id}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                );
              })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PEDIDOS */}
      {activeSection === 'pedidos' && (isAdmin || userAllowedPanels.includes('pedidos')) && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_var(--pedmap-w,520px)] gap-4 items-start" style={{ '--pedmap-w': `${mapColWidth}px` }}>
          <div className="space-y-4 min-w-0 order-2 xl:order-1">

          {/* ACORDEÓN DE REVISIÓN DE PEDIDOS EN LÍNEA */}
          {unpaidOrders.length > 0 && (
            <div className="bg-white text-[#341F23] rounded-[1.5rem] shadow-sm border border-[#501122]/15 overflow-hidden transition-all duration-200">
              <div
                role="button"
                tabIndex={0}
                onClick={() => setUnpaidAccordionOpen(prev => !prev)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setUnpaidAccordionOpen(prev => !prev);
                  }
                }}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#FAF7F2]/60 transition-colors cursor-pointer select-none"
                data-testid="unpaid-orders-accordion-header"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-xl bg-[#501122]/10 border border-[#501122]/20 text-[#501122] flex items-center justify-center shrink-0">
                    <Bell className="h-4 w-4" />
                  </div>
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <h3 className="font-heading font-bold text-sm sm:text-base text-[#501122] truncate">
                      {unpaidOrders.length} {unpaidOrders.length === 1 ? 'Pedido en revisión' : 'Pedidos en revisión'}
                    </h3>
                    <span className="bg-[#C27A29]/15 text-[#C27A29] text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider shrink-0">
                      Por aprobar
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {unpaidAccordionOpen && (canScrollUnpaidLeft || canScrollUnpaidRight || unpaidOrders.length > 1) && (
                    <div className="flex items-center gap-1 mr-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => scrollUnpaidCarousel(-1)}
                        disabled={!canScrollUnpaidLeft}
                        className="h-7 w-7 rounded-full border border-[#501122]/15 bg-white text-[#501122] hover:bg-[#F3EBE0] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center transition-all cursor-pointer"
                        title="Anterior"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollUnpaidCarousel(1)}
                        disabled={!canScrollUnpaidRight}
                        className="h-7 w-7 rounded-full border border-[#501122]/15 bg-white text-[#501122] hover:bg-[#F3EBE0] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center transition-all cursor-pointer"
                        title="Siguiente"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                  <div className="h-7 w-7 rounded-full bg-[#501122]/5 text-[#501122] flex items-center justify-center">
                    <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${unpaidAccordionOpen ? 'rotate-180' : ''}`} />
                  </div>
                </div>
              </div>

              <div className={`accordion-grid-wrapper ${unpaidAccordionOpen ? 'is-open' : ''}`}>
                <div className="accordion-grid-content">
                  <div className="px-3 sm:px-4 pb-4 pt-3 border-t border-[#501122]/10 bg-[#F4EFE6]/70 relative">
                    {canScrollUnpaidLeft && (
                      <button
                        type="button"
                        onClick={() => scrollUnpaidCarousel(-1)}
                        className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full bg-white/95 border border-[#501122]/20 text-[#501122] shadow-md hover:bg-[#F3EBE0] items-center justify-center transition-all cursor-pointer"
                        title="Desplazar a la izquierda"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                    )}
                  {canScrollUnpaidRight && (
                    <button
                      type="button"
                      onClick={() => scrollUnpaidCarousel(1)}
                      className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full bg-white/95 border border-[#501122]/20 text-[#501122] shadow-md hover:bg-[#F3EBE0] items-center justify-center transition-all cursor-pointer"
                      title="Desplazar a la derecha"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}

                  <div
                    ref={unpaidCarouselRef}
                    onScroll={updateUnpaidCarouselScroll}
                    className={`flex items-stretch gap-4 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${unpaidOrders.length === 1 ? 'justify-start' : ''}`}
                    data-testid="unpaid-orders-carousel"
                  >
                    {unpaidOrders.map((uo) => {
                      const parsedWeb = parseWebOrderDetails(uo);
                      const { bankName, ref4, cleanNotes, importantNote, deliveryReference, customerReference, scheduledLabel } = parsedWeb;
                      const deliveryRef = deliveryReference;
                      const customerRef = customerReference;
                      const mapsUrl = getGoogleMapsUrl(uo);

                      const cleanPhone = String(uo.customer_phone || '').replace(/[^0-9]/g, '');
                      const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
                      const customersList = clientStats?.customers || getLocalCache('customers') || [];
                      const rawList = Array.isArray(customersList) ? customersList : (customersList.customers || []);
                      const localMatchedCustomer = rawList.find((c) => {
                        if (uo.customer_id && c?.id === uo.customer_id) return true;
                        const cPhone = String(c?.phone || '').replace(/[^0-9]/g, '');
                        if (!cPhone || !cleanPhone) return false;
                        const cLast10 = cPhone.length >= 10 ? cPhone.slice(-10) : cPhone;
                        return (
                          cPhone === cleanPhone ||
                          (last10.length >= 7 && cLast10 === last10) ||
                          (cleanPhone.length >= 7 && cPhone.endsWith(cleanPhone.slice(-7))) ||
                          (cPhone.length >= 7 && cleanPhone.endsWith(cPhone.slice(-7)))
                        );
                      });

                      const existingCustomer = uo.matched_customer || localMatchedCustomer || (
                        (parsedWeb.isExistingCustomer || uo.customer_id)
                          ? {
                              id: uo.customer_id || parsedWeb.existingCustomerId || null,
                              name: parsedWeb.existingCustomerName || uo.customer_name,
                              phone: uo.customer_phone,
                              gender: uo.customer_gender || null,
                              order_count: Math.max(parsedWeb.prevOrdersCount || 1, 1),
                            }
                          : null
                      );

                      const hasExistingCustomer = Boolean(existingCustomer);
                      const customerMode = hasExistingCustomer ? (onlineOrderCustomerModes[uo.id] || 'recurring') : 'new';
                      const isAssigningToRecurring = hasExistingCustomer && customerMode === 'recurring';
                      const inputCustomerName = uo.input_customer_name || parsedWeb.inputCustomerName || uo.customer_name;
                      const displayCustomerName = isAssigningToRecurring
                        ? (existingCustomer?.name || uo.customer_name)
                        : inputCustomerName;

                      const savedRecurringGender = isAssigningToRecurring
                        ? (existingCustomer?.gender || uo.customer_gender || null)
                        : null;
                      const currentGender = onlineOrderGenders[uo.id] || savedRecurringGender || null;
                      const showGenderPicker = !isAssigningToRecurring || !savedRecurringGender;

                      return (
                        <div
                          key={uo.id}
                          className={`shrink-0 bg-white p-3.5 sm:p-4 rounded-2xl border-2 border-[#501122]/20 shadow-md hover:shadow-lg hover:border-[#501122]/35 flex flex-col justify-between space-y-3 transition-all ${
                            unpaidOrders.length === 1 ? 'w-full max-w-lg' : 'w-[320px] sm:w-[350px] md:w-[365px]'
                          }`}
                        >
                          <div className="space-y-2.5">
                            {/* Cabecera: Nombre + Badges a la derecha + Total */}
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-sm sm:text-base font-bold text-[#501122] tracking-tight">
                                    {displayCustomerName}
                                  </span>

                                  {/* Burbuja Delivery (Azul) o Pickup (Amarillo) */}
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 shadow-2xs shrink-0 ${
                                      uo.order_type === 'delivery'
                                        ? 'bg-[#EBF3FF] text-[#1D4ED8] border border-[#BFDBFE]'
                                        : 'bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]'
                                    }`}
                                  >
                                    {uo.order_type === 'delivery' ? (
                                      <Truck className="h-2.5 w-2.5 stroke-[2.5]" />
                                    ) : (
                                      <ShoppingBag className="h-2.5 w-2.5 stroke-[2.5]" />
                                    )}
                                    <span>{uo.order_type === 'delivery' ? 'Delivery' : 'Pickup'}</span>
                                  </span>

                                  {/* Burbuja Cliente recurrente o nuevo */}
                                  {isAssigningToRecurring ? (
                                    <span className="text-[10px] font-bold text-[#92400E] bg-[#FEF3C7]/80 border border-[#FDE68A] px-2 py-0.5 rounded-full shrink-0">
                                      Recurrente · {existingCustomer?.order_count || 1} {(existingCustomer?.order_count || 1) === 1 ? 'pedido prev.' : 'pedidos prev.'}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-bold text-[#166534] bg-[#DCFCE7] border border-[#BBF7D0] px-2 py-0.5 rounded-full shrink-0">
                                      Cliente nuevo
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 flex-wrap text-xs text-[#78686C] mt-0.5">
                                  <a
                                    href={`https://wa.me/${String(uo.customer_phone || '').replace(/[^0-9]/g, '')}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#128C7E] font-bold hover:underline inline-flex items-center gap-1 font-mono text-[11px]"
                                  >
                                    <Phone className="h-3 w-3" />
                                    <span>{uo.customer_phone}</span>
                                  </a>
                                  {uo.created_at && (
                                    <span
                                      className="text-[10px] text-[#78686C] inline-flex items-center gap-1 bg-[#F3EBE0]/80 border border-[#501122]/10 px-1.5 py-0.5 rounded-md font-semibold"
                                      title={`Hora en que se hizo el pedido en la web: ${formatTimeCaracas(uo.created_at)}`}
                                    >
                                      <Clock className="h-2.5 w-2.5 text-[#C27A29]" />
                                      <span>Hecho {formatTimeCaracas(uo.created_at)}</span>
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="text-right shrink-0 bg-[#FAF7F2] px-2.5 py-1 rounded-xl border border-[#501122]/10">
                                <div className="font-heading font-black text-sm sm:text-base text-[#501122] leading-tight">
                                  ${Number(uo.total_usd || 0).toFixed(2)}
                                </div>
                                <div className="text-[10px] font-bold text-[#78686C]">
                                  {Math.round(Number(uo.total_usd || 0) * (rate || 36.5)).toLocaleString('es-VE')} Bs
                                </div>
                              </div>
                            </div>

                            {/* Aviso de número de celular ya registrado + Selector entre Asignar a recurrente y Crear nuevo */}
                            {hasExistingCustomer && (
                              <div
                                className="bg-[#FEF3C7]/55 border border-[#FDE68A] rounded-xl p-2.5 space-y-2"
                                data-testid={`online-order-existing-customer-box-${uo.id}`}
                              >
                                <p className="text-[11px] leading-snug text-[#78350F]">
                                  Este número de celular ya lo tenemos registrado como:{' '}
                                  <strong className="font-bold text-[#501122]">{existingCustomer.name}</strong>
                                  {inputCustomerName &&
                                    String(inputCustomerName).trim().toLowerCase() !== String(existingCustomer.name || '').trim().toLowerCase() && (
                                      <span className="block text-[10px] text-[#92400E] mt-0.5">
                                        Nombre ingresado en el pedido: <strong className="font-semibold">{inputCustomerName}</strong>
                                      </span>
                                    )}
                                </p>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setOnlineOrderCustomerModes(prev => ({ ...prev, [uo.id]: 'recurring' }))}
                                    data-testid={`online-order-mode-recurring-${uo.id}`}
                                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer border ${
                                      customerMode === 'recurring'
                                        ? 'bg-[#501122] text-white border-[#501122] shadow-2xs'
                                        : 'bg-white text-[#501122] border-[#501122]/20 hover:bg-[#FAF7F2]'
                                    }`}
                                  >
                                    <UserCheck className="h-3 w-3 shrink-0" />
                                    <span>Asignar a recurrente</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setOnlineOrderCustomerModes(prev => ({ ...prev, [uo.id]: 'new' }))}
                                    data-testid={`online-order-mode-new-${uo.id}`}
                                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer border ${
                                      customerMode === 'new'
                                        ? 'bg-[#166534] text-white border-[#166534] shadow-2xs'
                                        : 'bg-white text-[#166534] border-[#166534]/25 hover:bg-[#DCFCE7]/40'
                                    }`}
                                  >
                                    <UserPlus className="h-3 w-3 shrink-0" />
                                    <span>Crear nuevo</span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Resumen del pedido y pago */}
                            <div className="text-xs text-neutral-700 space-y-1.5 bg-[#FAF7F2] p-2.5 rounded-xl border border-[#501122]/10">
                              <div className="font-semibold text-[#341F23]">
                                {(uo.items || []).map((it) => `${it.quantity}x ${it.flavor_name || it.flavor?.name || 'Tiramisú'}`).join(', ')}
                              </div>

                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {/* Ubicación por GPS en formato burbuja clickeable similar a la del banco */}
                                {uo.order_type === 'delivery' && (
                                  mapsUrl ? (
                                    <a
                                      href={mapsUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-[10px] text-[#501122] bg-[#501122]/10 hover:bg-[#501122]/20 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 font-semibold transition-colors cursor-pointer group"
                                      title="Abrir ubicación en Google Maps"
                                    >
                                      <MapPin className="h-3 w-3 shrink-0 text-[#501122]" />
                                      <span>Ubicación por GPS</span>
                                      <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-60 group-hover:opacity-100" />
                                    </a>
                                  ) : (
                                    <span className="text-[10px] text-[#501122] bg-[#501122]/10 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 font-semibold">
                                      <MapPin className="h-3 w-3 shrink-0 text-[#501122]" />
                                      <span>Ubicación por GPS</span>
                                    </span>
                                  )
                                )}

                                {(bankName || ref4) && (
                                  <span className="text-[10px] text-[#501122] bg-[#501122]/10 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1">
                                    <Landmark className="h-3 w-3 shrink-0" />
                                    <span className="font-semibold">
                                      {bankName || 'Pago Móvil'}{ref4 ? ` ${ref4}` : ''}
                                    </span>
                                  </span>
                                )}
                                {deliveryRef && (
                                  <span
                                    className="text-[10px] text-[#501122] bg-[#F3EBE0]/90 border border-[#501122]/15 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 font-medium max-w-full"
                                    title="Ubicación por zona"
                                    data-testid={`uo-delivery-ref-${uo.id}`}
                                  >
                                    <MapPin className="h-3 w-3 shrink-0 text-[#C27A29]" />
                                    <span className="break-words font-semibold text-[#501122]">{deliveryRef}</span>
                                  </span>
                                )}
                                {(uo.scheduled_for || scheduledLabel) && (
                                  <span
                                    className="text-[10px] text-[#501122] bg-[#F3EBE0]/90 border border-[#501122]/15 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 font-semibold"
                                    title="Pedido programado"
                                    data-testid={`uo-scheduled-${uo.id}`}
                                  >
                                    <Clock className="h-3 w-3 shrink-0 text-[#C27A29]" strokeWidth={2.25} />
                                    <span>{formatOnlineScheduledText(uo.scheduled_for, scheduledLabel)}</span>
                                  </span>
                                )}
                                {customerRef && (
                                  <span
                                    className="text-[10px] text-[#501122] bg-[#F3EBE0]/80 border border-[#501122]/10 rounded-md px-1.5 py-0.5 inline-flex items-start gap-1 max-w-full"
                                    title="Referencia escrita por el cliente"
                                    data-testid={`uo-customer-ref-${uo.id}`}
                                  >
                                    <FileText className="h-3 w-3 mt-0.5 shrink-0 text-[#501122]" />
                                    <span className="break-words"><strong className="font-semibold">Referencia:</strong> {customerRef}</span>
                                  </span>
                                )}
                                {uo.velitas && (
                                  <span className="text-[10px] text-[#C27A29] bg-[#C27A29]/10 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1">
                                    <Cake className="h-3 w-3 shrink-0" />
                                    <span className="font-semibold">Con velitas</span>
                                  </span>
                                )}
                                {(uo.receiver_name || uo.receiver_phone) && (
                                  <span
                                    className="text-[10px] text-[#501122] bg-[#F3EBE0]/80 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 max-w-full"
                                    title="Recibe otra persona"
                                  >
                                    <UserRound className="h-3 w-3 shrink-0" />
                                    <span className="font-semibold break-words">
                                      {uo.receiver_name || ''}
                                      {uo.receiver_name && uo.receiver_phone ? ' · ' : ''}
                                      {uo.receiver_phone || ''}
                                    </span>
                                  </span>
                                )}
                                {cleanNotes && (
                                  <span
                                    className="text-[10px] text-[#501122] bg-[#F3EBE0]/80 rounded-md px-1.5 py-0.5 inline-flex items-start gap-1 max-w-full"
                                    title="Nota para la bolsa"
                                  >
                                    <Pencil className="h-3 w-3 mt-0.5 shrink-0 text-[#501122]" />
                                    <span className="break-words">{cleanNotes}</span>
                                  </span>
                                )}
                                {importantNote && (
                                  <span
                                    className="text-[10px] text-[#854D0E] bg-[#FEF3C7]/75 border border-[#FDE68A] rounded-md px-1.5 py-0.5 inline-flex items-start gap-1 max-w-full"
                                    title="Importante"
                                  >
                                    <Info className="h-3 w-3 mt-0.5 shrink-0 text-[#C27A29]" />
                                    <span className="break-words">{importantNote}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Fila inferior: Selección de género a la izquierda y botones de Aprobar/Rechazar a la derecha */}
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#501122]/10">
                            {/* Género del cliente */}
                            <div className="flex items-center gap-1.5 min-w-0">
                              {showGenderPicker ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-bold text-[#501122] whitespace-nowrap">
                                    Género:
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setOnlineOrderGenders(prev => ({ ...prev, [uo.id]: 'M' }))}
                                      title="Hombre (♂)"
                                      className={`h-8 px-3 rounded-xl text-base font-bold flex items-center justify-center transition-all cursor-pointer border shadow-2xs active:scale-95 ${
                                        currentGender === 'M'
                                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs ring-2 ring-blue-300'
                                          : 'bg-blue-50/80 hover:bg-blue-100 text-blue-600 border-blue-200 hover:border-blue-300'
                                      }`}
                                    >
                                      <span className="leading-none">&#9794;</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setOnlineOrderGenders(prev => ({ ...prev, [uo.id]: 'F' }))}
                                      title="Mujer (♀)"
                                      className={`h-8 px-3 rounded-xl text-base font-bold flex items-center justify-center transition-all cursor-pointer border shadow-2xs active:scale-95 ${
                                        currentGender === 'F'
                                          ? 'bg-pink-600 text-white border-pink-600 shadow-xs ring-2 ring-pink-300'
                                          : 'bg-pink-50/80 hover:bg-pink-100 text-pink-600 border-pink-200 hover:border-pink-300'
                                      }`}
                                    >
                                      <span className="leading-none">&#9792;</span>
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="text-[11px] font-semibold text-neutral-500 flex items-center gap-1">
                                  {currentGender === 'M' && (
                                    <span className="text-blue-600 font-bold inline-flex items-center gap-0.5">
                                      &#9794; Hombre
                                    </span>
                                  )}
                                  {currentGender === 'F' && (
                                    <span className="text-pink-600 font-bold inline-flex items-center gap-0.5">
                                      &#9792; Mujer
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Botones Aprobar y Rechazar a la derecha */}
                            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                              <button
                                type="button"
                                onClick={() => handleApproveOnlineOrder(uo)}
                                className="flex items-center justify-center gap-1 py-1.5 px-3 bg-[#2E7D32] hover:bg-[#256829] text-white rounded-xl text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
                                title="Aprobar pedido"
                              >
                                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                                <span>Aprobar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectingOnlineOrder(uo)}
                                className="flex items-center justify-center gap-1 py-1.5 px-2.5 text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer shrink-0"
                                title="Rechazar y cancelar pedido"
                              >
                                <X className="h-3.5 w-3.5 stroke-[2.5]" />
                                <span>Rechazar</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
            </div>
          )}

          {/* Filtros unificados en una sola fila: estados + tiempo (hoy/futuros) a la izquierda, tipo a la derecha */}
          <div className="flex items-center justify-between gap-3 flex-wrap" data-testid="orders-filters-bar">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <div className="flex flex-wrap gap-1.5" data-testid="status-chips">
                {STATUS_CHIPS.map(s => {
                  const active = Array.isArray(statusFilter) ? statusFilter.includes(s.id) : statusFilter === s.id;
                  const visibleCount = (Array.isArray(orders) ? orders : []).filter(o => o.status !== 'sin_pagar' && (s.id === 'all' || o.status === s.id)).length;
                  const Icon = s.icon;
                  return (
                  <button key={s.id} onClick={() => toggleStatusFilter(s.id)} data-testid={`chip-${s.id}`}
                    title={s.label}
                    className={`h-10 w-10 rounded-full flex items-center justify-center transition-all relative
                      ${active ? s.cls + ' shadow-md scale-105' : 'bg-white text-[#78686C] border border-[#501122]/10 hover:border-[#501122]/30'}`}>
                    <Icon className="h-4 w-4" />
                    {active && (
                      <span className="absolute -top-1 -right-1 bg-white text-[#501122] rounded-full min-w-[18px] h-[18px] flex items-center justify-center text-[9px] font-bold border border-[#501122]/15 shadow" data-testid={`chip-count-${s.id}`}>
                        {visibleCount}
                      </span>
                    )}
                  </button>
                  );
                })}
              </div>

              <div className="h-6 w-px bg-[#501122]/15 mx-0.5 hidden sm:block" />

              {/* Filtros de tiempo: Hoy y Futuros encapsulados en barra completa */}
              <div className="flex gap-1 bg-[#F0E4D8] rounded-full p-1" data-testid="time-chips">
                {[
                  {
                    id: 'hoy',
                    label: 'Hoy',
                    icon: CalendarDays,
                  },
                  {
                    id: 'futuros',
                    label: 'Futuros',
                    icon: CalendarClock,
                  },
                ].map(t => {
                  const active = Array.isArray(timeFilter) ? timeFilter.includes(t.id) : timeFilter === t.id;
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTimeFilter(t.id)}
                      data-testid={`time-chip-${t.id}`}
                      title={`Filtrar pedidos de ${t.label}`}
                      className={`flex items-center gap-1.5 px-3 h-8 rounded-full text-[11px] font-bold uppercase tracking-wider transition-all
                        ${active ? 'bg-[#501122] text-white shadow-md' : 'text-[#78686C] hover:text-[#501122]'}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex gap-1 bg-[#F0E4D8] rounded-full p-1" data-testid="order-type-filter">
              {[
                { id: 'all', label: 'Todos', icon: Package },
                { id: 'delivery', label: 'Delivery', icon: Truck },
                { id: 'pickup', label: 'Pickup', icon: ShoppingBag },
                { id: 'tienda', label: 'Tienda', icon: Store },
              ].map(t => {
                const active = typeFilter === t.id;
                const Icon = t.icon;
                return (
                  <button key={t.id} type="button" onClick={() => setTypeFilter(t.id)} data-testid={`type-chip-${t.id}`}
                    className={`flex items-center gap-1.5 px-3 h-8 rounded-full text-[11px] font-bold uppercase tracking-wider transition-all
                      ${active ? 'bg-[#501122] text-white shadow-md' : 'text-[#78686C] hover:text-[#501122]'}`}>
                    <Icon className="h-3.5 w-3.5" />{t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 shadow-[0_8px_30px_rgba(80,17,34,0.03)] overflow-hidden">
            {ordersForList.length === 0 ? <p className="text-center py-16 text-[#78686C]">Sin pedidos</p> : (
              <div>
                {visibleOrdersForList.map(o => {
                  const isWaitNoticeDelivery = o.wait_for_notice && o.order_type === 'delivery';
                  const gradientClass = isWaitNoticeDelivery
                    ? 'bg-gradient-to-l from-gray-400/40 via-white to-white'
                    : ({
                        pendiente: 'bg-gradient-to-l from-amber-300/45 via-white to-white',
                        en_camino: 'bg-gradient-to-l from-blue-400/40 via-white to-white',
                        entregado: 'bg-gradient-to-l from-[#3F634A]/35 via-white to-white',
                        cancelado: 'bg-gradient-to-l from-red-400/25 via-white to-white',
                      }[o.status] || '');
                  const highlightMode = orderCardHighlights[String(o.id)] || null;
                  const highlightClass = highlightMode ? 'z-10' : '';
                  const webOrder = isWebOrder(o);
                  const { bankName: webBank, ref4: webRef, cleanNotes, importantNote, deliveryReference, customerReference } = parseWebOrderDetails(o);
                  const deliveryRef = deliveryReference;
                  const customerRef = customerReference;
                  const typeConfig = {
                    tienda: { icon: Store, bg: 'bg-emerald-100 text-emerald-800 border-emerald-200', border: '!border-l-4 !border-l-emerald-600', label: 'Tienda' },
                    pickup: { icon: ShoppingBag, bg: 'bg-[#C27A29]/15 text-[#C27A29] border-[#C27A29]/30', border: '!border-l-4 !border-l-amber-400', label: 'Pickup' },
                    delivery: { icon: Truck, bg: 'bg-blue-100 text-blue-800 border-blue-200', border: '!border-l-4 !border-l-blue-500', label: 'Delivery' },
                  }[o.order_type] || { icon: Truck, bg: 'bg-blue-100 text-blue-800 border-blue-200', border: '!border-l-4 !border-l-blue-500', label: 'Delivery' };
                  const TypeIcon = typeConfig.icon;

                  return (
                  <div
                    key={o.id}
                    ref={(el) => registerOrderCardRef(o.id, el)}
                    data-testid={`order-row-${o.id}`}
                    data-order-status={o.status}
                    className={`p-3.5 px-4 flex flex-col md:flex-row md:items-center gap-3 relative min-h-[84px] border-t border-[#501122]/15 first:border-t-0 transition-[box-shadow,background-color] duration-500 ease-out will-change-transform ${gradientClass} ${typeConfig.border} ${highlightClass}`}
                  >
                    <div className="flex items-start md:items-center gap-3 flex-1 min-w-0">
                      {/* Icono al comienzo del pedido */}
                      <div className={`p-2.5 rounded-2xl border flex items-center justify-center shrink-0 ${typeConfig.bg}`} title={`Tipo: ${typeConfig.label}`} data-testid={`order-type-icon-${o.id}`}>
                        <TypeIcon className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-heading text-[#501122] text-sm font-bold truncate">{o.customer_name}</span>
                          <span ref={(el) => registerOrderStatusBadgeRef(o.id, el)} className="inline-flex shrink-0">
                            <Badge
                              data-testid={`order-status-badge-${o.id}`}
                              className={`${isWaitNoticeDelivery && o.status === 'pendiente' ? 'bg-gray-200/95 text-gray-700' : statusColors[o.status]} rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border-0 pointer-events-none hover:bg-current/0 shrink-0 transition-colors duration-300`}
                            >
                              {isWaitNoticeDelivery && o.status === 'pendiente' ? 'Esperando Aviso' : statusLabels[o.status]}
                            </Badge>
                          </span>
                          {webOrder ? (
                            <span
                              className="text-[10px] text-[#78686C] shrink-0 inline-flex items-center gap-1 bg-[#F3EBE0]/80 border border-[#501122]/10 px-1.5 py-0.5 rounded-md"
                              title={`Pedido hecho en la web a las ${formatTimeCaracas(o.created_at)}`}
                              data-testid={`order-web-time-${o.id}`}
                            >
                              <Globe className="h-2.5 w-2.5 text-[#C27A29]" />
                              <span>Web · <span className="font-semibold text-[#501122]">{formatTimeCaracas(o.created_at)}</span></span>
                            </span>
                          ) : (
                            o.created_by_name && <span className="text-[10px] text-[#78686C] shrink-0">por <span className="font-semibold text-[#501122]">{o.created_by_name}</span></span>
                          )}
                        </div>
                        <p className="text-xs text-[#78686C] mt-0.5">{o.items?.map(i => `${i.flavor_name} x${i.quantity}`).join(', ')}</p>
                        {(cleanNotes || importantNote || deliveryRef || customerRef || o.scheduled_for || o.velitas || o.receiver_name || o.receiver_phone || (webOrder && (webBank || webRef))) && (
                          <div className="mt-1.5 flex flex-wrap items-center justify-start gap-1" data-testid={`order-meta-${o.id}`}>
                            {webOrder && (webBank || webRef) && (
                              <span className="text-[10px] text-[#501122] bg-[#501122]/10 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1" title="Banco y referencia del pago" data-testid={`order-bank-ref-${o.id}`}>
                                <Landmark className="h-3 w-3 shrink-0" />
                                <span className="font-semibold">
                                  {webBank || 'Pago Móvil'}{webRef ? ` ${webRef}` : ''}
                                </span>
                              </span>
                            )}
                            {deliveryRef && (
                              <span
                                className="text-[10px] text-[#501122] bg-[#F3EBE0]/90 border border-[#501122]/15 rounded-md px-1.5 py-0.5 inline-flex items-start gap-1 max-w-full"
                                title="Ubicación por zona"
                                data-testid={`order-delivery-ref-${o.id}`}
                              >
                                <MapPin className="h-3 w-3 mt-0.5 shrink-0 text-[#C27A29]" />
                                <span className="break-words font-semibold text-[#501122]">{deliveryRef}</span>
                              </span>
                            )}
                            {customerRef && (
                              <span
                                className="text-[10px] text-[#501122] bg-[#F3EBE0]/80 border border-[#501122]/10 rounded-md px-1.5 py-0.5 inline-flex items-start gap-1 max-w-full"
                                title="Referencia escrita por el cliente"
                                data-testid={`order-customer-ref-${o.id}`}
                              >
                                <FileText className="h-3 w-3 mt-0.5 shrink-0 text-[#501122]" />
                                <span className="break-words"><strong className="font-semibold">Referencia:</strong> {customerRef}</span>
                              </span>
                            )}
                            {o.scheduled_for && (
                              <span className="text-[10px] text-[#501122] bg-[#F3EBE0]/90 border border-[#501122]/15 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 font-semibold" title="Pedido programado" data-testid={`order-scheduled-${o.id}`}>
                                <Clock className="h-3 w-3 shrink-0 text-[#C27A29]" strokeWidth={2.25} />
                                <span>{formatScheduledDate(o.scheduled_for)}</span>
                              </span>
                            )}
                            {o.velitas && (
                              <span className="text-[10px] text-[#C27A29] bg-[#C27A29]/10 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1" title="Requiere velitas" data-testid={`order-velitas-${o.id}`}>
                                <Cake className="h-3 w-3 shrink-0" />
                                <span className="font-semibold">Con velitas</span>
                              </span>
                            )}
                            {(o.receiver_name || o.receiver_phone) && (
                              <span className="text-[10px] text-[#501122] bg-[#F3EBE0]/80 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 max-w-full" title="Recibe otra persona" data-testid={`order-receiver-${o.id}`}>
                                <UserRound className="h-3 w-3 shrink-0" />
                                <span className="font-semibold break-words">
                                  {o.receiver_name || ''}
                                  {o.receiver_name && o.receiver_phone ? ' · ' : ''}
                                  {o.receiver_phone || ''}
                                </span>
                              </span>
                            )}
                            {cleanNotes && (
                              <span
                                className="text-[10px] text-[#501122] bg-[#F3EBE0]/80 rounded-md px-1.5 py-0.5 inline-flex items-start gap-1 max-w-full"
                                title="Nota para la bolsa"
                                data-testid={`order-notes-${o.id}`}
                              >
                                <Pencil className="h-3 w-3 mt-0.5 shrink-0 text-[#501122]" />
                                <span className="break-words">{cleanNotes}</span>
                              </span>
                            )}
                            {importantNote && (
                              <span
                                className="text-[10px] text-[#854D0E] bg-[#FEF3C7]/75 border border-[#FDE68A] rounded-md px-1.5 py-0.5 inline-flex items-start gap-1 max-w-full"
                                title="Importante"
                                data-testid={`order-important-${o.id}`}
                              >
                                <Info className="h-3 w-3 mt-0.5 shrink-0 text-[#C27A29]" />
                                <span className="break-words">{importantNote}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    {Array.isArray(o.items) && o.items.length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-1.5 pb-2 md:py-1 pl-11 md:pl-0 md:justify-end shrink-0 md:max-w-[240px] lg:max-w-[300px]"
                        data-testid={`order-items-visual-${o.id}`}
                      >
                        {o.items.map((it, itemIdx) => {
                          const itemLabel = it.flavor_name || it.name || 'Tiramisú';
                          const itemImage = flavorLookup.getImage(it);
                          const initials = itemLabel
                            .split(/\s+/)
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((w) => w[0])
                            .join('')
                            .toUpperCase() || 'T';
                          return (
                            <div
                              key={it.id || `${o.id}-item-${itemIdx}`}
                              className="relative w-9 h-9 sm:w-10 sm:h-10 shrink-0 select-none"
                              title={`${itemLabel} x${it.quantity}`}
                              data-testid={`order-item-thumb-${o.id}-${itemIdx}`}
                            >
                              <div className="w-full h-full rounded-2xl border border-[#501122]/25 bg-[#FFFEE8] overflow-hidden shadow-2xs flex items-center justify-center">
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
                                    <span className="hidden w-full h-full items-center justify-center bg-[#F3EBE0] font-heading text-[10px] font-bold text-[#501122]">
                                      {initials}
                                    </span>
                                  </>
                                ) : (
                                  <span className="w-full h-full flex items-center justify-center bg-[#F3EBE0] font-heading text-[10px] font-bold text-[#501122]">
                                    {initials}
                                  </span>
                                )}
                              </div>
                              <span
                                className="absolute -bottom-2 left-1/2 -translate-x-1/2 min-w-[14px] h-[14px] px-[3px] rounded-full bg-[#501122] text-white font-['Outfit',sans-serif] not-italic text-[8.5px] font-bold tabular-nums leading-none flex items-center justify-center ring-1 ring-white shadow-xs"
                                data-testid={`order-item-qty-${o.id}-${itemIdx}`}
                              >
                                {it.quantity}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex items-center gap-3 md:gap-4 shrink-0 justify-between md:justify-end border-t md:border-t-0 pt-2 md:pt-0 border-[#501122]/10">
                      <div className="text-right text-[10px] space-y-0 relative shrink-0 min-w-[125px]">
                        <p><span className="text-[#78686C]">Producto:</span> <span className="font-semibold text-[#501122]">{formatUSD(o.items_total || 0)}</span> <span className="text-[#78686C]">/ {formatVES(o.items_total || 0, rate)}</span></p>
                        {o.order_type === 'delivery' && (
                          <p>
                            <span className="text-[#78686C]">Delivery:</span>{' '}
                            {o.delivery_fee > 0 ? (
                              <><span className="font-semibold text-[#3F634A]">{formatDeliveryUSD(o.delivery_fee || 0)}</span> <span className="text-[#78686C]">/ {formatVES(o.delivery_fee || 0, rate)}</span></>
                            ) : (
                              <span className="text-[#78686C]/70 font-medium">$0.0 (Gratis)</span>
                            )}
                          </p>
                        )}
                        <p className="pt-0.5 border-t border-[#501122]/10">
                          <span className="text-[#78686C] font-semibold">Total:</span> <span className="font-heading text-[#501122] text-sm">{formatUSD(o.total_usd)}</span> <span className="text-[#78686C]">/ {formatVES(o.total_usd, rate)}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 justify-end">
                        {o.order_type === 'delivery' && ['pendiente', 'sin_pagar', 'en_camino'].includes(o.status) && !(isWaitNoticeDelivery && o.status !== 'en_camino') ? (
                          <Popover
                            open={openAssignPopoverId === o.id}
                            onOpenChange={(isOpen) => {
                              if (!isOpen) setSelectingDeliveryTarget(null);
                              setOpenAssignPopoverId(isOpen ? o.id : null);
                            }}
                          >
                            <PopoverTrigger asChild>
                              <button type="button" className="flex items-center gap-1 rounded-full hover:bg-[#F3EBE0]/60 active:scale-95 transition-all duration-150 px-0.5 py-1" data-testid={`assign-delivery-btn-${o.id}`} title={o.delivery_id ? `${o.delivery_name || 'Repartidor'} · Cambiar delivery` : 'Asignar delivery'}>
                                <div ref={(el) => registerOrderAssignCircleRef(o.id, el)} className={justAssignedOrderId === o.id ? 'assign-delivery-avatar-pop' : ''}>
                                  {o.delivery_id ? (
                                    <Avatar src={o.delivery_photo_url} name={o.delivery_name} size={38} testId={`order-delivery-avatar-${o.id}`} />
                                  ) : (
                                    <div className="w-[38px] h-[38px] rounded-full border-2 border-dashed border-[#501122]/30 flex items-center justify-center text-[#501122]/50 shrink-0">
                                      <Truck className="h-4 w-4" />
                                    </div>
                                  )}
                                </div>
                                <div ref={(el) => registerOrderDateTimeRef(o.id, el)} className="text-right">
                                  {formatOrderDateTime(o.created_at)}
                                </div>
                              </button>
                            </PopoverTrigger>
                            <PopoverContent className="assign-delivery-popover w-64 p-2 rounded-2xl border-[#501122]/10 shadow-xl" align="end" data-testid={`assign-popover-${o.id}`}>
                              <p className="text-[10px] uppercase tracking-wider text-[#78686C] font-semibold px-2 py-1">Elegir delivery</p>
                              <div className="max-h-64 overflow-y-auto space-y-1">
                                {users.filter(u => u.role === 'delivery' && u.id !== o.delivery_id).map((u, idx) => {
                                  const isSelected = selectingDeliveryTarget?.orderId === o.id && selectingDeliveryTarget?.deliveryId === u.id;
                                  return (
                                    <button
                                      key={u.id}
                                      type="button"
                                      onClick={() => handleSelectDeliveryWithAnim(o.id, u.id)}
                                      style={{ animationDelay: `${Math.min(idx, 6) * 35}ms` }}
                                      className={`assign-delivery-option w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl transition-all duration-150 text-left ${
                                        isSelected
                                          ? 'bg-[#3F634A]/15 ring-1 ring-[#3F634A]/40 scale-[0.98]'
                                          : 'hover:bg-[#F3EBE0]/80 active:scale-[0.97]'
                                      }`}
                                      data-testid={`assign-option-${o.id}-${u.id}`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <Avatar src={u.photo_data_url} name={u.name} size={32} />
                                        <span className={`text-sm font-medium truncate ${isSelected ? 'text-[#3F634A] font-semibold' : 'text-[#501122]'}`}>{u.name}</span>
                                      </div>
                                      {isSelected && (
                                        <span className="assign-delivery-check-pop w-5 h-5 rounded-full bg-[#3F634A] text-white flex items-center justify-center shrink-0">
                                          <Check className="h-3 w-3" strokeWidth={3} />
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                                {users.filter(u => u.role === 'delivery' && u.id !== o.delivery_id).length === 0 && (
                                  <p className="text-xs text-[#78686C] px-2 py-2">No hay otros deliverys disponibles</p>
                                )}
                                {o.delivery_id && (() => {
                                  const isUnassigning = selectingDeliveryTarget?.orderId === o.id && selectingDeliveryTarget?.deliveryId === '__unassign__';
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => handleUnassignDeliveryWithAnim(o.id)}
                                      className={`assign-delivery-option w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl transition-all duration-150 text-left text-red-500 ${
                                        isUnassigning
                                          ? 'bg-red-100 ring-1 ring-red-300 scale-[0.98]'
                                          : 'hover:bg-red-50 active:scale-[0.97]'
                                      }`}
                                      data-testid={`unassign-option-${o.id}`}
                                    >
                                      <div className="flex items-center gap-2">
                                        <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center">
                                          <Undo2 className="h-3.5 w-3.5" />
                                        </div>
                                        <span className="text-sm font-medium">Devolver a Disponibles</span>
                                      </div>
                                      {isUnassigning && (
                                        <span className="assign-delivery-check-pop w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shrink-0">
                                          <Check className="h-3 w-3" strokeWidth={3} />
                                        </span>
                                      )}
                                    </button>
                                  );
                                })()}
                              </div>
                            </PopoverContent>
                          </Popover>
                        ) : (
                          <div className="flex items-center gap-1 px-0.5 py-1" title={o.delivery_name || undefined}>
                            {o.delivery_id && (
                              <Avatar src={o.delivery_photo_url} name={o.delivery_name} size={38} testId={`order-delivery-avatar-${o.id}`} />
                            )}
                            <div ref={(el) => registerOrderDateTimeRef(o.id, el)} className="text-right">
                              {formatOrderDateTime(o.created_at)}
                            </div>
                          </div>
                        )}
                      </div>
                      <div ref={(el) => registerOrderActionBtnsRef(o.id, el)} className="flex items-center gap-1.5 shrink-0">
                        {o.wait_for_notice && o.order_type === 'delivery' && o.status !== 'entregado' && o.status !== 'cancelado' && (
                          <button
                            ref={(el) => registerOrderWaitBtnRef(o.id, el)}
                            type="button"
                            onClick={() => toggleWaitNotice(o.id, true)}
                            data-testid={`wait-notice-release-btn-${o.id}`}
                            title="Llevar ahora (quitar esperar aviso)"
                            aria-label="Llevar ahora"
                            className="flex items-center justify-center h-10 w-10 rounded-full bg-gray-600 hover:bg-gray-700 text-white shadow-sm shrink-0 transition-colors"
                          >
                            <Send className="h-[18px] w-[18px]" strokeWidth={2.2} />
                          </button>
                        )}
                        {(o.order_type === 'pickup' || o.order_type === 'tienda') && o.status === 'pendiente' && (
                          <button type="button" onClick={() => updateStatus(o.id, 'entregado')} data-testid={`admin-pickup-deliver-inline-${o.id}`}
                            title="Marcar como Entregado"
                            aria-label="Marcar como Entregado"
                            className="flex items-center justify-center h-10 w-10 rounded-full bg-[#3F634A] hover:bg-[#2E4A37] text-white shadow-sm shrink-0 transition-colors">
                            <ThumbsUp className="h-[18px] w-[18px]" strokeWidth={2.2} />
                          </button>
                        )}
                        {['pendiente', 'sin_pagar'].includes(o.status) && (
                          <button type="button" onClick={() => togglePrepared(o.id, !o.prepared)} data-testid={`prepared-toggle-${o.id}`}
                            title={o.prepared ? `Preparado por ${o.prepared_by_name || '-'}` : 'Marcar como preparado/listo'}
                            className={`flex items-center justify-center h-10 w-10 rounded-full transition-all shrink-0
                              ${o.prepared ? 'bg-[#3F634A] text-white shadow-sm' : 'bg-white border border-[#501122]/15 text-[#78686C] hover:border-[#3F634A]/40 hover:text-[#3F634A]'}`}>
                            <Box className="h-[18px] w-[18px]" strokeWidth={2.2} />
                          </button>
                        )}
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              data-testid={`order-options-trigger-${o.id}`}
                              title="Opciones del pedido"
                              className="h-10 w-10 rounded-full bg-white border border-[#501122]/15 text-[#501122] hover:bg-[#F3EBE0] flex items-center justify-center transition-all shadow-sm shrink-0"
                            >
                              <MoreVertical className="h-[18px] w-[18px]" />
                            </button>
                          </PopoverTrigger>
                        <PopoverContent align="end" className="w-52 p-1.5 rounded-2xl bg-white border border-[#501122]/15 shadow-xl space-y-1 z-50">
                          {['pendiente', 'en_camino'].includes(o.status) && (
                            <PopoverClose asChild>
                              <button
                                type="button"
                                onClick={() => updateStatus(o.id, 'entregado')}
                                data-testid={`mark-delivered-order-${o.id}`}
                                className="w-full text-left px-3 py-2 text-xs font-semibold text-[#3F634A] hover:bg-[#3F634A]/10 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <ThumbsUp className="h-3.5 w-3.5 text-[#3F634A]" strokeWidth={2.2} />
                                <span>Marcar como entregado</span>
                              </button>
                            </PopoverClose>
                          )}
                          {o.order_type === 'delivery' && o.status !== 'cancelado' && (
                            <PopoverClose asChild>
                              <button
                                type="button"
                                onClick={() => {
                                  const link = `${window.location.origin}/rastreo/${o.id}`;
                                  if (navigator.clipboard?.writeText) {
                                    navigator.clipboard.writeText(link).then(() => {
                                      toast.success('Link de rastreo copiado al portapapeles');
                                    }).catch(() => {});
                                  }
                                }}
                                data-testid={`copy-tracking-link-${o.id}`}
                                className="w-full text-left px-3 py-2 text-xs font-semibold text-[#501122] hover:bg-[#F3EBE0]/80 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <ExternalLink className="h-3.5 w-3.5 text-[#C27A29]" />
                                <span>Copiar link de rastreo</span>
                              </button>
                            </PopoverClose>
                          )}
                          {o.status !== 'cancelado' && o.status !== 'entregado' && (
                            <PopoverClose asChild>
                              <button
                                type="button"
                                onClick={() => setEditingOrder(o)}
                                data-testid={`edit-order-${o.id}`}
                                className="w-full text-left px-3 py-2 text-xs font-semibold text-[#501122] hover:bg-[#F3EBE0]/80 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5 text-[#501122]" />
                                <span>Editar pedido</span>
                              </button>
                            </PopoverClose>
                          )}
                          {o.delivery_id && ['pendiente', 'en_camino'].includes(o.status) && (
                            <PopoverClose asChild>
                              <button
                                type="button"
                                onClick={() => unassignDelivery(o.id)}
                                data-testid={`unassign-order-${o.id}`}
                                className="w-full text-left px-3 py-2 text-xs font-semibold text-[#C27A29] hover:bg-[#C27A29]/10 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <Undo2 className="h-3.5 w-3.5 text-[#C27A29]" />
                                <span>Devolver a Disponibles</span>
                              </button>
                            </PopoverClose>
                          )}
                          {o.status === 'entregado' && (
                            <PopoverClose asChild>
                              <button
                                type="button"
                                onClick={() => updateStatus(o.id, o.delivery_id ? 'en_camino' : 'pendiente')}
                                data-testid={`revert-order-${o.id}`}
                                className="w-full text-left px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <Undo2 className="h-3.5 w-3.5 text-amber-600" />
                                <span>Revertir entregado</span>
                              </button>
                            </PopoverClose>
                          )}
                          {o.status !== 'cancelado' && o.status !== 'entregado' && (
                            <PopoverClose asChild>
                              <button
                                type="button"
                                onClick={() => cancelOrder(o.id)}
                                data-testid={`cancel-order-${o.id}`}
                                className="w-full text-left px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5 text-amber-600" />
                                <span>Cancelar pedido</span>
                              </button>
                            </PopoverClose>
                          )}
                          <PopoverClose asChild>
                            <button
                              type="button"
                              onClick={() => setDeletingOrderId(o.id)}
                              data-testid={`delete-order-${o.id}`}
                              className="w-full text-left px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-red-500" />
                              <span>Eliminar pedido</span>
                            </button>
                          </PopoverClose>
                        </PopoverContent>
                        </Popover>
                      </div>
                    </div>
                  </div>
                  );
                })}
                {ordersForList.length > pedidosLimit && (
                  <div className="p-4 text-center">
                    <Button variant="outline" onClick={() => setPedidosLimit(prev => prev + 10)} className="border-[#501122]/15 text-[#501122] rounded-full h-10 px-6" data-testid="load-more-orders">
                      Ver mas ({ordersForList.length - pedidosLimit} restantes)
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
          </div>{/* /pedidos left */}

          {/* RIGHT: mapa fijo a la derecha viewport-height, con handle izq para redimensionar horizontal */}
          <aside className={`order-1 xl:order-2 xl:sticky xl:top-4 h-[380px] sm:h-[440px] md:h-[480px] ${isAdmin ? 'xl:h-[calc(100vh-3.25rem)]' : 'xl:h-[calc(100vh-2rem)]'} relative`} data-testid="admin-pedidos-map-aside">
            {/* Left-edge drag handle for horizontal resize (hidden on mobile) */}
            <div
              className="hidden xl:flex absolute -left-1 top-0 bottom-0 w-3 items-center justify-center cursor-ew-resize z-20 group"
              onMouseDown={(e) => { e.preventDefault(); mapResizeRef.current = { startX: e.clientX, startW: mapColWidth }; }}
              onTouchStart={(e) => { const t = e.touches?.[0]; if (t) mapResizeRef.current = { startX: t.clientX, startW: mapColWidth }; }}
              onDoubleClick={() => { setMapColWidth(520); try { localStorage.setItem('lubos-pedmap-w', '520'); } catch { /* ignore */ } }}
              title="Arrastra para redimensionar (doble clic para restablecer)"
              data-testid="admin-pedidos-map-hresize"
            >
              <div className="h-16 w-1.5 rounded-full bg-[#501122]/25 group-hover:bg-[#501122]/60 transition-colors"></div>
            </div>
            <div className="h-full">
              <DeliveryMap
                orders={(Array.isArray(orders) ? orders : []).filter(o => ['pendiente', 'en_camino'].includes(o.status) && o.order_type !== 'pickup')}
                allOrders={orders}
                users={users}
                title="Mapa"
                testId="admin-pedidos-map"
                centralPoint={(settings.central_point_lat && settings.central_point_lng) ? { lat: settings.central_point_lat, lng: settings.central_point_lng } : (getStoredCentralPoint() || DEFAULT_CENTER)}
                minimal={true}
                deliveryLocations={deliveryLocations}
              />
            </div>
          </aside>
        </div>
      )}

      {/* CLIENTES */}
      {activeSection === 'clientes' && (isAdmin || userAllowedPanels.includes('clientes')) && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: 'Total Clientes', value: clientStats?.total_customers || 0, icon: Users, color: 'bg-[#501122]' },
              { label: 'Recurrentes', value: clientStats?.repeat_customers || 0, sub: clientStats?.total_customers ? `${((clientStats.repeat_customers / clientStats.total_customers) * 100).toFixed(0)}%` : '0%', icon: UserCheck, color: 'bg-[#3F634A]' },
              { label: 'Activos', value: clientStats?.active_in_period || 0, icon: TrendingUp, color: 'bg-[#C27A29]' },
            ].map((s) => (
              <div key={s.label} className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center gap-3"><div className={`w-11 h-11 rounded-2xl ${s.color} flex items-center justify-center shrink-0`}><s.icon className="h-5 w-5 text-white" /></div><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">{s.label}</p><p className="font-heading text-xl text-[#501122] truncate">{s.value}</p>{s.sub && <p className="text-[10px] text-[#78686C]">{s.sub}</p>}</div></div>
              </div>
            ))}
          </div>

          {/* Frecuencia de clientes por pedidos realizados: 1 a 10 y +10 pedidos en circulitos de izquierda a derecha */}
          <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-4 sm:p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3" data-testid="client-order-frequency-section">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-[#501122]"></div>
                <p className="text-xs sm:text-sm font-heading font-bold text-[#501122] uppercase tracking-wider">
                  Clientes según pedidos realizados
                </p>
              </div>
              {selectedOrderBucket && (
                <button
                  type="button"
                  onClick={() => setSelectedOrderBucket(null)}
                  className="text-[11px] font-bold text-[#501122] hover:text-[#3D0C19] bg-[#501122]/10 hover:bg-[#501122]/15 px-3 py-1 rounded-full transition-all flex items-center gap-1.5 active:scale-95"
                  title="Quitar filtro de pedidos"
                >
                  <span>Filtrando: {selectedOrderBucket === '10+' ? 'Más de 10 pedidos' : `${selectedOrderBucket} o más pedidos`}</span>
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex items-stretch gap-2 sm:gap-2.5 overflow-x-auto pb-1.5 pt-1 scrollbar-thin">
              {ORDER_FREQUENCY_BUCKETS.map((bucket) => {
                const count = getBucketCount(bucket.key);
                const isSelected = selectedOrderBucket === bucket.key;

                return (
                  <button
                    key={bucket.key}
                    type="button"
                    onClick={() => setSelectedOrderBucket(prev => prev === bucket.key ? null : bucket.key)}
                    data-testid={`client-bucket-${bucket.key}`}
                    title={`Ver clientes con ${bucket.label} (${count} clientes)`}
                    className={`flex-1 min-w-[68px] sm:min-w-[78px] rounded-2xl p-2 sm:p-2.5 flex flex-col items-center justify-center text-center transition-all duration-200 cursor-pointer border ${
                      isSelected
                        ? 'bg-[#501122] text-white border-[#501122] shadow-md scale-[1.03]'
                        : 'bg-[#FAF6F0]/80 hover:bg-[#F3EBE0] text-[#501122] border-[#501122]/10 hover:border-[#501122]/30 hover:shadow-xs'
                    }`}
                  >
                    {/* Circulito con el número de clientes */}
                    <div
                      className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex flex-col items-center justify-center transition-all shadow-xs shrink-0 ${
                        isSelected
                          ? 'bg-white text-[#501122] ring-2 ring-white/60 font-black'
                          : count > 0
                          ? 'bg-white text-[#501122] border-2 border-[#501122]/20 font-black'
                          : 'bg-white/50 text-[#78686C]/40 border border-[#501122]/10 font-bold'
                      }`}
                    >
                      <span className="font-heading text-sm sm:text-base leading-none">
                        {count}
                      </span>
                    </div>

                    {/* Etiqueta del hito */}
                    <div className="mt-2 flex flex-col items-center leading-tight">
                      <span className={`text-[11px] sm:text-xs font-heading font-extrabold ${
                        isSelected ? 'text-white' : 'text-[#501122]'
                      }`}>
                        {bucket.display}
                      </span>
                      <span className={`text-[8.5px] uppercase font-bold tracking-tight mt-0.5 ${
                        isSelected ? 'text-white/80' : 'text-[#78686C]'
                      }`}>
                        {bucket.key === '1' ? 'pedido o +' : 'pedidos'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <Select value={clientPeriod} onValueChange={setClientPeriod}><SelectTrigger className="w-[160px] border-[#501122]/15 text-[#501122] rounded-full h-10" data-testid="client-period-select"><SelectValue /></SelectTrigger><SelectContent className="rounded-2xl border-[#501122]/10"><SelectItem value="all">Todo el tiempo</SelectItem><SelectItem value="today">Hoy</SelectItem><SelectItem value="yesterday">Ayer</SelectItem><SelectItem value="month">Este mes</SelectItem><SelectItem value="year">Este ano</SelectItem></SelectContent></Select>
            <Input placeholder="Buscar por nombre, telf o # de cliente..." value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} className="bg-white border-[#501122]/15 text-[#1F1517] w-72 h-10 rounded-full px-4" data-testid="client-search-input" />
            
            <div className="flex items-center gap-2 ml-auto flex-wrap">
              <Button
                type="button"
                onClick={async () => {
                  try {
                    const response = await api.get('/contacts-sync/export?format=csv', {
                      responseType: 'blob',
                    });
                    const countHeader = response.headers?.['x-contacts-count'];
                    const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8' });
                    const url = window.URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    const dateStr = new Date().toISOString().slice(0, 10);
                    link.href = url;
                    link.setAttribute('download', `contactos_lubos_google_${dateStr}.csv`);
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    window.URL.revokeObjectURL(url);
                    toast.success(
                      countHeader
                        ? `Descargados ${countHeader} contactos listos para importar en Google Contactos`
                        : 'Contactos descargados para Google Contactos'
                    );
                  } catch {
                    toast.error('Error al descargar contactos');
                  }
                }}
                variant="outline"
                className="border-[#501122]/20 text-[#501122] hover:bg-[#501122]/5 rounded-full h-10 px-4 font-semibold shadow-xs flex items-center gap-1.5"
                data-testid="admin-export-google-contacts-btn"
                title="Descargar todos los clientes en formato CSV para importar en contacts.google.com"
              >
                <Download className="h-4 w-4 text-[#501122] shrink-0" />
                <span>Exportar Contactos</span>
              </Button>

              <Button
                type="button"
                onClick={() => setShowUnassignedGenderDialog(true)}
                variant="outline"
                className="border-[#501122]/20 text-[#501122] hover:bg-[#501122]/5 rounded-full h-10 px-4 font-semibold shadow-xs flex items-center gap-1.5"
                data-testid="admin-assign-gender-btn"
                title="Clasificar sexo de clientes pendientes"
              >
                <Sparkles className="h-4 w-4 text-amber-600 shrink-0" />
                <span>Asignar sexo</span>
                {typeof clientStats?.unassigned_gender_count === 'number' && clientStats.unassigned_gender_count > 0 && (
                  <span className="ml-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-900 border border-amber-500/25 text-[11px] font-bold">
                    {clientStats.unassigned_gender_count}
                  </span>
                )}
              </Button>

              <Button onClick={openCreateCustomer} className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-full h-10 px-5 font-semibold shadow-md" data-testid="admin-add-customer-btn">
                <Plus className="h-4 w-4 mr-1.5" />Nuevo Cliente
              </Button>
            </div>
            {loadingClientStats && <Loader2 className="h-4 w-4 animate-spin text-[#78686C]" />}
          </div>

          {displayClients.length === 0 ? (
            <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-12 text-center text-[#78686C] space-y-2">
              <p>
                {selectedOrderBucket
                  ? `No hay clientes con ${selectedOrderBucket === '10+' ? 'más de 10 pedidos' : `${selectedOrderBucket} o más pedidos`}`
                  : 'Sin clientes'}
              </p>
              {selectedOrderBucket && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedOrderBucket(null)}
                  className="rounded-full text-xs border-[#501122]/20 text-[#501122] hover:bg-[#501122]/5"
                >
                  Mostrar todos los clientes
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-3.5">
              {displayClients.map(c => {
                const initial = (c.name || '?').trim().charAt(0).toUpperCase();
                return (
                  <div
                    key={c.id}
                    onClick={() => openClientHistory(c)}
                    data-testid={`client-row-${c.id}`}
                    className="bg-white rounded-[1.25rem] border border-[#501122]/10 p-4 shadow-[0_4px_15px_rgba(80,17,34,0.02)] hover:shadow-md hover:border-[#501122]/25 transition-all duration-200 cursor-pointer flex flex-col justify-between gap-3 group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#501122]/10 text-[#501122] flex items-center justify-center font-extrabold text-sm shrink-0">
                          {initial}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {c.customer_number != null && (
                              <span className="text-[10px] font-mono font-extrabold bg-[#501122]/10 text-[#501122] px-1.5 py-0.5 rounded-md shrink-0">
                                #{c.customer_number}
                              </span>
                            )}
                            <p className="font-heading font-bold text-[#501122] text-sm truncate group-hover:text-[#3D0C19] flex items-center gap-1" title={c.name}>
                              <span>{c.name}</span>
                              {c.gender === 'M' && <span className="text-blue-500 font-bold shrink-0" title="Hombre">&#9794;</span>}
                              {c.gender === 'F' && <span className="text-pink-500 font-bold shrink-0" title="Mujer">&#9792;</span>}
                            </p>
                          </div>
                          <p className="text-[11px] text-[#78686C] flex items-center gap-1 mt-0.5 truncate">
                            <Phone className="h-3 w-3 shrink-0" />
                            <span className="truncate">{c.phone || 'Sin telf'}</span>
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#501122]/5">
                      <Badge
                        onClick={(e) => { e.stopPropagation(); openClientHistory(c); }}
                        className="bg-[#F3EBE0] text-[#501122] hover:bg-[#501122] hover:text-white transition-colors cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border-0"
                        data-testid={`client-delivered-badge-${c.id}`}
                      >
                        {c.order_count || 0} entregados
                      </Badge>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); openEditCustomer(c); }}
                          className="w-7 h-7 rounded-full bg-[#F3EBE0] flex items-center justify-center text-[#501122] hover:bg-[#501122] hover:text-white transition-all active:scale-90"
                          data-testid={`client-edit-${c.id}`}
                          title="Editar cliente"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); deleteClient(c.id); }}
                            className="w-7 h-7 rounded-full bg-red-50 flex items-center justify-center text-red-500 hover:bg-red-500 hover:text-white transition-all active:scale-90"
                            data-testid={`client-delete-${c.id}`}
                            title="Eliminar cliente"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                        <a
                          href={`https://wa.me/${(c.phone || '').replace(/[^0-9]/g, '')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={e => e.stopPropagation()}
                          className="w-7 h-7 rounded-full bg-[#25D366] flex items-center justify-center hover:bg-[#1da851] transition-all active:scale-90"
                          data-testid={`client-wa-${c.id}`}
                          title="Contactar por WhatsApp"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-white" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {/* Client History Dialog */}
          <Dialog open={showClientDialog} onOpenChange={setShowClientDialog}>
            <DialogContent className="bg-white border-[#501122]/10 max-h-[85vh] overflow-y-auto rounded-[1.5rem]">
              <DialogHeader>
                <DialogTitle className="text-[#501122] font-heading flex items-center gap-2 flex-wrap">
                  {selectedClient?.customer_number != null && (
                    <span className="text-xs font-mono font-extrabold bg-[#501122]/10 text-[#501122] px-2 py-0.5 rounded-md">
                      Cliente #{selectedClient.customer_number}
                    </span>
                  )}
                  <span>{selectedClient?.name}</span>
                  {selectedClient?.gender === 'M' && <span className="text-blue-500 font-bold" title="Hombre">&#9794;</span>}
                  {selectedClient?.gender === 'F' && <span className="text-pink-500 font-bold" title="Mujer">&#9792;</span>}
                </DialogTitle>
              </DialogHeader>
              {selectedClient && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 text-sm text-[#78686C]">
                    <Phone className="h-4 w-4" /><span>{selectedClient.phone}</span>
                    <a href={`https://wa.me/${(selectedClient.phone || '').replace(/[^0-9]/g, '')}`} target="_blank" rel="noopener noreferrer" className="w-8 h-8 rounded-full bg-[#25D366] flex items-center justify-center hover:bg-[#1da851] transition-all ml-auto"><MessageCircle className="h-4 w-4 text-white" /></a>
                  </div>
                  <div className="flex gap-3">
                    <div className="bg-[#F3EBE0] rounded-2xl p-3 flex-1 text-center"><p className="font-heading text-xl text-[#501122]">{clientHistory.filter(o => o.status === 'entregado').length || selectedClient.order_count || 0}</p><p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Entregados</p></div>
                    <div className="bg-[#F3EBE0] rounded-2xl p-3 flex-1 text-center"><p className="font-heading text-xl text-[#501122]">{formatUSD(clientHistory.filter(o => o.status === 'entregado').reduce((s, o) => s + (o.total_usd || 0), 0))}</p><p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Total gastado</p></div>
                  </div>
                  <div className="border-t border-[#501122]/10 pt-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mb-3">Historial de Pedidos</p>
                    {loadingHistory ? <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-[#78686C]" /></div> : clientHistory.length === 0 ? <p className="text-center py-8 text-[#78686C] text-sm">Sin pedidos</p> : (
                      <div className="space-y-2">
                        {clientHistory.map(o => (
                          <div key={o.id} className="py-3 border-b border-[#501122]/5 last:border-0">
                            <div className="flex justify-between items-start">
                              <div className="flex-1 min-w-0"><div className="flex items-center gap-2 mb-1"><span className="text-[10px] font-mono text-[#78686C]">{o.order_number}</span><Badge className={`${statusColors[o.status]} rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border-0`}>{statusLabels[o.status]}</Badge></div><p className="text-sm text-[#1F1517]/70">{o.items?.map(i => `${i.flavor_name} x${i.quantity}`).join(', ')}</p><p className="text-[10px] text-[#78686C] mt-0.5">{formatDate(o.created_at)}</p></div>
                              <span className="font-heading text-sm text-[#501122] shrink-0 ml-3">{formatUSD(o.total_usd)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={() => openEditCustomer(selectedClient)} variant="outline" className="flex-1 border-[#501122]/15 text-[#501122] hover:bg-[#501122]/5 h-10 rounded-full text-sm font-semibold" data-testid="edit-client-btn"><Pencil className="h-4 w-4 mr-1.5" />Editar Datos</Button>
                    {isAdmin && <Button variant="ghost" onClick={() => deleteClient(selectedClient.id)} className="flex-1 text-red-500 hover:bg-red-50 h-10 rounded-full text-sm" data-testid="delete-client-btn"><Trash2 className="h-4 w-4 mr-1.5" />Eliminar</Button>}
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>

          {/* Customer Create/Edit Dialog */}
          <Dialog open={showCustomerForm} onOpenChange={setShowCustomerForm}>
            <DialogContent className="bg-white border-[#501122]/10 rounded-[1.5rem]" data-testid="customer-form-dialog">
              <DialogHeader>
                <DialogTitle className="text-[#501122] font-heading">{editingCustomer ? 'Editar Cliente' : 'Nuevo Cliente'}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                {editingCustomer && editingCustomer.customer_number != null && (
                  <div className="bg-[#F3EBE0]/60 border border-[#501122]/10 rounded-2xl p-3 flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#78686C]">Número de Cliente</p>
                      <p className="font-mono text-sm font-extrabold text-[#501122]">Cliente #{editingCustomer.customer_number}</p>
                    </div>
                    <span className="text-[10px] bg-[#501122]/10 text-[#501122] px-2 py-0.5 rounded-full font-semibold">Identificador Fijo</span>
                  </div>
                )}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Nombre completo</Label>
                  <Input value={customerForm.name} onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                    placeholder="Oscar Ochoa" className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-12 rounded-2xl px-4" data-testid="admin-customer-name-input" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">WhatsApp</Label>
                  <div className="flex gap-2">
                    <Input 
                      value={customerForm.prefix} 
                      onChange={(e) => setCustomerForm({ ...customerForm, prefix: '+' + e.target.value.replace(/\D/g, '') })}
                      className="w-20 bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-12 rounded-2xl px-2 text-center font-medium" 
                      data-testid="admin-customer-prefix" 
                    />
                    <Input value={customerForm.phone} onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value.replace(/\D/g, '') })}
                      placeholder="4124567890" className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-12 rounded-2xl px-4 flex-1" data-testid="admin-customer-phone-input" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setCustomerForm({ ...customerForm, gender: 'M' })} data-testid="customer-gender-m"
                    className={`flex-1 flex items-center justify-center gap-2 h-12 rounded-2xl font-semibold text-sm transition-all border-2
                      ${customerForm.gender === 'M' ? 'bg-blue-500 text-white border-blue-500 shadow-md' : 'bg-blue-50 text-blue-600 border-blue-200 hover:border-blue-400'}`}>
                    <span className="text-lg">&#9794;</span>Hombre
                  </button>
                  <button type="button" onClick={() => setCustomerForm({ ...customerForm, gender: 'F' })} data-testid="customer-gender-f"
                    className={`flex-1 flex items-center justify-center gap-2 h-12 rounded-2xl font-semibold text-sm transition-all border-2
                      ${customerForm.gender === 'F' ? 'bg-pink-500 text-white border-pink-500 shadow-md' : 'bg-pink-50 text-pink-600 border-pink-200 hover:border-pink-400'}`}>
                    <span className="text-lg">&#9792;</span>Mujer
                  </button>
                </div>
                <Button onClick={saveCustomer} className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full font-semibold shadow-md" data-testid="save-customer-admin-btn">
                  {editingCustomer ? 'Actualizar' : 'Guardar Cliente'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}

      {/* CONFIG sub-tabs strip (Strictly Admin only) */}
      {activeSection === 'config' && isAdmin && (
        <div className="flex gap-1 bg-[#F0E4D8] rounded-full p-1.5 w-fit flex-wrap" data-testid="config-subtabs">
          {configTabs.map(t => (
            <button key={t.id} onClick={() => setConfigSubSection(t.id)} data-testid={`config-subtab-${t.id}`}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all duration-300
                ${configSubSection === t.id ? 'bg-white text-[#501122] shadow-sm' : 'text-[#78686C] hover:text-[#501122]'}`}>
              <t.icon className="h-3.5 w-3.5" />{t.label}
            </button>
          ))}
        </div>
      )}

      {/* MAPA */}
      {activeSection === 'config' && isAdmin && configSubSection === 'mapa' && (
        <div className="space-y-5">
          {/* Sub-tab switcher between Delivery Rules Algorithm, Address Sectors, and Sales Heatmap */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex gap-1 bg-[#F0E4D8] rounded-full p-1 w-fit flex-wrap">
              <button
                onClick={() => setMapSubTab('reglas')}
                data-testid="map-subtab-reglas"
                className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all duration-300 ${
                  mapSubTab === 'reglas'
                    ? 'bg-white text-[#501122] shadow-sm'
                    : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Reglas y Algoritmo de Delivery
              </button>
              <button
                onClick={() => setMapSubTab('direcciones')}
                data-testid="map-subtab-direcciones"
                className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all duration-300 ${
                  mapSubTab === 'direcciones'
                    ? 'bg-white text-[#501122] shadow-sm'
                    : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                Direcciones
              </button>
              <button
                onClick={() => setMapSubTab('calor')}
                data-testid="map-subtab-calor"
                className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all duration-300 ${
                  mapSubTab === 'calor'
                    ? 'bg-white text-[#501122] shadow-sm'
                    : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                Mapa de Calor de Ventas
              </button>
            </div>

            <a
              href="/mapaentregas"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="admin-open-delivery-room-btn"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-[#501122] text-white hover:bg-[#68182D] transition-colors shadow-xs"
              title="Abrir pantalla para Sala de Entregas (TV / Monitor)"
            >
              <Truck className="h-3.5 w-3.5 text-amber-300" />
              <span>Abrir Sala de Entregas (TV)</span>
            </a>
          </div>

          <ErrorBoundary
            title="Error cargando el mapa"
            message="Esta sección necesita Google Maps. Verifica que la API key en Google Cloud Console permita el dominio actual."
          >
            {mapSubTab === 'reglas' ? (
              <DeliveryMapRules />
            ) : mapSubTab === 'direcciones' ? (
              <AddressSectorsMap />
            ) : (
              <SalesHeatmap />
            )}
          </ErrorBoundary>
        </div>
      )}

      {/* EQUIPO */}
      {activeSection === 'config' && isAdmin && configSubSection === 'equipo' && (
        <div className="space-y-5">
          <div className="flex justify-between items-center flex-wrap gap-3">
            <div>
              <h3 className="font-heading text-xl text-[#501122]">Equipo de Trabajo</h3>
              <p className="text-xs text-[#78686C]">Administra miembros, roles y los paneles permitidos para cada operador</p>
            </div>
            <Button onClick={openAddUser} className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-full h-10 px-5 font-semibold shadow-md" data-testid="add-user-btn">
              <Plus className="h-4 w-4 mr-1.5" />Nuevo Miembro
            </Button>
          </div>

          <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 shadow-[0_8px_30px_rgba(80,17,34,0.03)] overflow-hidden">
            <div className="divide-y divide-[#501122]/5">
              {users.map(u => {
                const isOp = u.role === 'operador' || u.role === 'vendedor';
                const userPanels = Array.isArray(u.allowed_panels)
                  ? u.allowed_panels.filter(p => p !== 'config')
                  : (isOp ? ['nuevo-pedido', 'pedidos', 'clientes', 'formulas'] : []);

                return (
                  <div key={u.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#FDFBF7] transition-colors">
                    <div className="flex items-center gap-4 min-w-0">
                      <label className="relative group cursor-pointer shrink-0" title="Cambiar foto">
                        <Avatar src={u.photo_data_url} name={u.name} size={48} testId={`user-avatar-${u.id}`} />
                        <div className="absolute inset-0 rounded-full bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Camera className="h-4 w-4 text-white" />
                        </div>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) updateUserPhoto(u.id, f); e.target.value = ''; }}
                          data-testid={`user-photo-input-${u.id}`}
                        />
                      </label>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-heading text-[#501122] text-sm font-semibold truncate">{u.name}</p>
                          <span className="w-3 h-3 rounded-full border border-black/15 shrink-0 shadow-sm" style={{ backgroundColor: u.color || '#501122' }} title={`Color asignado: ${u.color || '#501122'}`} />
                          
                          {u.role === 'admin' ? (
                            <Badge className="bg-[#501122]/10 text-[#501122] border border-[#501122]/20 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                              Administrador
                            </Badge>
                          ) : isOp ? (
                            <Badge className="bg-[#C27A29]/10 text-[#C27A29] border border-[#C27A29]/20 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                              Operador
                            </Badge>
                          ) : (
                            <Badge className="bg-[#3F634A]/10 text-[#3F634A] border border-[#3F634A]/20 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                              Repartidor
                            </Badge>
                          )}

                          {Boolean(u.whatsapp_access) && (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#25D366]/15 text-[#1E5622] border border-[#25D366]/30 text-[10px] font-bold uppercase tracking-wider"
                              data-testid={`whatsapp-badge-${u.id}`}
                            >
                              <MessageCircle className="h-3 w-3 text-[#1E5622]" />
                              WhatsApp Activo
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 flex-wrap text-xs text-[#78686C]">
                          <span>@{u.username}</span>
                          {u.phone ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#25D366]/10 text-[#1E5622] border border-[#25D366]/25 text-[11px] font-semibold">
                              <Phone className="h-3 w-3 text-[#25D366]" />
                              {u.phone}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#78686C]/60 italic">Sin teléfono WhatsApp</span>
                          )}
                        </div>

                        {/* Allowed panels indicators for operators */}
                        {isOp && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[10px] font-semibold text-[#78686C]">Paneles:</span>
                            {userPanels.length === 0 ? (
                              <span className="text-[10px] text-red-500 font-medium italic">Sin paneles asignados</span>
                            ) : (
                              userPanels.map(pid => {
                                const pMeta = OPERATOR_PANELS.find(p => p.id === pid);
                                if (!pMeta) return null;
                                const PIcon = pMeta.icon;
                                return (
                                  <span
                                    key={pid}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F0E4D8] text-[#501122] border border-[#501122]/10"
                                  >
                                    <PIcon className="h-2.5 w-2.5" />
                                    {pMeta.label}
                                  </span>
                                );
                              })
                            )}
                          </div>
                        )}
                        {u.role === 'admin' && (
                          <p className="text-[10px] text-[#501122]/70 font-medium">Acceso total + Configuración</p>
                        )}
                        {u.role === 'delivery' && (
                          <p className="text-[10px] text-[#3F634A]/80 font-medium">Panel de repartos y entregas</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end md:self-center shrink-0 flex-wrap justify-end">
                      <div
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition-colors ${
                          Boolean(u.whatsapp_access)
                            ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#1E5622]'
                            : 'bg-[#FBF7F0] border-[#501122]/10 text-[#78686C]'
                        }`}
                        title="Activar o desactivar acceso de este miembro en Lubo's Chats"
                      >
                        <MessageCircle className={`h-3.5 w-3.5 ${Boolean(u.whatsapp_access) ? 'text-[#25D366]' : 'text-[#78686C]/70'}`} />
                        <span className="text-[11px] font-semibold">WhatsApp</span>
                        <Switch
                          checked={Boolean(u.whatsapp_access)}
                          onCheckedChange={() => toggleUserWhatsappAccess(u)}
                          data-testid={`user-whatsapp-toggle-${u.id}`}
                        />
                      </div>

                      {u.photo_data_url && (
                        <Button variant="ghost" size="sm" className="text-[#78686C] h-9 w-9 rounded-full p-0 hover:bg-black/5" onClick={() => clearUserPhoto(u.id)} title="Quitar foto" data-testid={`clear-photo-${u.id}`}>
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" className="text-[#501122] h-9 px-3 rounded-full hover:bg-[#501122]/10 font-semibold text-xs flex items-center gap-1.5" onClick={() => openEditUser(u)} data-testid={`edit-user-${u.id}`}>
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </Button>
                      <Button variant="ghost" size="sm" className="text-red-500 h-9 w-9 rounded-full p-0 hover:bg-red-50" onClick={() => deleteUser(u.id)} data-testid={`delete-user-${u.id}`} title="Eliminar usuario">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <Dialog open={showUserDialog} onOpenChange={setShowUserDialog}>
            <DialogContent className="bg-white border-[#501122]/10 rounded-[1.75rem] max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl">
              <DialogHeader>
                <DialogTitle className="text-[#501122] font-heading text-xl">
                  {editingUser ? 'Editar Miembro del Equipo' : 'Nuevo Miembro del Equipo'}
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-5 pt-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Nombre y Apellido</Label>
                  <Input value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} placeholder="Ej: María García" className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-11 rounded-2xl px-4" data-testid="user-name-input" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Nombre de Usuario</Label>
                  <Input value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') })} placeholder="ej: maria" autoComplete="off" className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-11 rounded-2xl px-4" data-testid="user-username-input" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">
                    {editingUser ? 'Nueva Contraseña (dejar vacío si no se cambia)' : 'Contraseña de Acceso'}
                  </Label>
                  <Input type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} autoComplete="new-password" placeholder="••••••••" className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-11 rounded-2xl px-4" data-testid="user-password-input" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">
                    Número Telefónico (WhatsApp)
                  </Label>
                  <Input
                    type="tel"
                    value={userForm.phone || ''}
                    onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
                    placeholder="Ej: 04121234567 o +584121234567"
                    className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-11 rounded-2xl px-4"
                    data-testid="user-phone-input"
                  />
                  <p className="text-[10px] text-[#78686C]">
                    Se utilizará como número de WhatsApp del repartidor en la página de seguimiento del cliente.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Rol del Sistema</Label>
                  <Select value={userForm.role === 'vendedor' ? 'operador' : userForm.role} onValueChange={(v) => setUserForm({ ...userForm, role: v })}>
                    <SelectTrigger className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-11 rounded-2xl font-medium" data-testid="user-role-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-2xl border-[#501122]/10 bg-white">
                      <SelectItem value="admin" className="cursor-pointer">Administrador (Acceso total y Configuración)</SelectItem>
                      <SelectItem value="operador" className="cursor-pointer">Operador (Paneles configurables)</SelectItem>
                      <SelectItem value="delivery" className="cursor-pointer">Repartidor (Módulo de entregas)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* ROLE-SPECIFIC PANELS CONFIGURATION */}
                {userForm.role === 'admin' && (
                  <div className="p-3.5 rounded-2xl bg-[#501122]/5 border border-[#501122]/10 space-y-1">
                    <p className="text-xs font-bold text-[#501122] flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#C27A29]" /> Acceso de Administrador
                    </p>
                    <p className="text-[11px] text-[#78686C] leading-relaxed">
                      El Administrador cuenta con acceso automático y total a todos los módulos y exclusivamente a la pestaña de Configuración.
                    </p>
                  </div>
                )}

                {userForm.role === 'delivery' && (
                  <div className="p-3.5 rounded-2xl bg-[#3F634A]/5 border border-[#3F634A]/10 space-y-1">
                    <p className="text-xs font-bold text-[#3F634A] flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5" /> Acceso de Repartidor
                    </p>
                    <p className="text-[11px] text-[#78686C] leading-relaxed">
                      El Repartidor tiene acceso directo a la aplicación móvil de despachos, mapas, confirmaciones de entrega y cobro.
                    </p>
                  </div>
                )}

                {(userForm.role === 'operador' || userForm.role === 'vendedor') && (
                  <div className="space-y-3 p-4 rounded-2xl bg-[#FBF7F0] border border-[#501122]/15">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <Label className="text-xs font-bold uppercase tracking-[0.1em] text-[#501122] block">
                          Interruptores de Paneles del Menú
                        </Label>
                        <p className="text-[11px] text-[#78686C]">
                          Selecciona qué secciones puede ver y utilizar este operador
                        </p>
                      </div>
                    </div>

                    {/* Quick Presets */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setUserForm({ ...userForm, allowed_panels: ['nuevo-pedido', 'formulas', 'pedidos', 'clientes', 'produccion', 'finanzas', 'resumen'] })}
                        className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-white border border-[#501122]/15 text-[#501122] hover:bg-[#501122]/5"
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setUserForm({ ...userForm, allowed_panels: ['nuevo-pedido', 'formulas'] })}
                        className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-white border border-[#501122]/15 text-[#501122] hover:bg-[#501122]/5"
                      >
                        Pedido + Fórmulas
                      </button>
                      <button
                        type="button"
                        onClick={() => setUserForm({ ...userForm, allowed_panels: ['nuevo-pedido', 'pedidos', 'clientes'] })}
                        className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-white border border-[#501122]/15 text-[#501122] hover:bg-[#501122]/5"
                      >
                        Ventas Clásicas
                      </button>
                      <button
                        type="button"
                        onClick={() => setUserForm({ ...userForm, allowed_panels: ['formulas', 'produccion'] })}
                        className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-white border border-[#501122]/15 text-[#501122] hover:bg-[#501122]/5"
                      >
                        Producción & Fórmulas
                      </button>
                      <button
                        type="button"
                        onClick={() => setUserForm({ ...userForm, allowed_panels: [] })}
                        className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-white border border-red-200 text-red-600 hover:bg-red-50"
                      >
                        Limpiar
                      </button>
                    </div>

                    {/* Panels Switch List */}
                    <div className="space-y-2 pt-1 max-h-[260px] overflow-y-auto pr-1">
                      {OPERATOR_PANELS.map((panel) => {
                        const isEnabled = Array.isArray(userForm.allowed_panels) && userForm.allowed_panels.includes(panel.id);
                        const PIcon = panel.icon;
                        return (
                          <div
                            key={panel.id}
                            onClick={() => toggleUserPanel(panel.id)}
                            className={`flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer select-none ${
                              isEnabled
                                ? 'bg-white border-[#501122]/20 shadow-xs'
                                : 'bg-black/[0.02] border-black/5 opacity-70 hover:opacity-100'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0 pr-2">
                              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                isEnabled ? 'bg-[#501122] text-white' : 'bg-black/10 text-[#78686C]'
                              }`}>
                                <PIcon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <p className={`text-xs font-bold truncate ${isEnabled ? 'text-[#501122]' : 'text-[#78686C]'}`}>
                                  {panel.label}
                                </p>
                                <p className="text-[10px] text-[#78686C] truncate">{panel.desc}</p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                              <span className={`text-[10px] font-bold ${isEnabled ? 'text-[#3F634A]' : 'text-[#78686C]'}`}>
                                {isEnabled ? 'Activo' : 'Inactivo'}
                              </span>
                              <Switch
                                checked={isEnabled}
                                onCheckedChange={() => toggleUserPanel(panel.id)}
                                data-testid={`panel-switch-${panel.id}`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-[10px] text-[#78686C] italic pt-1 border-t border-[#501122]/10">
                      * Por motivos de seguridad, la pestaña de Configuración solo es accesible por Administradores.
                    </p>
                  </div>
                )}

                {/* Shared Access with Lubo's Chats (WhatsApp) */}
                <div
                  onClick={() => setUserForm(prev => ({ ...prev, whatsapp_access: !Boolean(prev.whatsapp_access) }))}
                  className={`flex items-center justify-between gap-3 p-4 rounded-2xl border transition-all cursor-pointer select-none ${
                    Boolean(userForm.whatsapp_access)
                      ? 'bg-[#25D366]/10 border-[#25D366]/35 shadow-xs'
                      : 'bg-[#FBF7F0] border-[#501122]/15 hover:border-[#501122]/25'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        Boolean(userForm.whatsapp_access)
                          ? 'bg-[#25D366] text-white'
                          : 'bg-[#501122]/10 text-[#501122]'
                      }`}
                    >
                      <MessageCircle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1F1517]">Acceso al WhatsApp</p>
                      <p className="text-[11px] text-[#78686C] leading-snug">
                        Habilita este perfil en Lubo&apos;s Chats usando su misma foto, rol y clave
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <span className={`text-[10px] font-bold ${Boolean(userForm.whatsapp_access) ? 'text-[#1E5622]' : 'text-[#78686C]'}`}>
                      {Boolean(userForm.whatsapp_access) ? 'Activo' : 'Inactivo'}
                    </span>
                    <Switch
                      checked={Boolean(userForm.whatsapp_access)}
                      onCheckedChange={(checked) => setUserForm(prev => ({ ...prev, whatsapp_access: checked }))}
                      data-testid="user-whatsapp-access-switch"
                    />
                  </div>
                </div>
                
                {/* Color Selector */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Color del Miembro (Para Mapa y Perfil)</Label>
                  <div className="flex flex-wrap gap-2 items-center">
                    {['#501122', '#ef4444', '#f97316', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'].map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setUserForm({ ...userForm, color: col })}
                        className="w-8 h-8 rounded-full border-2 transition-transform active:scale-95 shrink-0"
                        style={{
                          backgroundColor: col,
                          borderColor: userForm.color === col ? '#1F1517' : 'transparent',
                          boxShadow: userForm.color === col ? '0 0 0 1px rgba(0,0,0,0.1)' : 'none',
                        }}
                        title={col}
                      />
                    ))}
                    <div className="relative w-8 h-8 rounded-full border border-[#501122]/20 overflow-hidden shrink-0 shadow-inner" title="Color personalizado">
                      <input
                        type="color"
                        value={userForm.color || '#501122'}
                        onChange={(e) => setUserForm({ ...userForm, color: e.target.value })}
                        className="absolute inset-[-4px] w-[40px] h-[40px] cursor-pointer border-0 p-0"
                      />
                    </div>
                  </div>
                </div>

                <Button onClick={saveUser} className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full font-semibold shadow-md mt-4" data-testid="save-user-btn">
                  {editingUser ? 'Actualizar Miembro' : 'Crear Miembro'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}

      {/* WIDGETS */}
      {activeSection === 'config' && isAdmin && configSubSection === 'widgets' && (
        <WidgetsSection
          widgetSettings={widgetSettings}
          setWidgetSettings={setWidgetSettings}
          availableFlavors={availableFlavors}
        />
      )}

      {/* WEB DE VENTAS */}
      {activeSection === 'config' && isAdmin && configSubSection === 'web-ventas' && (
        <SalesWebConfig
          onSaved={() => {
            loadAll();
          }}
        />
      )}

      {/* BANCOS (PAGO MÓVIL) */}
      {activeSection === 'config' && isAdmin && configSubSection === 'bancos' && (
        <BankLogosConfig />
      )}

      {/* CONFIG GENERAL */}
      {activeSection === 'config' && isAdmin && configSubSection === 'general' && (
        <ConfigSection
          settings={settings}
          exchangeRate={exchangeRate}
          setExchangeRate={setExchangeRate}
          onSaved={loadAll}
        />
      )}

      <PasswordConfirmDialog
        open={!!deletingOrderId}
        onOpenChange={(o) => { if (!o) setDeletingOrderId(null); }}
        onConfirm={confirmDeleteOrder}
        title="Eliminar pedido permanentemente"
        description="Esta accion es irreversible. Se restaura stock si aplica. Ingresa la contrasena de seguridad."
        testId="delete-order-confirm"
      />

      <EditOrderDialog
        order={editingOrder}
        open={!!editingOrder}
        onOpenChange={(o) => { if (!o) setEditingOrder(null); }}
        onSaved={loadAll}
      />

      {/* Flavor Create/Edit Dialog (Global) */}
      <Dialog open={showFlavorDialog} onOpenChange={setShowFlavorDialog}>
        <DialogContent className="bg-white border-[#501122]/10 rounded-[1.5rem] max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#501122] font-heading text-lg">
              {editingFlavor ? 'Editar Sabor' : 'Nuevo Sabor'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Nombre</Label>
              <Input
                value={flavorForm.name}
                onChange={(e) => setFlavorForm({ ...flavorForm, name: e.target.value })}
                placeholder="ej: Tiramisú Clásico"
                className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-12 rounded-2xl px-4"
                data-testid="flavor-name-input"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Precio USD</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={flavorForm.price_usd}
                  onChange={(e) => setFlavorForm({ ...flavorForm, price_usd: e.target.value })}
                  placeholder="5.00"
                  className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-12 rounded-2xl px-4"
                  data-testid="flavor-price-input"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Stock (Porciones)</Label>
                <Input
                  type="number"
                  value={flavorForm.stock}
                  onChange={(e) => setFlavorForm({ ...flavorForm, stock: e.target.value })}
                  disabled={flavorForm.stock_unlimited}
                  placeholder="0"
                  className="bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-12 rounded-2xl px-4 disabled:opacity-50"
                  data-testid="flavor-stock-input"
                />
              </div>
            </div>
            <div className="flex items-center gap-3 bg-[#F3EBE0]/60 rounded-2xl p-3 border border-[#501122]/5">
              <Switch
                checked={!!flavorForm.stock_unlimited}
                onCheckedChange={(v) => setFlavorForm({ ...flavorForm, stock_unlimited: v })}
                data-testid="flavor-unlimited-toggle"
              />
              <div>
                <Label className="text-sm font-semibold text-[#501122] cursor-pointer">Por pedido (sin stock fijo)</Label>
                <p className="text-[10px] text-[#78686C]">Se hace bajo demanda — no se descuenta stock al vender</p>
              </div>
            </div>
            {/* Foto 1:1 Cuadrada */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">
                  Foto 1:1 para página de ventas (cuadrada)
                </Label>
                <span className="text-[10px] text-[#78686C]">1:1 Aspecto</span>
              </div>
              <div className="flex items-center gap-3">
                {flavorForm.image ? (
                  <div className="relative shrink-0">
                    <img
                      src={flavorForm.image}
                      alt=""
                      className="w-20 h-20 rounded-2xl object-cover border border-[#501122]/15 shadow-sm"
                      data-testid="flavor-image-preview"
                    />
                    <button
                      type="button"
                      onClick={() => setFlavorForm({ ...flavorForm, image: '' })}
                      className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center shadow hover:bg-red-600 transition-colors"
                      data-testid="flavor-image-remove"
                      title="Eliminar foto"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-[#F3EBE0] flex items-center justify-center text-[#78686C] shrink-0 border border-[#501122]/10">
                    <ImagePlus className="h-6 w-6" />
                  </div>
                )}
                <label className="flex-1 cursor-pointer">
                  <div className="bg-[#F3EBE0] hover:bg-[#E8DCC8] border border-dashed border-[#501122]/20 rounded-2xl px-4 py-3 text-center transition-colors">
                    <p className="text-xs font-semibold text-[#501122]">
                      {flavorForm.image ? 'Cambiar foto' : 'Subir foto cuadrada'}
                    </p>
                    <p className="text-[10px] text-[#78686C] mt-0.5">Se recortará automáticamente a formato 1:1</p>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFlavorImage(e.target.files?.[0])}
                    data-testid="flavor-image-input"
                  />
                </label>
              </div>
            </div>

            {/* Descripción para la Página de Ventas */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">
                  Descripción para página de ventas
                </Label>
                <span className="text-[10px] text-[#78686C]">Texto corto</span>
              </div>
              <textarea
                value={flavorForm.description || ''}
                onChange={(e) => setFlavorForm({ ...flavorForm, description: e.target.value })}
                placeholder="ej: Capas de galleta savoiardi con café espresso, crema de mascarpone artesanal y cacao oscuro."
                rows={2}
                className="w-full bg-[#F3EBE0] border border-[#501122]/10 text-[#1F1517] rounded-2xl p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#501122]/20 resize-none"
                data-testid="flavor-description-input"
              />
              <p className="text-[10px] text-[#78686C]">
                Esta foto 1:1 y descripción son las que verán los clientes en la página de hacer pedido.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Switch
                checked={flavorForm.available}
                onCheckedChange={(v) => setFlavorForm({ ...flavorForm, available: v })}
                data-testid="flavor-available-switch"
              />
              <Label className="text-[#78686C] text-sm">Disponible para venta en catálogo</Label>
            </div>
            <Button
              onClick={saveFlavor}
              className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full font-semibold shadow-md cursor-pointer"
              data-testid="save-flavor-btn"
            >
              {editingFlavor ? 'Actualizar Sabor' : 'Crear Sabor'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>


      {/* Stock Movement Dialog (shared) */}
      <Dialog open={showStockDialog} onOpenChange={setShowStockDialog}>
        <DialogContent className="bg-white border-[#501122]/10 rounded-[1.5rem] max-w-lg" data-testid="stock-movement-dialog">
          <DialogHeader>
            <DialogTitle className="text-[#501122] font-heading">Ajustar stock - {stockFlavor?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="bg-[#F3EBE0] rounded-2xl p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {stockFlavor?.image ? (
                  <img
                    src={stockFlavor.image}
                    alt={stockFlavor.name}
                    className="w-12 h-12 rounded-xl object-cover border border-[#501122]/10 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-white/80 border border-[#501122]/10 flex items-center justify-center font-heading font-bold text-[#501122]/50 text-base shrink-0">
                    {(stockFlavor?.name || '?')[0]}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-heading font-bold text-[#501122] text-sm truncate">{stockFlavor?.name}</p>
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Stock actual</p>
                </div>
              </div>
              <p className="font-heading text-2xl text-[#501122] font-mono shrink-0">{stockFlavor?.stock || 0}</p>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-end">
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Cantidad (+/-)</Label>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" onClick={() => setStockDelta(d => String((parseInt(d || 0) || 0) - 1))} className="border-[#501122]/15 text-[#501122] rounded-full h-10 w-10 p-0 shrink-0" data-testid="stock-dec-btn">
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input type="number" value={stockDelta} onChange={(e) => setStockDelta(e.target.value)}
                    placeholder="+7 o -1" className="bg-[#F3EBE0] border-[#501122]/10 h-10 rounded-2xl px-3 text-center font-bold" data-testid="stock-delta-input" />
                  <Button variant="outline" size="sm" onClick={() => setStockDelta(d => String((parseInt(d || 0) || 0) + 1))} className="border-[#501122]/15 text-[#501122] rounded-full h-10 w-10 p-0 shrink-0" data-testid="stock-inc-btn">
                    <PlusIcon className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="text-2xl font-heading text-[#78686C] pb-2">=</div>
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Resultado</Label>
                <div className="bg-[#3F634A]/10 text-[#3F634A] rounded-2xl h-10 flex items-center justify-center font-heading text-lg" data-testid="stock-result">
                  {Math.max(0, (stockFlavor?.stock || 0) + (parseInt(stockDelta || 0) || 0))}
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Descripcion</Label>
              <Input value={stockDesc} onChange={(e) => setStockDesc(e.target.value)}
                placeholder="ej: produccion del dia, consumo interno..." className="bg-[#F3EBE0] border-[#501122]/10 h-12 rounded-2xl px-4" data-testid="stock-description-input" />
            </div>
            <Button onClick={saveStockMovement} className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full font-semibold shadow-md" data-testid="save-stock-movement-btn">
              Guardar movimiento
            </Button>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] mb-2 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" />Historial
              </p>
              <div className="max-h-60 overflow-y-auto space-y-1.5">
                {stockMovements.length === 0 ? (
                  <p className="text-xs text-[#78686C] text-center py-4">Sin movimientos aun</p>
                ) : stockMovements.map(m => (
                  <div key={m.id} className="flex items-center justify-between py-2 px-3 bg-[#F3EBE0]/40 rounded-xl text-xs" data-testid={`stock-movement-${m.id}`}>
                    <div className="min-w-0">
                      <span className={`font-bold ${m.delta > 0 ? 'text-[#3F634A]' : 'text-red-600'}`}>{m.delta > 0 ? `+${m.delta}` : m.delta}</span>
                      <span className="text-[#78686C] ml-2">&rarr; {m.new_stock}</span>
                      <p className="text-[10px] text-[#78686C] truncate">{m.description || '(sin descripcion)'} - {m.user_name}</p>
                    </div>
                    <span className="text-[9px] text-[#78686C] shrink-0 ml-2">{new Date(m.created_at).toLocaleString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Import New Customers Classification Dialog */}
      <Dialog open={showImportCustomersDialog} onOpenChange={setShowImportCustomersDialog}>
        <DialogContent className="bg-white border-[#501122]/10 rounded-[1.5rem] max-w-lg max-h-[85vh] flex flex-col p-6" data-testid="import-customers-dialog">
          <DialogHeader className="shrink-0 pb-3 border-b border-[#501122]/5">
            <DialogTitle className="text-[#501122] font-heading text-lg">Nuevos Clientes Agregados</DialogTitle>
            <p className="text-xs text-[#78686C] mt-1">Por favor, clasifica si los siguientes clientes importados son Hombre o Mujer de forma manual antes de guardar.</p>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto space-y-4 py-4 pr-1">
            {importedNewCustomers.map((cust) => (
              <div key={cust.id} className="p-4 bg-[#F3EBE0]/45 border border-[#501122]/5 rounded-2xl flex items-center justify-between gap-4" data-testid={`import-cust-row-${cust.id}`}>
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[#1F1517] truncate">{cust.name}</p>
                  <p className="text-xs text-[#78686C] mt-0.5">{cust.phone || 'Sin número'}</p>
                </div>
                
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleImportGenderSelect(cust.id, 'M')}
                    className={`h-9 px-3.5 rounded-full text-xs font-semibold border transition-all duration-200 ${
                      cust.gender === 'M'
                        ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
                        : 'bg-blue-50/50 text-blue-600 border-blue-100 hover:border-blue-200'
                    }`}
                    data-testid={`import-cust-m-${cust.id}`}
                  >
                    Hombre
                  </button>
                  <button
                    type="button"
                    onClick={() => handleImportGenderSelect(cust.id, 'F')}
                    className={`h-9 px-3.5 rounded-full text-xs font-semibold border transition-all duration-200 ${
                      cust.gender === 'F'
                        ? 'bg-pink-500 text-white border-pink-500 shadow-sm'
                        : 'bg-pink-50/50 text-pink-600 border-pink-100 hover:border-pink-200'
                    }`}
                    data-testid={`import-cust-f-${cust.id}`}
                  >
                    Mujer
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="shrink-0 pt-3 border-t border-[#501122]/5 flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setShowImportCustomersDialog(false)}
              className="border-[#501122]/15 text-[#501122] rounded-full h-11 px-6 font-semibold"
              disabled={savingImportGenders}
            >
              Cancelar
            </Button>
            <Button
              onClick={saveImportGenders}
              disabled={savingImportGenders}
              className="bg-[#3F634A] hover:bg-[#2D4D35] text-white rounded-full h-11 px-6 font-semibold shadow-md flex items-center justify-center gap-1.5"
              data-testid="save-import-genders-btn"
            >
              {savingImportGenders ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Guardando...
                </>
              ) : (
                'Guardar clientes'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Unassigned Gender Popup Modal */}
      <UnassignedGenderDialog
        open={showUnassignedGenderDialog}
        onOpenChange={setShowUnassignedGenderDialog}
        onSaved={() => {
          loadClientStats(clientSearch);
          loadFast();
          loadSlow();
        }}
      />

      {/* Online Order Receipt Modal */}
      <Dialog open={!!viewingReceiptOrder} onOpenChange={(open) => !open && setViewingReceiptOrder(null)}>
        <DialogContent className="max-w-lg bg-[#FAF7F2] border border-[#501122]/20 rounded-3xl p-5 text-[#341F23]">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg font-bold text-[#501122] flex items-center justify-between">
              <span>Comprobante de Pago Online</span>
              <span className="text-xs font-mono font-normal text-neutral-500">
                #{viewingReceiptOrder?.order_number || viewingReceiptOrder?.id?.slice(0, 6)}
              </span>
            </DialogTitle>
          </DialogHeader>

          {viewingReceiptOrder && (
            <div className="space-y-4 pt-2 text-xs">
              <div className="bg-white p-3 rounded-2xl border border-[#501122]/10 space-y-1.5">
                <div className="flex justify-between font-bold">
                  <span className="text-[#501122]">{viewingReceiptOrder.customer_name}</span>
                  <span className="text-[#3F634A]">${Number(viewingReceiptOrder.total_usd || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-neutral-500">
                  <span>Tel: {viewingReceiptOrder.customer_phone}</span>
                  <span>Método: {viewingReceiptOrder.payment_method || 'Pago Móvil'}</span>
                </div>
                {viewingReceiptOrder.payment_reference && (
                  <div className="text-[11px] text-[#C27A29] font-mono font-bold">
                    Ref: {viewingReceiptOrder.payment_reference}
                  </div>
                )}
                {(viewingReceiptOrder.scheduled_for || parseWebOrderDetails(viewingReceiptOrder).scheduledLabel) && (
                  <div>
                    <span
                      className="text-[10px] text-[#501122] bg-[#F3EBE0]/90 border border-[#501122]/15 rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 font-semibold"
                      title="Pedido programado"
                    >
                      <Clock className="h-3 w-3 shrink-0 text-[#C27A29]" strokeWidth={2.25} />
                      <span>
                        {formatOnlineScheduledText(
                          viewingReceiptOrder.scheduled_for,
                          parseWebOrderDetails(viewingReceiptOrder).scheduledLabel
                        )}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              {/* Receipt Image Display */}
              <div className="bg-neutral-900 rounded-2xl overflow-hidden p-2 flex items-center justify-center max-h-[60vh]">
                <img
                  src={viewingReceiptOrder.receipt_url}
                  alt="Comprobante"
                  className="max-h-[55vh] object-contain rounded-xl shadow-lg"
                />
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[#501122]/10">
                <a
                  href={`https://wa.me/${String(viewingReceiptOrder.customer_phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                    `Hola ${viewingReceiptOrder.customer_name}, te escribimos de Lubo's Tiramisú respecto a tu pedido #${viewingReceiptOrder.order_number || ''}.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-xl font-bold flex items-center gap-1.5 transition-colors"
                >
                  <MessageCircle className="h-4 w-4 fill-current" />
                  <span>WhatsApp</span>
                </a>

                <Button
                  type="button"
                  onClick={() => {
                    handleApproveOnlineOrder(viewingReceiptOrder);
                    setViewingReceiptOrder(null);
                  }}
                  className="flex-1 bg-[#3F634A] hover:bg-[#2D4D35] text-white rounded-xl font-bold h-10 shadow-md"
                >
                  ✓ Aprobar Pago y Pasar a Cocina
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmation Modal to Reject Online Order */}
      <Dialog open={Boolean(rejectingOnlineOrder)} onOpenChange={(open) => !open && setRejectingOnlineOrder(null)}>
        <DialogContent className="max-w-md bg-white border border-[#501122]/20 rounded-3xl p-6 text-[#341F23]">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg font-bold text-[#501122] flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-red-100 text-red-600 flex items-center justify-center text-sm font-bold shrink-0">✕</span>
              <span>¿Rechazar este pedido web?</span>
            </DialogTitle>
          </DialogHeader>

          {rejectingOnlineOrder && (
            <div className="space-y-4 pt-2 text-xs">
              <div className="bg-[#FAF7F2] p-3.5 rounded-2xl border border-[#501122]/10 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-[#501122] text-sm">
                    {rejectingOnlineOrder.customer_name || 'Cliente'}
                  </span>
                  <span className="font-mono font-bold text-sm text-[#501122]">
                    ${Number(rejectingOnlineOrder.total_usd || 0).toFixed(2)}
                  </span>
                </div>
                <div className="text-neutral-600">
                  {(rejectingOnlineOrder.items || []).map((it) => `${it.quantity}x ${it.flavor_name || it.flavor?.name || 'Tiramisú'}`).join(', ')}
                </div>
                {rejectingOnlineOrder.customer_phone && (
                  <div className="text-[11px] text-[#78686C] font-mono">
                    Tel: {rejectingOnlineOrder.customer_phone}
                  </div>
                )}
              </div>

              <p className="text-xs text-neutral-600 leading-relaxed">
                El pedido saldrá de la lista de revisión y los sabores reservados se reintegrarán automáticamente al inventario. Si es un <strong>cliente nuevo</strong>, ni el pedido ni el contacto se guardarán en la base de datos.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#501122]/10">
                <button
                  type="button"
                  onClick={() => setRejectingOnlineOrder(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-neutral-600 hover:bg-neutral-100 transition-colors cursor-pointer"
                >
                  Volver
                </button>
                <button
                  type="button"
                  onClick={() => handleRejectOnlineOrder(rejectingOnlineOrder)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white shadow-xs transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
                >
                  <X className="h-4 w-4" />
                  <span>Sí, Rechazar Pedido</span>
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Mobile Bottom Nav */}
      </div>{/* /content col */}

      {/* Mobile Bottom Nav - kept here to remain on screen when scrolling, sidebar covers desktop */}
      <div className={`fixed ${isAdmin ? 'bottom-8' : 'bottom-4'} left-4 right-4 md:hidden bg-white/90 backdrop-blur-xl border border-[#501122]/10 shadow-xl rounded-[2rem] flex justify-around p-2 z-40`}>
        {navItems.map(n => (
          <button key={n.id} onClick={() => setActiveSection(n.id)} data-testid={`admin-mobile-tab-${n.id}`}
            className={`flex flex-col items-center gap-0.5 py-1.5 px-2 rounded-2xl transition-all duration-300 ${activeSection === n.id ? 'text-[#501122] bg-[#501122]/5' : 'text-[#78686C]'}`}>
            <n.icon className={`h-5 w-5 ${activeSection === n.id ? 'stroke-[2.5px]' : ''}`} />
            {activeSection === n.id && <span className="text-[8px] font-semibold">{n.label}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
