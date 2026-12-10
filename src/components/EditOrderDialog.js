import { useState, useEffect, useMemo, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Pencil, MapPin, CalendarClock, DollarSign, FileText, Hourglass, Truck, ShoppingBag, Store, Sparkles, Loader2, CheckCircle2, Plus, Minus, CakeSlice, Search, UserRound } from 'lucide-react';
import api, { formatUSD } from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import { notifyLocalChange } from '@/lib/dataSync';
import { toast } from 'sonner';
import { AddressMiniMap } from '@/components/OrderForm';
import { getStoredCentralPoint, syncCentralPointWithBackend } from '@/lib/centralPoint';
import { formatScheduledDate, getRemainingDaysOfWeek, getCaracasDateParts, isScheduledForFutureDay } from '@/lib/scheduleUtils';

export default function EditOrderDialog({ order, open, onOpenChange, onSaved }) {
  const [form, setForm] = useState({
    order_type: 'delivery',
    delivery_address: '',
    delivery_fee: '',
    scheduled_for: '',
    notes: '',
    wait_for_notice: false,
  });
  const [receiverEnabled, setReceiverEnabled] = useState(false);
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [flavors, setFlavors] = useState(() => {
    const cached = getLocalCache('flavors');
    return Array.isArray(cached) ? cached : [];
  });
  const [orderItems, setOrderItems] = useState({});
  const [initialQtyByFlavor, setInitialQtyByFlavor] = useState({});
  const [detectedCoords, setDetectedCoords] = useState(null);
  const [manualCoords, setManualCoords] = useState(null);
  const [centralPoint, setCentralPoint] = useState(() => getStoredCentralPoint());
  const [calculating, setCalculating] = useState(false);
  const [calcSuccess, setCalcSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState([]);
  const [showPlaceSuggestions, setShowPlaceSuggestions] = useState(false);
  const urlCalcTimerRef = useRef(null);
  const placeSearchTimerRef = useRef(null);
  const placeSearchCacheRef = useRef(new Map());

  useEffect(() => {
    api.get('/settings').then(s => {
      syncCentralPointWithBackend(s.data);
      const cp = getStoredCentralPoint();
      if (cp) setCentralPoint(cp);
    }).catch(() => {});

    const onSetSync = () => setCentralPoint(getStoredCentralPoint());
    window.addEventListener('lubos:settings-changed', onSetSync);
    return () => window.removeEventListener('lubos:settings-changed', onSetSync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const cached = getLocalCache('flavors');
    if (Array.isArray(cached) && cached.length > 0) {
      setFlavors(cached);
    }
    api.get('/flavors')
      .then((res) => {
        if (Array.isArray(res.data)) {
          setFlavors(res.data);
          setLocalCache('flavors', res.data);
        }
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!order) return;
    let sched = '';
    if (order.scheduled_for) {
      const p = getCaracasDateParts(order.scheduled_for);
      if (p) {
        sched = `${p.dateStr}T${p.timeStr}`;
      }
    }
    const oType = order.order_type || 'delivery';
    setForm({
      order_type: oType,
      delivery_address: order.delivery_address || '',
      delivery_fee: order.delivery_fee != null ? String(order.delivery_fee) : '',
      scheduled_for: sched,
      notes: order.notes || '',
      wait_for_notice: !!order.wait_for_notice,
    });

    if (order.receiver_name || order.receiver_phone) {
      setReceiverEnabled(true);
      setReceiverName(order.receiver_name || '');
      setReceiverPhone(order.receiver_phone || '');
    } else {
      setReceiverEnabled(false);
      setReceiverName('');
      setReceiverPhone('');
    }

    const itemsMap = {};
    const origQtyMap = {};
    (order.items || []).forEach((it) => {
      const fid = it.flavor_id;
      if (!fid) return;
      const qty = Number(it.quantity || 0);
      origQtyMap[fid] = (origQtyMap[fid] || 0) + qty;
      itemsMap[fid] = {
        flavor_id: fid,
        flavor_name: it.flavor_name || 'Sabor',
        price_usd: Number(it.price_usd || 0),
        quantity: (itemsMap[fid]?.quantity || 0) + qty,
      };
    });
    setOrderItems(itemsMap);
    setInitialQtyByFlavor(origQtyMap);

    setManualCoords(null);
    if (typeof order.lat === 'number' && typeof order.lng === 'number') {
      setDetectedCoords({ lat: order.lat, lng: order.lng });
    } else {
      setDetectedCoords(null);
    }
    setCalcSuccess(false);
  }, [order, open]);

  // Combine catalog flavors with any custom/inactive flavors already present in the order
  const displayFlavors = useMemo(() => {
    const map = new Map();
    for (const f of flavors) {
      if (f.available || orderItems[f.id]?.quantity > 0 || initialQtyByFlavor[f.id] > 0) {
        map.set(f.id, f);
      }
    }
    for (const [fid, it] of Object.entries(orderItems)) {
      if (!map.has(fid)) {
        map.set(fid, {
          id: fid,
          name: it.flavor_name,
          price_usd: it.price_usd,
          available: true,
          stock: 0,
          stock_unlimited: false,
        });
      }
    }
    return Array.from(map.values());
  }, [flavors, orderItems, initialQtyByFlavor]);

  const isFutureDayScheduled = useMemo(() => {
    if (!form.scheduled_for || form.wait_for_notice) return false;
    return isScheduledForFutureDay(form.scheduled_for);
  }, [form.scheduled_for, form.wait_for_notice]);

  const wasOriginallyFutureDay = useMemo(() => {
    if (!order?.scheduled_for) return false;
    return (
      isScheduledForFutureDay(order.scheduled_for, order.paid_at || order.created_at) ||
      isScheduledForFutureDay(order.scheduled_for)
    );
  }, [order]);

  const addPortion = (flavor) => {
    setOrderItems((prev) => {
      const currentQty = prev[flavor.id]?.quantity || 0;
      const nextQty = currentQty + 1;
      const origQty = wasOriginallyFutureDay ? 0 : (initialQtyByFlavor[flavor.id] || 0);
      const maxAllowed = (flavor.stock_unlimited || isFutureDayScheduled) ? Infinity : (Number(flavor.stock || 0) + origQty);

      if (!order?.is_quote && order?.status !== 'cancelado' && nextQty > maxAllowed) {
        toast.error(`Solo hay ${flavor.stock || 0} porciones adicionales de ${flavor.name} disponibles para hoy`);
        return prev;
      }

      return {
        ...prev,
        [flavor.id]: {
          flavor_id: flavor.id,
          flavor_name: flavor.name,
          price_usd: prev[flavor.id]?.price_usd ?? Number(flavor.price_usd || 0),
          quantity: nextQty,
        },
      };
    });
  };

  const removePortion = (flavorId) => {
    setOrderItems((prev) => {
      const existing = prev[flavorId];
      if (!existing) return prev;
      const nextQty = existing.quantity - 1;
      if (nextQty <= 0) {
        const { [flavorId]: _, ...rest } = prev;
        return rest;
      }
      return {
        ...prev,
        [flavorId]: {
          ...existing,
          quantity: nextQty,
        },
      };
    });
  };

  const itemsList = Object.values(orderItems).filter((it) => it.quantity > 0);
  const totalPortions = itemsList.reduce((acc, it) => acc + it.quantity, 0);
  const itemsSubtotalUsd = itemsList.reduce((acc, it) => acc + it.quantity * Number(it.price_usd || 0), 0);
  const deliveryFeeUsd = form.order_type === 'delivery' ? parseFloat(form.delivery_fee || 0) || 0 : 0;
  const orderTotalUsd = itemsSubtotalUsd + deliveryFeeUsd;

  const calculateCostFromUrl = async (urlText) => {
    const text = urlText || form.delivery_address;
    if (!text || text.trim().length < 5) return;
    setCalculating(true);
    setCalcSuccess(false);
    try {
      const res = await api.post('/zones/check', { url: text.trim(), mode: 'route' });
      if (res.data) {
        if (typeof res.data.lat === 'number' && typeof res.data.lng === 'number') {
          setDetectedCoords({ lat: res.data.lat, lng: res.data.lng });
        }
        const rawCost = res.data.delivery_cost_usd ?? res.data.linear_cost_usd;
        const cost = rawCost != null ? (Math.round(Number(rawCost) * 10) / 10).toFixed(1) : null;
        if (cost != null) {
          setForm(prev => ({ ...prev, delivery_fee: cost }));
          setCalcSuccess(true);
        }
        if (res.data.blocked) {
          toast.warning(`⚠️ Advertencia: ${res.data.blocked_reason || 'Zona con restricción de acceso'}. Tarifa calculada: $${cost != null ? cost : '0.0'}. Consulta con el repartidor.`);
        } else if (cost != null) {
          const extra = res.data.applied_rule?.explanation ? ` (${res.data.applied_rule.explanation})` : '';
          toast.success(`Costo calculado: $${cost}${extra}`);
        } else {
          toast.info('Coordenadas detectadas. Ingresa el costo de delivery si aplica.');
        }
      }
    } catch (err) {
      console.warn('Error recalculating zone/cost:', err);
    } finally {
      setCalculating(false);
    }
  };

  const calculateCostFromCoords = async (coords) => {
    if (!coords) return;
    setCalculating(true);
    try {
      const res = await api.post('/zones/check', { lat: coords.lat, lng: coords.lng, mode: 'route' });
      if (res.data) {
        if (typeof res.data.lat === 'number' && typeof res.data.lng === 'number') {
          setDetectedCoords({ lat: res.data.lat, lng: res.data.lng });
        }
        const rawCost = res.data.delivery_cost_usd ?? res.data.linear_cost_usd;
        const cost = rawCost != null ? (Math.round(Number(rawCost) * 10) / 10).toFixed(1) : null;
        if (cost != null) {
          setForm(prev => ({ ...prev, delivery_fee: cost }));
          setCalcSuccess(true);
        }
        if (res.data.blocked) {
          toast.warning(`⚠️ Advertencia: ${res.data.blocked_reason || 'Zona con restricción de acceso'}. Tarifa calculada: $${cost != null ? cost : '0.0'}. Consulta con el repartidor.`);
        } else if (cost != null) {
          const extra = res.data.applied_rule?.explanation ? ` (${res.data.applied_rule.explanation})` : '';
          toast.success(`Costo recalculado por posición: $${cost}${extra}`);
        }
      }
    } catch (err) {
      console.warn('Error recalculating from coords:', err);
    } finally {
      setCalculating(false);
    }
  };

  const handleOrderTypeChange = (newType) => {
    if (newType === form.order_type) return;
    if (newType === 'pickup' || newType === 'tienda') {
      setForm(prev => ({
        ...prev,
        order_type: newType,
        delivery_fee: '0',
        wait_for_notice: false,
      }));
      setDetectedCoords(null);
      setCalcSuccess(false);
    } else {
      setForm(prev => ({
        ...prev,
        order_type: 'delivery',
      }));
      if (form.delivery_address && form.delivery_address.length > 5) {
        calculateCostFromUrl(form.delivery_address);
      }
    }
  };

  const handleSave = async () => {
    if (!order) return;
    if (itemsList.length === 0) {
      toast.error('El pedido debe tener al menos una porción');
      return;
    }
    setBusy(true);
    try {
      const isDelivery = form.order_type === 'delivery';
      let scheduled_iso = null;
      if (form.scheduled_for) {
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(form.scheduled_for)) {
          scheduled_iso = new Date(`${form.scheduled_for}:00-04:00`).toISOString();
        } else {
          const d = new Date(form.scheduled_for);
          if (!isNaN(d.getTime())) scheduled_iso = d.toISOString();
        }
      }

      const payload = {
        items: itemsList.map((it) => ({
          flavor_id: it.flavor_id,
          flavor_name: it.flavor_name,
          quantity: it.quantity,
          price_usd: it.price_usd,
        })),
        order_type: form.order_type,
        delivery_address: isDelivery ? (form.delivery_address || '') : '',
        delivery_fee: isDelivery ? parseFloat(form.delivery_fee || 0) : 0,
        scheduled_for: scheduled_iso,
        notes: form.notes || '',
        wait_for_notice: isDelivery ? form.wait_for_notice : false,
        receiver_name: form.order_type !== 'tienda' && receiverEnabled ? (receiverName.trim() || null) : null,
        receiver_phone: form.order_type !== 'tienda' && receiverEnabled ? (receiverPhone.trim() || null) : null,
      };
      const finalCoords = manualCoords || detectedCoords;
      if (isDelivery && finalCoords) {
        payload.lat = finalCoords.lat;
        payload.lng = finalCoords.lng;
      }
      const res = await api.patch(`/orders/${order.id}`, payload);
      notifyLocalChange('orders_changed', { order_id: order.id, order: res.data, action: 'update', self: true });
      notifyLocalChange('flavors_changed', { self: true });
      toast.success('Pedido actualizado con éxito');
      onSaved && onSaved(res.data);
      onOpenChange(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error guardando pedido');
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-[#501122]/10 rounded-[1.5rem] max-w-lg max-h-[92vh] flex flex-col p-0 overflow-hidden" data-testid="edit-order-dialog">
        <DialogHeader className="p-5 pb-3 border-b border-[#501122]/10 shrink-0">
          <DialogTitle className="text-[#501122] font-heading flex items-center gap-2">
            <Pencil className="h-4 w-4" />Editar pedido {order?.order_number}
          </DialogTitle>
          <DialogDescription className="text-[#78686C]">
            Agrega o quita porciones, o modifica entrega, dirección, horario y notas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5 overflow-y-auto px-5 py-4 flex-1">
          {/* Porciones / Sabores del pedido */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] flex items-center gap-1.5">
                <CakeSlice className="h-3.5 w-3.5" />Porciones ({totalPortions})
              </Label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {isFutureDayScheduled && (
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    Programado otro día · Sin límite de stock hoy
                  </span>
                )}
                <span className="text-xs font-bold text-[#501122] bg-[#F3EBE0] px-2.5 py-0.5 rounded-full">
                  Subtotal: {formatUSD(itemsSubtotalUsd)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[210px] overflow-y-auto pr-1">
              {displayFlavors.map((fl) => {
                const qty = orderItems[fl.id]?.quantity || 0;
                const origQty = wasOriginallyFutureDay ? 0 : (initialQtyByFlavor[fl.id] || 0);
                const maxAllowed = (fl.stock_unlimited || isFutureDayScheduled) ? Infinity : (Number(fl.stock || 0) + origQty);
                const atMax = !order?.is_quote && order?.status !== 'cancelado' && qty >= maxAllowed;

                return (
                  <div
                    key={fl.id}
                    data-testid={`edit-order-flavor-${fl.id}`}
                    className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition-all ${
                      qty > 0
                        ? 'border-[#501122] bg-[#501122]/[0.04]'
                        : 'border-[#501122]/10 bg-[#FAF7F2]/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#501122] truncate" title={fl.name}>
                        {fl.name}
                      </p>
                      <p className="text-[10px] text-[#78686C]">
                        {formatUSD(fl.price_usd)}
                        {!fl.stock_unlimited && (
                          <span className={`ml-1.5 text-[9.5px] ${isFutureDayScheduled ? 'text-emerald-700 font-semibold' : 'opacity-80'}`}>
                            {isFutureDayScheduled ? '(hab. por prog.)' : `(${fl.stock || 0} disp.)`}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => removePortion(fl.id)}
                        disabled={qty <= 0}
                        className="w-7 h-7 rounded-full bg-[#F3EBE0] text-[#501122] flex items-center justify-center disabled:opacity-30 active:scale-90 transition-all"
                        data-testid={`edit-order-flavor-minus-${fl.id}`}
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="font-heading text-xs font-bold text-[#501122] w-4 text-center tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => addPortion(fl)}
                        disabled={atMax}
                        className="w-7 h-7 rounded-full bg-[#501122] text-white flex items-center justify-center disabled:opacity-30 active:scale-90 transition-all"
                        data-testid={`edit-order-flavor-plus-${fl.id}`}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tipo de Pedido (Delivery vs Pickup) */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">
              Tipo de entrega
            </Label>
            <div className="grid grid-cols-3 gap-2 bg-[#F3EBE0]/60 p-1 rounded-2xl border border-[#501122]/10">
              <button
                type="button"
                onClick={() => handleOrderTypeChange('delivery')}
                data-testid="edit-order-type-delivery"
                className={`h-10 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  form.order_type === 'delivery'
                    ? 'bg-[#501122] text-white shadow-md'
                    : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                <Truck className="h-3.5 w-3.5" />
                <span>Delivery</span>
              </button>
              <button
                type="button"
                onClick={() => handleOrderTypeChange('pickup')}
                data-testid="edit-order-type-pickup"
                className={`h-10 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  form.order_type === 'pickup'
                    ? 'bg-[#C27A29] text-white shadow-md'
                    : 'text-[#78686C] hover:text-[#C27A29]'
                }`}
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                <span>Pickup</span>
              </button>
              <button
                type="button"
                onClick={() => handleOrderTypeChange('tienda')}
                data-testid="edit-order-type-tienda"
                className={`h-10 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  form.order_type === 'tienda'
                    ? 'bg-emerald-700 text-white shadow-md'
                    : 'text-[#78686C] hover:text-emerald-700'
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                <span>Tienda</span>
              </button>
            </div>
          </div>

          {/* Seccion Delivery (Direccion / Link) */}
          {form.order_type === 'delivery' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />Dirección / Link de ubicación
                </Label>
                <button
                  type="button"
                  onClick={() => calculateCostFromUrl()}
                  disabled={calculating || !form.delivery_address}
                  data-testid="edit-order-calc-cost-btn"
                  className="text-[11px] font-bold text-[#501122] hover:bg-[#F3EBE0] px-2 py-1 rounded-lg transition-colors flex items-center gap-1"
                >
                  {calculating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3 text-[#C27A29]" />}
                  <span>Calcular costo/ubicación</span>
                </button>
              </div>
              <div className="relative">
                <Textarea
                  value={form.delivery_address}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm({ ...form, delivery_address: val });
                    setManualCoords(null);
                    setDetectedCoords(null);
                    setCalcSuccess(false);
                    if (urlCalcTimerRef.current) clearTimeout(urlCalcTimerRef.current);
                    if (placeSearchTimerRef.current) clearTimeout(placeSearchTimerRef.current);
                    const isLinkOrCoords = /(https?:\/\/|maps\.|goo\.gl|g\.co|waze\.com|!3d|-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}|\d+\s*°)/i.test(val);
                    if (isLinkOrCoords) {
                      setPlaceSuggestions([]);
                      setShowPlaceSuggestions(false);
                      urlCalcTimerRef.current = setTimeout(() => {
                        calculateCostFromUrl(val);
                      }, 350);
                    } else if (val.trim().length >= 3) {
                      const q = val.trim();
                      const cacheKey = q.toLowerCase();
                      if (placeSearchCacheRef.current.has(cacheKey)) {
                        const cached = placeSearchCacheRef.current.get(cacheKey) || [];
                        setPlaceSuggestions(cached);
                        setShowPlaceSuggestions(cached.length > 0);
                      } else {
                        placeSearchTimerRef.current = setTimeout(async () => {
                          try {
                            const { data } = await api.get('/zones/search-places', { params: { q } });
                            const list = Array.isArray(data?.results) ? data.results : [];
                            placeSearchCacheRef.current.set(cacheKey, list);
                            setPlaceSuggestions(list);
                            setShowPlaceSuggestions(list.length > 0);
                          } catch {
                            setPlaceSuggestions([]);
                            setShowPlaceSuggestions(false);
                          }
                        }, 480);
                      }
                    } else {
                      setPlaceSuggestions([]);
                      setShowPlaceSuggestions(false);
                    }
                  }}
                  rows={2}
                  placeholder="Pegar link de Maps o buscar ej: Hospital Central, C.C. Las Américas, Urb..."
                  className="bg-[#F3EBE0] border-[#501122]/10 rounded-2xl resize-none"
                  data-testid="edit-order-address"
                />
                {showPlaceSuggestions && placeSuggestions.length > 0 && (
                  <div
                    className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-[#501122]/15 rounded-2xl shadow-xl overflow-hidden divide-y divide-[#501122]/10"
                    data-testid="edit-order-place-suggestions"
                  >
                    <div className="px-3 py-1.5 bg-[#F3EBE0]/60 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#78686C] flex items-center gap-1">
                        <Search className="h-3 w-3 text-[#C27A29]" />
                        Selecciona la ubicación
                      </span>
                      <span className="text-[9px] font-semibold text-[#78686C]">Google Maps</span>
                    </div>
                    {placeSuggestions.map((place, idx) => (
                      <button
                        key={place.id || `${place.lat}_${place.lng}_${idx}`}
                        type="button"
                        onClick={() => {
                          setPlaceSuggestions([]);
                          setShowPlaceSuggestions(false);
                          setManualCoords(null);
                          setDetectedCoords({ lat: place.lat, lng: place.lng });
                          setForm((prev) => ({ ...prev, delivery_address: place.maps_url }));
                          calculateCostFromCoords({ lat: place.lat, lng: place.lng });
                        }}
                        className="w-full px-3.5 py-2 text-left hover:bg-[#F3EBE0]/70 transition-colors flex items-start gap-2.5"
                      >
                        <div className="w-6 h-6 rounded-full bg-[#501122]/10 text-[#501122] flex items-center justify-center shrink-0 mt-0.5">
                          <MapPin className="h-3 w-3 text-[#C27A29]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#501122] truncate">{place.name}</p>
                          {place.formatted_address && place.formatted_address.toLowerCase() !== place.name.toLowerCase() && (
                            <p className="text-[11px] text-[#78686C] truncate">{place.formatted_address}</p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {calcSuccess && (
                <div className="flex items-center gap-1.5 text-xs text-[#3F634A] font-semibold bg-[#3F634A]/10 px-3 py-1.5 rounded-xl">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Ubicación detectada y costo de delivery actualizado</span>
                </div>
              )}
              {(form.delivery_address || detectedCoords || manualCoords) && (
                <div className="mt-2">
                  <AddressMiniMap
                    addressUrl={form.delivery_address}
                    detectedZone={detectedCoords ? { lat: detectedCoords.lat, lng: detectedCoords.lng, delivery_cost_usd: form.delivery_fee ? parseFloat(form.delivery_fee) : undefined } : null}
                    centralPoint={centralPoint}
                    manualCoords={manualCoords}
                    onManualPinChange={(coords) => {
                      setManualCoords(coords);
                      if (coords) {
                        setDetectedCoords(coords);
                        calculateCostFromCoords(coords);
                      } else if (form.delivery_address) {
                        calculateCostFromUrl(form.delivery_address);
                      }
                    }}
                    waitForNotice={form.wait_for_notice}
                  />
                </div>
              )}
            </div>
          )}

          {/* Costo delivery */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] flex items-center gap-1.5">
                <DollarSign className="h-3.5 w-3.5" />Costo delivery
              </Label>
              <span className="text-xs font-bold text-[#501122]">
                Total pedido: {formatUSD(orderTotalUsd)}
              </span>
            </div>
            {form.order_type === 'delivery' ? (
              <Input
                type="number"
                step="0.1"
                value={form.delivery_fee}
                onChange={(e) => setForm({ ...form, delivery_fee: e.target.value })}
                placeholder="0.0"
                className="bg-[#F3EBE0] border-[#501122]/10 h-11 rounded-2xl px-3"
                data-testid="edit-order-fee"
              />
            ) : (
              <div className="h-11 rounded-2xl bg-gray-100 border border-gray-200 px-3 flex items-center text-xs text-gray-500 font-medium">
                $0.00 ({form.order_type === 'tienda' ? 'Tienda' : 'Pickup'})
              </div>
            )}
          </div>

          {/* Fecha programada (ancho completo para que el botón Ahora nunca se salga) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5" />Fecha programada
              </Label>
              {form.scheduled_for && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, scheduled_for: '' })}
                  className="text-[10px] text-red-600 hover:underline font-semibold"
                >
                  Quitar programación
                </button>
              )}
            </div>
            <div className="space-y-2 bg-[#F3EBE0]/60 border border-[#501122]/10 rounded-2xl p-3">
              {/* Day selector pills */}
              <div className="flex flex-wrap gap-1.5">
                {getRemainingDaysOfWeek().map((opt) => {
                  const currentP = getCaracasDateParts(form.scheduled_for);
                  const isSelected = currentP && currentP.dateStr === opt.dateStr;
                  return (
                    <button
                      key={opt.dateStr}
                      type="button"
                      onClick={() => {
                        const curTime = currentP ? currentP.timeStr : '09:00';
                        setForm({ ...form, scheduled_for: `${opt.dateStr}T${curTime}` });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                        isSelected
                          ? 'bg-[#501122] text-white border-[#501122] shadow-sm'
                          : 'bg-white text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 w-full">
                <Input
                  type="datetime-local"
                  value={form.scheduled_for}
                  onChange={(e) => setForm({ ...form, scheduled_for: e.target.value })}
                  className="bg-white border-[#501122]/15 h-10 rounded-xl px-2.5 flex-1 min-w-0 text-xs"
                  data-testid="edit-order-schedule"
                />
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    const pad = (n) => String(n).padStart(2, '0');
                    setForm({ ...form, scheduled_for: `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}` });
                  }}
                  className="px-3.5 h-10 rounded-xl bg-[#501122] hover:bg-[#3D0C19] text-white text-xs font-bold shrink-0 whitespace-nowrap transition-colors shadow-2xs"
                  data-testid="edit-order-schedule-now"
                >
                  Ahora
                </button>
              </div>

              {form.scheduled_for && (
                <p className="text-[11px] font-bold text-[#501122] flex items-center gap-1">
                  <CalendarClock className="h-3 w-3 shrink-0" />
                  <span>{formatScheduledDate(form.scheduled_for)}</span>
                </p>
              )}
            </div>
          </div>

          {/* Esperar aviso toggle (solo delivery) */}
          {form.order_type === 'delivery' && (
            <div className="flex items-center justify-between p-3 rounded-2xl bg-[#F3EBE0]/60 border border-[#501122]/10">
              <div className="flex items-center gap-2">
                <Hourglass className={`h-4 w-4 ${form.wait_for_notice ? 'text-gray-700' : 'text-[#78686C]'}`} />
                <div>
                  <p className="text-xs font-bold text-[#501122]">Esperar aviso del cliente</p>
                  <p className="text-[10px] text-[#78686C]">El mapa mostrará el pedido apagado en gris.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setForm({ ...form, wait_for_notice: !form.wait_for_notice })}
                data-testid="edit-order-wait-notice-toggle"
                className={`h-8 px-3 rounded-full text-xs font-bold transition-all flex items-center gap-1 ${
                  form.wait_for_notice ? 'bg-gray-700 text-white shadow-sm' : 'bg-white border border-[#501122]/15 text-[#78686C]'
                }`}
              >
                {form.wait_for_notice ? 'Activado' : 'Desactivado'}
              </button>
            </div>
          )}

          {/* Recibe otra persona (cuando amerite: delivery o pickup) */}
          {form.order_type !== 'tienda' && (
            <div className="space-y-2 p-3 rounded-2xl bg-[#F3EBE0]/60 border border-[#501122]/10" data-testid="edit-order-receiver-section">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserRound className={`h-4 w-4 ${receiverEnabled ? 'text-[#501122]' : 'text-[#78686C]'}`} />
                  <div>
                    <p className="text-xs font-bold text-[#501122]">¿Recibe otra persona?</p>
                    <p className="text-[10px] text-[#78686C]">Contacto de quien recibirá la entrega</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReceiverEnabled(!receiverEnabled)}
                  data-testid="edit-order-receiver-toggle"
                  className={`h-8 px-3 rounded-full text-xs font-bold transition-all flex items-center gap-1 ${
                    receiverEnabled
                      ? 'bg-[#501122] text-white shadow-sm'
                      : 'bg-white border border-[#501122]/15 text-[#78686C]'
                  }`}
                >
                  {receiverEnabled ? 'Activado' : 'Desactivado'}
                </button>
              </div>

              {receiverEnabled && (
                <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-[#501122]/10">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-[#501122]">Nombre de quien recibe</Label>
                    <Input
                      type="text"
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      placeholder="Ej: María Pérez"
                      className="bg-white border-[#501122]/15 h-10 rounded-xl px-3 text-xs"
                      data-testid="edit-order-receiver-name"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-[#501122]">Teléfono / WhatsApp</Label>
                    <Input
                      type="text"
                      value={receiverPhone}
                      onChange={(e) => setReceiverPhone(e.target.value)}
                      placeholder="Ej: 04121234567"
                      className="bg-white border-[#501122]/15 h-10 rounded-xl px-3 text-xs font-mono"
                      data-testid="edit-order-receiver-phone"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Notas */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />Notas
            </Label>
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={2}
              placeholder="Instrucciones..."
              className="bg-[#F3EBE0] border-[#501122]/10 rounded-2xl resize-none"
              data-testid="edit-order-notes"
            />
          </div>
        </div>

        {/* Botones - Fijos al pie del modal siempre visibles */}
        <div className="p-4 border-t border-[#501122]/10 bg-[#FAF7F2] shrink-0 flex gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="flex-1 border-[#501122]/15 text-[#501122] rounded-full h-11 hover:bg-white"
            data-testid="edit-order-cancel"
          >
            Cancelar
          </Button>
          <Button
            onClick={handleSave}
            disabled={busy}
            className="flex-1 bg-[#501122] hover:bg-[#3D0C19] text-white rounded-full h-11 font-semibold shadow-md"
            data-testid="edit-order-save"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
