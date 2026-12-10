import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SafeMapsLoader, DEFAULT_CENTER } from '@/lib/mapsLoader';
import { MapBody, isScheduledForFutureDay } from '@/components/DeliveryMap';
import api from '@/lib/api';
import { Loader2, MapPin, Crosshair, Tv } from 'lucide-react';
import { getStoredCentralPoint, syncCentralPointWithBackend } from '@/lib/centralPoint';

function MapViewInner({ isLoaded, loadError }) {
  const [params] = useSearchParams();
  const scope = params.get('scope') || 'admin-pending';
  const [orders, setOrders] = useState([]);
  const [settings, setSettings] = useState({});
  const [deliveryLocations, setDeliveryLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [centerRequestId, setCenterRequestId] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const [s, o, dloc] = await Promise.all([
          api.get('/settings'),
          scope === 'delivery-available' ? api.get('/orders/available') : api.get('/orders'),
          api.get('/delivery/locations').catch(() => ({ data: [] })),
        ]);
        setSettings(s.data || {});
        syncCentralPointWithBackend(s.data);
        setOrders(Array.isArray(o.data) ? o.data : []);
        setDeliveryLocations(Array.isArray(dloc.data) ? dloc.data : []);
      } catch (e) { console.warn(e); }
      finally { setLoading(false); }
    })();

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
            return prevLocations;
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

    const refreshData = async () => {
      try {
        const [o, dloc] = await Promise.all([
          scope === 'delivery-available' ? api.get('/orders/available') : api.get('/orders'),
          api.get('/delivery/locations').catch(() => ({ data: [] })),
        ]);
        setOrders(Array.isArray(o.data) ? o.data : []);
        setDeliveryLocations(Array.isArray(dloc.data) ? dloc.data : []);
      } catch { /* silence */ }
    };

    const onOrdersSync = (e) => {
      const detail = e?.detail;
      if (detail?.action === 'delete' && detail?.order_id) {
        setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
      } else if (detail?.action === 'status_change' && detail?.order_id && detail?.status) {
        if (detail.status === 'cancelado' || detail.status === 'sin_pagar' || detail.status === 'cotizacion') {
          setOrders(prev => (Array.isArray(prev) ? prev : []).filter(o => o.id !== detail.order_id));
          return;
        }
        setOrders(prev => {
          const list = Array.isArray(prev) ? prev : [];
          const exists = list.some(o => o.id === detail.order_id);
          if (exists) {
            return list.map(o => (o.id === detail.order_id ? { ...o, ...(detail.order || {}), status: detail.status } : o));
          }
          if (detail.order && detail.order.order_type === 'delivery') {
            return [{ ...detail.order, status: detail.status }, ...list];
          }
          return list;
        });
        return;
      } else if (detail?.action === 'create' && detail?.order) {
        if (detail.order.status === 'sin_pagar' || detail.order.status === 'cotizacion' || detail.order.is_quote) {
          return;
        }
        setOrders(prev => {
          const list = Array.isArray(prev) ? prev : [];
          if (list.some(o => o.id === detail.order.id)) return list;
          return [detail.order, ...list];
        });
      }
      refreshData();
    };

    const onTabRevisit = () => {
      refreshData();
    };

    window.addEventListener('lubos:location_update', onLocationUpdate);
    window.addEventListener('lubos:orders-changed', onOrdersSync);
    window.addEventListener('lubos:tab_visible', onTabRevisit);

    return () => {
      window.removeEventListener('lubos:location_update', onLocationUpdate);
      window.removeEventListener('lubos:orders-changed', onOrdersSync);
      window.removeEventListener('lubos:tab_visible', onTabRevisit);
    };
  }, [scope]);

  const centralPoint = useMemo(() => {
    if (settings.central_point_lat && settings.central_point_lng) {
      return { lat: settings.central_point_lat, lng: settings.central_point_lng };
    }
    return getStoredCentralPoint() || DEFAULT_CENTER;
  }, [settings]);

  const safeOrders = useMemo(() => (Array.isArray(orders) ? orders : []), [orders]);

  const visibleOrders = useMemo(() => {
    return safeOrders.filter(o => {
      if (!['pendiente', 'en_camino'].includes(o.status) || o.order_type !== 'delivery') return false;
      if (isScheduledForFutureDay(o.scheduled_for)) return false;
      return true;
    });
  }, [safeOrders, scope]);

  const title = scope === 'delivery-available'
    ? 'Mapa de Disponibles'
    : scope === 'delivery-mine'
      ? 'Mapa de Mis Pedidos'
      : 'Mapa de Proximas Entregas';
  const validCount = visibleOrders.filter(o => typeof o.lat === 'number' && typeof o.lng === 'number').length;
  const hasCentral = true;

  return (
    <div className="w-screen h-screen flex flex-col bg-white" data-testid="map-view-page">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#501122]/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="h-4 w-4 text-[#501122] shrink-0" />
          <p className="font-heading text-base text-[#501122] truncate">{title}</p>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#78686C] bg-[#F3EBE0] rounded-full px-2 py-0.5 shrink-0">
            {validCount} {validCount === 1 ? 'pedido' : 'pedidos'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/mapaentregas"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="open-delivery-room-btn"
            className="flex items-center gap-1.5 px-3 h-9 rounded-full bg-[#501122] hover:bg-[#68182D] text-white text-xs font-semibold transition-colors shadow-xs"
            title="Abrir pantalla para Sala de Entregas (TV / Pantalla Grande)"
          >
            <Tv className="h-3.5 w-3.5 text-amber-300" />
            <span className="hidden sm:inline">Sala de Entregas (TV)</span>
          </a>
          {hasCentral && (
            <button type="button" onClick={() => setCenterRequestId(id => id + 1)} data-testid="map-view-center-btn"
              className="flex items-center gap-1.5 px-3 h-9 rounded-full bg-[#F3EBE0] hover:bg-[#E8DCC8] text-[#501122] text-xs font-semibold transition-colors">
              <Crosshair className="h-3.5 w-3.5" /><span className="hidden sm:inline">Centrar</span>
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 min-h-0">
        {(loading || !isLoaded) && !loadError && (
          <div className="w-full h-full flex justify-center items-center"><Loader2 className="h-6 w-6 animate-spin text-[#501122]" /></div>
        )}
        {loadError && (
          <p className="text-center py-10 text-[#78686C] text-sm">
            {loadError.message === 'GOOGLE_MAPS_KEY_MISSING'
              ? 'Google Maps no configurado (falta GOOGLE_MAPS_KEY)'
              : 'Error cargando Google Maps'}
          </p>
        )}
        {isLoaded && !loading && (
          <MapBody
            orders={visibleOrders}
            height="100%"
            centralPoint={centralPoint}
            centerRequestId={centerRequestId}
            deliveryLocations={scope?.startsWith('delivery') ? [] : deliveryLocations}
            showRoute={true}
          />
        )}
      </div>
    </div>
  );
}

export default function MapView() {
  return (
    <SafeMapsLoader>
      {({ isLoaded, loadError }) => (
        <MapViewInner isLoaded={isLoaded} loadError={loadError} />
      )}
    </SafeMapsLoader>
  );
}
