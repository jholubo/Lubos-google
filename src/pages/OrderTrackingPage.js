import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { GoogleMap, OverlayViewF } from '@react-google-maps/api';
import { SafeMapsLoader, DEFAULT_CENTER, MAP_STYLES } from '@/lib/mapsLoader';
import { deliveryColor, getDistanceMeters } from '@/components/DeliveryMap';
import { useDriverLiveRoutes, useSmoothSingleCoord } from '@/lib/osrmRouting';
import {
  Check,
  CheckCircle2,
  Truck,
  MapPin,
  Navigation,
  MessageCircle,
  Clock,
  ShieldAlert,
  Copy,
  Loader2,
  Flame,
  Gift,
  ShoppingBag,
  Star,
} from 'lucide-react';
import LubosStorePin from '@/components/LubosStorePin';
import { getCaracasScheduleStatus, getClosedNoticeInfo } from '@/pages/OnlineOrderPage';

const ONE_HOUR_MS = 60 * 60 * 1000;
const MAX_VIEWER_AUTOZOOM_DISTANCE_METERS = 2500;

function formatPhoneForWhatsApp(phone) {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `58${digits.slice(1)}`;
  if (digits.startsWith('58')) return digits;
  if (digits.length === 10 && /^(412|414|424|416|426|422)/.test(digits)) {
    return `58${digits}`;
  }
  return digits;
}

function TrackingLiveMapInner({
  isLoaded,
  loadError,
  storeCoords,
  deliveryCoords,
  driver,
  driverCoords,
  isEnCamino,
  viewerCoords,
  priorStops = [],
}) {
  const [mapInstance, setMapInstance] = useState(null);

  const hasStore =
    storeCoords &&
    typeof storeCoords.lat === 'number' &&
    typeof storeCoords.lng === 'number' &&
    !isNaN(storeCoords.lat) &&
    !isNaN(storeCoords.lng);

  const hasDelivery =
    deliveryCoords &&
    typeof deliveryCoords.lat === 'number' &&
    typeof deliveryCoords.lng === 'number' &&
    !isNaN(deliveryCoords.lat) &&
    !isNaN(deliveryCoords.lng);

  const effectiveDriverCoords = useMemo(() => {
    if (!isEnCamino) return null;
    if (
      driverCoords &&
      typeof driverCoords.lat === 'number' &&
      typeof driverCoords.lng === 'number' &&
      !isNaN(driverCoords.lat) &&
      !isNaN(driverCoords.lng)
    ) {
      return { lat: Number(driverCoords.lat), lng: Number(driverCoords.lng) };
    }
    if (hasStore) {
      return { lat: Number(storeCoords.lat), lng: Number(storeCoords.lng) };
    }
    return null;
  }, [isEnCamino, driverCoords, hasStore, storeCoords]);

  const hasDriverLive = Boolean(effectiveDriverCoords);

  // Interpolación fluida (60fps) del marcador del repartidor y del inicio del trazo sólido
  const smoothDriverCoords = useSmoothSingleCoord(effectiveDriverCoords);

  const validPriorStops = useMemo(() => {
    if (!isEnCamino || !Array.isArray(priorStops)) return [];
    return priorStops.filter(
      (s) =>
        s &&
        typeof s.lat === 'number' &&
        typeof s.lng === 'number' &&
        !isNaN(s.lat) &&
        !isNaN(s.lng)
    );
  }, [isEnCamino, priorStops]);

  const hasViewer =
    viewerCoords &&
    typeof viewerCoords.lat === 'number' &&
    typeof viewerCoords.lng === 'number' &&
    !isNaN(viewerCoords.lat) &&
    !isNaN(viewerCoords.lng);

  const mapOptions = useMemo(
    () => ({
      styles: MAP_STYLES,
      disableDefaultUI: true,
      zoomControl: false,
      mapTypeControl: false,
      scaleControl: false,
      streetViewControl: false,
      rotateControl: false,
      fullscreenControl: false,
      clickableIcons: false,
      gestureHandling: 'none',
      draggable: false,
      scrollwheel: false,
      disableDoubleClickZoom: true,
      keyboardShortcuts: false,
    }),
    []
  );

  const fitMapToPoints = useCallback(
    (map) => {
      if (!map || !window.google?.maps) return;
      const pts = [];
      if (
        hasStore &&
        (!hasDriverLive ||
          getDistanceMeters(
            Number(storeCoords.lat),
            Number(storeCoords.lng),
            Number(effectiveDriverCoords.lat),
            Number(effectiveDriverCoords.lng)
          ) < 60)
      ) {
        pts.push({ lat: Number(storeCoords.lat), lng: Number(storeCoords.lng) });
      }
      if (hasDelivery) pts.push({ lat: Number(deliveryCoords.lat), lng: Number(deliveryCoords.lng) });
      if (hasDriverLive) pts.push({ lat: Number(effectiveDriverCoords.lat), lng: Number(effectiveDriverCoords.lng) });
      for (const stop of validPriorStops) {
        pts.push({ lat: Number(stop.lat), lng: Number(stop.lng) });
      }
      if (hasViewer) {
        const vLat = Number(viewerCoords.lat);
        const vLng = Number(viewerCoords.lng);
        // Solo incluir "Tú" en el auto-zoom si está a <= 2.5 km del punto de entrega (protege caso Regalo / familiar lejos)
        const isViewerNearDelivery =
          !hasDelivery ||
          getDistanceMeters(Number(deliveryCoords.lat), Number(deliveryCoords.lng), vLat, vLng) <=
            MAX_VIEWER_AUTOZOOM_DISTANCE_METERS;
        if (isViewerNearDelivery) {
          pts.push({ lat: vLat, lng: vLng });
        }
      }

      if (pts.length === 0) {
        const fallbackCenter = hasStore
          ? { lat: Number(storeCoords.lat), lng: Number(storeCoords.lng) }
          : DEFAULT_CENTER;
        map.setCenter(fallbackCenter);
        map.setZoom(15);
        return;
      }

      if (pts.length === 1) {
        map.setCenter(pts[0]);
        map.setZoom(16);
        return;
      }

      try {
        const bounds = new window.google.maps.LatLngBounds();
        pts.forEach((p) => bounds.extend(p));
        const center = bounds.getCenter();
        if (center) {
          const MIN_HALF_SPAN_DEG = 0.0014;
          bounds.extend({ lat: center.lat() + MIN_HALF_SPAN_DEG, lng: center.lng() + MIN_HALF_SPAN_DEG });
          bounds.extend({ lat: center.lat() - MIN_HALF_SPAN_DEG, lng: center.lng() - MIN_HALF_SPAN_DEG });
        }
        map.fitBounds(bounds, { top: 58, bottom: 52, left: 48, right: 48 });
      } catch {
        // ignore bounds errors
      }
    },
    [hasStore, storeCoords, hasDelivery, deliveryCoords, hasDriverLive, effectiveDriverCoords, validPriorStops, hasViewer, viewerCoords]
  );

  const handleMapLoad = useCallback(
    (m) => {
      setMapInstance(m);
      fitMapToPoints(m);
    },
    [fitMapToPoints]
  );

  // Re-encuadrar automáticamente cada vez que cambie la ubicación del repartidor, paradas previas o del cliente
  useEffect(() => {
    if (mapInstance) {
      fitMapToPoints(mapInstance);
    }
  }, [mapInstance, fitMapToPoints]);

  const driverBadgeColor = driver?.color || deliveryColor(driver?.id || 'driver');
  const activeSmoothLat = smoothDriverCoords?.lat ?? effectiveDriverCoords?.lat;
  const activeSmoothLng = smoothDriverCoords?.lng ?? effectiveDriverCoords?.lng;

  const liveRouteDrivers = useMemo(() => {
    if (!hasDriverLive || typeof activeSmoothLat !== 'number' || typeof activeSmoothLng !== 'number') return [];
    return [
      {
        delivery_id: driver?.id || 'driver',
        lat: Number(activeSmoothLat),
        lng: Number(activeSmoothLng),
        color: driverBadgeColor,
      },
    ];
  }, [hasDriverLive, driver?.id, activeSmoothLat, activeSmoothLng, driverBadgeColor]);

  const liveRouteOrders = useMemo(() => {
    if (!hasDelivery) return [];
    const driverKey = driver?.id || 'driver';
    const chain = validPriorStops.map((stop, idx) => ({
      id: `prior_stop_${stop.id || idx}`,
      delivery_id: driverKey,
      delivery_color: driverBadgeColor,
      status: 'en_camino',
      lat: Number(stop.lat),
      lng: Number(stop.lng),
      en_camino_at_ms: idx + 1,
    }));
    chain.push({
      id: 'tracked_order',
      delivery_id: driverKey,
      delivery_color: driverBadgeColor,
      status: 'en_camino',
      lat: Number(deliveryCoords.lat),
      lng: Number(deliveryCoords.lng),
      en_camino_at_ms: chain.length + 100,
    });
    return chain;
  }, [hasDelivery, driver?.id, driverBadgeColor, validPriorStops, deliveryCoords?.lat, deliveryCoords?.lng]);

  // Trazar la ruta encadenada en vivo del delivery con su color usando OSRM ($0.00):
  // - Si hay parada previa: línea sólida del delivery a la 1ª parada y línea punteada de la 1ª parada a este cliente.
  // - Si es el 1º en ruta: línea sólida directa del delivery a este cliente.
  useDriverLiveRoutes({
    mapInstance,
    roadDrivers: liveRouteDrivers,
    orderPoints: liveRouteOrders,
    resolveColor: deliveryColor,
    enabled: Boolean(isLoaded && isEnCamino && hasDelivery),
    fallbackOrigin: hasStore ? storeCoords : null,
  });

  if (loadError) {
    return (
      <div className="w-full h-[384px] sm:h-[445px] bg-[#EFE7DD] flex items-center justify-center p-6 text-center">
        <p className="text-xs font-bold text-[#9F1239]">No se pudo cargar el mapa en este momento.</p>
      </div>
    );
  }

  if (!isLoaded) {
    return (
      <div className="w-full h-[384px] sm:h-[445px] bg-[#EFE7DD] flex flex-col items-center justify-center gap-2 p-6">
        <Loader2 className="h-6 w-6 animate-spin text-[#501122]" />
        <span className="text-xs font-bold text-[#78686C]">Cargando mapa en tiempo real...</span>
      </div>
    );
  }

  return (
    <div className="relative w-full h-[384px] sm:h-[445px] bg-[#EFE7DD] overflow-hidden select-none">
      <GoogleMap
        mapContainerStyle={{ width: '100%', height: '100%' }}
        options={mapOptions}
        onLoad={handleMapLoad}
      >
              {/* 1. MARCADOR DE LA TIENDA (PIN DE UBICACIÓN CON 'L' DE LUBOS) - Solo cuando no hay paradas previas en ruta para no confundir con la parada previa */}
              {hasStore && validPriorStops.length === 0 && (
                <OverlayViewF
                  position={{ lat: Number(storeCoords.lat), lng: Number(storeCoords.lng) }}
                  mapPaneName="overlayMouseTarget"
                  getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -h })}
                >
                  <LubosStorePin />
                </OverlayViewF>
              )}

              {/* 1B. PUNTERO CON LOGO DE LA TIENDA EN EL PRIMER PEDIDO QUE VA A DEJAR EL DELIVERY ANTES DE IR HACIA ESTE CLIENTE */}
              {validPriorStops.map((stop, idx) => (
                <OverlayViewF
                  key={`prior-stop-${stop.id || idx}`}
                  position={{ lat: Number(stop.lat), lng: Number(stop.lng) }}
                  mapPaneName="overlayMouseTarget"
                  getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -h })}
                >
                  <div
                    className="flex flex-col items-center pointer-events-none select-none"
                    style={{ position: 'relative', zIndex: 35 }}
                    data-testid={`tracking-prior-stop-${idx + 1}`}
                  >
                    <div
                      className="text-white text-[9px] font-extrabold px-2 py-0.5 rounded-full shadow-md whitespace-nowrap mb-0.5 border border-white/80"
                      style={{ backgroundColor: driverBadgeColor }}
                    >
                      {validPriorStops.length === 1 ? '1ª entrega en ruta' : `${idx + 1}ª entrega en ruta`}
                    </div>
                    <LubosStorePin />
                  </div>
                </OverlayViewF>
              ))}

              {/* 2. MARCADOR DEL PUNTO DE ENTREGA */}
              {hasDelivery && (
                <OverlayViewF
                  position={{ lat: Number(deliveryCoords.lat), lng: Number(deliveryCoords.lng) }}
                  mapPaneName="overlayMouseTarget"
                  getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -h })}
                >
                  <div
                    className="flex flex-col items-center pointer-events-none select-none"
                    style={{ position: 'relative', zIndex: 20 }}
                    data-testid="tracking-marker-delivery-point"
                  >
                    <div className="bg-[#501122] text-white text-[9px] font-extrabold px-2 py-0.5 rounded-full shadow-md whitespace-nowrap mb-0.5 border border-[#C27A29]">
                      Punto de entrega
                    </div>
                    <div className="relative">
                      <svg className="w-7 h-7 drop-shadow-md text-[#501122]" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" />
                      </svg>
                      <div className="absolute top-2 left-2.5 h-2 w-2 rounded-full bg-white" />
                    </div>
                  </div>
                </OverlayViewF>
              )}

              {/* 3. MARCADOR EN TIEMPO REAL DEL REPARTIDOR (DESDE QUE ESTÁ EN CAMINO, CON MOVIMIENTO FLUIDO) */}
              {hasDriverLive && typeof activeSmoothLat === 'number' && typeof activeSmoothLng === 'number' && (
                <OverlayViewF
                  position={{ lat: Number(activeSmoothLat), lng: Number(activeSmoothLng) }}
                  mapPaneName="overlayMouseTarget"
                  getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -(h / 2) })}
                >
                  <div
                    className="flex flex-col items-center pointer-events-none select-none"
                    style={{ position: 'relative', zIndex: 50 }}
                    data-testid="tracking-marker-driver"
                  >
                    <div className="relative">
                      <div
                        className="w-10 h-10 rounded-full overflow-hidden border-[3px] shadow-xl bg-white flex items-center justify-center animate-driver-pulse"
                        style={{ borderColor: driverBadgeColor, '--pulse-color': driverBadgeColor }}
                      >
                        {driver?.photo_url ? (
                          <img
                            src={driver.photo_url}
                            alt={driver.name || 'Repartidor'}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="text-xs font-black text-[#501122] uppercase">
                            {(driver?.name || 'R')[0]}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className="mt-0.5 px-2 py-0.5 rounded-full text-white text-[9.5px] font-extrabold uppercase tracking-wider shadow-md whitespace-nowrap"
                      style={{ backgroundColor: driverBadgeColor }}
                    >
                      {driver?.name || 'Repartidor'}
                    </span>
                  </div>
                </OverlayViewF>
              )}

              {/* 4. MARCADOR DEL DISPOSITIVO QUE COMPARTIÓ UBICACIÓN ("Tú") - SIEMPRE POR ENCIMA (zIndex 9999) */}
              {hasViewer && (
                <OverlayViewF
                  position={{ lat: Number(viewerCoords.lat), lng: Number(viewerCoords.lng) }}
                  mapPaneName="floatPane"
                  getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -(h / 2) })}
                >
                  <div
                    className="flex flex-col items-center pointer-events-none select-none"
                    style={{ position: 'relative', zIndex: 9999 }}
                    data-testid="tracking-marker-viewer"
                  >
                    <div className="bg-[#16A34A] text-white text-[9.5px] font-black px-2.5 py-0.5 rounded-full shadow-lg whitespace-nowrap mb-1 border-2 border-white tracking-wider">
                      Tú
                    </div>
                    <div className="relative flex items-center justify-center">
                      <div className="absolute w-8 h-8 rounded-full bg-[#16A34A]/35 animate-ping" />
                      <div className="relative w-5 h-5 rounded-full bg-[#16A34A] border-[3px] border-white shadow-lg" />
                    </div>
                  </div>
                </OverlayViewF>
              )}
            </GoogleMap>

            {/* Escudo transparente que bloquea cualquier intento de arrastrar o hacer zoom al mapa */}
            <div
              className="absolute inset-0 z-20 cursor-default select-none"
              style={{ touchAction: 'pan-y' }}
              aria-hidden="true"
            />
          </div>
  );
}

function TrackingLiveMap(props) {
  return (
    <SafeMapsLoader>
      {({ isLoaded, loadError }) => (
        <TrackingLiveMapInner isLoaded={isLoaded} loadError={loadError} {...props} />
      )}
    </SafeMapsLoader>
  );
}

export default function OrderTrackingPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [trackingData, setTrackingData] = useState(null);
  const trackingDataRef = useRef(null);
  trackingDataRef.current = trackingData;
  const [liveDriverCoords, setLiveDriverCoords] = useState(null);

  // Control de geolocalización obligatoria por seguridad del repartidor
  // 'idle' | 'requesting' | 'granted' | 'blocked'
  const [geoState, setGeoState] = useState('idle');
  const [viewerCoords, setViewerCoords] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const watchIdRef = useRef(null);

  const chromeUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.href
      .replace(/^https:\/\//i, 'googlechromes://')
      .replace(/^http:\/\//i, 'googlechrome://');
  }, []);

  const store = trackingData?.store;
  const isManuallyClosed = store?.store_is_open === false;
  const manualReason = store?.store_closed_reason || '';
  const scheduleStatus = useMemo(() => {
    return getCaracasScheduleStatus(isManuallyClosed, manualReason);
  }, [isManuallyClosed, manualReason]);

  const closedNotice = useMemo(() => {
    if (scheduleStatus.isOpen) return null;
    return getClosedNoticeInfo(isManuallyClosed);
  }, [scheduleStatus.isOpen, isManuallyClosed]);

  const fetchTrackingInfo = useCallback(
    async (silent = false) => {
      if (!orderId) {
        navigate('/', { replace: true });
        return;
      }
      if (!silent) setLoading(true);
      try {
        let shouldCountVisit = false;
        if (!silent && typeof window !== 'undefined') {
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
              const lastTrackingVisitDate =
                window.localStorage.getItem('lubos_visited_tracking_date') ||
                window.sessionStorage.getItem('lubos_visited_tracking_date');
              if (lastTrackingVisitDate !== todayCaracas) {
                window.localStorage.setItem('lubos_visited_tracking_date', todayCaracas);
                window.sessionStorage.setItem('lubos_visited_tracking_date', todayCaracas);
                shouldCountVisit = true;
              }
            }
          } catch {
            shouldCountVisit = false;
          }
        }
        const res = await fetch(
          `/api/public/orders/${encodeURIComponent(orderId)}/tracking${shouldCountVisit ? '?visit=1' : ''}`
        );
        if (!res.ok) {
          navigate('/', { replace: true });
          return;
        }
        const data = await res.json();
        if (data.expired) {
          navigate(data.redirect_to || '/', { replace: true });
          return;
        }
        trackingDataRef.current = data;
        setTrackingData(data);
        if (data.driver?.location) {
          setLiveDriverCoords(data.driver.location);
        } else if (data.order?.status !== 'en_camino') {
          setLiveDriverCoords(null);
        }
      } catch (err) {
        console.error('Error fetching tracking data:', err);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [orderId, navigate]
  );

  useEffect(() => {
    fetchTrackingInfo(false);
  }, [fetchTrackingInfo]);

  // Suscripción en tiempo real mediante SSE (CERO POLLING)
  useEffect(() => {
    if (!orderId) return;

    let es = null;
    let hadSseError = false;
    try {
      es = new EventSource('/api/events');
      es.onopen = () => {
        if (hadSseError) {
          hadSseError = false;
          fetchTrackingInfo(true);
        }
      };
      es.onerror = () => {
        hadSseError = true;
      };
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (!data || !data.event) return;

          const current = trackingDataRef.current;

          // Si el pedido cambia de estado, preparacion, repartidor asignado o se entrega una parada previa del mismo repartidor -> sincronizar una vez
          if (
            data.event === 'orders_changed' ||
            data.event === 'order_updated' ||
            data.event === 'order_created'
          ) {
            const changedId = data.payload?.order_id || data.payload?.id;
            const changedDeliveryId = data.payload?.order?.delivery_id || data.payload?.delivery_id;
            const trackedOrderId = current?.order?.id;
            if (
              !changedId ||
              String(changedId) === String(orderId) ||
              (trackedOrderId && String(changedId) === String(trackedOrderId))
            ) {
              fetchTrackingInfo(true);
            } else {
              const currentDriverId = current?.driver?.id;
              const isPriorStop =
                Array.isArray(current?.prior_stops) &&
                current.prior_stops.some((s) => String(s.id) === String(changedId));
              const isSameDriver =
                currentDriverId &&
                changedDeliveryId &&
                String(changedDeliveryId) === String(currentDriverId);
              if (isPriorStop || isSameDriver) {
                fetchTrackingInfo(true);
              }
            }
          }

          // Si llega actualización de coordenadas en vivo del repartidor -> actualizar en memoria (0 consultas al servidor)
          if (data.event === 'location_update' || data.event === 'driver_location_changed') {
            const payload = data.payload;
            if (!payload) return;
            const currentDriverId = current?.driver?.id;
            const currentDriverName = String(current?.driver?.name || '').trim().toLowerCase();
            const payloadDriverName = String(payload.name || payload.username || '').trim().toLowerCase();
            const currentStatus = current?.order?.status;
            const matchesId =
              currentDriverId &&
              (String(payload.driver_id) === String(currentDriverId) ||
                String(payload.delivery_id) === String(currentDriverId));
            const matchesName =
              currentDriverName &&
              payloadDriverName &&
              currentDriverName === payloadDriverName;

            if (
              currentStatus === 'en_camino' &&
              (matchesId || matchesName) &&
              typeof payload.lat === 'number' &&
              typeof payload.lng === 'number'
            ) {
              setLiveDriverCoords({
                lat: payload.lat,
                lng: payload.lng,
                heading: payload.heading || payload.bearing || 0,
                speed: payload.speed || 0,
                updated_at: payload.updated_at || new Date().toISOString(),
              });
            }
          }
        } catch {
          // ignore malformed SSE event
        }
      };
    } catch (err) {
      console.warn('SSE connection warning:', err);
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchTrackingInfo(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (es) {
        try {
          es.close();
        } catch {}
      }
    };
  }, [orderId, fetchTrackingInfo]);

  // Temporizador exacto de 1 hora después de entregado para redirigir automáticamente a /lubos
  useEffect(() => {
    const order = trackingData?.order;
    if (!order || order.status !== 'entregado') return;

    const deliveredMs =
      order.delivered_at_ms ||
      (order.delivered_at ? new Date(order.delivered_at).getTime() : Date.now());
    const elapsed = Date.now() - deliveredMs;

    if (elapsed >= ONE_HOUR_MS) {
      navigate('/', { replace: true });
      return;
    }

    const remainingMs = ONE_HOUR_MS - elapsed;
    const timer = setTimeout(() => {
      navigate('/', { replace: true });
    }, remainingMs);

    return () => clearTimeout(timer);
  }, [trackingData?.order, navigate]);

  // ID único del dispositivo que visualiza el pedido para que el repartidor distinga si entran varias personas
  const viewerIdRef = useRef(null);
  if (!viewerIdRef.current && typeof window !== 'undefined') {
    try {
      let stored = window.localStorage.getItem('lubos_tracking_viewer_id');
      if (!stored) {
        stored = 'vw_' + Math.random().toString(36).substring(2, 10) + '_' + Date.now().toString(36);
        window.localStorage.setItem('lubos_tracking_viewer_id', stored);
      }
      viewerIdRef.current = stored;
    } catch {
      viewerIdRef.current = 'vw_' + Math.random().toString(36).substring(2, 10);
    }
  }

  const lastSentViewerLocRef = useRef({ lat: null, lng: null, ts: 0, orderId: null });

  // Reportar ubicación compartida al servidor (con filtro de distancia >= 8m o actualización cada 2 min para mínimo consumo)
  useEffect(() => {
    const canonicalOrderId = trackingData?.order?.id;
    const status = trackingData?.order?.status;
    if (!canonicalOrderId || !viewerCoords || status === 'entregado' || status === 'cancelado') return;
    const { lat, lng, accuracy } = viewerCoords;
    if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return;

    const now = Date.now();
    const prev = lastSentViewerLocRef.current;
    if (prev.orderId === canonicalOrderId && prev.lat !== null && prev.lng !== null) {
      const R = 6371000;
      const dLat = ((lat - prev.lat) * Math.PI) / 180;
      const dLon = ((lng - prev.lng) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((prev.lat * Math.PI) / 180) *
          Math.cos((lat * Math.PI) / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      const distMeters = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

      // Si no se movió al menos 8 metros y no han transcurrido al menos 115s (2 min aprox), evitar reenvío innecesario
      if (distMeters < 8 && now - prev.ts < 115000) {
        return;
      }
    }

    lastSentViewerLocRef.current = { lat, lng, ts: now, orderId: canonicalOrderId };

    fetch(`/api/public/orders/${encodeURIComponent(canonicalOrderId)}/viewer-location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        viewer_id: viewerIdRef.current,
        lat,
        lng,
        accuracy: typeof accuracy === 'number' ? accuracy : undefined,
      }),
    }).catch(() => {});
  }, [viewerCoords, trackingData?.order?.id, trackingData?.order?.status]);

  // Limpiar watchPosition al desmontar
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  // Actualización periódica cada 2 minutos (120s) con GPS de alta precisión mientras el cliente tenga el rastreo abierto
  useEffect(() => {
    if (geoState !== 'granted') return;
    const intervalId = setInterval(() => {
      if (typeof window === 'undefined' || !('geolocation' in navigator)) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const accuracy = typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : null;
          if (typeof lat === 'number' && typeof lng === 'number' && !isNaN(lat) && !isNaN(lng)) {
            // Aceptar si es una lectura razonable (<= 200m)
            if (accuracy === null || accuracy <= 200) {
              setViewerCoords({ lat, lng, accuracy });
            }
          }
        },
        () => {},
        {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0,
        }
      );
    }, 120000); // 2 minutos

    return () => clearInterval(intervalId);
  }, [geoState]);

  const handleRequestViewerLocation = () => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGeoState('blocked');
      return;
    }

    setGeoState('requesting');

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const accuracy = typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : null;
          if (typeof lat === 'number' && typeof lng === 'number' && !isNaN(lat) && !isNaN(lng)) {
            setViewerCoords({ lat, lng, accuracy });
            setGeoState('granted');

            try {
              if (watchIdRef.current !== null) {
                navigator.geolocation.clearWatch(watchIdRef.current);
              }
              watchIdRef.current = navigator.geolocation.watchPosition(
                (wPos) => {
                  const wLat = wPos.coords.latitude;
                  const wLng = wPos.coords.longitude;
                  const wAcc = typeof wPos.coords.accuracy === 'number' ? Math.round(wPos.coords.accuracy) : null;
                  if (typeof wLat === 'number' && typeof wLng === 'number' && !isNaN(wLat) && !isNaN(wLng)) {
                    if (wAcc === null || wAcc <= 200) {
                      setViewerCoords({ lat: wLat, lng: wLng, accuracy: wAcc });
                    }
                  }
                },
                () => {},
                {
                  enableHighAccuracy: true,
                  maximumAge: 0,
                  timeout: 20000,
                }
              );
            } catch (wErr) {
              console.warn('Watch position silent error:', wErr);
            }
          } else {
            setViewerCoords(null);
            setGeoState('blocked');
          }
        },
        (err) => {
          console.warn('Geolocation blocked or denied:', err);
          setViewerCoords(null);
          setGeoState('blocked');
        },
        {
          enableHighAccuracy: true, // Solicita la máxima precisión GPS satelital
          timeout: 15000,
          maximumAge: 0, // No usar ubicaciones viejas en caché
        }
      );
    } catch (e) {
      console.warn('Geolocation trigger exception:', e);
      setViewerCoords(null);
      setGeoState('blocked');
    }
  };

  if (loading && !trackingData) {
    return (
      <div className="min-h-dvh bg-[#FBF6CA] flex flex-col items-center justify-center p-6 text-[#501122]">
        <Loader2 className="h-8 w-8 animate-spin text-[#501122] mb-3" />
        <p className="font-heading font-bold text-sm">Cargando estado de tu pedido...</p>
      </div>
    );
  }

  const order = trackingData?.order;
  const driver = trackingData?.driver;

  if (!order) {
    return null;
  }

  // ── PANTALLA DE PEDIDO ENTREGADO (VISIBLE SOLO POR 1 HORA) ──
  if (order.status === 'entregado') {
    return (
      <div
        className="min-h-dvh bg-[#FBF6CA] text-[#341F23] flex flex-col items-center justify-center px-6 sm:px-8 py-10 text-center select-none"
        data-testid="order-delivered-celebration"
      >
        <div className="max-w-md w-full mx-auto flex flex-col items-center justify-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
          {/* Check Icon */}
          <div className="h-20 w-20 sm:h-22 sm:w-22 rounded-full bg-[#2E7D32]/15 text-[#2E7D32] flex items-center justify-center mx-auto ring-8 ring-[#2E7D32]/10 shadow-sm">
            <CheckCircle2 className="h-12 w-12 sm:h-13 sm:w-13 stroke-[2.4]" />
          </div>

          {/* Texto en tipografía Prados Retro */}
          <h1
            className="font-pradis text-3xl sm:text-4xl md:text-5xl text-[#501122] leading-tight tracking-normal"
            style={{ fontStyle: 'normal' }}
            data-testid="delivered-title-prados"
          >
            Pedido entregado, con amor siempre.
          </h1>

          {/* Cuadro inferior de opinión en Google Maps */}
          <div
            className="w-full bg-[#FFFEE8] border-2 border-[#501122]/20 rounded-3xl p-6 sm:p-7 shadow-md flex flex-col items-center text-center space-y-4"
            data-testid="delivered-review-box"
          >
            <div className="space-y-1">
              <p className="font-heading font-black text-base sm:text-lg text-[#501122] leading-snug">
                ¿Te gustó? Déjanos tu opinión
              </p>
              <p className="text-xs text-[#78686C] font-medium leading-relaxed">
                Nos encantaría saber cómo fue tu experiencia con Lubo’s Tiramisú.
              </p>
            </div>

            <a
              href="https://g.page/r/CSKqQa-tZmdjECE/review"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="btn-google-review-delivered"
              className="inline-flex items-center rounded-full p-[2.5px] shadow-md transition-transform active:scale-95 cursor-pointer"
              style={{
                background:
                  'linear-gradient(90deg, #4285F4 0%, #EA4335 33%, #FBBC05 66%, #34A853 100%)',
              }}
            >
              <span className="inline-flex items-center gap-2 rounded-full bg-white hover:bg-[#FFFDF7] px-5 py-2.5 text-sm font-heading font-extrabold text-[#341F23] tracking-tight">
                <Star className="w-4 h-4 text-[#FBBC05] fill-[#FBBC05] shrink-0" />
                <span>Dejar mi opinión</span>
              </span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  // ── CÁLCULO DE LOS 4 ESTADOS DEL PEDIDO ──
  // 1- Aprobado, 2- Empacado, 3- En camino, 4- Entregado
  const isWaitingApproval = order.status === 'sin_pagar';
  const isStep1Approved = !isWaitingApproval; // pendiente, listo, en_preparacion, en_camino, entregado
  const isStep2Ready =
    Boolean(order.prepared) ||
    order.status === 'listo' ||
    order.status === 'en_camino' ||
    order.status === 'entregado';
  const isStep3EnCamino = order.status === 'en_camino' || order.status === 'entregado';
  const isStep4Delivered = order.status === 'entregado';

  const currentStepTitle = isStep3EnCamino
    ? 'Tu pedido va en camino'
    : isStep2Ready
    ? 'Tu pedido ya fue empacado'
    : isStep1Approved
    ? 'Pedido aprobado'
    : 'Verificando tu pago...';

  const currentStepSubtitle = isStep3EnCamino
    ? 'El repartidor ya salió hacia tu ubicación con tu pedido.'
    : isStep2Ready
    ? 'Tu pedido está empacado y listo para salir a ruta.'
    : isStep1Approved
    ? 'Hemos confirmado tu pedido y lo estamos preparando.'
    : 'En breve nuestro equipo aprobará tu pago y verás el avance en tiempo real.';

  // El check que sigue (próximo paso) aparece más grande
  const nextStepNum = !isStep1Approved
    ? 1
    : !isStep2Ready
    ? 2
    : !isStep3EnCamino
    ? 3
    : !isStep4Delivered
    ? 4
    : null;

  const stepsList = [
    {
      num: 1,
      label: 'Aprobado',
      done: isStep1Approved,
      isNext: nextStepNum === 1,
    },
    {
      num: 2,
      label: 'Empacado',
      done: isStep2Ready,
      isNext: nextStepNum === 2,
    },
    {
      num: 3,
      label: 'En camino',
      done: isStep3EnCamino,
      isNext: nextStepNum === 3,
    },
    {
      num: 4,
      label: 'Entregado',
      done: isStep4Delivered,
      isNext: nextStepNum === 4,
    },
  ];

  const driverWhatsAppPhone = formatPhoneForWhatsApp(driver?.phone || store?.whatsapp_phone || '584221013580');
  const driverWaUrl = driverWhatsAppPhone
    ? `https://wa.me/${driverWhatsAppPhone}?text=${encodeURIComponent(
        `Hola ${driver?.name || ''}, te escribo por mi pedido de Lubo's Tiramisú.`
      )}`
    : null;

  return (
    <div className="min-h-dvh bg-[#FBF6CA] text-[#341F23] font-sans flex flex-col pb-10">
      {/* ── BARRA FIJA SUPERIOR CON DEGRADADO MARFIL BLUR DE ARRIBA PARA ABAJO ── */}
      <header className="sticky top-0 z-40 relative px-5 sm:px-7 pt-[max(0.65rem,env(safe-area-inset-top))] pb-3.5">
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

        <div className="max-w-md mx-auto flex items-center justify-between gap-2">
          <img
            src="/logo.svg"
            alt="Lubo's Tiramisú"
            className="h-7 sm:h-8 w-auto object-contain shrink-0"
          />

          <a
            href="https://g.page/r/CSKqQa-tZmdjECE/review"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="btn-google-review-header"
            className="inline-flex items-center rounded-full p-[2px] shadow-xs transition-transform active:scale-95 shrink-0 cursor-pointer"
            style={{
              background:
                'linear-gradient(90deg, #4285F4 0%, #EA4335 33%, #FBBC05 66%, #34A853 100%)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#FFFDF7] px-3 py-1 text-[11px] font-heading font-extrabold text-[#341F23] tracking-tight">
              <Star className="w-3.5 h-3.5 text-[#FBBC05] fill-[#FBBC05] shrink-0" />
              <span>dejar mi opinión</span>
            </span>
          </a>
        </div>
      </header>

      {/* ── CONTENIDO PRINCIPAL PENSADO PARA CELULAR (MÁS ESPACIO A LOS LADOS) ── */}
      <main className="flex-1 max-w-md w-full mx-auto px-5 sm:px-7 pt-2 space-y-5">
        {/* ── 1. CUADRO UNIFICADO: MAPA ARRIBA (SIN ESPACIOS A LOS LADOS) + REPARTIDOR ABAJO ── */}
        <section
          className="bg-[#FFFEE8] rounded-3xl border-[1.5px] border-[#501122]/30 overflow-hidden shadow-sm"
          data-testid="tracking-map-and-driver-card"
        >
          {/* Parte superior: Mapa sin espacios laterales */}
          <div className="w-full" data-testid="tracking-map-section">
            {geoState === 'granted' && viewerCoords ? (
              <TrackingLiveMap
                storeCoords={store}
                deliveryCoords={
                  typeof order.lat === 'number' && typeof order.lng === 'number'
                    ? { lat: order.lat, lng: order.lng }
                    : null
                }
                driver={driver}
                driverCoords={liveDriverCoords}
                isEnCamino={isStep3EnCamino}
                viewerCoords={viewerCoords}
                priorStops={trackingData?.prior_stops || []}
              />
            ) : geoState === 'blocked' ? (
              /* Estado bloqueado: Compartir ubicación es obligatorio por seguridad del repartidor */
              <div
                className="w-full min-h-[320px] sm:min-h-[380px] bg-[#FFF0F3] px-5 py-7 flex flex-col items-center justify-center text-center space-y-3.5"
                data-testid="tracking-geo-blocked-message"
              >
                <div className="h-11 w-11 rounded-2xl bg-[#E11D48] text-white flex items-center justify-center shadow-sm shrink-0">
                  <ShieldAlert className="h-6 w-6" />
                </div>

                <div className="space-y-1 max-w-xs">
                  <h3 className="font-heading font-black text-sm sm:text-base text-[#9F1239] leading-snug">
                    Ubicación requerida
                  </h3>
                  <p className="text-xs text-[#9F1239]/90 font-medium leading-relaxed">
                    Por seguridad mutua de nuestro repartidor y de tu entrega, es obligatorio compartir tu ubicación para ver el seguimiento en vivo.
                  </p>
                </div>

                {/* Acciones: Abrir en Google Chrome + Copiar link + Reintentar */}
                <div className="w-full max-w-xs flex flex-col items-center gap-2 pt-1">
                  <a
                    href={chromeUrl}
                    data-testid="btn-open-chrome"
                    className="w-full py-2.5 px-4 rounded-full bg-[#501122] hover:bg-[#3D0C19] text-[#FBF6CA] font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95 cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" fill="#EA4335" />
                      <path d="M12 2C15.86 2 19.18 4.19 20.84 7.42L12 12H2.05C2.65 6.42 7.04 2 12 2Z" fill="#EA4335" />
                      <path d="M21.95 12C21.95 14.16 21.26 16.16 20.08 17.8L12 12L15.65 5.68C19.34 6.88 21.95 10.36 21.95 12Z" fill="#FBBC05" />
                      <path d="M12 22C8.14 22 4.82 19.81 3.16 16.58L12 12L8.35 18.32C9.47 19.39 10.99 22 12 22Z" fill="#34A853" />
                      <circle cx="12" cy="12" r="5" fill="#FFFFFF" />
                      <circle cx="12" cy="12" r="3.8" fill="#4285F4" />
                    </svg>
                    <span>Abrir en Google Chrome</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard && typeof window !== 'undefined' && window.location.href) {
                        navigator.clipboard.writeText(window.location.href);
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2200);
                      }
                    }}
                    data-testid="btn-copy-link-chrome"
                    className="w-full py-2 px-4 rounded-full bg-white hover:bg-[#FFFDF2] border border-[#501122]/20 text-[#501122] font-bold text-xs inline-flex items-center justify-center gap-1.5 shadow-2xs transition-all active:scale-95 cursor-pointer"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#2E7D32]" />
                        <span className="text-[#2E7D32]">¡Link copiado! Pégalo en Chrome</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#501122]" />
                        <span>Copiar link para abrir en Chrome</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleRequestViewerLocation}
                    className="text-[11px] font-bold text-[#78686C] hover:text-[#501122] underline pt-1 cursor-pointer"
                  >
                    Volver a intentar en este navegador
                  </button>
                </div>
              </div>
            ) : (
              /* Estado inicial: fondo marfil en tono más claro que el fondo de la página mientras el usuario activa el mapa */
              <div
                className="w-full min-h-[320px] sm:min-h-[380px] bg-[#FFFDF2] px-5 py-7 flex flex-col items-center justify-center text-center space-y-3.5"
                data-testid="tracking-geo-prompt"
              >
                <div className="h-11 w-11 rounded-2xl bg-[#501122] text-[#FBF6CA] flex items-center justify-center shadow-md shrink-0">
                  <MapPin className="h-5 w-5 text-[#C27A29]" />
                </div>
                <div className="space-y-1 max-w-xs">
                  <h3 className="font-heading font-black text-base text-[#501122]">
                    Mapa de seguimiento en vivo
                  </h3>
                  <p className="text-xs text-[#78686C] font-medium leading-relaxed">
                    Comparte tu ubicación para ver la tienda, el punto de entrega y al repartidor en tiempo real.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRequestViewerLocation}
                  disabled={geoState === 'requesting'}
                  data-testid="btn-share-viewer-location"
                  className="px-5 py-2.5 rounded-full bg-[#501122] hover:bg-[#3D0C19] text-[#FBF6CA] font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 disabled:opacity-70 cursor-pointer"
                >
                  {geoState === 'requesting' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#C27A29]" />
                      <span>Verificando ubicación...</span>
                    </>
                  ) : (
                    <>
                      <Navigation className="h-4 w-4 text-[#C27A29]" />
                      <span>Ver ubicación del repartidor</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Parte inferior del mismo cuadro: Repartidor */}
          <div
            className="px-4 py-3.5 bg-[#FFFEE8] border-t border-[#501122]/20"
            data-testid="tracking-driver-card"
          >
            {driver ? (
              <div className="flex items-center justify-between gap-3">
                {/* Izquierda: Foto en círculo + al lado nombre y burbuja */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className="w-12 h-12 rounded-full overflow-hidden border-[2.5px] shadow-xs bg-white flex items-center justify-center shrink-0"
                    style={{ borderColor: driver.color || '#501122' }}
                  >
                    {driver.photo_url ? (
                      <img
                        src={driver.photo_url}
                        alt={driver.name}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="font-heading font-black text-base text-[#501122] uppercase">
                        {(driver.name || 'R')[0]}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex flex-col items-start gap-1">
                    <h2 className="font-heading font-black text-base text-[#501122] truncate max-w-full leading-tight">
                      {driver.name}
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold tracking-wide ${
                        isStep3EnCamino
                          ? 'bg-[#2E7D32]/15 text-[#1E5622] border border-[#2E7D32]/30'
                          : 'bg-[#501122]/10 text-[#501122] border border-[#501122]/20'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isStep3EnCamino ? 'bg-[#2E7D32] animate-pulse' : 'bg-[#501122]'
                        }`}
                      />
                      {isStep3EnCamino ? 'Repartidor en camino' : 'Repartidor asignado'}
                    </span>
                  </div>
                </div>

                {/* Derecha: Botón de solo icono a WhatsApp */}
                {driverWaUrl && (
                  <a
                    href={driverWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Escribir al repartidor por WhatsApp"
                    title="Escribir al repartidor por WhatsApp"
                    data-testid="btn-contact-driver-whatsapp"
                    className="w-11 h-11 rounded-full bg-[#25D366] hover:bg-[#20BF5B] active:bg-[#1DA851] text-white flex items-center justify-center shadow-sm transition-all active:scale-95 shrink-0 cursor-pointer"
                  >
                    <MessageCircle className="h-5 w-5 text-white fill-white/15" />
                  </a>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-full bg-[#501122]/10 text-[#501122] flex items-center justify-center shrink-0 border border-[#501122]/15">
                    <Truck className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex flex-col items-start gap-1">
                    <h2 className="font-heading font-extrabold text-sm text-[#501122] leading-tight">
                      Asignando repartidor...
                    </h2>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#501122]/8 text-[#78686C] text-[10px] font-bold">
                      Pronto verás quién lleva tu pedido
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── CUADRO FUERA DE HORARIO EN RASTREO (JUSTO ABAJO DEL MAPA) ── */}
        {!scheduleStatus.isOpen && order.status !== 'entregado' && order.status !== 'cancelado' && closedNotice && (
          <div
            className="w-full rounded-3xl bg-[#5E3A0B] border border-[#8C5712] p-4 sm:p-5 shadow-xs text-[#FFFEE8] transition-all"
            data-testid="after-hours-tracking-notice"
          >
            <div className="flex items-start sm:items-center gap-3">
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-2xl bg-[#7D4D0F] text-[#FDE047] border border-[#9D6317] flex items-center justify-center shrink-0 shadow-xs">
                <Clock className="h-4.5 w-4.5 sm:h-5 sm:w-5 stroke-[2.2]" />
              </div>
              <div className="space-y-0.5 min-w-0 flex-1">
                <h4 className="font-heading font-extrabold text-xs sm:text-sm text-[#FDE047] leading-snug">
                  {closedNotice.title}
                </h4>
                <p className="text-xs sm:text-sm font-bold text-[#FFFEE8] leading-tight">
                  {closedNotice.description}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ── 2. ESTATUS DEL PEDIDO (SIN CUADRO, TÍTULO Y DESCRIPCIÓN JUSTIFICADOS A LA IZQUIERDA, CHECKS DE EXTREMO A EXTREMO) ── */}
        <section
          className="w-full space-y-4"
          data-testid="tracking-status-card"
        >
          {/* Título y descripción justificados a la izquierda */}
          <div className="text-left space-y-1">
            <h1 className="font-heading font-black text-lg sm:text-xl text-[#501122] leading-tight">
              {currentStepTitle}
            </h1>
            <p className="text-xs text-[#78686C] font-medium leading-relaxed">
              {currentStepSubtitle}
            </p>
          </div>

          {/* Línea de estatus: completamente de izquierda a derecha sin espacios laterales */}
          <div className="pt-1 pb-0.5 w-full" data-testid="tracking-status-stepper">
            <div className="flex items-center justify-between w-full">
              {stepsList.map((st, idx) => {
                const nextStep = stepsList[idx + 1];
                const isConnectorDone = st.done && nextStep?.done;
                return (
                  <div
                    key={st.num}
                    className={`flex items-center ${idx < stepsList.length - 1 ? 'flex-1' : ''}`}
                  >
                    {/* Círculo con Check (todos del mismo tamaño w-7 h-7) */}
                    <div className="relative flex items-center justify-center shrink-0">
                      {st.isNext && (
                        <span
                          className="absolute inset-0 rounded-full border-2 border-[#501122]/40 animate-ping pointer-events-none"
                          style={{ animationDuration: '1.8s' }}
                        />
                      )}
                      <div
                        data-testid={`tracking-step-check-${st.num}`}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-all duration-300 ${
                          st.done
                            ? 'bg-[#2E7D32] border-2 border-[#2E7D32] text-white shadow-2xs'
                            : st.isNext
                            ? 'bg-transparent border-2 border-[#501122] text-[#501122] animate-pulse'
                            : 'bg-transparent border-2 border-[#501122]/20 text-[#501122]/25'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                    </div>

                    {/* Línea punteada hacia el siguiente check */}
                    {idx < stepsList.length - 1 && (
                      <div className="flex-1 mx-1.5 sm:mx-2 flex items-center">
                        <div
                          className={`w-full border-b-[2.5px] border-dotted transition-colors duration-300 ${
                            isConnectorDone
                              ? 'border-[#2E7D32]'
                              : st.done
                              ? 'border-[#501122]/60'
                              : 'border-[#501122]/20'
                          }`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Fila de burbujas abajo nombrando cada paso, alineadas de extremo a extremo */}
            <div className="flex items-center justify-between w-full mt-2">
              {stepsList.map((st, idx) => (
                <div
                  key={st.num}
                  className={`flex ${
                    idx === 0
                      ? 'justify-start'
                      : idx === stepsList.length - 1
                      ? 'justify-end'
                      : 'justify-center'
                  }`}
                >
                  <span
                    className={`inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[10px] font-heading font-extrabold tracking-tight whitespace-nowrap transition-all ${
                      st.done
                        ? 'bg-[#2E7D32]/15 text-[#1E5622] border border-[#2E7D32]/30'
                        : st.isNext
                        ? 'bg-transparent text-[#501122] border border-[#501122] animate-pulse'
                        : 'bg-[#501122]/8 text-[#78686C]'
                    }`}
                  >
                    {st.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Si el pedido es programado */}
          {order.scheduled_for && (
            <div className="rounded-2xl bg-[#5E3A0B] border border-[#8C5712] px-3.5 py-2.5 flex items-center gap-3 text-left">
              <div className="h-8 w-8 rounded-xl bg-[#7D4D0F] text-[#FDE047] flex items-center justify-center shrink-0">
                <Clock className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold text-[#FDE047] uppercase tracking-wider">
                  Entrega programada
                </p>
                <p className="text-xs font-extrabold text-[#FFFEE8]">
                  {new Date(order.scheduled_for).toLocaleString('es-VE', {
                    timeZone: 'America/Caracas',
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* ── LÍNEA DIVISORIA LUEGO DE LOS CHECKS ── */}
        <hr className="border-t border-[#501122]/15 my-1" />

        {/* ── 3. CONTENIDO DEL PEDIDO SIN CUADRO EXTERIOR; CADA PORCIÓN EN SU CUADRO CON FOTO 3:2 SIN ESPACIOS ALREDEDOR ── */}
        <section
          className="w-full space-y-2.5"
          data-testid="tracking-order-items"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-heading font-black text-base text-[#501122] text-left">
              Contenido de tu pedido
            </h2>
            <span className="text-xs font-extrabold text-[#78686C]">
              {(order.items || []).reduce((acc, i) => acc + (i.quantity || 0), 0)} porciones
            </span>
          </div>

          <div className="space-y-2">
            {(order.items || []).map((item, idx) => (
              <div
                key={item.id || idx}
                className="bg-[#FFFEE8] rounded-2xl border border-[#501122]/15 overflow-hidden shadow-2xs flex items-stretch justify-between"
                data-testid={`tracking-portion-card-${idx}`}
              >
                {/* Izquierda: Foto con proporción 3:2 igual que en la página de ventas, sin espacios alrededor */}
                {item.image ? (
                  <div className="relative w-24 sm:w-28 aspect-[3/2] shrink-0 overflow-hidden bg-[#F5EEB8]/50">
                    <img
                      src={item.image}
                      alt={item.flavor_name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center block"
                    />
                  </div>
                ) : (
                  <div className="w-24 sm:w-28 aspect-[3/2] bg-[#501122]/10 text-[#501122] flex items-center justify-center font-heading font-black text-sm shrink-0">
                    {item.quantity}x
                  </div>
                )}

                {/* Derecha: Nombre de la porción y badge x1 */}
                <div className="flex-1 min-w-0 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <p className="font-heading font-extrabold text-sm text-[#341F23] truncate leading-snug text-left">
                    {item.flavor_name}
                  </p>

                  <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-[#501122] text-[#FBF6CA] font-heading font-black text-xs shrink-0">
                    x{item.quantity}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {(order.velitas || order.receiver_name) && (
            <div className="pt-1 flex flex-wrap gap-2">
              {order.velitas && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#C27A29]/15 text-[#8C5712] text-xs font-bold">
                  <Flame className="h-3.5 w-3.5" />
                  Incluye velitas de cumpleaños
                </span>
              )}
              {order.receiver_name && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#501122]/10 text-[#501122] text-xs font-bold">
                  <Gift className="h-3.5 w-3.5" />
                  Recibe: {order.receiver_name}
                </span>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
