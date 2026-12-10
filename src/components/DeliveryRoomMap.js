import { useState, useMemo, useCallback, useEffect } from 'react';
import { GoogleMap, Marker, OverlayViewF } from '@react-google-maps/api';
import { DEFAULT_CENTER, DEFAULT_ZOOM, MAP_STYLES } from '@/lib/mapsLoader';
import LubosStorePin from '@/components/LubosStorePin';
import { formatMapScheduleLabel } from '@/lib/scheduleUtils';
import {
  deliveryColor,
  getOrderPinColor,
  getDistanceMeters,
  buildPinIcon,
  LiveDriverOverlay
} from '@/components/DeliveryMap';
import { useDriverLiveRoutes, useSmoothDriverLocations } from '@/lib/osrmRouting';

/**
 * Dedicated, optimized map for DeliveryRoomScreen.
 * - Auto-frames all active orders, central store, and live delivery drivers with 450px left margin for orders panel.
 * - Isolated strictly to DeliveryRoomScreen so it has zero impact on other screens.
 */
export default function DeliveryRoomMap({
  orders = [],
  centralPoint,
  deliveryLocations = [],
  viewMode = 'dynamic',
  staticZoom = DEFAULT_ZOOM,
}) {
  const [mapInstance, setMapInstance] = useState(null);
  const [now, setNow] = useState(Date.now());

  // Refresh driver expiration only when needed (zero periodic polling)
  useEffect(() => {
    const updateNow = () => setNow(Date.now());
    window.addEventListener('lubos:tab_visible', updateNow);
    return () => {
      window.removeEventListener('lubos:tab_visible', updateNow);
    };
  }, []);

  useEffect(() => {
    const currentMs = Date.now();
    setNow(currentMs);
    let nextExpiry = Infinity;
    for (const d of deliveryLocations || []) {
      if (!d?.updated_at) continue;
      const t = new Date(d.updated_at).getTime();
      if (isNaN(t)) continue;
      const threeMin = t + 3 * 60 * 1000;
      const fiveMin = t + 5 * 60 * 1000;
      if (threeMin > currentMs && threeMin < nextExpiry) nextExpiry = threeMin;
      if (fiveMin > currentMs && fiveMin < nextExpiry) nextExpiry = fiveMin;
    }
    if (nextExpiry === Infinity) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(500, nextExpiry - currentMs + 250));
    return () => clearTimeout(timer);
  }, [deliveryLocations]);

  const hasCentral = centralPoint && typeof centralPoint.lat === 'number' && typeof centralPoint.lng === 'number';

  const getCentralOffset = useCallback((w, h) => ({ x: -(w / 2), y: -h }), []);
  const getLabelOffset = useCallback((w, h) => ({ x: -(w / 2), y: -(h + 38) }), []);

  // Filter valid order coordinates
  const orderPoints = useMemo(() => {
    return (orders || [])
      .filter(o => typeof o.lat === 'number' && typeof o.lng === 'number')
      .map(o => {
        let scheduleLabel = null;
        if (o.scheduled_for) {
          try {
            scheduleLabel = formatMapScheduleLabel(o.scheduled_for);
          } catch (_) { /* ignore */ }
        }
        return { ...o, scheduleLabel };
      });
  }, [orders]);

  // Active drivers seen in last 5 minutes (matches backend server threshold)
  const activeDrivers = useMemo(() => {
    return (deliveryLocations || []).filter(d => {
      if (typeof d.lat !== 'number' || typeof d.lng !== 'number') return false;
      if (d.updated_at) {
        const updatedMs = new Date(d.updated_at).getTime();
        const fiveMinutesAgo = now - 5 * 60 * 1000;
        if (updatedMs < fiveMinutesAgo) return false;
      }
      return true;
    });
  }, [deliveryLocations, now]);

  // Smoothly interpolated driver coordinates for fluid marker movement & route trimming
  const smoothActiveDrivers = useSmoothDriverLocations(activeDrivers);

  // Set of driver IDs that currently have at least one order actively "en_camino"
  const enCaminoDriverIds = useMemo(() => {
    const ids = new Set();
    for (const o of orderPoints) {
      if (o && o.delivery_id != null && !o.wait_for_notice && o.status === 'en_camino') {
        ids.add(String(o.delivery_id));
      }
    }
    return ids;
  }, [orderPoints]);

  // Split drivers: at store (< 50m & no order "en_camino") vs on road / en_camino
  const { driversAtStore, roadDriverMarkers } = useMemo(() => {
    const storeDrivers = [];
    const onRoadDrivers = [];

    for (const d of smoothActiveDrivers) {
      const hasOrderEnCamino = d?.delivery_id != null && enCaminoDriverIds.has(String(d.delivery_id));
      const atStore =
        !hasOrderEnCamino &&
        hasCentral &&
        getDistanceMeters(centralPoint.lat, centralPoint.lng, d.lat, d.lng) < 50;
      if (atStore) {
        storeDrivers.push(d);
      } else {
        onRoadDrivers.push(d);
      }
    }

    const markers = [];
    const usedPositions = [];
    const COLLISION_RADIUS_METERS = 25;

    for (const d of onRoadDrivers) {
      let pixelOffsetX = 0;
      let pixelOffsetY = 0;

      for (const prev of usedPositions) {
        const dist = getDistanceMeters(d.lat, d.lng, prev.lat, prev.lng);
        if (dist < COLLISION_RADIUS_METERS) {
          const count = prev.count || 1;
          const angle = (count * (2 * Math.PI / 6));
          const offsetDist = 24 * Math.ceil(count / 6);
          pixelOffsetX = Math.cos(angle) * offsetDist;
          pixelOffsetY = Math.sin(angle) * offsetDist;
          prev.count = count + 1;
          break;
        }
      }

      usedPositions.push({ lat: d.lat, lng: d.lng, count: 1 });
      markers.push({
        driver: d,
        position: { lat: d.lat, lng: d.lng },
        pixelOffsetX,
        pixelOffsetY,
      });
    }

    return { driversAtStore: storeDrivers, roadDrivers: onRoadDrivers, roadDriverMarkers: markers };
  }, [smoothActiveDrivers, hasCentral, centralPoint, enCaminoDriverIds]);

  // Trazar en tiempo real las rutas OSRM ($0.00) de cada delivery hacia su pedido con el color del delivery (incluso cuando sale desde la tienda)
  useDriverLiveRoutes({
    mapInstance,
    roadDrivers: smoothActiveDrivers,
    orderPoints,
    resolveColor: deliveryColor,
    enabled: true,
    fallbackOrigin: hasCentral ? centralPoint : null,
    allKnownDrivers: deliveryLocations,
  });

  // Stack labels for nearby orders
  const labelGroups = useMemo(() => {
    const map = new Map();
    for (const o of orderPoints) {
      const key = `${o.lat.toFixed(3)}|${o.lng.toFixed(3)}`;
      if (!map.has(key)) map.set(key, { lat: o.lat, lng: o.lng, items: [] });
      map.get(key).items.push(o);
    }
    return Array.from(map.values());
  }, [orderPoints]);

  // Compute a stable points fingerprint so fitBounds only triggers when geographical points actually change
  const pointsFingerprint = useMemo(() => {
    const parts = [];
    if (hasCentral) parts.push(`CP:${centralPoint.lat.toFixed(5)},${centralPoint.lng.toFixed(5)}`);
    for (const o of orderPoints) parts.push(`O:${o.id}:${o.lat.toFixed(5)},${o.lng.toFixed(5)}`);
    for (const d of activeDrivers) parts.push(`D:${d.delivery_id}:${d.lat.toFixed(5)},${d.lng.toFixed(5)}`);
    return parts.join(';');
  }, [hasCentral, centralPoint, orderPoints, activeDrivers]);

  // Handle map initial load
  const handleMapLoad = useCallback((m) => {
    const initial = hasCentral ? { lat: centralPoint.lat, lng: centralPoint.lng } : DEFAULT_CENTER;
    m.setCenter(initial);
    m.setZoom(DEFAULT_ZOOM);
    setMapInstance(m);
  }, [hasCentral, centralPoint]);

  // Auto-fit framing or static Maracay overview effect
  useEffect(() => {
    if (!mapInstance || !window.google?.maps) return;

    // ── 1. STATIC MARACAY OVERVIEW ──
    if (viewMode === 'static') {
      const maracayCenter = DEFAULT_CENTER;
      mapInstance.panTo(maracayCenter);
      mapInstance.setZoom(staticZoom);
      return;
    }

    // ── 2. DYNAMIC / ADAPTIVE BOUNDS (ORDERS & DRIVERS) ──
    const pts = [];
    if (hasCentral) pts.push({ lat: centralPoint.lat, lng: centralPoint.lng });
    for (const o of orderPoints) pts.push({ lat: o.lat, lng: o.lng });
    for (const d of activeDrivers) pts.push({ lat: d.lat, lng: d.lng });

    if (pts.length === 0) {
      const initial = hasCentral ? { lat: centralPoint.lat, lng: centralPoint.lng } : DEFAULT_CENTER;
      mapInstance.panTo(initial);
      mapInstance.setZoom(DEFAULT_ZOOM);
      return;
    }

    if (pts.length === 1) {
      mapInstance.panTo(pts[0]);
      mapInstance.setZoom(15);
      return;
    }

    try {
      const bounds = new window.google.maps.LatLngBounds();
      pts.forEach(p => bounds.extend(p));
      // Margin: 450px on left leaves full room for floating orders list; 60px padding on other sides
      mapInstance.fitBounds(bounds, { top: 60, bottom: 60, left: 450, right: 60 });
    } catch { /* ignore */ }
  }, [mapInstance, viewMode, staticZoom, pointsFingerprint, hasCentral, centralPoint, orderPoints, activeDrivers]);

  const mapOptions = useMemo(() => ({
    styles: MAP_STYLES,
    streetViewControl: false,
    mapTypeControl: false,
    fullscreenControl: false,
    gestureHandling: 'none',
    draggable: false,
    zoomControl: false,
    scrollwheel: false,
    disableDoubleClickZoom: true,
    keyboardShortcuts: false,
    clickableIcons: false,
  }), []);

  return (
    <div className="relative w-full h-full">
      <GoogleMap
        mapContainerStyle={{ width: '100%', height: '100%' }}
        zoom={DEFAULT_ZOOM}
        onLoad={handleMapLoad}
        options={mapOptions}
      >
        {/* Central Store Marker */}
        {hasCentral && (
          <OverlayViewF
            position={{ lat: centralPoint.lat, lng: centralPoint.lng }}
            mapPaneName="overlayMouseTarget"
            getPixelPositionOffset={getCentralOffset}
          >
            <div className="flex flex-col items-center pointer-events-none" data-testid="map-central-point">
              {driversAtStore.length > 0 && (
                <div
                  className="mb-1 pointer-events-auto flex items-center gap-1.5 bg-[#1F1517]/90 backdrop-blur-xs border border-white/20 px-2 py-0.5 rounded-full shadow-lg"
                  title={`Repartidores en tienda: ${driversAtStore.map(d => d.name || 'Delivery').join(', ')}`}
                >
                  <div className="flex items-center -space-x-1">
                    {driversAtStore.map((d) => {
                      const isInactive = d.updated_at ? (now - new Date(d.updated_at).getTime() > 3 * 60 * 1000) : false;
                      const color = isInactive ? '#9CA3AF' : (d.color || deliveryColor(d.delivery_id));
                      return (
                        <span
                          key={`store-dot-${d.delivery_id}`}
                          className={`block w-3.5 h-3.5 rounded-full border-2 border-white shadow-xs transition-transform hover:scale-125 ${isInactive ? 'opacity-70 grayscale' : ''}`}
                          style={{ backgroundColor: color }}
                          title={`${d.name || 'Delivery'} ${isInactive ? '(Sin señal)' : '(En tienda)'}`}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[9px] font-extrabold text-amber-300 uppercase tracking-wider whitespace-nowrap">
                    {driversAtStore.length} en tienda
                  </span>
                </div>
              )}

              <LubosStorePin />
            </div>
          </OverlayViewF>
        )}

        {/* Order Pins */}
        {orderPoints.map(o => {
          const isWaitNotice = !!o.wait_for_notice;
          const color = getOrderPinColor(o, deliveryLocations);
          const opacity = isWaitNotice ? 0.6 : 1;
          const icon = window.google ? buildPinIcon(color, opacity) : null;
          return (
            <Marker
              key={o.id}
              position={{ lat: o.lat, lng: o.lng }}
              icon={icon}
              title={`${o.customer_name} - ${o.order_number}${isWaitNotice ? ' - Esperar aviso' : o.scheduleLabel ? ' - ' + o.scheduleLabel : ''}`}
            />
          );
        })}

        {/* Order Labels Floating Over Markers */}
        {labelGroups.map((g, gi) => (
          <OverlayViewF
            key={`g-${gi}`}
            position={{ lat: g.lat, lng: g.lng }}
            mapPaneName="overlayMouseTarget"
            getPixelPositionOffset={getLabelOffset}
          >
            <div className="flex flex-col gap-0.5 items-center pointer-events-none">
              {g.items.map(o => {
                const isWaitNotice = !!o.wait_for_notice;
                const color = getOrderPinColor(o, deliveryLocations);
                return (
                  <div
                    key={o.id}
                    className={`rounded-xl bg-[#1F1517]/95 text-white whitespace-nowrap shadow-md border px-2 py-0.5 flex flex-col items-center leading-tight ${isWaitNotice ? 'opacity-70 grayscale border-gray-400' : ''}`}
                    style={{ borderColor: color }}
                    title={o.order_number}
                  >
                    <span className="text-[10px] font-semibold">{o.customer_name}</span>
                    {isWaitNotice ? (
                      <span className="text-[9px] font-bold text-gray-300 uppercase tracking-wider">esperar aviso</span>
                    ) : o.scheduleLabel ? (
                      <span className="text-[9px] font-bold text-[#FFD68A]">{o.scheduleLabel}</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </OverlayViewF>
        ))}

        {/* Live Delivery Driver Overlays */}
        {roadDriverMarkers.map(({ driver: d, position, pixelOffsetX, pixelOffsetY }) => {
          const isInactive = d.updated_at ? (now - new Date(d.updated_at).getTime() > 3 * 60 * 1000) : false;
          const color = isInactive ? '#9CA3AF' : (d.color || deliveryColor(d.delivery_id));
          return (
            <LiveDriverOverlay
              key={`dloc-${d.delivery_id}`}
              d={d}
              position={position}
              pixelOffsetX={pixelOffsetX}
              pixelOffsetY={pixelOffsetY}
              color={color}
              isInactive={isInactive}
            />
          );
        })}
      </GoogleMap>
    </div>
  );
}
