import React, { useState, useEffect, useRef } from 'react';
import { useJsApiLoader } from '@react-google-maps/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';

// Shared loader config so the Google Maps script is loaded once across the app
export const GOOGLE_MAPS_LIBRARIES = ['geometry'];
export const BUILD_TIME_KEY =
  (typeof process !== 'undefined' && process.env && (process.env.REACT_APP_GOOGLE_MAPS_KEY || process.env.GOOGLE_MAPS_KEY)) ||
  (typeof import.meta !== 'undefined' && import.meta.env && (import.meta.env.VITE_GOOGLE_MAPS_KEY || import.meta.env.REACT_APP_GOOGLE_MAPS_KEY)) ||
  '';

// Maracay, Aragua, Venezuela
export const DEFAULT_CENTER = { lat: 10.2469, lng: -67.5958 };
export const DEFAULT_ZOOM = 13;

export const MAP_STYLES = [
  { featureType: 'poi', stylers: [{ visibility: 'simplified' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

let isFetchingMapsKey = false;

// Preloads maps key & settings into internal storage at app startup
export function preloadGoogleMapsScript() {
  if (typeof window === 'undefined') return;
  if (window.google?.maps?.Map) return;

  if (!isFetchingMapsKey) {
    isFetchingMapsKey = true;
    fetch('/api/public/maps-key')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (data?.key) {
          setLocalCache('maps_key', data.key);
        }
      })
      .catch(() => {})
      .finally(() => {
        isFetchingMapsKey = false;
      });
  }
}

// Auto-run preload on import
preloadGoogleMapsScript();

function InternalLoader({ apiKey, children }) {
  const { isLoaded, loadError } = useJsApiLoader({
    id: 'lubos-google-maps',
    googleMapsApiKey: apiKey,
    libraries: GOOGLE_MAPS_LIBRARIES,
  });
  return children({ isLoaded, loadError });
}

export function SafeMapsLoader({ children }) {
  const cachedOrBuildKey = getLocalCache('maps_key') || BUILD_TIME_KEY || '';
  const [apiKey, setApiKey] = useState('');
  const [loadingKey, setLoadingKey] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const loadedExternallyRef = useRef(
    typeof window !== 'undefined' && Boolean(window.google?.maps?.Map)
  );

  useEffect(() => {
    if (window.google?.maps?.Map) {
      setLoadingKey(false);
      return;
    }

    let cancelled = false;
    fetch('/api/public/maps-key')
      .then(res => {
        if (!res.ok) throw new Error('Failed to fetch maps key');
        return res.json();
      })
      .then(data => {
        if (cancelled) return;
        if (data && data.key) {
          setLocalCache('maps_key', data.key);
          setApiKey(data.key);
        } else if (cachedOrBuildKey) {
          setApiKey(cachedOrBuildKey);
        } else {
          setFetchError(new Error('GOOGLE_MAPS_KEY_MISSING'));
        }
        setLoadingKey(false);
      })
      .catch(() => {
        if (cancelled) return;
        if (cachedOrBuildKey) {
          setApiKey(cachedOrBuildKey);
        } else {
          setFetchError(new Error('GOOGLE_MAPS_KEY_MISSING'));
        }
        setLoadingKey(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cachedOrBuildKey]);

  if (loadedExternallyRef.current) {
    return children({ isLoaded: true, loadError: null });
  }

  if (loadingKey && !apiKey) {
    return (
      <div className="flex items-center justify-center p-8 text-[#501122]/70 font-semibold text-sm">
        Cargando configuración de mapas...
      </div>
    );
  }

  const hasKey = Boolean(
    apiKey &&
    typeof apiKey === 'string' &&
    apiKey.trim() !== '' &&
    apiKey !== '""'
  );

  if (!hasKey) {
    return children({ isLoaded: false, loadError: fetchError || new Error('GOOGLE_MAPS_KEY_MISSING') });
  }

  return <InternalLoader apiKey={apiKey}>{children}</InternalLoader>;
}



