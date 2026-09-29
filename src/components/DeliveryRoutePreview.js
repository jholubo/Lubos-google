import React, { useState, useEffect, useCallback, useRef } from 'react';
import { GoogleMap, Polyline, OverlayViewF } from '@react-google-maps/api';
import { SafeMapsLoader, MAP_STYLES, DEFAULT_CENTER } from '@/lib/mapsLoader';
import { MapPin, Loader2, Truck, Home, Navigation, Plus, Minus } from 'lucide-react';
import { formatUSD } from '@/lib/api';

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
  zoneExplanation = '',
}) {
  const [mapInstance, setMapInstance] = useState(null);
  const [routePath, setRoutePath] = useState(null);
  const [routeDistanceText, setRouteDistanceText] = useState(null);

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

  // Directions routing calculation
  useEffect(() => {
    if (!destLat || !destLng) {
      setRoutePath(null);
      setRouteDistanceText(null);
      if (mapInstance) {
        mapInstance.setCenter({ lat: Number(origLat), lng: Number(origLng) });
        mapInstance.setZoom(14);
      }
      return;
    }

    const origPos = { lat: Number(origLat), lng: Number(origLng) };
    const destPos = { lat: Number(destLat), lng: Number(destLng) };
    const straightLine = [origPos, destPos];

    let isCancelled = false;

    if (typeof window !== 'undefined' && window.google?.maps?.DirectionsService) {
      const directionsService = new window.google.maps.DirectionsService();

      directionsService.route(
        {
          origin: origPos,
          destination: destPos,
          travelMode: window.google.maps.TravelMode.DRIVING,
        },
        (result, status) => {
          if (isCancelled) return;

          if (status === window.google.maps.DirectionsStatus.OK && result?.routes?.[0]?.overview_path) {
            const path = result.routes[0].overview_path.map((pt) => ({
              lat: pt.lat(),
              lng: pt.lng(),
            }));
            setRoutePath(path);

            const leg = result.routes[0].legs?.[0];
            if (leg?.distance?.text) setRouteDistanceText(leg.distance.text);

            fitRouteBounds(path);
            setTimeout(() => {
              if (!isCancelled) fitRouteBounds(path);
            }, 150);
          } else {
            setRoutePath(straightLine);
            fitRouteBounds(straightLine);
            setTimeout(() => {
              if (!isCancelled) fitRouteBounds(straightLine);
            }, 150);
          }
        }
      );
    } else {
      setRoutePath(straightLine);
      fitRouteBounds(straightLine);
    }

    return () => {
      isCancelled = true;
    };
  }, [origLat, origLng, destLat, destLng, mapInstance, fitRouteBounds]);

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

  return (
    <div className="bg-[#FAF7F2] rounded-3xl border border-[#501122]/15 overflow-hidden shadow-xs transition-all duration-300">
      {/* ── MAP CONTAINER ── */}
      <div className="relative w-full h-[300px] sm:h-[360px] md:h-[390px] bg-[#EFE7DD] overflow-hidden">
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
              getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -(h / 2) })}
            >
              <div className="flex flex-col items-center pointer-events-none select-none">
                <div className="relative">
                  <div className="absolute inset-0 rounded-full bg-[#501122]/25 animate-ping" />
                  <div className="relative w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-br from-[#7A1A33] to-[#501122] border-2 border-white shadow-[0_3px_10px_rgba(80,17,34,0.4)] flex items-center justify-center">
                    <Home className="h-3.5 w-3.5 text-white" strokeWidth={2.4} fill="white" />
                  </div>
                </div>
                <span className="mt-0.5 px-1.5 py-0.2 rounded-full bg-[#501122] text-white text-[7.5px] font-bold uppercase tracking-wider shadow-md whitespace-nowrap">
                  Tienda
                </span>
              </div>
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

            {/* Polyline Route */}
            {hasDestination && routePath && (
              <Polyline
                path={routePath}
                options={{
                  strokeColor: '#501122',
                  strokeWeight: 4,
                  strokeOpacity: 0.92,
                }}
              />
            )}
          </GoogleMap>
        </div>

        {/* ── OVERLAY POR DEFECTO EN BLUR CON LOS 2 BOTONES ── */}
        {!hasDestination && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-4 bg-black/10 backdrop-blur-[1px]">
            <div className="bg-[#FFFEE8]/95 backdrop-blur-md border border-[#501122]/20 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xl text-center max-w-sm w-full space-y-3 animate-in fade-in zoom-in-95 duration-200">
              <span className="text-xs sm:text-sm font-bold text-[#501122] block leading-snug">
                Indica tu ubicación para calcular el recorrido y costo:
              </span>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={onUseGps}
                  disabled={locatingGps}
                  className="flex-1 flex items-center justify-center gap-2 py-3 px-3.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white font-bold text-xs sm:text-sm transition-all shadow-md active:scale-98 disabled:opacity-70 cursor-pointer"
                >
                  {locatingGps ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#C27A29]" />
                  ) : (
                    <Navigation className="h-4 w-4 text-[#C27A29]" />
                  )}
                  <span>{locatingGps ? 'Obteniendo GPS...' : 'Usar mi ubicación actual'}</span>
                </button>

                <button
                  type="button"
                  onClick={onChooseOtherLocation || onAdjust}
                  className="flex-1 flex items-center justify-center gap-2 py-3 px-3.5 rounded-full bg-[#FFFEE8] hover:bg-[#F5EEB8] border border-[#501122]/20 text-[#501122] font-bold text-xs sm:text-sm transition-all shadow-2xs active:scale-98 cursor-pointer"
                >
                  <MapPin className="h-4 w-4 text-[#501122]" />
                  <span>Usar otra ubicación</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── BURBUJA FLOTANTE DEL RECORRIDO ARRIBA CENTRADO ── */}
        {hasDestination && (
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
            {zoneExplanation && (
              <span className="text-[10px] text-[#78686C] block mt-0.5 truncate max-w-xs">
                {zoneExplanation}
              </span>
            )}
          </div>

          {/* Botón de acción: Cambiar ubicación */}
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
