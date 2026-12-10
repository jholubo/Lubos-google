import React, { useState, useEffect, useCallback, useRef } from 'react';
import { GoogleMap, OverlayViewF } from '@react-google-maps/api';
import { SafeMapsLoader, MAP_STYLES, DEFAULT_CENTER } from '@/lib/mapsLoader';
import { MapPin, Loader2, Truck, Navigation, Plus, Minus, MessageCircle } from 'lucide-react';
import LubosStorePin from '@/components/LubosStorePin';
import { formatUSD } from '@/lib/api';
import { fetchOsrmRoute } from '@/lib/osrmRouting';

const mapContainerStyle = {
  width: '100%',
  height: '100%',
};

const mapOptions = {
  styles: MAP_STYLES,
  disableDefaultUI: true,
  zoomControl: false,
  streetViewControl: false,
  mapTypeControl: false,
  fullscreenControl: false,
  keyboardShortcuts: false,
  clickableIcons: false,
  gestureHandling: 'cooperative',
};

const CITY_PATTERNS = /^(Maracay|Turmero|Cagua|El Lim[oó]n|Palo Negro|Santa Cruz|Santa Cruz de Aragua|La Victoria|San Mateo|Villa de Cura|Mariara|San Joaqu[ií]n|Guacara|Valencia|Naguanagua|San Diego|Caracas|Los Teques|Charallave|La Encrucijada|Ocumare de la Costa|Colonia Tovar|Municipio\s+.+)$/i;
const STATE_PATTERNS = /^(Aragua|Estado Aragua|Carabobo|Estado Carabobo|Miranda|Estado Miranda|Distrito Capital|Gu[aá]rico|Estado Gu[aá]rico|La Guaira|Vargas)$/i;
const STREET_PATTERNS = /^(Av\.?|Avenida|Calle|C\.|Carrera|Vereda|Pasaje|Callej[oó]n|Prolongaci[oó]n|Autopista|Carretera|Transversal|Bulevar|Blvr\.?)\b/i;

function abbreviateUrb(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/\b(?:Urbanizaci[oó]n|Urb\.)\s+/gi, 'Urb ')
    .replace(/\bUrbanizaci[oó]n\b/gi, 'Urb');
}

function cleanMapsAddressClient(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let text = abbreviateUrb(raw.trim().replace(/\.+$/, ''));
  text = text.replace(/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,5}\b(?:\s+([^,]+))?\s*,?\s*/i, (_match, afterCode) => {
    if (afterCode && !CITY_PATTERNS.test(afterCode.trim()) && !STATE_PATTERNS.test(afterCode.trim())) {
      return `${afterCode.trim()}, `;
    }
    return '';
  });
  text = text.replace(/,\s*Venezuela\s*$/i, '');
  text = text.replace(/\b(\d{4})\b/g, '').replace(/\s{2,}/g, ' ');
  const parts = text
    .split(',')
    .map((p) => abbreviateUrb(p.trim().replace(/\.+$/, '')))
    .filter((p) => p && !/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,5}\b/i.test(p) && !/^(Unnamed Road|Carretera sin nombre|Venezuela)$/i.test(p));

  const deduped = [];
  for (const part of parts) {
    if (!deduped.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      deduped.push(part);
    }
  }

  const sectors = [];
  const streets = [];
  const cities = [];
  const states = [];
  for (const part of deduped) {
    if (STATE_PATTERNS.test(part)) states.push(part);
    else if (CITY_PATTERNS.test(part)) cities.push(part);
    else if (STREET_PATTERNS.test(part)) streets.push(part);
    else sectors.push(part);
  }
  const primaryArea = sectors.length > 0 ? sectors : streets;
  const ordered = [...primaryArea, ...cities].join(', ').trim();
  return ordered ? `${ordered}.` : '';
}

function DeliveryRoutePreviewInner({
  origin,
  destination,
  distanceKm,
  deliveryFee,
  bcvRate = 1,
  onAdjust,
  onUseGps,
  locatingGps = false,
  onChooseOtherLocation,
  loadingFee = false,
  isZoneBlocked = false,
  blockedZoneReason = '',
  onAddressResolved,
  whatsappPhone = '584221013580',
}) {
  const [mapInstance, setMapInstance] = useState(null);
  const [routePath, setRoutePath] = useState(null);
  const [routeDistanceText, setRouteDistanceText] = useState(null);
  const activeRoutePolyRef = useRef(null);

  const clearRoutePolyline = useCallback(() => {
    if (activeRoutePolyRef.current) {
      try { activeRoutePolyRef.current.setMap(null); } catch { /* ignore */ }
      activeRoutePolyRef.current = null;
    }
  }, []);

  const origLat = origin?.lat || DEFAULT_CENTER.lat;
  const origLng = origin?.lng || DEFAULT_CENTER.lng;
  const destLat = destination?.lat;
  const destLng = destination?.lng;

  const hasDestination = Boolean(destLat && destLng);

  // Initial center reference
  const initialCenterRef = useRef(
    hasDestination
      ? { lat: Number(destLat), lng: Number(destLng) }
      : { lat: Number(origLat), lng: Number(origLng) }
  );

  // Helper to fit bounds to show the complete route and markers
  const fitRouteBounds = useCallback((pathPoints) => {
    if (!mapInstance || !window.google?.maps?.LatLngBounds) return;
    if (!destLat || !destLng) return;

    try {
      const bounds = new window.google.maps.LatLngBounds();
      bounds.extend({ lat: Number(origLat), lng: Number(origLng) });
      bounds.extend({ lat: Number(destLat), lng: Number(destLng) });

      if (Array.isArray(pathPoints) && pathPoints.length > 0) {
        pathPoints.forEach((p) => bounds.extend(p));
      }

      const padding = { top: 65, bottom: 45, left: 45, right: 45 };
      mapInstance.fitBounds(bounds, padding);
    } catch (err) {
      console.warn('fitBounds error:', err);
    }
  }, [mapInstance, origLat, origLng, destLat, destLng]);

  // Directions routing calculation (OBLIGATORIAMENTE por carretera, NUNCA lineal)
  useEffect(() => {
    clearRoutePolyline();
    setRoutePath(null);

    // Si la zona está bloqueada, no trazar polilínea hacia zona restringida
    if (isZoneBlocked) {
      setRouteDistanceText(null);
      if (mapInstance && destLat && destLng) {
        mapInstance.setCenter({ lat: Number(destLat), lng: Number(destLng) });
        mapInstance.setZoom(14);
      }
      return;
    }

    if (!destLat || !destLng) {
      setRouteDistanceText(null);
      if (mapInstance) {
        mapInstance.setCenter({ lat: Number(origLat), lng: Number(origLng) });
        mapInstance.setZoom(14);
      }
      return;
    }

    const origPos = { lat: Number(origLat), lng: Number(origLng) };
    const destPos = { lat: Number(destLat), lng: Number(destLng) };

    let isCancelled = false;
    let retryTimer = null;

    const drawRoutePoly = (coords) => {
      clearRoutePolyline();
      if (isCancelled || !mapInstance || !window.google?.maps?.Polyline || !Array.isArray(coords) || coords.length < 2) {
        return;
      }
      activeRoutePolyRef.current = new window.google.maps.Polyline({
        path: coords,
        strokeColor: '#501122',
        strokeWeight: 4,
        strokeOpacity: 0.92,
        geodesic: true,
        clickable: false,
        map: mapInstance,
      });
    };

    // Consulta de ruta por carretera 100% gratuita con OSRM ($0.00, CERO llamadas a Google DirectionsService)
    const loadOsrmRoute = async (attempt = 1) => {
      if (isCancelled) return;
      const routeData = await fetchOsrmRoute(origPos.lat, origPos.lng, destPos.lat, destPos.lng);
      if (isCancelled) return;

      if (routeData && Array.isArray(routeData.points) && routeData.points.length >= 2) {
        setRoutePath(routeData.points);
        drawRoutePoly(routeData.points);
        if (routeData.distanceText) {
          setRouteDistanceText(routeData.distanceText);
        }
        fitRouteBounds(routeData.points);
        setTimeout(() => {
          if (!isCancelled) fitRouteBounds(routeData.points);
        }, 150);
      } else if (attempt < 3) {
        retryTimer = setTimeout(() => {
          if (!isCancelled) loadOsrmRoute(attempt + 1);
        }, 350);
      }
    };

    loadOsrmRoute(1);

    return () => {
      isCancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      clearRoutePolyline();
    };
  }, [origLat, origLng, destLat, destLng, isZoneBlocked, mapInstance, fitRouteBounds, clearRoutePolyline]);

  const onMapLoad = useCallback((map) => {
    setMapInstance(map);
    const initial = origLat && origLng ? { lat: Number(origLat), lng: Number(origLng) } : DEFAULT_CENTER;
    map.setCenter(initial);
    map.setZoom(14);
  }, [origLat, origLng]);

  const displayDistance = distanceKm !== null && distanceKm !== undefined
    ? `${distanceKm} km`
    : routeDistanceText || 'En tu zona';

  const feeUsd = typeof deliveryFee === 'number' ? deliveryFee : 0;
  const feeVes = Math.round(feeUsd * bcvRate);

  const cleanPhone = String(whatsappPhone || '584221013580').replace(/[^0-9]/g, '');
  const normalizedPhone = cleanPhone.startsWith('0')
    ? `58${cleanPhone.slice(1)}`
    : cleanPhone.startsWith('58')
    ? cleanPhone
    : `58${cleanPhone}`;

  const locationLink =
    destLat && destLng
      ? `https://maps.google.com/?q=${Number(destLat).toFixed(6)},${Number(destLng).toFixed(6)}`
      : '';

  const waBlockedMessage = locationLink
    ? `hola, estuve creando el pedido en la página web y mi zona está bloqueada.\n\neste es el link de la ubicación que marqué: ${locationLink}`
    : 'hola, estuve creando el pedido en la página web y mi zona está bloqueada.';

  const handleOpenWhatsApp = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const url = `https://wa.me/${normalizedPhone || '584221013580'}?text=${encodeURIComponent(waBlockedMessage)}`;
    try {
      const win = window.open(url, '_blank');
      if (!win || win.closed || typeof win.closed === 'undefined') {
        window.location.href = url;
      }
    } catch {
      window.location.href = url;
    }
  };

  return (
    <div className="bg-[#FAF7F2] rounded-3xl border border-[#501122]/15 overflow-hidden shadow-xs transition-all duration-300">
      {/* ── MAP CONTAINER ── */}
      <div className="relative w-full h-[300px] sm:h-[360px] md:h-[390px] bg-[#EFE7DD] overflow-hidden">
        {/* ── MENSAJE DE ZONA BLOQUEADA ENCIMA DEL MAPA (CENTRADO EN EL MAPA) ── */}
        {isZoneBlocked && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center p-3 sm:p-4 pointer-events-none"
            data-testid="blocked-zone-alert"
          >
            <div className="bg-[#FFF0F3] border-2 border-[#E11D48] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-5 max-w-[340px] sm:max-w-sm w-full flex flex-col items-center justify-center text-center pointer-events-auto animate-in fade-in zoom-in-95 duration-200">
              {/* Ícono arriba en el centro */}
              <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-[#E11D48] text-white flex items-center justify-center shrink-0 shadow-xs mb-2.5">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true">
                  <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                  <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                </svg>
              </div>

              {/* Textos alineados al centro */}
              <div className="space-y-1 w-full text-center">
                <h4 className="font-heading font-black text-sm sm:text-base text-[#9F1239] leading-snug">
                  No llegamos hasta esa zona.
                </h4>
                <p className="text-xs text-[#78686C] font-medium leading-relaxed max-w-[280px] mx-auto">
                  Escríbanos al whatsapp para nosotros consultar si algún delivery llega.
                </p>
              </div>

              {/* Botón centrado abajo */}
              <div className="mt-3 flex justify-center w-full">
                <button
                  type="button"
                  onClick={handleOpenWhatsApp}
                  data-testid="btn-blocked-zone-whatsapp"
                  className="px-4 py-2 sm:px-4.5 sm:py-2.5 rounded-full bg-[#25D366] hover:bg-[#20BF5B] active:bg-[#1DA851] text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95 cursor-pointer"
                >
                  <MessageCircle className="h-4 w-4 text-white" />
                  <span>Escríbenos al WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Map Canvas with blur transition when no destination is selected */}
        <div
          className={`w-full h-full transition-all duration-300 ${
            !hasDestination
              ? 'filter blur-[3.5px] scale-105 pointer-events-none select-none'
              : 'filter-none scale-100'
          }`}
        >
          <GoogleMap
            mapContainerStyle={mapContainerStyle}
            options={mapOptions}
            onLoad={onMapLoad}
          >
            {/* Store Marker (Lubo's Tiramisú) */}
            <OverlayViewF
              position={{ lat: Number(origLat), lng: Number(origLng) }}
              mapPaneName="overlayMouseTarget"
              getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -h })}
            >
              <LubosStorePin />
            </OverlayViewF>

            {/* Customer Destination Marker */}
            {hasDestination && (
              <OverlayViewF
                position={{ lat: Number(destLat), lng: Number(destLng) }}
                mapPaneName="overlayMouseTarget"
                getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -h })}
              >
                <div className="flex flex-col items-center pointer-events-none select-none">
                  <div className="bg-[#501122] text-white text-[9px] font-extrabold px-2 py-0.5 rounded-full shadow-md whitespace-nowrap mb-0.5 border border-[#C27A29]">
                    Entrega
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
          </GoogleMap>
        </div>

        {/* ── OVERLAY POR DEFECTO EN BLUR CON LOS 2 BOTONES ── */}
        {!hasDestination && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-4 sm:p-6 bg-black/10 backdrop-blur-[1.5px]">
            <div className="bg-[#FFFEE8]/95 backdrop-blur-md border border-[#501122]/20 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl text-center max-w-sm sm:max-w-lg md:max-w-xl w-full space-y-3.5 animate-in fade-in zoom-in-95 duration-200">
              <span className="text-xs sm:text-sm md:text-[15px] font-extrabold text-[#501122] block leading-snug">
                Indica tu ubicación para calcular el recorrido y costo:
              </span>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 sm:gap-3.5 pt-0.5">
                <button
                  type="button"
                  onClick={onUseGps}
                  disabled={locatingGps}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 sm:py-3 px-4 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white font-bold text-xs sm:text-sm transition-all shadow-md active:scale-98 disabled:opacity-70 cursor-pointer whitespace-nowrap"
                >
                  {locatingGps ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#C27A29] shrink-0" />
                  ) : (
                    <Navigation className="h-4 w-4 text-[#C27A29] shrink-0" />
                  )}
                  <span className="whitespace-nowrap">{locatingGps ? 'Obteniendo GPS...' : 'Usar mi ubicación actual'}</span>
                </button>

                <button
                  type="button"
                  onClick={onChooseOtherLocation || onAdjust}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 sm:py-3 px-4 rounded-full bg-[#FFFEE8] hover:bg-[#F5EEB8] border border-[#501122]/25 text-[#501122] font-bold text-xs sm:text-sm transition-all shadow-2xs active:scale-98 cursor-pointer whitespace-nowrap"
                >
                  <MapPin className="h-4 w-4 text-[#501122] shrink-0" />
                  <span className="whitespace-nowrap">Usar otra ubicación</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── BURBUJA FLOTANTE DEL RECORRIDO ARRIBA CENTRADO ── */}
        {hasDestination && !isZoneBlocked && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-10 select-none pointer-events-none whitespace-nowrap">
            <div className="bg-[#FFFEE8]/95 backdrop-blur-xs border border-[#501122]/20 shadow-md px-3 py-1.5 rounded-full flex items-center gap-2">
              <div className="w-5 h-5 rounded-full bg-[#501122]/10 flex items-center justify-center shrink-0">
                <Truck className="w-3 h-3 text-[#C27A29]" />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[9.5px] uppercase tracking-wider font-extrabold text-[#78686C]">
                  Recorrido:
                </span>
                <span className="font-heading font-black text-xs sm:text-sm text-[#501122]">
                  {displayDistance}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Zoom controls (+ / -) */}
        {hasDestination && (
          <div className="absolute bottom-2.5 right-2.5 z-10 flex flex-col gap-1 select-none">
            <button
              type="button"
              onClick={() => mapInstance && mapInstance.setZoom((mapInstance.getZoom() || 14) + 1)}
              className="w-6.5 h-6.5 rounded-lg bg-[#FFFEE8]/95 hover:bg-[#FFFEE8] text-[#501122] border border-[#501122]/20 shadow-sm flex items-center justify-center transition-all active:scale-90 cursor-pointer"
              title="Acercar"
            >
              <Plus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => mapInstance && mapInstance.setZoom((mapInstance.getZoom() || 14) - 1)}
              className="w-6.5 h-6.5 rounded-lg bg-[#FFFEE8]/95 hover:bg-[#FFFEE8] text-[#501122] border border-[#501122]/20 shadow-sm flex items-center justify-center transition-all active:scale-90 cursor-pointer"
              title="Alejar"
            >
              <Minus className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* ── METRICS BAR & BOTONES AL TENER UBICACIÓN FIJADA ── */}
      {hasDestination && (
        <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-[#FFFEE8] border-t border-[#501122]/15 flex flex-wrap items-center justify-between gap-3">
          {/* Costo de Delivery */}
          <div className="min-w-0">
            <span className="text-[9.5px] uppercase tracking-wider font-extrabold text-[#78686C] block leading-tight">
              Costo delivery
            </span>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              {loadingFee ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#78686C]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C27A29]" />
                  <span>Calculando tarifa...</span>
                </span>
              ) : isZoneBlocked ? (
                <span className="font-heading font-extrabold text-sm sm:text-base text-[#E11D48] tracking-tight">
                  No disponible
                </span>
              ) : (
                <>
                  <span className="font-heading font-black text-base sm:text-lg text-[#2E7D32] tracking-tight">
                    {formatUSD(feeUsd)}
                  </span>
                  <span className="font-extrabold text-sm sm:text-base text-[#C27A29]">
                    ({feeVes.toLocaleString('es-VE')} Bs)
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Botón de acción: Cambiar ubicación */}
          <div className="flex items-center gap-2 shrink-0">
            {(onAdjust || onChooseOtherLocation) && (
              <button
                type="button"
                onClick={onAdjust || onChooseOtherLocation}
                className="px-4 py-2 rounded-full bg-[#F5EEB8] hover:bg-[#EFE8B8] text-[#501122] border border-[#501122]/20 text-xs sm:text-sm font-bold transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer shrink-0 shadow-2xs"
              >
                <MapPin className="h-3.5 w-3.5 text-[#C27A29]" />
                <span>Cambiar ubicación</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function DeliveryRoutePreview(props) {
  return (
    <SafeMapsLoader>
      {({ isLoaded, loadError }) => {
        if (loadError) {
          return (
            <div className="p-3 bg-[#FFFEE8] rounded-2xl border border-amber-300 text-xs text-amber-900 flex items-center justify-between">
              <span>Ubicación GPS registrada ({props.distanceKm ?? 0} km). Costo: {formatUSD(props.deliveryFee || 0)}</span>
              {(props.onAdjust || props.onChooseOtherLocation) && (
                <button
                  type="button"
                  onClick={props.onAdjust || props.onChooseOtherLocation}
                  className="font-bold underline ml-2 cursor-pointer text-[#501122]"
                >
                  Cambiar ubicación
                </button>
              )}
            </div>
          );
        }

        if (!isLoaded) {
          return (
            <div className="w-full h-[300px] sm:h-[360px] md:h-[390px] rounded-3xl bg-[#FFFEE8] border border-[#501122]/15 flex flex-col items-center justify-center gap-2 text-xs text-[#78686C]">
              <Loader2 className="w-6 h-6 animate-spin text-[#C27A29]" />
              <span>Cargando mapa de entrega...</span>
            </div>
          );
        }

        return <DeliveryRoutePreviewInner {...props} />;
      }}
    </SafeMapsLoader>
  );
}
