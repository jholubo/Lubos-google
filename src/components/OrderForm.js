import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { toast } from 'sonner';
import api, { formatUSD, formatDeliveryUSD, formatVES } from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import { notifyLocalChange } from '@/lib/dataSync';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useBackButtonClose } from '@/hooks/useBackButtonClose';
import { playNotificationSound, isOrderScheduledForFutureVeDay } from '@/hooks/useNotifications';
import { ShoppingBag, Phone, Minus, Plus, Check, ChevronsUpDown, ChevronDown, Truck, Store, Link2, MapPin, FileText, CalendarClock, Copy, Cake, UserRoundPlus, Hourglass, X, AlertTriangle, AlertCircle, Loader2, Search } from 'lucide-react';
import SchedulePicker from './SchedulePicker';
import { MapBody } from './DeliveryMap';
import { SafeMapsLoader } from '@/lib/mapsLoader';
import { getStoredCentralPoint, saveCentralPointCoords, syncCentralPointWithBackend } from '@/lib/centralPoint';
import { getCaracasDateParts, isScheduledForFutureDay } from '@/lib/scheduleUtils';

const isVenezuelaCoordsLocal = (lat, lng) => (
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  !Number.isNaN(lat) &&
  !Number.isNaN(lng) &&
  lat >= 0.5 &&
  lat <= 13.0 &&
  lng >= -73.6 &&
  lng <= -59.5
);

const parseCoordsLocal = (url) => {
  if (!url || typeof url !== 'string') return null;
  let text = url;
  try {
    text = `${url} ${decodeURIComponent(url)}`;
  } catch {
    // ignore
  }
  // Priority 1: !3d!4d = actual pin (most accurate on long Google Maps links; take last VE match)
  const all3d4d = [...text.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
  for (let i = all3d4d.length - 1; i >= 0; i--) {
    const lat = parseFloat(all3d4d[i][1]);
    const lng = parseFloat(all3d4d[i][2]);
    if (isVenezuelaCoordsLocal(lat, lng)) return { lat, lng };
  }
  // Priority 2: ?q=lat,lng or query/ll/center/destination
  for (const m1 of text.matchAll(/[?&](?:q|query|ll|sll|center|destination|daddr)=(-?\d+\.\d+)\s*(?:,|%2C|\s)\s*(-?\d+\.\d+)/gi)) {
    const lat = parseFloat(m1[1]);
    const lng = parseFloat(m1[2]);
    if (isVenezuelaCoordsLocal(lat, lng)) return { lat, lng };
  }
  // Priority 2b: /maps/search/lat,lng or /maps/place/lat,lng
  for (const mPath of text.matchAll(/\/maps\/(?:search|place|dir\/[^/]*)\/\s*(-?\d+\.\d+)\s*(?:,|%2C|\+|\s)\s*\+?(-?\d+\.\d+)/gi)) {
    const lat = parseFloat(mPath[1]);
    const lng = parseFloat(mPath[2]);
    if (isVenezuelaCoordsLocal(lat, lng)) return { lat, lng };
  }
  // Priority 3: @lat,lng = camera center
  for (const m2 of text.matchAll(/@(-?\d+\.\d+),(-?\d+\.\d+)/g)) {
    const lat = parseFloat(m2[1]);
    const lng = parseFloat(m2[2]);
    if (isVenezuelaCoordsLocal(lat, lng)) return { lat, lng };
  }
  // Priority 4: Raw coordinate pair
  for (const mRaw of text.matchAll(/(?:^|[\s(])(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})(?:$|[\s)])/g)) {
    const lat = parseFloat(mRaw[1]);
    const lng = parseFloat(mRaw[2]);
    if (isVenezuelaCoordsLocal(lat, lng)) return { lat, lng };
  }
  return null;
};

const hasLinkOrCoordsPattern = (str) => {
  if (!str || typeof str !== 'string') return false;
  return /(https?:\/\/|maps\.|goo\.gl|g\.co|waze\.com|!3d|-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}|\d+\s*°)/i.test(str);
};

const EMPTY_ORDERS = [];

function AddressMiniMapInner({ isLoaded, addressUrl, detectedZone, centralPoint, manualCoords, onManualPinChange, waitForNotice }) {
  const [routeStatus, setRouteStatus] = useState(null); // 'route' | 'fallback' | null
  // Priority: manual override > backend (handles FB redirects) > local parse
  const backendCoords = (typeof detectedZone?.lat === 'number' && typeof detectedZone?.lng === 'number')
    ? { lat: detectedZone.lat, lng: detectedZone.lng }
    : null;
  const localCoords = parseCoordsLocal(addressUrl);
  const point = manualCoords || backendCoords || localCoords;
  const pointLat = point?.lat ?? null;
  const pointLng = point?.lng ?? null;
  const fakeOrder = useMemo(() => {
    if (pointLat == null || pointLng == null) return EMPTY_ORDERS;
    return [{
      id: '__preview__',
      lat: pointLat,
      lng: pointLng,
      status: 'pendiente',
      customer_name: 'Cliente',
      order_number: '',
      order_type: 'delivery',
      scheduled_for: null,
      wait_for_notice: waitForNotice,
    }];
  }, [pointLat, pointLng, waitForNotice]);

  const handlePinDragEnd = useCallback((_id, lat, lng) => {
    if (onManualPinChange) onManualPinChange({ lat, lng });
  }, [onManualPinChange]);

  // Zoom in when we have a point (via centerRequestId trick: fresh id every time point changes)
  const centerId = pointLat != null && pointLng != null ? Math.floor(pointLat * 10000) + Math.floor(pointLng * 10000) : 1;
  return (
    <div className="rounded-2xl overflow-hidden border border-[#501122]/10 bg-[#F3EBE0]/30 h-[220px] md:h-[280px] relative">
      {!isLoaded ? (
        <div className="flex items-center justify-center h-full"><MapPin className="h-6 w-6 text-[#501122]/30" /></div>
      ) : (point || centralPoint) ? (
        <>
          <MapBody
            orders={fakeOrder}
            height="100%"
            centralPoint={centralPoint || point}
            centerRequestId={centerId}
            defaultZoom={point ? 15 : 12}
            hideCentralPin={!centralPoint || !point}
            draggablePinId={point ? "__preview__" : null}
            onPinDragEnd={handlePinDragEnd}
            showRoute={Boolean(point && centralPoint)}
            onRouteStatus={setRouteStatus}
          />
          {point && (
            <div className="pointer-events-none absolute top-1.5 left-1.5 z-10 px-2.5 py-1 rounded-full bg-white/95 border border-[#501122]/15 shadow-sm text-[10px] font-bold text-[#501122] flex items-center gap-1.5">
              <MapPin className="h-3 w-3 text-[#C27A29]" />
              <span>Arrastra el pin para ajustar la ubicación</span>
            </div>
          )}

          {point && detectedZone?.distance_km !== undefined && (
            <div className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 px-2.5 py-1 rounded-full bg-[#501122] text-white shadow-md text-[10px] font-bold flex items-center gap-1.5">
              <span>Distancia: {detectedZone.distance_km} km</span>
              {typeof detectedZone?.delivery_cost_usd === 'number' && (
                <span className="bg-[#C27A29] text-white px-1.5 py-0.5 rounded-md font-extrabold text-[9px]">
                  ${(Math.round(detectedZone.delivery_cost_usd * 10) / 10).toFixed(1)}
                </span>
              )}
            </div>
          )}

          {point && manualCoords && (
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); onManualPinChange && onManualPinChange(null); }}
              className="absolute top-1.5 right-1.5 z-10 px-2.5 py-1 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-[10px] font-bold uppercase tracking-wider shadow-md transition-colors"
              data-testid="order-form-reset-pin"
              title="Volver al pin del link"
            >
              Restablecer pin
            </button>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center h-full gap-1 p-3 text-center">
          <MapPin className="h-6 w-6 text-[#501122]/30" />
          <p className="text-[10px] text-[#78686C]">Pega el link de Google Maps para ver la ruta desde la tienda</p>
        </div>
      )}
    </div>
  );
}

export function AddressMiniMap(props) {
  return (
    <SafeMapsLoader>
      {({ isLoaded }) => (
        <AddressMiniMapInner isLoaded={isLoaded} {...props} />
      )}
    </SafeMapsLoader>
  );
}

function normalizeSavedLocations(rawLocs) {
  let arr = rawLocs;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch { arr = []; }
  }
  if (!Array.isArray(arr)) return [];
  return arr.filter(l => l && typeof l === 'object').map((l, idx) => ({
    ...l,
    id: l.id || `loc_${idx}`,
    lat: l.lat != null && !isNaN(Number(l.lat)) ? Number(l.lat) : null,
    lng: l.lng != null && !isNaN(Number(l.lng)) ? Number(l.lng) : null,
    maps_url: typeof l.maps_url === 'string' ? l.maps_url : (typeof l.url === 'string' ? l.url : ''),
    url: typeof l.url === 'string' ? l.url : (typeof l.maps_url === 'string' ? l.maps_url : ''),
    full_address: typeof l.full_address === 'string' ? l.full_address : '',
    formatted_address: typeof l.formatted_address === 'string' ? l.formatted_address : '',
    label: typeof l.label === 'string' ? l.label : '',
    short_address: typeof l.short_address === 'string' ? l.short_address : '',
  }));
}

function normalizeCustomers(data) {
  const list = Array.isArray(data)
    ? data
    : (data && Array.isArray(data.customers) ? data.customers : []);
  return list.filter(c => c && typeof c === 'object' && c.id != null).map(c => ({
    ...c,
    id: c.id,
    name: typeof c.name === 'string' ? c.name : String(c.name || 'Cliente'),
    phone: typeof c.phone === 'string' ? c.phone : String(c.phone || ''),
    saved_locations: normalizeSavedLocations(c.saved_locations),
  }));
}

export default function OrderForm({ onSuccess, initialQuote, onCancelQuote, initialCustomer }) {
  const [customers, setCustomers] = useState([]);
  const [flavors, setFlavors] = useState([]);
  const [deliveryUsers, setDeliveryUsers] = useState([]);
  const [bcvRate, setBcvRate] = useState(36.5);
  const [centralPoint, setCentralPoint] = useState(() => getStoredCentralPoint());

  const [customerOpen, setCustomerOpen] = useState(false);
  const customerDropdownRef = useRef(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedCustomerObj, setSelectedCustomerObj] = useState(null);
  const selectedCustomerIdRef = useRef(selectedCustomerId);
  useEffect(() => { selectedCustomerIdRef.current = selectedCustomerId; }, [selectedCustomerId]);

  useEffect(() => {
    if (!customerOpen) return;
    const handleOutsideClick = (e) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target)) {
        setCustomerOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setCustomerOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [customerOpen]);

  const [orderItems, setOrderItems] = useState({});
  const [orderType, setOrderType] = useState('delivery');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [selectedDelivery, setSelectedDelivery] = useState('');
  const [deliveryFee, setDeliveryFee] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [detectedZone, setDetectedZone] = useState(null);
  const [manualCoords, setManualCoords] = useState(null); // { lat, lng } — user-adjusted pin
  const [zoneCheckLoading, setZoneCheckLoading] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState([]);
  const [placeSearchLoading, setPlaceSearchLoading] = useState(false);
  const [showPlaceSuggestions, setShowPlaceSuggestions] = useState(false);
  const selectedPlaceMetaRef = useRef(null);
  const placeSearchCacheRef = useRef(new Map());
  const [feeManuallyEdited, setFeeManuallyEdited] = useState(false);
  const [outOfZoneOverride, setOutOfZoneOverride] = useState(false);
  const [distanceMode, setDistanceMode] = useState('route'); // 'route' or 'linear'
  const [isQuote, setIsQuote] = useState(true); // cotizacion ficticia (sin cliente) — activada por defecto
  const [quoteDescription, setQuoteDescription] = useState(''); // label to identify the quote
  const [scheduleMode, setScheduleMode] = useState('queue'); // 'queue' or 'scheduled'
  const [scheduledFor, setScheduledFor] = useState(''); // datetime-local string
  const [waitForNotice, setWaitForNotice] = useState(false);
  const [velitas, setVelitas] = useState(false);
  const [receiverEnabled, setReceiverEnabled] = useState(false);
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhonePrefix, setReceiverPhonePrefix] = useState('+58');
  const [receiverPhoneLocal, setReceiverPhoneLocal] = useState('');
  const [porPedidoOpen, setPorPedidoOpen] = useState(false);

  // Inline create-customer
  const [showCustomerDialog, setShowCustomerDialog] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPrefix, setNewCustPrefix] = useState('+58');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustGender, setNewCustGender] = useState(null);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  useBackButtonClose(showCustomerDialog, () => setShowCustomerDialog(false));

  // Cliente: busqueda del lado del servidor con debounce (25 iniciales, refetch por q).
  const [customerSearch, setCustomerSearch] = useState('');

  const loadFlavorsOnly = useCallback(async () => {
    try {
      const f = await api.get('/flavors');
      if (Array.isArray(f.data)) {
        setFlavors(f.data.filter(x => x.available));
        setLocalCache('flavors', f.data);
      }
    } catch (e) { console.warn('[OrderForm] flavors load failed:', e?.message || e); }
  }, []);

  const loadCustomersOnly = useCallback(async () => {
    try {
      const c = await api.get('/customers', { params: { limit: 25 } });
      const cList = normalizeCustomers(c.data);
      setCustomers(prev => {
        const curSelId = selectedCustomerIdRef.current;
        const prevList = normalizeCustomers(prev);
        const sel = prevList.find(x => x.id === curSelId);
        if (sel && !cList.some(x => x.id === sel.id)) {
          return [sel, ...cList];
        }
        return cList;
      });
      setLocalCache('customers', cList);
    } catch (e) { console.warn('[OrderForm] customers load failed:', e?.message || e); }
  }, []);

  const loadData = useCallback(async () => {
    // Instant cache population (0ms render time)
    const cFlavors = getLocalCache('flavors');
    if (cFlavors) setFlavors(cFlavors.filter(x => x.available));
    const cCust = getLocalCache('customers');
    if (cCust) setCustomers(normalizeCustomers(cCust));
    const cUsers = getLocalCache('users');
    if (cUsers) setDeliveryUsers(cUsers.filter(x => x.role === 'delivery'));
    const cSettings = getLocalCache('settings');
    if (cSettings?.exchange_rate_ves) setBcvRate(cSettings.exchange_rate_ves);
    const storedCp = getStoredCentralPoint();
    if (storedCp) setCentralPoint(storedCp);

    try {
      // Always fetch fresh stock (/flavors) and recent customers when entering Crear Pedido;
      // only fetch users/settings if not already populated in cache by dashboard bootstrap.
      const promises = [
        api.get('/customers', { params: { limit: 25 } }),
        api.get('/flavors'),
        !cUsers ? api.get('/users/deliveries').catch(() => ({ data: [] })) : Promise.resolve({ data: cUsers }),
        !cSettings ? api.get('/settings').catch(() => ({ data: null })) : Promise.resolve({ data: cSettings }),
      ];
      const [c, f, u, s] = await Promise.all(promises);
      const cList = normalizeCustomers(c.data);
      setCustomers(prev => {
        const curSelId = selectedCustomerIdRef.current;
        const prevList = normalizeCustomers(prev);
        const sel = prevList.find(x => x.id === curSelId);
        if (sel && !cList.some(x => x.id === sel.id)) {
          return [sel, ...cList];
        }
        return cList;
      });
      setLocalCache('customers', cList);
      if (Array.isArray(f.data)) {
        setFlavors(f.data.filter(x => x.available));
        setLocalCache('flavors', f.data);
      }
      if (Array.isArray(u.data)) {
        setDeliveryUsers(u.data.filter(x => x.role === 'delivery'));
        if (!cUsers) setLocalCache('users', u.data);
      }
      if (s.data) {
        if (s.data.exchange_rate_ves) setBcvRate(s.data.exchange_rate_ves);
        if (!cSettings) setLocalCache('settings', s.data);
        syncCentralPointWithBackend(s.data);
        const activeCp = getStoredCentralPoint();
        if (activeCp) setCentralPoint(activeCp);
      }
    } catch (e) { console.warn('[OrderForm] data load failed:', e?.message || e); }
  }, []);

  useEffect(() => {
    loadData();
    const onCustSync = () => loadCustomersOnly();
    const onFlavSync = () => loadFlavorsOnly();
    const onSetSync = async () => {
      try {
        const s = await api.get('/settings');
        if (s.data?.exchange_rate_ves) setBcvRate(s.data.exchange_rate_ves);
        setLocalCache('settings', s.data);
        syncCentralPointWithBackend(s.data);
        setCentralPoint(getStoredCentralPoint());
      } catch {
        setCentralPoint(getStoredCentralPoint());
      }
    };
    const onBootstrap = (e) => {
      const d = e.detail;
      if (Array.isArray(d?.flavors)) setFlavors(d.flavors.filter(x => x.available));
      if (Array.isArray(d?.users)) setDeliveryUsers(d.users.filter(x => x.role === 'delivery'));
      if (d?.settings?.exchange_rate_ves) setBcvRate(d.settings.exchange_rate_ves);
      const activeCp = getStoredCentralPoint();
      if (activeCp) setCentralPoint(activeCp);
    };
    window.addEventListener('lubos:customers-changed', onCustSync);
    window.addEventListener('lubos:flavors-changed', onFlavSync);
    window.addEventListener('lubos:settings-changed', onSetSync);
    window.addEventListener('lubos:bootstrap-ready', onBootstrap);
    return () => {
      window.removeEventListener('lubos:customers-changed', onCustSync);
      window.removeEventListener('lubos:flavors-changed', onFlavSync);
      window.removeEventListener('lubos:settings-changed', onSetSync);
      window.removeEventListener('lubos:bootstrap-ready', onBootstrap);
    };
  }, [loadData, loadCustomersOnly, loadFlavorsOnly]);

  // Debounced customer search: refetch server-side when user types
  useEffect(() => {
    const term = (customerSearch || '').trim();
    // Si el popover no esta abierto, no gastes red
    if (!customerOpen) return;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get('/customers', {
          params: term ? { q: term, limit: 50 } : { limit: 25 },
        });
        const cList = normalizeCustomers(data);
        setCustomers(prev => {
          const prevList = normalizeCustomers(prev);
          const sel = prevList.find(c => c.id === selectedCustomerId);
          if (sel && !cList.some(c => c.id === sel.id)) return [sel, ...cList];
          return cList;
        });
      } catch (e) { console.warn('[OrderForm] customer search failed:', e?.message || e); }
    }, 250);
    return () => clearTimeout(t);
  }, [customerSearch, customerOpen, selectedCustomerId]);

  // Pre-load form when "retomando" a quote
  useEffect(() => {
    if (!initialQuote) return;
    const items = {};
    (initialQuote.items || []).forEach(it => {
      items[it.flavor_id] = { id: it.flavor_id, name: it.flavor_name, price_usd: it.price_usd, quantity: it.quantity };
    });
    setOrderItems(items);
    setOrderType(initialQuote.order_type || 'delivery');
    setDeliveryAddress(initialQuote.delivery_address || '');

    // Restore manual coords if lat/lng were saved in quote
    if (typeof initialQuote.lat === 'number' && typeof initialQuote.lng === 'number') {
      setManualCoords({ lat: initialQuote.lat, lng: initialQuote.lng });
    } else {
      setManualCoords(null);
    }

    // Preserve custom or calculated delivery fee and mark as manually edited so background zone checks do not override it
    if (initialQuote.delivery_fee != null && initialQuote.delivery_fee !== '') {
      setDeliveryFee(String(initialQuote.delivery_fee));
      setFeeManuallyEdited(true);
    } else {
      setDeliveryFee('');
      setFeeManuallyEdited(false);
    }

    setOrderNotes(initialQuote.notes || '');

    // Restore scheduled_for in exact Caracas timezone
    if (initialQuote.scheduled_for) {
      setScheduleMode('scheduled');
      const p = getCaracasDateParts(initialQuote.scheduled_for);
      if (p) {
        setScheduledFor(`${p.dateStr}T${p.timeStr}`);
      } else {
        setScheduledFor('');
      }
    } else {
      setScheduleMode('queue');
      setScheduledFor('');
    }

    if (initialQuote.order_type === 'delivery' && initialQuote.wait_for_notice) {
      setWaitForNotice(true);
    } else {
      setWaitForNotice(false);
    }

    // Restore customer information reliably
    if (initialQuote.customer_id) {
      setSelectedCustomerId(initialQuote.customer_id);
      const custObj = {
        id: initialQuote.customer_id,
        name: initialQuote.customer_name && initialQuote.customer_name !== '(Cotización sin cliente)' ? initialQuote.customer_name : 'Cliente',
        phone: initialQuote.customer_phone || '',
        gender: initialQuote.customer_gender || null,
      };
      setSelectedCustomerObj(custObj);
      setCustomers(prev => {
        const list = normalizeCustomers(prev);
        if (!list.some(c => c && String(c.id) === String(initialQuote.customer_id))) {
          return [custObj, ...list];
        }
        return list;
      });
      // Fetch fresh customer details in background
      api.get(`/customers/${initialQuote.customer_id}`).then(res => {
        if (res.data) {
          setSelectedCustomerObj(res.data);
          setCustomers(prev => {
            const list = normalizeCustomers(prev);
            return [res.data, ...list.filter(c => c && String(c.id) !== String(res.data.id))];
          });
        }
      }).catch(() => {});
      // If customer exists, default isQuote to false so user can convert to order with 1 click
      setIsQuote(false);
    } else {
      setSelectedCustomerId('');
      setSelectedCustomerObj(null);
      setIsQuote(true);
    }

    setQuoteDescription(initialQuote.quote_description || '');
    setVelitas(!!initialQuote.velitas);
    if (initialQuote.receiver_name || initialQuote.receiver_phone) {
      setReceiverEnabled(true);
      setReceiverName(initialQuote.receiver_name || '');
      const rp = initialQuote.receiver_phone || '';
      if (rp.startsWith('+')) {
        const m = rp.match(/^(\+\d{1,3})(.*)$/);
        if (m) { setReceiverPhonePrefix(m[1]); setReceiverPhoneLocal(m[2]); }
        else { setReceiverPhoneLocal(rp); }
      } else { setReceiverPhoneLocal(rp); }
    } else {
      setReceiverEnabled(false);
      setReceiverName('');
      setReceiverPhoneLocal('');
    }
  }, [initialQuote]);

  // Pre-select customer if initialCustomer prop is provided
  useEffect(() => {
    if (initialCustomer && initialCustomer.id) {
      setSelectedCustomerId(initialCustomer.id);
      setSelectedCustomerObj(initialCustomer);
      setIsQuote(false);
    }
  }, [initialCustomer]);

  // Ensure selected customer's saved_locations are loaded (including one-time backfill from past orders)
  const fetchedSavedLocsRef = useRef(new Set());
  useEffect(() => {
    if (!selectedCustomerId) return;
    const custIdStr = String(selectedCustomerId);
    const inList = normalizeCustomers(customers).find(c => c && String(c.id) === custIdStr);
    const currentCust = inList || (selectedCustomerObj && String(selectedCustomerObj.id) === custIdStr ? selectedCustomerObj : null);
    const locs = normalizeSavedLocations(currentCust?.saved_locations);
    const hasCompleteWrittenLocs =
      locs.length > 0 &&
      locs.every(l => {
        const text = String(l?.full_address || l?.formatted_address || l?.label || l?.short_address || '').trim();
        if (!text) return false;
        if (/^(Pin\s*\(|Ubicaci[oó]n guardada|-?\d{1,2}\.\d{2,}\s*,\s*-?\d{1,3}\.\d{2,})/i.test(text)) return false;
        if (/,\s*(?:Maracay|(?:Estado\s+)?Aragua)\.?$/i.test(text) || /\.$/.test(text)) return false;
        const firstPart = text.split(',')[0]?.trim() || '';
        if (/^(Av\.?|Avenida|Calle|C\.|Carrera|Vereda|Pasaje|Callej[oó]n|Autopista|Carretera|Barrio|Sector|Parcelamiento|Conjunto|Residencias|Res\.|Condominio|Maracay|Aragua)\b/i.test(firstPart)) {
          return false;
        }
        return true;
      });
    if (hasCompleteWrittenLocs) {
      fetchedSavedLocsRef.current.add(custIdStr);
      return;
    }
    if (fetchedSavedLocsRef.current.has(custIdStr)) return;
    fetchedSavedLocsRef.current.add(custIdStr);
    api.get(`/customers/${selectedCustomerId}`).then(res => {
      if (res.data && res.data.id) {
        const safeCust = normalizeCustomers([res.data])[0];
        if (!safeCust) return;
        setSelectedCustomerObj(prev => (prev && String(prev.id) === String(safeCust.id) ? { ...prev, ...safeCust } : safeCust));
        setCustomers(prev => {
          const list = normalizeCustomers(prev);
          const exists = list.some(c => c && String(c.id) === String(safeCust.id));
          const updated = exists
            ? list.map(c => (c && String(c.id) === String(safeCust.id) ? { ...c, ...safeCust } : c))
            : [safeCust, ...list];
          setLocalCache('customers', updated);
          return updated;
        });
      }
    }).catch(() => {});
  }, [selectedCustomerId, selectedCustomerObj, customers]);

  // Search written places (centros comerciales, hospitales, urbanizaciones, direcciones) when input is text (not a link/coords)
  useEffect(() => {
    if (orderType !== 'delivery') {
      setPlaceSuggestions([]);
      setShowPlaceSuggestions(false);
      return;
    }
    const raw = (deliveryAddress || '').trim();
    if (!raw || raw.length < 3 || hasLinkOrCoordsPattern(raw)) {
      setPlaceSuggestions([]);
      setPlaceSearchLoading(false);
      setShowPlaceSuggestions(false);
      return;
    }
    const cacheKey = raw.toLowerCase();
    if (placeSearchCacheRef.current.has(cacheKey)) {
      const cached = placeSearchCacheRef.current.get(cacheKey) || [];
      setPlaceSuggestions(cached);
      setShowPlaceSuggestions(cached.length > 0);
      setPlaceSearchLoading(false);
      return;
    }
    const timer = setTimeout(async () => {
      setPlaceSearchLoading(true);
      try {
        const { data } = await api.get('/zones/search-places', { params: { q: raw } });
        const list = Array.isArray(data?.results) ? data.results : [];
        placeSearchCacheRef.current.set(cacheKey, list);
        setPlaceSuggestions(list);
        setShowPlaceSuggestions(list.length > 0);
      } catch {
        setPlaceSuggestions([]);
        setShowPlaceSuggestions(false);
      } finally {
        setPlaceSearchLoading(false);
      }
    }, 480);
    return () => clearTimeout(timer);
  }, [deliveryAddress, orderType]);

  const handleSelectPlaceSuggestion = useCallback((place) => {
    if (!place) return;
    selectedPlaceMetaRef.current = {
      lat: place.lat,
      lng: place.lng,
      formatted_address: place.display_label || place.formatted_address || place.name || '',
      short_address: place.name || '',
    };
    setPlaceSuggestions([]);
    setShowPlaceSuggestions(false);
    setManualCoords(null);
    setDetectedZone(null);
    setFeeManuallyEdited(false);
    setOutOfZoneOverride(false);
    setDeliveryAddress(place.maps_url);
  }, []);

  const handleManualPinChange = useCallback((nextCoords) => {
    selectedPlaceMetaRef.current = null;
    setManualCoords(nextCoords);
    setDetectedZone(null);
    setFeeManuallyEdited(false);
    setOutOfZoneOverride(false);
  }, []);

  // Auto-detect zone (uses manualCoords override if user dragged the pin)
  useEffect(() => {
    if (orderType !== 'delivery') {
      setDetectedZone(null);
      return;
    }
    if (!deliveryAddress && !manualCoords) {
      setDetectedZone(null);
      return;
    }
    if (!manualCoords && !hasLinkOrCoordsPattern(deliveryAddress)) {
      setDetectedZone(null);
      return;
    }
    const timer = setTimeout(async () => {
      setZoneCheckLoading(true);
      try {
        const meta = !manualCoords ? selectedPlaceMetaRef.current : null;
        const payload = manualCoords
          ? { lat: manualCoords.lat, lng: manualCoords.lng, mode: distanceMode }
          : meta
            ? {
                lat: meta.lat,
                lng: meta.lng,
                url: deliveryAddress,
                mode: distanceMode,
                formatted_address: meta.formatted_address,
                short_address: meta.short_address,
              }
            : { url: deliveryAddress, mode: distanceMode };
        const { data } = await api.post('/zones/check', payload);
        setDetectedZone({
          matched: data.matched, reason: data.reason,
          name: data.zone?.name, color: data.zone?.color,
          distance_km: data.distance_km, delivery_cost_usd: data.delivery_cost_usd,
          base_cost_usd: data.base_cost_usd,
          distance_source: data.distance_source,
          route_failed: data.route_failed,
          linear_distance_km: data.linear_distance_km,
          linear_cost_usd: data.linear_cost_usd,
          lat: data.lat, lng: data.lng,
          blocked: data.blocked,
          blocked_reason: data.blocked_reason,
          applied_rule: data.applied_rule,
          formatted_address: data.formatted_address || meta?.formatted_address || '',
          short_address: data.short_address || meta?.short_address || '',
        });
        if (data.delivery_cost_usd !== undefined && !feeManuallyEdited) {
          const roundedCost = (Math.round(Number(data.delivery_cost_usd) * 10) / 10).toFixed(1);
          setDeliveryFee(roundedCost);
        }
      } catch { setDetectedZone(null); }
      setZoneCheckLoading(false);
    }, 500);
    return () => clearTimeout(timer);
  }, [deliveryAddress, orderType, distanceMode, manualCoords]);

  const isFutureDayScheduled = useMemo(() => {
    if (scheduleMode !== 'scheduled' || waitForNotice || !scheduledFor) return false;
    return isScheduledForFutureDay(scheduledFor);
  }, [scheduleMode, waitForNotice, scheduledFor]);

  const addFlavor = (f) => {
    setOrderItems(prev => {
      const existing = prev[f.id];
      const nextQty = (existing?.quantity || 0) + 1;
      if (!f.stock_unlimited && !isFutureDayScheduled && nextQty > (f.stock || 0)) {
        toast.error(`Solo hay ${f.stock || 0} disponibles para hoy. Programa el pedido para mañana u otro día para habilitarlo.`);
        return prev;
      }
      return { ...prev, [f.id]: { id: f.id, name: f.name, price_usd: f.price_usd, quantity: nextQty } };
    });
  };
  const removeFlavor = (id) => {
    setOrderItems(prev => {
      const existing = prev[id];
      if (!existing) return prev;
      const nextQty = existing.quantity - 1;
      if (nextQty <= 0) { const { [id]: _, ...rest } = prev; return rest; }
      return { ...prev, [id]: { ...existing, quantity: nextQty } };
    });
  };

  const saveNewCustomer = async () => {
    if (!newCustName || !newCustPhone) { toast.error('Completa nombre y telefono'); return; }

    const fullPhone = `${newCustPrefix}${newCustPhone}`;
    const name = newCustName.trim();
    const gender = newCustGender;
    setIsSavingCustomer(true);

    try {
      const { data } = await api.post('/customers', { name, phone: fullPhone, gender });
      
      // Replace with real DB object in customers array & selectedCustomerId
      if (data && data.id) {
        setCustomers(prev => {
          const list = normalizeCustomers(prev);
          const filtered = list.filter(c => String(c.id) !== String(data.id));
          const updated = [data, ...filtered];
          setLocalCache('customers', updated);
          return updated;
        });

        setSelectedCustomerId(data.id);
        setSelectedCustomerObj(data);
        setIsQuote(false);
        setShowCustomerDialog(false);
        setNewCustName('');
        setNewCustPhone('');
        setNewCustGender(null);
        toast.success(`Cliente ${data.name} creado y seleccionado`);
        notifyLocalChange('customers_changed', { self: true });
      }
    } catch (err) {
      console.error('[saveNewCustomer] Error:', err);
      // Handle existing customer (409)
      if (err.response?.status === 409) {
        try {
          const { data: searchRes } = await api.get('/customers', { params: { q: fullPhone } });
          const foundList = normalizeCustomers(searchRes);
          const existing = foundList.find(c => c.phone && c.phone.replace(/[^0-9]/g, '') === fullPhone.replace(/[^0-9]/g, ''));
          if (existing) {
            setCustomers(prev => {
              const list = normalizeCustomers(prev);
              return [existing, ...list.filter(c => String(c.id) !== String(existing.id))];
            });
            setSelectedCustomerId(existing.id);
            setSelectedCustomerObj(existing);
            setIsQuote(false);
            setShowCustomerDialog(false);
            setNewCustName('');
            setNewCustPhone('');
            setNewCustGender(null);
            toast.info(`Cliente existente seleccionado: ${existing.name}`);
            return;
          }
        } catch (e) {
          console.warn('Failed to search existing customer:', e);
        }
      }
      toast.error(err.response?.data?.detail || 'Error al guardar cliente');
    } finally {
      setIsSavingCustomer(false);
    }
  };

  const effectiveIsQuote = orderType === 'tienda' ? false : isQuote;

  const submitOrder = async (asQuoteOverride) => {
    if (isSubmitting) return;
    setSubmitError(null);

    const isForcedQuote = typeof asQuoteOverride === 'boolean' ? asQuoteOverride : effectiveIsQuote;

    if (!isForcedQuote && orderType !== 'tienda' && !selectedCustomerId) {
      const msg = 'Debes seleccionar un cliente registrado de la lista o crearlo con el botón "+ Nuevo" antes de crear el pedido.';
      setSubmitError(msg);
      toast.error('⚠️ Selecciona o registra un cliente antes de crear el pedido.');
      return;
    }
    const items = Object.values(orderItems).filter(i => i.quantity > 0);
    if (items.length === 0) {
      const msg = 'Debes seleccionar al menos un sabor / producto.';
      setSubmitError(msg);
      toast.error('Agrega al menos un sabor');
      return;
    }
    if (scheduleMode === 'scheduled' && !scheduledFor) {
      const msg = 'Indica la fecha y hora programada para el despacho.';
      setSubmitError(msg);
      toast.error('Indica fecha y hora programada');
      return;
    }
    let scheduled_iso = null;
    if (scheduleMode === 'scheduled' && scheduledFor) {
      try {
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduledFor)) {
          scheduled_iso = new Date(`${scheduledFor}:00-04:00`).toISOString();
        } else {
          const d = new Date(scheduledFor);
          if (!isNaN(d.getTime())) {
            scheduled_iso = d.toISOString();
          } else {
            setSubmitError('La fecha programada es inválida.');
            toast.error('Fecha programada inválida');
            return;
          }
        }
      } catch {
        setSubmitError('La fecha programada es inválida.');
        toast.error('Fecha programada inválida');
        return;
      }
    }

    if (!isForcedQuote && !isFutureDayScheduled) {
      for (const item of items) {
        const fl = flavors.find(f => String(f.id) === String(item.id));
        if (fl && !fl.stock_unlimited && item.quantity > (fl.stock || 0)) {
          const msg = `"${fl.name}" solo tiene ${fl.stock || 0} disponibles para hoy. Programa el pedido para mañana u otro día, o ajusta la cantidad.`;
          setSubmitError(msg);
          toast.error(msg);
          return;
        }
      }
    }

    const selectedCustomer = selectedCustomerObj || normalizeCustomers(customers).find(c => c && String(c.id) === String(selectedCustomerId));

    const submitLat = orderType === 'delivery'
      ? (manualCoords ? manualCoords.lat : (detectedZone?.lat ?? parseCoordsLocal(deliveryAddress)?.lat ?? null))
      : null;
    const submitLng = orderType === 'delivery'
      ? (manualCoords ? manualCoords.lng : (detectedZone?.lng ?? parseCoordsLocal(deliveryAddress)?.lng ?? null))
      : null;
    const detectedMatchesCoords = Boolean(
      detectedZone &&
      typeof detectedZone.lat === 'number' &&
      typeof detectedZone.lng === 'number' &&
      typeof submitLat === 'number' &&
      typeof submitLng === 'number' &&
      Math.abs(detectedZone.lat - submitLat) < 0.0004 &&
      Math.abs(detectedZone.lng - submitLng) < 0.0004
    );

    const payload = {
      customer_id: orderType === 'tienda' ? null : (selectedCustomerId || null),
      customer_name: selectedCustomer ? selectedCustomer.name : (isForcedQuote ? (quoteDescription ? quoteDescription.trim() : '(Cotización sin cliente)') : undefined),
      customer_phone: selectedCustomer ? selectedCustomer.phone : undefined,
      items: items.map(i => ({ flavor_id: i.id, flavor_name: i.name, quantity: i.quantity, price_usd: i.price_usd })),
      order_type: orderType,
      delivery_address: orderType === 'delivery' ? deliveryAddress : '',
      formatted_address: orderType === 'delivery' && detectedMatchesCoords ? (detectedZone?.formatted_address || '') : '',
      short_address: orderType === 'delivery' && detectedMatchesCoords ? (detectedZone?.short_address || '') : '',
      delivery_id: null,
      delivery_fee: orderType === 'delivery' ? parseFloat(deliveryFee || 0) : 0,
      notes: orderNotes,
      is_quote: isForcedQuote,
      quote_description: isForcedQuote
        ? (quoteDescription || '').trim()
        : (initialQuote ? (initialQuote.quote_description || 'Cotización retomada').trim() : null),
      scheduled_for: scheduled_iso,
      wait_for_notice: orderType === 'delivery' ? waitForNotice : false,
      // Manual pin override or detected zone coords (with local parse fallback)
      lat: submitLat,
      lng: submitLng,
      velitas: velitas,
      receiver_name: receiverEnabled ? (receiverName || '').trim() || null : null,
      receiver_phone: receiverEnabled && receiverPhoneLocal
        ? `${receiverPhonePrefix}${(receiverPhoneLocal || '').replace(/[^0-9]/g, '')}`
        : null,
    };

    const quoteToDeleteId = (!isForcedQuote && initialQuote) ? initialQuote.id : null;
    const wasQuote = isForcedQuote;
    const wasInitialQuote = !!initialQuote;
    const currentOrderType = orderType;

    if (!wasQuote && wasInitialQuote) {
      payload.convert_from_quote_id = initialQuote.id;
    }

    setIsSubmitting(true);
    try {
      let savedResult = null;
      if (wasQuote && wasInitialQuote) {
        const res = await api.put(`/quotes/${initialQuote.id}`, payload);
        savedResult = res.data;
        if (onSuccess) onSuccess(savedResult, null);
        notifyLocalChange('orders_changed', { quote_id: savedResult.id, order: savedResult, action: 'update_quote', self: true });
        toast.success('Cotización actualizada');
      } else {
        const res = await api.post('/orders', payload);
        savedResult = res.data;
        if (savedResult?.customer_saved_locations && selectedCustomerId) {
          const updatedLocs = savedResult.customer_saved_locations;
          const custIdStr = String(selectedCustomerId);
          setCustomers(prev => {
            const list = normalizeCustomers(prev);
            const updated = list.map(c => (c && String(c.id) === custIdStr ? { ...c, saved_locations: updatedLocs } : c));
            setLocalCache('customers', updated);
            return updated;
          });
        }
        if (onSuccess) onSuccess(savedResult, quoteToDeleteId);
        notifyLocalChange('orders_changed', { order: savedResult, action: 'create', self: true });
        if (!wasQuote && !isOrderScheduledForFutureVeDay(savedResult || payload)) {
          try { playNotificationSound('new_sale', savedResult?.id); } catch { /* ignore */ }
        }
        toast.success(
          wasQuote ? 'Cotización guardada con éxito' :
          wasInitialQuote ? `Cotización convertida en pedido ${savedResult.order_number || ''}` :
          (currentOrderType === 'tienda' ? `Venta en tienda creada (${savedResult.order_number || ''})` :
           currentOrderType === 'pickup' ? `Pedido Pickup creado (${savedResult.order_number || ''})` :
           `Pedido ${savedResult.order_number || ''} creado con éxito`)
        );
      }

      // Reset panel inputs ONLY after server confirms success
      setSubmitError(null);
      setSelectedCustomerId(''); setSelectedCustomerObj(null); setOrderItems({}); setDeliveryAddress('');
      setSelectedDelivery(''); setDeliveryFee(''); setOrderNotes('');
      setDetectedZone(null); setFeeManuallyEdited(false); setOutOfZoneOverride(false);
      setManualCoords(null); setWaitForNotice(false);
      setVelitas(false); setReceiverEnabled(false); setReceiverName(''); setReceiverPhoneLocal('');
      setOrderType('delivery'); setIsQuote(true); setQuoteDescription('');
      setScheduleMode('queue'); setScheduledFor('');

      loadData();
    } catch (err) {
      console.error('Error al guardar el pedido en el servidor:', err);
      const errorDetail = err.response?.data?.detail || err.message || 'Error de conexión con el servidor';
      const fullErrorMsg = `No se pudo crear el pedido: ${errorDetail}`;
      setSubmitError(fullErrorMsg);
      toast.error(`❌ ATENCIÓN: El pedido NO se creó (${errorDetail}). Los datos continúan en pantalla para reintentar.`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasItems = Object.keys(orderItems).length > 0;
  const itemsTotal = Object.values(orderItems).reduce((sum, i) => sum + i.quantity * i.price_usd, 0);
  const totalUSD = itemsTotal + (orderType === 'pickup' ? 0 : parseFloat(deliveryFee || 0));
  const selectedCustomer = useMemo(() => {
    if (!selectedCustomerId) return null;
    const custIdStr = String(selectedCustomerId);
    const fromList = normalizeCustomers(customers).find(c => c && String(c.id) === custIdStr);
    const fromObj = selectedCustomerObj && String(selectedCustomerObj.id) === custIdStr ? selectedCustomerObj : null;
    const base = fromList || fromObj;
    if (!base) return null;
    const objLocs = normalizeSavedLocations(fromObj?.saved_locations);
    const listLocs = normalizeSavedLocations(fromList?.saved_locations);
    const savedLocs = objLocs.length > 0 ? objLocs : listLocs;
    return {
      ...base,
      name: typeof base.name === 'string' ? base.name : String(base.name || 'Cliente'),
      phone: typeof base.phone === 'string' ? base.phone : String(base.phone || ''),
      saved_locations: savedLocs,
    };
  }, [selectedCustomerId, customers, selectedCustomerObj]);

  return (
    <div className="lg:pr-[360px] relative">
      {/* RIGHT: fixed to the viewport at lg+ so it never scrolls away */}
      <aside
        className="lg:fixed lg:right-4 lg:top-4 lg:w-[340px] lg:h-[calc(100vh-2rem)] lg:overflow-y-auto lg:z-30 space-y-4 mt-6 lg:mt-0"
        data-testid="of-summary-panel"
      >
        {/* Customer / quote header + items (top of column) */}
        <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] transition-all duration-300">
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[#78686C]">Pedido</p>
          <p className="font-heading text-xl text-[#501122] mt-0.5 truncate transition-all duration-200" data-testid="of-preview-customer">
            {selectedCustomer ? selectedCustomer.name : (isQuote ? (quoteDescription || 'Cotizacion nueva') : 'Sin cliente')}
          </p>
          {/* Compact items list */}
          {hasItems && (
            <div className="mt-3 flex flex-wrap gap-2">
              {Object.values(orderItems).filter(i => i.quantity > 0).map(it => (
                <div
                  key={it.id}
                  className="flex items-center gap-2 bg-[#F3EBE0] rounded-full pl-1 pr-3 py-1 shadow-2xs transition-all duration-300 animate-in zoom-in-90 fade-in"
                  data-testid={`of-preview-item-${it.id}`}
                >
                  <div
                    key={it.quantity}
                    className="w-6 h-6 rounded-full bg-[#501122] flex items-center justify-center text-white text-[10px] font-bold shrink-0 animate-in zoom-in-75 duration-200"
                  >
                    {it.quantity}
                  </div>
                  <span className="text-xs font-semibold text-[#501122] truncate max-w-[140px]">{it.name}</span>
                </div>
              ))}
            </div>
          )}
          {(velitas || (receiverEnabled && (receiverName || receiverPhoneLocal))) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {velitas && (
                <span className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[#C27A29]/10 text-[#C27A29] text-[10px] font-bold uppercase tracking-wider animate-in zoom-in-90 fade-in duration-200">
                  <Cake className="h-3 w-3" />Velitas
                </span>
              )}
              {receiverEnabled && (receiverName || receiverPhoneLocal) && (
                <span className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[#501122]/10 text-[#501122] text-[10px] font-bold uppercase tracking-wider animate-in zoom-in-90 fade-in duration-200">
                  <UserRoundPlus className="h-3 w-3" />Recibe {receiverPhoneLocal || receiverName}
                </span>
              )}
            </div>
          )}
        </div>

        {/* PIN TO BOTTOM: map + summary + submit */}
        <div className="space-y-3">
          {orderType === 'delivery' && (
            <div data-testid="of-summary-map-wrap">
              <AddressMiniMap
                addressUrl={deliveryAddress}
                detectedZone={detectedZone}
                centralPoint={centralPoint}
                manualCoords={manualCoords}
                onManualPinChange={handleManualPinChange}
                waitForNotice={waitForNotice}
              />
            </div>
          )}
          {hasItems && (
          <div className="bg-gradient-to-br from-[#F3EBE0] to-[#F0E4D8] rounded-[1.5rem] border-2 border-[#501122]/15 p-4 shadow-[0_8px_30px_rgba(80,17,34,0.06)]">
            <div className="flex items-center justify-between mb-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[#78686C]">Resumen del pedido</p>
              <button type="button" onClick={async () => {
                const fee = orderType === 'delivery' ? parseFloat(deliveryFee || 0) : 0;
                let line1 = '';
                if (fee > 0) {
                  line1 = `El delivery seria ${formatUSD(fee)}, de tiramisu serian ${formatUSD(itemsTotal)}, para un total de ${formatUSD(totalUSD)} BCV.`;
                } else {
                  line1 = `Serian ${formatUSD(totalUSD)} BCV.`;
                }
                const msg = `${line1}\n*En bolivares ${formatVES(totalUSD, bcvRate)}*`;
                try { await navigator.clipboard.writeText(msg); toast.success('Mensaje copiado'); } catch { toast.error('No se pudo copiar'); }
              }} data-testid="of-copy-summary" title="Copiar mensaje de precios"
                className="flex items-center gap-1 h-6 px-2 rounded-full bg-[#501122]/10 hover:bg-[#501122]/20 text-[#501122] text-[9px] font-bold uppercase tracking-wider transition-colors">
                <Copy className="h-3 w-3" />Copiar
              </button>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between items-baseline">
                <span className="text-[11px] font-medium text-[#501122]/75">Productos</span>
                <div className="text-right">
                  <span className="font-heading text-xs font-bold text-[#501122]" data-testid="of-subtotal-usd">{formatUSD(itemsTotal)}</span>
                  <span className="text-[10px] text-[#78686C] ml-1.5">{formatVES(itemsTotal, bcvRate)}</span>
                </div>
              </div>
              {orderType === 'delivery' && parseFloat(deliveryFee || 0) > 0 && (
                <div className="flex justify-between items-baseline">
                  <span className="text-[11px] font-medium text-[#501122]/75">Delivery</span>
                  <div className="text-right">
                    <span className="font-heading text-xs font-bold text-[#501122]" data-testid="of-delivery-usd">{formatDeliveryUSD(parseFloat(deliveryFee || 0))}</span>
                    <span className="text-[10px] text-[#78686C] ml-1.5">{formatVES(parseFloat(deliveryFee || 0), bcvRate)}</span>
                  </div>
                </div>
              )}
              <div className="border-t border-[#501122]/15 pt-2 mt-1 space-y-2">
                <div className="flex justify-between items-center px-0.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#501122]">Total USD</span>
                  <p className="font-heading text-[11px] font-bold text-[#501122] leading-none" data-testid="of-total">{formatUSD(totalUSD)}</p>
                </div>
                <div className="bg-[#501122]/[0.08] border border-[#501122]/15 rounded-xl px-3.5 py-2.5 flex justify-between items-baseline shadow-inner">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#501122]/85">Total Bs.</span>
                  <p className="font-heading text-2xl sm:text-3xl font-extrabold text-[#501122] leading-none" data-testid="of-total-ves">{formatVES(totalUSD, bcvRate)}</p>
                </div>
              </div>
            </div>
          </div>
          )}
          {submitError && (
            <div className="bg-red-50 border-2 border-red-400/80 rounded-2xl p-3.5 space-y-1.5 shadow-sm animate-in fade-in" data-testid="of-submit-error">
              <div className="flex items-start gap-2.5 text-red-800">
                <AlertCircle className="w-5 h-5 shrink-0 text-red-600 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-red-900">⚠️ El pedido NO fue creado</p>
                  <p className="text-[11px] text-red-700 font-medium leading-relaxed mt-0.5">{submitError}</p>
                  <p className="text-[10px] text-red-600/80 mt-1 font-semibold">Tus selecciones y datos continúan intactos en pantalla para que no tengas que escribirlos de nuevo.</p>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 w-full">
            {Boolean(selectedCustomerId && !effectiveIsQuote) && (
              <button
                type="button"
                onClick={() => submitOrder(true)}
                disabled={isSubmitting || !hasItems}
                title="Guardar cotización con este cliente"
                aria-label="Guardar cotización con cliente"
                data-testid="of-quick-quote-submit"
                className="h-12 w-12 shrink-0 rounded-full bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white shadow-md shadow-emerald-500/20 flex items-center justify-center transition-all hover:-translate-y-0.5 active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <FileText className="w-5 h-5" />
              </button>
            )}
            {Boolean(!selectedCustomerId && !effectiveIsQuote && orderType !== 'tienda') && (
              <button
                type="button"
                onClick={() => submitOrder(true)}
                disabled={isSubmitting || !hasItems}
                title="Guardar como cotización sin cliente"
                aria-label="Guardar cotización sin cliente"
                data-testid="of-quick-quote-no-customer-submit"
                className="h-12 w-12 shrink-0 rounded-full bg-red-500 hover:bg-red-600 active:bg-red-700 text-white shadow-md shadow-red-500/20 flex items-center justify-center transition-all hover:-translate-y-0.5 active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <FileText className="w-5 h-5" />
              </button>
            )}
            <Button
              onClick={() => submitOrder()}
              disabled={isSubmitting || !hasItems || (!effectiveIsQuote && orderType !== 'tienda' && !selectedCustomerId)}
              className={`flex-1 h-12 rounded-full text-sm font-bold disabled:opacity-40 transition-all hover:-translate-y-0.5 active:scale-95 shadow-md flex items-center justify-center gap-2 ${
                effectiveIsQuote
                  ? 'bg-[#501122] hover:bg-[#3D0C19] text-white'
                  : 'bg-[#3F634A] hover:bg-[#2E4A37] text-white shadow-lg shadow-[#3F634A]/25 ring-2 ring-[#3F634A]/20'
              }`}
              data-testid="of-submit"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin text-white" />
                  <span>{effectiveIsQuote ? 'Guardando cotización...' : (initialQuote ? 'Convirtiendo en pedido...' : 'Creando pedido...')}</span>
                </>
              ) : (
                effectiveIsQuote
                  ? (selectedCustomerId ? 'Guardar Cotizacion' : 'Guardar Cotizacion (Sin cliente)')
                  : (initialQuote ? 'Convertir en Pedido' : 'Crear Pedido')
              )}
            </Button>
          </div>
        </div>
      </aside>

      {/* LEFT: form column (all inputs flow top to bottom) */}
      <div className="order-1 min-w-0 space-y-3.5" data-testid="of-form-wrap">
      {initialQuote && (() => {
        const initialQuoteHasCustomer = !!initialQuote.customer_id;
        const bannerBgClass = initialQuoteHasCustomer ? 'bg-emerald-50 border-emerald-300' : 'bg-red-50 border-red-300';
        const iconBgClass = initialQuoteHasCustomer ? 'bg-emerald-500' : 'bg-red-500';
        const textClass = initialQuoteHasCustomer ? 'text-emerald-700' : 'text-red-700';
        const subtextClass = initialQuoteHasCustomer ? 'text-emerald-600/80' : 'text-red-600/80';
        return (
        <div className={`border-2 rounded-2xl p-3.5 flex items-center justify-between gap-3 ${bannerBgClass}`} data-testid="of-resuming-quote-banner">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${iconBgClass}`}>
              <FileText className="h-4.5 w-4.5 text-white" />
            </div>
            <div className="min-w-0">
              <p className={`text-sm font-bold ${textClass}`}>Retomando cotizacion {initialQuote.order_number}</p>
              <p className={`text-[11px] truncate ${subtextClass}`}>Asigna un cliente y crea el pedido. Los items se cargaron arriba.</p>
            </div>
          </div>
          {onCancelQuote && (
            <button onClick={onCancelQuote} type="button" className={`text-xs font-semibold hover:underline px-2 ${textClass}`} data-testid="of-cancel-quote-btn">Cancelar</button>
          )}
        </div>
        );
      })()}

      {/* Top Row: + Nuevo Cliente + Buscar Cliente + Descripción de Cotización (al lado cuando no hay cliente) */}
      <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-3 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
        {orderType === 'tienda' ? (
          <div className="bg-emerald-50 border border-emerald-200/80 rounded-2xl p-2.5 flex items-center justify-between text-xs text-emerald-900 font-medium" data-testid="of-tienda-no-customer">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-emerald-700 shrink-0" />
              <span>Venta en Tienda: <strong className="font-bold">No se requiere cliente</strong></span>
            </div>
            <span className="text-[10px] text-emerald-700 font-bold uppercase tracking-wide bg-emerald-100 px-2 py-0.5 rounded-md shrink-0">Venta Directa</span>
          </div>
        ) : (
          <div className={`grid grid-cols-1 ${!selectedCustomer ? 'md:grid-cols-2' : ''} gap-2 items-center`}>
            <div className="flex items-center gap-1.5 min-w-0 w-full">
              <button
                type="button"
                onClick={() => setShowCustomerDialog(true)}
                title="Agregar nuevo cliente"
                aria-label="Agregar nuevo cliente"
                data-testid="of-new-customer-btn"
                className="h-11 w-11 rounded-2xl bg-[#501122] hover:bg-[#3D0C19] active:scale-95 text-white flex items-center justify-center shrink-0 shadow-xs transition-all cursor-pointer"
              >
                <Plus className="h-5 w-5" />
              </button>

              <div className="relative flex-1 min-w-0" ref={customerDropdownRef}>
                <button
                  type="button"
                  role="combobox"
                  aria-expanded={customerOpen}
                  data-testid="of-customer-select"
                  onClick={() => setCustomerOpen(v => !v)}
                  className="w-full flex items-center justify-between h-11 px-3.5 bg-white border border-[#501122]/15 text-[#1F1517] hover:bg-[#F3EBE0]/60 rounded-2xl text-sm font-medium transition-colors"
                >
                  <span className="truncate flex items-center gap-1.5">
                    {selectedCustomer ? (
                      <>
                        {selectedCustomer.customer_number != null && (
                          <span className="text-[10px] font-mono font-extrabold bg-[#501122]/10 text-[#501122] px-1.5 py-0.5 rounded">
                            #{selectedCustomer.customer_number}
                          </span>
                        )}
                        <span className="font-semibold text-[#501122] truncate">{selectedCustomer.name}</span>
                        {selectedCustomer.phone && (
                          <span className="text-xs text-[#78686C] shrink-0">({selectedCustomer.phone})</span>
                        )}
                      </>
                    ) : (
                      <span className="text-[#78686C]">Buscar cliente...</span>
                    )}
                  </span>
                  <ChevronsUpDown className="ml-1.5 h-4 w-4 opacity-40 shrink-0" />
                </button>

                {customerOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white rounded-2xl border border-[#501122]/15 shadow-xl overflow-hidden">
                    <div className="p-2 border-b border-[#501122]/10 flex items-center gap-2 bg-[#F3EBE0]/40">
                      <Search className="h-4 w-4 text-[#78686C] ml-1.5 shrink-0" />
                      <input
                        type="text"
                        autoFocus
                        placeholder="Escribir nombre, teléfono o # cliente..."
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        data-testid="of-customer-search"
                        className="w-full bg-transparent text-sm text-[#1F1517] placeholder:text-[#78686C] focus:outline-none py-1 pr-2"
                      />
                      {customerSearch && (
                        <button
                          type="button"
                          onClick={() => setCustomerSearch('')}
                          className="p-1 text-[#78686C] hover:text-[#501122]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="max-h-64 overflow-y-auto divide-y divide-[#501122]/5 p-1">
                      {selectedCustomer && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId('');
                            setSelectedCustomerObj(null);
                            setIsQuote(true);
                            setCustomerOpen(false);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs text-red-600 font-semibold hover:bg-red-50 transition-colors"
                        >
                          <X className="h-4 w-4 text-red-600 shrink-0" />
                          <span>Sin cliente (Quitar selección)</span>
                        </button>
                      )}

                      {normalizeCustomers(customers).length === 0 ? (
                        <div className="py-6 text-center text-xs text-[#78686C]">No se encontró ningún cliente.</div>
                      ) : (
                        normalizeCustomers(customers).map(c => {
                          const isSel = String(selectedCustomerId) === String(c.id);
                          return (
                            <button
                              key={String(c.id)}
                              type="button"
                              onClick={() => {
                                setSelectedCustomerId(c.id);
                                setSelectedCustomerObj(c);
                                setIsQuote(false);
                                setCustomerOpen(false);
                              }}
                              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-sm transition-colors ${
                                isSel ? 'bg-[#501122]/10' : 'hover:bg-[#F3EBE0]/70'
                              }`}
                            >
                              <Check className={`h-4 w-4 shrink-0 text-[#501122] ${isSel ? 'opacity-100' : 'opacity-0'}`} />
                              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                {c.customer_number != null && (
                                  <span className="text-[10px] font-mono font-bold bg-[#501122]/10 text-[#501122] px-1.5 py-0.5 rounded">
                                    #{c.customer_number}
                                  </span>
                                )}
                                <span className="font-semibold text-[#1F1517] truncate">{c.name}</span>
                                {c.phone && (
                                  <span className="text-xs text-[#78686C] flex items-center gap-1">
                                    <Phone className="h-3 w-3 inline" />
                                    {c.phone}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {selectedCustomer && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSelectedCustomerId('');
                    setSelectedCustomerObj(null);
                    setIsQuote(true);
                  }}
                  className="h-11 w-11 rounded-2xl border-[#501122]/15 text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0] flex items-center justify-center shrink-0"
                  title="Quitar cliente seleccionado"
                  data-testid="of-customer-clear-btn"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>

            {!selectedCustomer && (
              <Input
                type="text"
                maxLength={80}
                value={quoteDescription}
                onChange={(e) => setQuoteDescription(e.target.value)}
                placeholder="Descripción cotización (Ej: Andrea WhatsApp)"
                className="h-11 rounded-2xl bg-red-50/50 border-red-200 focus:border-red-400 text-sm px-3.5"
                data-testid="of-quote-description-input"
              />
            )}
          </div>
        )}
      </div>

      {/* Flavors (directly rendered without outer box or title to maximize card width and readability) */}
      <div className="space-y-2.5">
        {isFutureDayScheduled && (
          <div className="flex items-center animate-in fade-in slide-in-from-top-1 duration-250">
            <span
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full"
              data-testid="of-future-stock-enabled-badge"
            >
              <CalendarClock className="h-3.5 w-3.5 text-emerald-700" />
              Programado para otro día: todo el catálogo habilitado (no descuenta stock de hoy)
            </span>
          </div>
        )}
        {(() => {
          const regular = flavors.filter(f => !f.stock_unlimited);
          const porPedido = flavors.filter(f => f.stock_unlimited);
          const renderFlavor = (f) => {
            const qty = orderItems[f.id]?.quantity || 0;
            const rawNoStock = !f.stock_unlimited && (f.stock || 0) <= 0;
            const noStock = rawNoStock && !isFutureDayScheduled;
            const atMax = !f.stock_unlimited && !isFutureDayScheduled && qty >= (f.stock || 0);
            const canAdd = !noStock && !atMax;
            return (
              <div
                key={f.id}
                data-testid={`of-flavor-${f.id}`}
                onClick={() => {
                  if (canAdd) addFlavor(f);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && canAdd) {
                    e.preventDefault();
                    addFlavor(f);
                  }
                }}
                className={`h-20 overflow-hidden rounded-2xl border-2 flex select-none transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                  canAdd ? 'cursor-pointer active:scale-[0.96]' : 'cursor-not-allowed'
                } ${
                  qty > 0
                    ? 'border-[#501122] bg-white -translate-y-1 scale-[1.015] shadow-[0_10px_22px_-4px_rgba(80,17,34,0.22),0_4px_0_0_#501122]'
                    : 'border-[#501122]/10 bg-white hover:border-[#501122]/35 hover:-translate-y-0.5 hover:shadow-md'
                } ${noStock ? 'opacity-65' : ''}`}
              >
                {/* Left Side: Image covering the entire left section as a perfect 1:1 square */}
                <div className="w-20 h-full shrink-0 relative bg-[#F3EBE0] border-r border-[#501122]/5 overflow-hidden">
                  {f.image ? (
                    <img
                      src={f.image}
                      alt={f.name}
                      className={`w-full h-full object-cover absolute inset-0 transition-transform duration-300 ${
                        qty > 0 ? 'scale-105' : 'group-hover:scale-105'
                      }`}
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center bg-[#F3EBE0]">
                      <span className="font-heading text-[#501122] text-base font-bold">{(f.name || '?')[0]}</span>
                    </div>
                  )}
                </div>

                {/* Right Side: Rest of the information and controls (only '-' button appears when qty > 0) */}
                <div className="flex-1 min-w-0 px-2.5 py-1.5 flex items-center justify-between gap-1.5 h-full">
                  <div className="min-w-0 flex-1 flex flex-col justify-center">
                    <p className="font-heading text-[#501122] text-sm sm:text-[15px] leading-tight font-bold line-clamp-2" title={f.name}>
                      {f.name}
                    </p>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="text-xs font-bold text-[#501122]">{formatUSD(f.price_usd)}</span>
                      <span className="text-[10px] truncate">
                        {f.stock_unlimited ? (
                          <span className="text-[#78686C]">Por pedido</span>
                        ) : isFutureDayScheduled ? (
                          <span className="text-emerald-700 font-semibold">
                            {rawNoStock ? 'Disp. (prog.)' : `${f.stock || 0} hoy`}
                          </span>
                        ) : noStock ? (
                          <span className="text-red-600 font-bold uppercase tracking-wider">Agotado</span>
                        ) : (
                          <span className="text-[#78686C]">{f.stock || 0} disp.</span>
                        )}
                      </span>
                    </div>
                  </div>
                  {qty > 0 && (
                    <div className="flex items-center gap-1.5 shrink-0 animate-in zoom-in-75 fade-in duration-200">
                      <span
                        key={qty}
                        className="font-heading text-white bg-[#501122] min-w-[22px] h-[22px] px-1.5 rounded-full flex items-center justify-center text-xs font-extrabold shadow-xs animate-in zoom-in-75 duration-200"
                      >
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFlavor(f.id);
                        }}
                        className="w-7 h-7 rounded-full bg-[#F3EBE0] hover:bg-[#E5D7C6] border border-[#501122]/15 flex items-center justify-center active:scale-90 transition-all shadow-2xs"
                        title="Restar porción"
                      >
                        <Minus className="h-3.5 w-3.5 text-[#501122]" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          };
          const activePorPedidoCount = porPedido.filter(f => (orderItems[f.id]?.quantity || 0) > 0).length;
          const isPorPedidoExpanded = porPedidoOpen || activePorPedidoCount > 0;
          return (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {regular.map(renderFlavor)}
              </div>
              {porPedido.length > 0 && (
                <div className="mt-2.5" data-testid="of-por-pedido-accordion">
                  <button
                    type="button"
                    onClick={() => setPorPedidoOpen(v => !v)}
                    aria-expanded={isPorPedidoExpanded}
                    className="w-full cursor-pointer flex items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-white/95 hover:bg-white border border-[#501122]/10 transition-all duration-200 shadow-2xs hover:shadow-sm active:scale-[0.99]"
                  >
                    <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em] text-[#501122]">
                      <ChevronDown
                        className={`h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                          isPorPedidoExpanded ? 'rotate-180' : 'rotate-0'
                        }`}
                      />
                      Sabores por pedido
                      <span className="text-[10px] font-normal text-[#78686C]">({porPedido.length})</span>
                      {activePorPedidoCount > 0 && (
                        <span className="ml-1 px-1.5 py-0 rounded-full bg-[#501122] text-white text-[9px] font-bold animate-in zoom-in-75 duration-200">
                          {activePorPedidoCount}
                        </span>
                      )}
                    </span>
                  </button>

                  <div
                    className={`grid transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isPorPedidoExpanded
                        ? 'grid-rows-[1fr] opacity-100 mt-1.5'
                        : 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none'
                    }`}
                  >
                    <div className="overflow-hidden px-1 py-1.5 -mx-1">
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {porPedido.map(renderFlavor)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* Order type + Delivery / Pickup / Tienda info */}
      <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-4 shadow-[0_8px_30px_rgba(80,17,34,0.03)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Sliding Segmented Control: Delivery / Pickup / Tienda */}
          <div className="relative grid grid-cols-3 bg-[#F0E4D8] rounded-full p-1 w-full sm:w-[330px] isolate select-none">
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full shadow-md transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] -z-10 ${
                orderType === 'delivery'
                  ? 'translate-x-0 bg-[#501122]'
                  : orderType === 'pickup'
                    ? 'translate-x-full bg-[#501122]'
                    : 'translate-x-[200%] bg-emerald-700'
              }`}
            />
            <button
              type="button"
              onClick={() => setOrderType('delivery')}
              data-testid="of-type-delivery"
              className={`flex items-center justify-center gap-1.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-colors duration-200 ${
                orderType === 'delivery' ? 'text-white' : 'text-[#78686C] hover:text-[#501122]'
              }`}
            >
              <Truck className="h-3.5 w-3.5" />Delivery
            </button>
            <button
              type="button"
              onClick={() => { setOrderType('pickup'); setWaitForNotice(false); }}
              data-testid="of-type-pickup"
              className={`flex items-center justify-center gap-1.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-colors duration-200 ${
                orderType === 'pickup' ? 'text-white' : 'text-[#78686C] hover:text-[#501122]'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />Pickup
            </button>
            <button
              type="button"
              onClick={() => { setOrderType('tienda'); setIsQuote(false); setWaitForNotice(false); }}
              data-testid="of-type-tienda"
              className={`flex items-center justify-center gap-1.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-colors duration-200 ${
                orderType === 'tienda' ? 'text-white' : 'text-[#78686C] hover:text-emerald-800'
              }`}
            >
              <Store className="h-3.5 w-3.5" />Tienda
            </button>
          </div>

          {orderType === 'delivery' && (
            <div
              className="relative grid grid-cols-2 bg-[#F0E4D8] rounded-full p-0.5 w-[168px] isolate select-none animate-in fade-in duration-200"
              data-testid="of-distance-mode"
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-0.25rem)/2)] rounded-full bg-[#501122] shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] -z-10 ${
                  distanceMode === 'route' ? 'translate-x-0' : 'translate-x-full'
                }`}
              />
              <button
                type="button"
                onClick={() => setDistanceMode('route')}
                data-testid="of-mode-route"
                className={`py-1 rounded-full text-[10px] font-bold uppercase tracking-wide transition-colors duration-200 text-center ${
                  distanceMode === 'route' ? 'text-white' : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                Ruta
              </button>
              <button
                type="button"
                onClick={() => setDistanceMode('linear')}
                data-testid="of-mode-linear"
                className={`py-1 rounded-full text-[10px] font-bold uppercase tracking-wide transition-colors duration-200 text-center ${
                  distanceMode === 'linear' ? 'text-white' : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                Linea recta
              </button>
            </div>
          )}
        </div>

        {orderType === 'delivery' ? (
          <div key="panel-delivery" className="space-y-2.5 animate-in fade-in slide-in-from-bottom-1 duration-250">
            {/* Ubicación (70%) y Costo de delivery (30%) uno al lado del otro */}
            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
              <div className="w-full sm:w-[70%] space-y-1">
                <Label className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#78686C] flex items-center gap-1">
                  <Link2 className="h-3 w-3" />Ubicación
                </Label>
                <div className="relative">
                  <Input
                    value={deliveryAddress}
                    onChange={(e) => {
                      selectedPlaceMetaRef.current = null;
                      setDeliveryAddress(e.target.value);
                      setManualCoords(null);
                      setDetectedZone(null);
                      setFeeManuallyEdited(false);
                      setOutOfZoneOverride(false);
                    }}
                    onFocus={() => {
                      if (placeSuggestions.length > 0 && !hasLinkOrCoordsPattern(deliveryAddress)) {
                        setShowPlaceSuggestions(true);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && showPlaceSuggestions && placeSuggestions.length > 0) {
                        e.preventDefault();
                        handleSelectPlaceSuggestion(placeSuggestions[0]);
                      } else if (e.key === 'Escape') {
                        setShowPlaceSuggestions(false);
                      }
                    }}
                    placeholder="Pega link de Maps o busca Urb, C.C., Hospital..."
                    className="bg-white border-[#501122]/15 h-11 rounded-2xl pl-3.5 pr-9 text-sm transition-all focus:shadow-sm"
                    data-testid="of-address"
                  />
                  {placeSearchLoading ? (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#78686C]">
                      <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                  ) : deliveryAddress ? (
                    <button
                      type="button"
                      onClick={() => {
                        selectedPlaceMetaRef.current = null;
                        setDeliveryAddress('');
                        setPlaceSuggestions([]);
                        setShowPlaceSuggestions(false);
                        setManualCoords(null);
                        setDetectedZone(null);
                        setFeeManuallyEdited(false);
                        setOutOfZoneOverride(false);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/10 transition-colors"
                      title="Limpiar ubicación"
                      data-testid="of-clear-address"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#78686C]/60">
                      <Search className="h-4 w-4" />
                    </div>
                  )}

                  {showPlaceSuggestions && placeSuggestions.length > 0 && (
                    <div
                      className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-[#501122]/15 rounded-2xl shadow-xl overflow-hidden divide-y divide-[#501122]/10 animate-in fade-in zoom-in-95 duration-200"
                      data-testid="of-place-suggestions"
                    >
                      <div className="px-3 py-1.5 bg-[#F3EBE0]/60 flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#78686C] flex items-center gap-1">
                          <Search className="h-3 w-3 text-[#C27A29]" />
                          Selecciona la ubicación para cotizar
                        </span>
                        <span className="text-[9px] font-semibold text-[#78686C]">Mapa</span>
                      </div>
                      {placeSuggestions.map((place, idx) => (
                        <button
                          key={place.id || `${place.lat}_${place.lng}_${idx}`}
                          type="button"
                          onClick={() => handleSelectPlaceSuggestion(place)}
                          data-testid={`of-place-suggestion-${idx}`}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-[#F3EBE0]/70 transition-colors flex items-start gap-2.5"
                        >
                          <div className="w-7 h-7 rounded-full bg-[#501122]/10 text-[#501122] flex items-center justify-center shrink-0 mt-0.5">
                            <MapPin className="h-3.5 w-3.5 text-[#C27A29]" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-[#501122] truncate">{place.name}</p>
                            {place.formatted_address && place.formatted_address.toLowerCase() !== String(place.name || '').toLowerCase() && (
                              <p className="text-[11px] text-[#78686C] truncate">{place.formatted_address}</p>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="w-full sm:w-[30%] space-y-1">
                <Label className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#78686C] block">
                  Costo delivery ($)
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  value={deliveryFee}
                  onChange={(e) => { setDeliveryFee(e.target.value); setFeeManuallyEdited(true); }}
                  placeholder="0.0"
                  className="bg-white border-[#501122]/15 h-11 rounded-2xl px-3.5 text-sm font-semibold transition-all focus:shadow-sm"
                  data-testid="of-fee"
                />
              </div>
            </div>

            {selectedCustomer && Array.isArray(selectedCustomer.saved_locations) && selectedCustomer.saved_locations.length > 0 && (
              <div className="animate-in fade-in duration-200" data-testid="of-customer-saved-locations">
                <div className="flex flex-wrap gap-1.5">
                  {selectedCustomer.saved_locations.map((loc, idx) => {
                    if (!loc || typeof loc !== 'object') return null;
                    const locUrl = String(
                      loc.maps_url ||
                      loc.url ||
                      (loc.lat != null && loc.lng != null ? `https://www.google.com/maps?q=${loc.lat},${loc.lng}` : '') ||
                      ''
                    );
                    const isSelected = Boolean(
                      deliveryAddress && (
                        (locUrl && deliveryAddress.trim() === locUrl.trim()) ||
                        (typeof detectedZone?.lat === 'number' &&
                         loc.lat != null &&
                         loc.lng != null &&
                         Math.abs(detectedZone.lat - Number(loc.lat)) < 0.0004 &&
                         Math.abs(detectedZone.lng - Number(loc.lng)) < 0.0004)
                      )
                    );
                    const rawAddrName = String(
                      loc.full_address ||
                      loc.formatted_address ||
                      loc.label ||
                      loc.short_address ||
                      ''
                    );
                    const cleanedAddrName = rawAddrName
                      .replace(/\b(?:Urbanizaci[oó]n|Urb\.)\s+/gi, 'Urb ')
                      .replace(/\bUrbanizaci[oó]n\b/gi, 'Urb')
                      .replace(/(?:,\s*(?:Avenida|Av\.?|Calle|C\.|Carrera|Autopista|Carretera)\s+[^,]+)+/gi, '')
                      .replace(/(?:,\s*(?:Maracay|(?:Estado\s+)?Aragua))+\.?$/gi, '')
                      .replace(/\.+$/, '')
                      .replace(/^Pin\s*\([^)]+\)$/i, '')
                      .replace(/^-?\d{1,2}\.\d{2,}\s*,\s*-?\d{1,3}\.\d{2,}$/, '')
                      .trim();
                    const shortLabel = cleanedAddrName || `Ubicación ${idx + 1}`;
                    return (
                      <button
                        key={loc.id || `${loc.lat}_${loc.lng}_${idx}`}
                        type="button"
                        onClick={() => {
                          const firstPart = cleanedAddrName.split(',')[0]?.trim() || '';
                          const isStaleStreetOrMicro = /^(Av\.?|Avenida|Calle|C\.|Carrera|Vereda|Pasaje|Callej[oó]n|Autopista|Carretera|Barrio|Sector|Parcelamiento|Conjunto|Residencias|Res\.|Condominio)\b/i.test(firstPart);
                          if (cleanedAddrName && !isStaleStreetOrMicro && loc.lat != null && loc.lng != null) {
                            selectedPlaceMetaRef.current = {
                              lat: Number(loc.lat),
                              lng: Number(loc.lng),
                              formatted_address: cleanedAddrName,
                              short_address: String(loc.short_address || cleanedAddrName),
                            };
                          } else {
                            selectedPlaceMetaRef.current = null;
                          }
                          setDeliveryAddress(locUrl);
                          setManualCoords(null);
                          setDetectedZone(null);
                          setFeeManuallyEdited(false);
                          setOutOfZoneOverride(false);
                        }}
                        title={cleanedAddrName || locUrl}
                        data-testid={`of-saved-location-${idx}`}
                        className={`group inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all duration-200 border text-left max-w-full ${
                          isSelected
                            ? 'bg-[#501122] text-white border-[#501122] shadow-sm -translate-y-0.5'
                            : 'bg-[#F3EBE0]/85 hover:bg-[#501122]/10 text-[#501122] border-[#501122]/15 hover:border-[#501122]/30 active:scale-95'
                        }`}
                      >
                        <MapPin className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-[#F3EBE0]' : 'text-[#C27A29]'}`} />
                        <span className="truncate max-w-[260px] sm:max-w-[340px]">{shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(deliveryAddress || manualCoords) && (
              <div className="animate-in fade-in duration-200">
                {zoneCheckLoading ? (
                  <span className="text-xs text-[#78686C]">Calculando...</span>
                ) : detectedZone?.route_failed ? (
                  <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3 space-y-1.5" data-testid="of-route-failed">
                    <p className="text-sm font-bold text-amber-800">No se pudo calcular la ruta</p>
                    <p className="text-[11px] text-amber-700">Cambia el toggle a <span className="font-bold">&ldquo;Linea recta&rdquo;</span> para una estimacion aproximada.</p>
                    {detectedZone?.linear_distance_km !== undefined && (
                      <p className="text-[10px] text-amber-700">Linea recta: {detectedZone.linear_distance_km} km &middot; ~${detectedZone.linear_cost_usd != null ? (Math.round(detectedZone.linear_cost_usd * 10) / 10).toFixed(1) : ''}</p>
                    )}
                    {detectedZone?.formatted_address && (
                      <div className="pt-1.5 border-t border-amber-200 flex items-start gap-1.5" data-testid="of-detected-written-address">
                        <MapPin className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                        <p className="text-xs font-semibold text-amber-950 leading-snug break-words">{detectedZone.formatted_address}</p>
                      </div>
                    )}
                  </div>
                ) : detectedZone?.blocked ? (
                  <div className="bg-amber-50/90 border-2 border-amber-300/80 rounded-2xl p-3 space-y-2 shadow-sm" data-testid="of-zone-blocked">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-900 flex items-center justify-center shrink-0 mt-0.5">
                        <AlertTriangle className="h-4 w-4 text-amber-700" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-amber-900">⚠️ Advertencia: Zona con Restricción</span>
                          {detectedZone.name && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200/80 text-amber-900">
                              {detectedZone.name}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-amber-800 font-medium mt-0.5">
                          {detectedZone.blocked_reason || 'Esta ubicación se encuentra dentro de una zona marcada como bloqueada o de difícil acceso.'}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white/80 rounded-xl p-2.5 border border-amber-200 text-xs space-y-1.5">
                      <div className="flex justify-between items-center text-[#501122]">
                        <span className="text-[11px] font-medium text-[#78686C]">Tarifa base por distancia:</span>
                        <span className="font-bold text-[#3F634A] text-sm">
                          ${detectedZone.delivery_cost_usd != null ? (Math.round(detectedZone.delivery_cost_usd * 10) / 10).toFixed(1) : ''}
                          {detectedZone.distance_km !== undefined && (
                            <span className="text-[10px] text-[#78686C] font-normal ml-1">({detectedZone.distance_km} km)</span>
                          )}
                        </span>
                      </div>
                      {detectedZone.formatted_address && (
                        <div className="pt-1.5 border-t border-amber-200/80 flex items-start gap-1.5" data-testid="of-detected-written-address">
                          <MapPin className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                          <p className="text-xs font-semibold text-[#501122] leading-snug break-words">{detectedZone.formatted_address}</p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : detectedZone?.distance_km !== undefined ? (
                  <div className="bg-[#3F634A]/10 border border-[#3F634A]/20 rounded-2xl p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-[#3F634A]">
                          <MapPin className="h-3.5 w-3.5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-xs font-semibold text-[#501122]">Costo de delivery calculado</p>
                            {detectedZone.name && (
                              <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-[#501122]/10 text-[#501122]">
                                {detectedZone.name}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-[#78686C]">
                            {detectedZone.distance_km} km {detectedZone.distance_source === 'linear' ? '(línea recta)' : '(ruta)'} &middot; <span className="font-bold text-[#3F634A]">${detectedZone.delivery_cost_usd != null ? (Math.round(detectedZone.delivery_cost_usd * 10) / 10).toFixed(1) : ''}</span>
                          </p>
                        </div>
                      </div>
                      {detectedZone.formatted_address && (
                        <div className="text-right min-w-0 max-w-[55%]" data-testid="of-detected-written-address">
                          <p className="text-xs font-semibold text-[#501122] leading-snug break-words">
                            {detectedZone.formatted_address}
                          </p>
                        </div>
                      )}
                    </div>
                    {detectedZone.applied_rule?.explanation && (
                      <p className="text-[10px] text-[#501122] bg-white/70 px-2 py-1 rounded-lg border border-[#501122]/10 font-medium">
                        ✨ {detectedZone.applied_rule.explanation}
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {/* Notas en 1 sola línea */}
            <Input
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Notas o instrucciones de entrega (opcional)..."
              className="bg-white border-[#501122]/15 h-11 rounded-2xl px-3.5 text-sm transition-all focus:shadow-sm"
              data-testid="of-notes"
            />
          </div>
        ) : orderType === 'pickup' ? (
          <div key="panel-pickup" className="space-y-2.5 animate-in fade-in slide-in-from-bottom-1 duration-250">
            <div className="bg-[#C27A29]/10 border border-[#C27A29]/20 rounded-2xl p-3 flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[#C27A29] flex items-center justify-center shrink-0">
                <ShoppingBag className="h-4 w-4 text-white" />
              </div>
              <div>
                <p className="text-xs sm:text-sm font-bold text-[#501122]">Pickup en tienda</p>
                <p className="text-[10px] text-[#78686C]">El cliente retira en tienda.</p>
              </div>
            </div>
            <Input
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Notas o instrucciones (opcional)..."
              className="bg-white border-[#501122]/15 h-11 rounded-2xl px-3.5 text-sm transition-all focus:shadow-sm"
              data-testid="of-notes"
            />
          </div>
        ) : (
          /* orderType === 'tienda' */
          <div key="panel-tienda" className="space-y-2.5 animate-in fade-in slide-in-from-bottom-1 duration-250">
            <div className="bg-emerald-50 border border-emerald-200/80 rounded-2xl p-3 flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-emerald-700 flex items-center justify-center shrink-0 shadow-xs">
                <Store className="h-4 w-4 text-white" />
              </div>
              <div>
                <p className="text-xs sm:text-sm font-bold text-emerald-900">Venta directa en Tienda</p>
                <p className="text-[10px] text-emerald-700">Venta presencial directa en el local. Sin despacho ni dirección de delivery.</p>
              </div>
            </div>
            <Input
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Notas adicionales (opcional)..."
              className="bg-white border-[#501122]/15 h-11 rounded-2xl px-3.5 text-sm transition-all focus:shadow-sm"
              data-testid="of-notes-tienda"
            />
          </div>
        )}

        {/* Extras & Opciones secundarias en 1 sola línea: Velitas, Recibe otra persona, Esperar aviso, Programar */}
        <div className={`space-y-2 transition-all duration-300 ${orderType === 'tienda' ? 'opacity-40 hover:opacity-100 focus-within:opacity-100' : ''}`}>
          <div className="flex flex-wrap items-center gap-1.5" data-testid="of-extras-row">
            {/* 1. Velitas */}
            <button
              type="button"
              onClick={() => setVelitas(v => !v)}
              data-testid="of-velitas-toggle"
              className={`flex items-center gap-1.5 h-10 px-3 rounded-2xl border text-xs font-semibold transition-all duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] shrink-0 active:scale-95 ${
                velitas
                  ? 'bg-[#C27A29]/15 border-[#C27A29] text-[#C27A29] font-bold -translate-y-0.5 shadow-sm'
                  : 'bg-white border-[#501122]/15 text-[#78686C] hover:text-[#501122] hover:border-[#501122]/30'
              }`}
            >
              <Cake className="h-3.5 w-3.5" />
              <span>Velitas</span>
            </button>

            {/* 2. Recibe otra persona */}
            {orderType !== 'tienda' && (
              <button
                type="button"
                onClick={() => setReceiverEnabled(v => !v)}
                data-testid="of-receiver-toggle"
                className={`flex items-center gap-1.5 h-10 px-3 rounded-2xl border text-xs font-semibold transition-all duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] shrink-0 active:scale-95 ${
                  receiverEnabled
                    ? 'bg-[#501122] border-[#501122] text-white font-bold -translate-y-0.5 shadow-sm'
                    : 'bg-white border-[#501122]/15 text-[#78686C] hover:text-[#501122] hover:border-[#501122]/30'
                }`}
              >
                <UserRoundPlus className="h-3.5 w-3.5" />
                <span>Recibe otra persona</span>
              </button>
            )}

            {/* 3. Esperar aviso */}
            {orderType === 'delivery' && (
              <button
                type="button"
                onClick={() => {
                  const next = !waitForNotice;
                  setWaitForNotice(next);
                  if (next) {
                    setScheduleMode('queue');
                    setScheduledFor('');
                  }
                }}
                data-testid="of-schedule-wait-notice"
                className={`flex items-center gap-1.5 h-10 px-3 rounded-2xl border text-xs font-semibold transition-all duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] shrink-0 active:scale-95 ${
                  waitForNotice
                    ? 'bg-gray-700 border-gray-700 text-white font-bold -translate-y-0.5 shadow-sm'
                    : 'bg-white border-[#501122]/15 text-[#78686C] hover:text-[#501122] hover:border-[#501122]/30'
                }`}
              >
                <Hourglass className="h-3.5 w-3.5" />
                <span>Esperar aviso</span>
              </button>
            )}

            {/* 4. Programar */}
            <button
              type="button"
              onClick={() => {
                const isCurrentlyScheduled = scheduleMode === 'scheduled' && !waitForNotice;
                if (isCurrentlyScheduled) {
                  setScheduleMode('queue');
                  setScheduledFor('');
                } else {
                  setWaitForNotice(false);
                  setScheduleMode('scheduled');
                }
              }}
              data-testid="of-schedule-scheduled"
              className={`flex items-center gap-1.5 h-10 px-3 rounded-2xl border text-xs font-semibold transition-all duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] shrink-0 active:scale-95 ${
                scheduleMode === 'scheduled' && !waitForNotice
                  ? 'bg-[#501122] border-[#501122] text-white font-bold -translate-y-0.5 shadow-sm'
                  : 'bg-white border-[#501122]/15 text-[#78686C] hover:text-[#501122] hover:border-[#501122]/30'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5" />
              <span>Programar</span>
            </button>
          </div>

          {/* Campos desplegables animados cuando "Recibe otra persona" está activo */}
          <div
            className={`grid transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              orderType !== 'tienda' && receiverEnabled
                ? 'grid-rows-[1fr] opacity-100 pt-1'
                : 'grid-rows-[0fr] opacity-0 pt-0 pointer-events-none'
            }`}
          >
            <div className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-2xl bg-[#F3EBE0]/50 border border-[#501122]/10">
                <Input
                  value={receiverName}
                  onChange={(e) => setReceiverName(e.target.value)}
                  placeholder="Nombre de quien recibe"
                  className="bg-white border-[#501122]/15 h-10 rounded-xl px-3 flex-1 min-w-[150px] text-sm"
                  data-testid="of-receiver-name"
                />
                <div className="flex gap-1.5 shrink-0">
                  <Input
                    value={receiverPhonePrefix}
                    onChange={(e) => setReceiverPhonePrefix('+' + e.target.value.replace(/\D/g, ''))}
                    className="bg-white border-[#501122]/15 h-10 rounded-xl px-2 w-16 text-center text-sm font-medium"
                    data-testid="of-receiver-phone-prefix"
                  />
                  <Input
                    value={receiverPhoneLocal}
                    onChange={(e) => setReceiverPhoneLocal(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="4121234567"
                    className="bg-white border-[#501122]/15 h-10 rounded-xl px-3 w-40 text-sm"
                    data-testid="of-receiver-phone"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Panel desplegable animado de Día y Hora cuando "Programar" o "Esperar aviso" está activo */}
          <SchedulePicker
            value={scheduledFor}
            onChange={(newVal) => setScheduledFor(newVal)}
            scheduleMode={scheduleMode}
            onScheduleModeChange={(newMode) => setScheduleMode(newMode)}
            waitForNotice={waitForNotice}
            onWaitForNoticeChange={(newWait) => setWaitForNotice(newWait)}
            showWaitNoticeOption={orderType === 'delivery'}
            hideHeaderControls={true}
            testIdPrefix="of"
          />
        </div>
      </div>
      </div>{/* /right form column */}

      {/* New Customer Dialog */}
      <Dialog open={showCustomerDialog} onOpenChange={setShowCustomerDialog}>
        <DialogContent className="bg-white border-[#501122]/10 rounded-[1.5rem]" data-testid="of-customer-dialog">
          <DialogHeader><DialogTitle className="text-[#501122] font-heading">Nuevo Cliente</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input value={newCustName} onChange={(e) => setNewCustName(e.target.value)} placeholder="Nombre" className="bg-[#F3EBE0] border-[#501122]/10 h-12 rounded-2xl px-4" data-testid="of-newcust-name" />
            <div className="flex gap-2">
              <Input 
                value={newCustPrefix} 
                onChange={(e) => setNewCustPrefix('+' + e.target.value.replace(/\D/g, ''))}
                className="w-20 bg-[#F3EBE0] border-[#501122]/10 text-[#1F1517] h-12 rounded-2xl px-2 text-center font-medium" 
                data-testid="of-newcust-prefix" 
              />
              <Input value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value.replace(/\D/g, ''))} placeholder="4124567890" className="bg-[#F3EBE0] border-[#501122]/10 h-12 rounded-2xl px-4 flex-1" data-testid="of-newcust-phone" />
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setNewCustGender('M')} data-testid="of-gender-m"
                className={`flex-1 flex items-center justify-center gap-2 h-12 rounded-2xl font-semibold text-sm transition-all border-2
                  ${newCustGender === 'M' ? 'bg-blue-500 text-white border-blue-500 shadow-md' : 'bg-blue-50 text-blue-600 border-blue-200 hover:border-blue-400'}`}>
                <span className="text-lg">&#9794;</span>Hombre
              </button>
              <button type="button" onClick={() => setNewCustGender('F')} data-testid="of-gender-f"
                className={`flex-1 flex items-center justify-center gap-2 h-12 rounded-2xl font-semibold text-sm transition-all border-2
                  ${newCustGender === 'F' ? 'bg-pink-500 text-white border-pink-500 shadow-md' : 'bg-pink-50 text-pink-600 border-pink-200 hover:border-pink-400'}`}>
                <span className="text-lg">&#9792;</span>Mujer
              </button>
            </div>
            <Button onClick={saveNewCustomer} disabled={isSavingCustomer} className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full flex items-center justify-center gap-2" data-testid="of-newcust-save">
              {isSavingCustomer ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Guardando cliente...</span>
                </>
              ) : (
                'Guardar'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
