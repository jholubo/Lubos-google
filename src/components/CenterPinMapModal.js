import React, { useState, useRef, useCallback, useMemo } from 'react';
import { GoogleMap, OverlayViewF } from '@react-google-maps/api';
import { SafeMapsLoader, DEFAULT_CENTER, DEFAULT_ZOOM, MAP_STYLES } from '@/lib/mapsLoader';
import { Navigation, Loader2, Check, X, Plus, Minus, MapPin } from 'lucide-react';
import LubosStorePin from '@/components/LubosStorePin';
import { toast } from 'sonner';

const mapContainerStyle = {
  width: '100%',
  height: '100%',
};

const mapOptions = {
  styles: MAP_STYLES,
  disableDefaultUI: false,
  zoomControl: false, // Using custom curved compact controls (+ / -)
  streetViewControl: false,
  mapTypeControl: false,
  fullscreenControl: false,
  gestureHandling: 'greedy', // easy touch panning on mobile
};

function CenterPinMapInner({ initialCoords, centralPoint, onConfirm, onClose }) {
  // Stable initial coordinate calculation so GoogleMap center prop doesn't recreate each render
  const initialPos = useMemo(() => {
    if (initialCoords?.lat && initialCoords?.lng) {
      return { lat: Number(initialCoords.lat), lng: Number(initialCoords.lng) };
    }
    if (centralPoint?.lat && centralPoint?.lng) {
      return { lat: Number(centralPoint.lat), lng: Number(centralPoint.lng) };
    }
    return DEFAULT_CENTER;
  }, [initialCoords, centralPoint]);

  // Keep a stable ref so react-google-maps never resets center on re-render during dragging
  const initialCenterRef = useRef(initialPos);

  const [currentCenter, setCurrentCenter] = useState(initialPos);
  const [hasMovedPin, setHasMovedPin] = useState(false);
  const [locating, setLocating] = useState(false);
  const mapRef = useRef(null);

  // Update current center coordinates when map stops moving
  const handleIdle = useCallback(() => {
    if (mapRef.current) {
      const center = mapRef.current.getCenter();
      if (center) {
        const nextCoords = { lat: center.lat(), lng: center.lng() };
        setCurrentCenter(prev => {
          if (!prev || Math.abs(prev.lat - nextCoords.lat) > 0.000001 || Math.abs(prev.lng - nextCoords.lng) > 0.000001) {
            return nextCoords;
          }
          return prev;
        });

        // Si las coordenadas difieren del centro inicial, registrar que se movió el puntero
        const init = initialCenterRef.current;
        if (init && (Math.abs(init.lat - nextCoords.lat) > 0.00015 || Math.abs(init.lng - nextCoords.lng) > 0.00015)) {
          setHasMovedPin(true);
        }
      }
    }
  }, []);

  // Clicking anywhere on map also moves the pin there
  const handleMapClick = useCallback((e) => {
    if (e?.latLng && mapRef.current) {
      const target = { lat: e.latLng.lat(), lng: e.latLng.lng() };
      mapRef.current.panTo(target);
      setCurrentCenter(target);
      setHasMovedPin(true);
    }
  }, []);

  const handleCenterOnGps = useCallback(() => {
    if (!navigator.geolocation) {
      toast.error('Tu navegador no soporta geolocalización');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCurrentCenter(userPos);
        setHasMovedPin(true);
        if (mapRef.current) {
          mapRef.current.panTo(userPos);
          mapRef.current.setZoom(16);
        }
        toast.success('Ubicación GPS fijada en el mapa');
      },
      (err) => {
        setLocating(false);
        console.warn('Geolocation error:', err);
        toast.error('No pudimos acceder a tu GPS. Por favor arrastra el mapa manualmente.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, []);

  const handleSave = () => {
    if (!hasMovedPin) {
      toast.error('Por favor mueve el mapa para indicar tu dirección exacta.');
      return;
    }
    let finalCoords = currentCenter;
    if (mapRef.current) {
      const center = mapRef.current.getCenter();
      if (center) {
        finalCoords = { lat: center.lat(), lng: center.lng() };
      }
    }
    if (finalCoords?.lat && finalCoords?.lng) {
      onConfirm(finalCoords);
    }
  };

  return (
    <div className="relative flex flex-col h-full w-full bg-[#FFFEE8]">
      {/* Map Area - fills top cleanly without bulky title bar */}
      <div className="relative flex-1 w-full overflow-hidden bg-[#F5EEB8]/40">
        <GoogleMap
          mapContainerStyle={mapContainerStyle}
          center={initialCenterRef.current}
          zoom={DEFAULT_ZOOM + 1}
          options={mapOptions}
          onLoad={(map) => {
            mapRef.current = map;
          }}
          onIdle={handleIdle}
          onDragStart={() => setHasMovedPin(true)}
          onDragEnd={handleIdle}
          onClick={handleMapClick}
        >
          {/* Store Pin for context - Pin con la L de Lubos */}
          {centralPoint?.lat && centralPoint?.lng && (
            <OverlayViewF
              position={{ lat: Number(centralPoint.lat), lng: Number(centralPoint.lng) }}
              mapPaneName="overlayMouseTarget"
              getPixelPositionOffset={(w, h) => ({ x: -(w / 2), y: -h })}
            >
              <LubosStorePin />
            </OverlayViewF>
          )}
        </GoogleMap>

        {/* Botones de zoom (+ / -) pequeños y con esquinas curvas */}
        <div className="absolute bottom-3 right-3 z-20 flex flex-col gap-1 select-none">
          <button
            type="button"
            onClick={() => mapRef.current && mapRef.current.setZoom((mapRef.current.getZoom() || 14) + 1)}
            className="w-6.5 h-6.5 rounded-lg bg-[#FFFEE8]/95 hover:bg-[#FFFEE8] text-[#501122] border border-[#501122]/20 shadow-sm flex items-center justify-center transition-all active:scale-90 cursor-pointer"
            title="Acercar"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current && mapRef.current.setZoom((mapRef.current.getZoom() || 14) - 1)}
            className="w-6.5 h-6.5 rounded-lg bg-[#FFFEE8]/95 hover:bg-[#FFFEE8] text-[#501122] border border-[#501122]/20 shadow-sm flex items-center justify-center transition-all active:scale-90 cursor-pointer"
            title="Alejar"
          >
            <Minus className="w-3 h-3" />
          </button>
        </div>

        {/* Floating Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 left-3.5 z-30 h-9 w-9 rounded-full bg-[#FFFEE8] hover:bg-[#F5EEB8] text-[#501122] flex items-center justify-center shadow-lg border border-[#501122]/20 transition-all active:scale-95 cursor-pointer"
          title="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Floating GPS shortcut */}
        <button
          type="button"
          onClick={handleCenterOnGps}
          disabled={locating}
          className="absolute top-3.5 right-3.5 z-30 flex items-center gap-1.5 bg-[#FFFEE8] hover:bg-[#F5EEB8] text-[#501122] px-3.5 py-2 rounded-full text-xs font-bold shadow-lg border border-[#501122]/20 transition-all active:scale-95 cursor-pointer"
        >
          {locating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C27A29]" />
          ) : (
            <Navigation className="h-3.5 w-3.5 text-[#C27A29]" />
          )}
          <span>{locating ? 'Obteniendo GPS...' : 'Usar mi ubicación actual'}</span>
        </button>

        {/* ── FIXED CENTER PIN CURSOR ── */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-full pointer-events-none z-30 flex flex-col items-center select-none">
          {/* Callout Badge */}
          {hasMovedPin ? (
            <div className="bg-[#501122] text-white text-[11px] font-extrabold px-3 py-1 rounded-full shadow-lg whitespace-nowrap mb-1 border border-[#C27A29] flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-[#FDE047] shrink-0" />
              <span>Entregar aquí</span>
            </div>
          ) : (
            <div className="bg-[#501122] text-white text-[11px] font-extrabold px-3 py-1 rounded-full shadow-lg whitespace-nowrap mb-1 border border-[#FDE047]/80 flex items-center gap-1.5 animate-bounce ring-2 ring-[#FDE047]/30">
              <MapPin className="h-3.5 w-3.5 text-[#FDE047] shrink-0" />
              <span>Mueve el mapa para fijar tu entrega</span>
            </div>
          )}
          {/* Pin Icon */}
          <div className="relative">
            <svg
              className={`w-10 h-10 drop-shadow-xl transition-colors duration-200 ${hasMovedPin ? 'text-[#501122]' : 'text-[#741932]'}`}
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" />
            </svg>
            <div className="absolute top-2.5 left-3.5 h-3 w-3 rounded-full bg-white" />
          </div>
          {/* Shadow Dot */}
          <div className="w-3.5 h-1.5 bg-black/45 rounded-full blur-[1px] -mt-1 scale-90" />
        </div>
      </div>

      {/* Bottom Confirmation Bar */}
      <div className="bg-[#FFFEE8] border-t border-[#501122]/15 px-4 py-3 shrink-0 flex items-center justify-between gap-3 shadow-lg">
        <div className="text-xs text-[#78686C] text-left min-w-0">
          {hasMovedPin ? (
            <>
              <span className="font-semibold text-[#501122] block text-[11px]">
                Coordenadas:
              </span>
              <span className="font-mono text-[10.5px] truncate block text-[#501122]/80">
                {currentCenter?.lat?.toFixed(5)}, {currentCenter?.lng?.toFixed(5)}
              </span>
            </>
          ) : (
            <div className="flex items-center gap-1.5 text-[#B45309]">
              <span className="inline-block h-2 w-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
              <span className="text-[11.5px] sm:text-xs font-bold leading-tight">
                Ubica tu dirección en el mapa
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 sm:px-5 py-2 rounded-full border border-[#501122]/20 text-[#501122] font-bold text-xs hover:bg-[#F5EEB8] transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!hasMovedPin}
            data-testid="btn-confirm-map-location"
            className={`flex items-center justify-center gap-1.5 font-bold text-xs sm:text-sm px-5 sm:px-6 py-2 rounded-full transition-all ${
              hasMovedPin
                ? 'bg-[#501122] hover:bg-[#3F0D1B] text-white shadow-md active:scale-95 cursor-pointer'
                : 'bg-neutral-300 text-neutral-500 border border-neutral-300 shadow-none cursor-not-allowed opacity-90'
            }`}
          >
            <Check className={`h-4 w-4 ${hasMovedPin ? 'text-[#C27A29]' : 'text-neutral-400'}`} />
            <span>Continuar</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CenterPinMapModal({ isOpen, onClose, initialCoords, centralPoint, onConfirm }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#FFFEE8] w-full max-w-2xl h-[85vh] sm:h-[80vh] rounded-[2rem] shadow-2xl border border-[#501122]/20 flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        <SafeMapsLoader>
          {({ isLoaded }) => (
            isLoaded ? (
              <CenterPinMapInner
                initialCoords={initialCoords}
                centralPoint={centralPoint}
                onConfirm={(coords) => {
                  onConfirm(coords);
                  onClose();
                }}
                onClose={onClose}
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-full gap-3 text-[#501122]">
                <Loader2 className="h-8 w-8 animate-spin text-[#C27A29]" />
                <span className="font-heading font-bold text-sm">Cargando mapa interactivo...</span>
              </div>
            )
          )}
        </SafeMapsLoader>
      </div>
    </div>
  );
}
