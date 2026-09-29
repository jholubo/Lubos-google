import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleMap, Marker } from '@react-google-maps/api';
import { SafeMapsLoader, DEFAULT_CENTER, DEFAULT_ZOOM, MAP_STYLES } from '@/lib/mapsLoader';
import { MapPin, Navigation, Loader2, RefreshCw } from 'lucide-react';

const mapContainerStyle = {
  width: '100%',
  height: '100%',
  borderRadius: '1rem',
};

const mapOptions = {
  styles: MAP_STYLES,
  disableDefaultUI: false,
  zoomControl: true,
  streetViewControl: false,
  mapTypeControl: false,
  fullscreenControl: false,
};

function PickerInner({ isLoaded, value, onChange, centralPoint }) {
  const defaultPos = value?.lat && value?.lng
    ? { lat: Number(value.lat), lng: Number(value.lng) }
    : (centralPoint?.lat && centralPoint?.lng ? { lat: centralPoint.lat, lng: centralPoint.lng } : DEFAULT_CENTER);

  const [markerPos, setMarkerPos] = useState(defaultPos);
  const [mapCenter, setMapCenter] = useState(defaultPos);
  const [locating, setLocating] = useState(false);
  const mapRef = useRef(null);

  useEffect(() => {
    if (value?.lat && value?.lng) {
      const pos = { lat: Number(value.lat), lng: Number(value.lng) };
      setMarkerPos(pos);
    }
  }, [value?.lat, value?.lng]);

  const handleMarkerDragEnd = useCallback((e) => {
    if (!e || !e.latLng) return;
    const newPos = { lat: e.latLng.lat(), lng: e.latLng.lng() };
    setMarkerPos(newPos);
    onChange && onChange(newPos);
  }, [onChange]);

  const handleMapClick = useCallback((e) => {
    if (!e || !e.latLng) return;
    const newPos = { lat: e.latLng.lat(), lng: e.latLng.lng() };
    setMarkerPos(newPos);
    onChange && onChange(newPos);
  }, [onChange]);

  const handleGetCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      alert('Tu navegador no soporta geolocalización. Puedes arrastrar el pin manualmente.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setMarkerPos(userPos);
        setMapCenter(userPos);
        onChange && onChange(userPos);
        if (mapRef.current) {
          mapRef.current.panTo(userPos);
          mapRef.current.setZoom(16);
        }
      },
      (err) => {
        setLocating(false);
        console.warn('Geolocation error:', err);
        alert('No pudimos acceder a tu ubicación GPS. Por favor arrastra el pin en el mapa hacia tu dirección.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [onChange]);

  return (
    <div className="relative w-full h-[260px] sm:h-[320px] rounded-2xl overflow-hidden border border-[#501122]/15 bg-[#F6EFE9] shadow-inner">
      {!isLoaded ? (
        <div className="flex flex-col items-center justify-center h-full gap-2 text-[#501122]">
          <Loader2 className="h-6 w-6 animate-spin text-[#C27A29]" />
          <span className="text-xs font-semibold">Cargando mapa...</span>
        </div>
      ) : (
        <>
          <GoogleMap
            mapContainerStyle={mapContainerStyle}
            center={mapCenter}
            zoom={DEFAULT_ZOOM}
            options={mapOptions}
            onClick={handleMapClick}
            onLoad={(map) => { mapRef.current = map; }}
          >
            {/* Store Central Pin */}
            {centralPoint?.lat && centralPoint?.lng && (
              <Marker
                position={{ lat: centralPoint.lat, lng: centralPoint.lng }}
                title="Lubo's Tiramisú (Tienda)"
                icon={{
                  url: 'https://maps.google.com/mapfiles/kml/pal2/icon2.png',
                  scaledSize: typeof window !== 'undefined' && window.google?.maps ? new window.google.maps.Size(26, 26) : undefined,
                }}
              />
            )}

            {/* Draggable Customer Delivery Pin */}
            {markerPos && (
              <Marker
                position={markerPos}
                draggable={true}
                onDragEnd={handleMarkerDragEnd}
                title="Tu ubicación de entrega (Arrastra para mover)"
                animation={typeof window !== 'undefined' && window.google?.maps?.Animation ? window.google.maps.Animation.DROP : undefined}
              />
            )}
          </GoogleMap>

          {/* Quick GPS button */}
          <button
            type="button"
            onClick={handleGetCurrentLocation}
            disabled={locating}
            className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 bg-white hover:bg-[#FAF7F2] text-[#501122] px-3 py-1.5 rounded-full text-xs font-bold shadow-md border border-[#501122]/15 transition-all active:scale-95"
            title="Usar mi ubicación GPS actual"
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C27A29]" />
            ) : (
              <Navigation className="h-3.5 w-3.5 text-[#C27A29]" />
            )}
            <span>{locating ? 'Obteniendo GPS...' : 'Mi ubicación actual'}</span>
          </button>

          {/* Helper banner at bottom */}
          <div className="absolute bottom-2 left-2 right-2 z-10 pointer-events-none flex justify-center">
            <div className="bg-[#501122]/90 backdrop-blur-sm text-white px-3 py-1 rounded-full text-[11px] font-medium shadow flex items-center gap-1.5">
              <MapPin className="h-3 w-3 text-[#C27A29] shrink-0" />
              <span>Arrastra el pin o toca el mapa para indicar tu casa</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function CustomerLocationPicker(props) {
  return (
    <SafeMapsLoader>
      {({ isLoaded }) => <PickerInner isLoaded={isLoaded} {...props} />}
    </SafeMapsLoader>
  );
}
