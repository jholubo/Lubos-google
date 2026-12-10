import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import {
  initAuth,
  googleSignIn,
  silentRefreshGoogleToken,
  logoutGoogle,
  getAccessToken,
  getStoredAccessToken,
  getStoredGoogleUser,
  getStoredTokenTimestamp,
  isWithinVenezuelaOperatingHours,
} from '@/lib/googleAuth';
import { syncGmailPayments } from '@/lib/gmailService';
import api from '@/lib/api';

const GoogleAuthContext = createContext(null);

export function GoogleAuthProvider({ children }) {
  const [googleUser, setGoogleUser] = useState(() => getStoredGoogleUser());
  const [accessToken, setAccessToken] = useState(() => getStoredAccessToken());
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState(null);
  // Shared global status from server: { connected, status, email, admin_name, last_sync_at }
  const [sharedServerStatus, setSharedServerStatus] = useState(null);
  // Connection status for UI indicators: 'connected', 'disconnected', 'error', 'connecting'
  const [connectionStatus, setConnectionStatus] = useState(() => {
    const token = getStoredAccessToken();
    const user = getStoredGoogleUser();
    return (token && user) ? 'connected' : 'disconnected';
  });
  const refreshIntervalRef = useRef(null);

  // Helper to publish connection state to backend so ALL panels/users stay synchronized in real time
  const notifyServerStatus = useCallback(async (statusData) => {
    try {
      await api.post('/pagomovil/status', statusData);
    } catch (e) {
      // Best-effort push to server
      console.warn('Could not report central pagomovil status to server:', e);
    }
  }, []);

  // Hydrate central status from bootstrap payload (or fallback on non-bootstrap staff routes)
  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    if (!token) return;

    const path = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
    const isPublicOrRoom =
      path === '/' ||
      path === '/lubos' ||
      path.startsWith('/lubos/') ||
      path === '/pedir' ||
      path === '/ordenar' ||
      path.startsWith('/mapaentregas') ||
      path.startsWith('/mapa-entregas') ||
      path.startsWith('/salaentregas');
    if (isPublicOrRoom) return;

    const applyStatus = (statusObj) => {
      if (!statusObj) return;
      setSharedServerStatus(statusObj);
      const hasLocal = Boolean(getStoredAccessToken() && getStoredGoogleUser());
      if (!hasLocal) {
        setConnectionStatus(statusObj.status || (statusObj.connected ? 'connected' : 'disconnected'));
      }
    };

    const onBootstrap = (e) => {
      if (e.detail?.pagomovil?.status) {
        applyStatus(e.detail.pagomovil.status);
      }
    };
    window.addEventListener('lubos:bootstrap-ready', onBootstrap);
    return () => window.removeEventListener('lubos:bootstrap-ready', onBootstrap);
  }, []);

  // Listen to SSE / broadcast events for central status changes (propagated instantly from whichever admin connects/disconnects)
  useEffect(() => {
    const handleStatusChanged = (e) => {
      const serverData = e.detail;
      if (!serverData) return;
      setSharedServerStatus(serverData);
      
      const hasLocal = Boolean(accessToken && googleUser);
      // If we are not the local connected client, update connectionStatus from server broadcast
      if (!hasLocal) {
        setConnectionStatus(serverData.status || (serverData.connected ? 'connected' : 'disconnected'));
      }
    };

    window.addEventListener('lubos:pagomovil_status_changed', handleStatusChanged);
    return () => {
      window.removeEventListener('lubos:pagomovil_status_changed', handleStatusChanged);
    };
  }, [accessToken, googleUser]);

  // Initialize Firebase Auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setAccessToken(token);
        setConnectionStatus('connected');
        notifyServerStatus({
          connected: true,
          status: 'connected',
          email: user?.email || 'jhonnylubo9@gmail.com',
        });
      },
      () => {
        // Keep stored session if available unless explicitly logged out
        const storedToken = getStoredAccessToken();
        const storedUser = getStoredGoogleUser();
        if (!storedToken) {
          setGoogleUser(null);
          setAccessToken(null);
          // If server says connected, respect server status
          setConnectionStatus(prev => sharedServerStatus?.connected ? 'connected' : 'disconnected');
        } else {
          setGoogleUser(storedUser);
          setAccessToken(storedToken);
          setConnectionStatus('connected');
        }
      }
    );
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [notifyServerStatus, sharedServerStatus?.connected]);

  // Automatic popup refreshes are completely disabled because Google Apps Script
  // now handles the notifications automatically 24/7 without needing browser popups.
  // We keep attemptSilentTokenRefresh as a passive non-intrusive fallback only if invoked manually.
  const attemptSilentTokenRefresh = useCallback(async (_force = false) => {
    return null;
  }, []);

  const syncPayments = useCallback(async (tokenOverride = null, silent = false) => {
    let token = tokenOverride || accessToken || getStoredAccessToken();
    if (!token) {
      // Check if server is marked connected
      if (!sharedServerStatus?.connected) {
        setConnectionStatus('disconnected');
      }
      if (!silent) toast.error('Conecta tu cuenta de Gmail primero');
      return;
    }

    setIsSyncing(true);
    try {
      const result = await syncGmailPayments(token);
      setLastSyncTime(new Date());
      setConnectionStatus('connected');
      notifyServerStatus({
        connected: true,
        status: 'connected',
        email: googleUser?.email || 'jhonnylubo9@gmail.com',
        last_sync_at: new Date().toISOString(),
      });

      if (!silent && result?.inserted > 0) {
        toast.success(
          result.inserted === 1
            ? '¡1 nuevo pago móvil detectado en Gmail!'
            : `¡${result.inserted} nuevos pagos móviles detectados en Gmail!`
        );
      } else if (!silent) {
        toast.info('Bandeja de Gmail al día (sin nuevos pagos pendientes)');
      }
      return result;
    } catch (err) {
      console.error('Error sincronizando Gmail:', err);
      if (err?.status === 401) {
        // Attempt silent refresh before giving up
        const newToken = await attemptSilentTokenRefresh(true);
        if (newToken) {
          try {
            const retryRes = await syncGmailPayments(newToken);
            setLastSyncTime(new Date());
            setConnectionStatus('connected');
            notifyServerStatus({
              connected: true,
              status: 'connected',
              email: googleUser?.email || 'jhonnylubo9@gmail.com',
              last_sync_at: new Date().toISOString(),
            });
            return retryRes;
          } catch (retryErr) {
            console.warn('Retry with refreshed token failed:', retryErr);
            setConnectionStatus('error');
            notifyServerStatus({ connected: false, status: 'error' });
          }
        } else {
          setConnectionStatus('error');
          notifyServerStatus({ connected: false, status: 'error' });
        }

        if (!silent) {
          toast.error('Sesión de Google expirada. Por favor vuelve a conectar Gmail');
          await logoutGoogle();
          setAccessToken(null);
          setGoogleUser(null);
          setConnectionStatus('disconnected');
          notifyServerStatus({ connected: false, status: 'disconnected', email: null });
        }
      } else {
        setConnectionStatus('error');
        notifyServerStatus({ connected: false, status: 'error' });
        if (!silent) {
          toast.error('No se pudo sincronizar Gmail');
        }
      }
    } finally {
      setIsSyncing(false);
    }
  }, [accessToken, attemptSilentTokenRefresh, googleUser, notifyServerStatus, sharedServerStatus?.connected]);

  // Initial one-time silent check when local accessToken is active (zero background polling; real-time arrives via CloudMailin webhook + SSE)
  useEffect(() => {
    if (refreshIntervalRef.current) {
      clearInterval(refreshIntervalRef.current);
      refreshIntervalRef.current = null;
    }
    if (!accessToken) return;

    syncPayments(accessToken, true);
  }, [accessToken, syncPayments]);

  const connectGoogle = async () => {
    setIsLoggingIn(true);
    setConnectionStatus('connecting');
    try {
      const res = await googleSignIn();
      if (res?.accessToken) {
        setGoogleUser(res.user);
        setAccessToken(res.accessToken);
        setConnectionStatus('connected');
        toast.success(`Gmail conectado (${res.user.email})`);
        notifyServerStatus({
          connected: true,
          status: 'connected',
          email: res.user.email,
        });
        syncPayments(res.accessToken, false);
      }
    } catch (err) {
      console.error('Error conectando Google:', err);
      const fallbackStatus = (sharedServerStatus?.connected || accessToken) ? 'error' : 'disconnected';
      setConnectionStatus(fallbackStatus);
      if (err?.code !== 'auth/popup-closed-by-user') {
        toast.error('No se pudo conectar la cuenta de Google');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const disconnectGoogle = async () => {
    try {
      await logoutGoogle();
      setGoogleUser(null);
      setAccessToken(null);
      setConnectionStatus('disconnected');
      notifyServerStatus({
        connected: false,
        status: 'disconnected',
        email: null,
      });
      toast.info('Gmail desconectado');
    } catch (err) {
      console.error('Error desconectando Google:', err);
    }
  };

  // Effective unified connection state: true if either this client or the centralized server is connected
  const effectiveIsConnected = Boolean(
    (accessToken && googleUser && connectionStatus === 'connected') ||
    (sharedServerStatus?.connected && sharedServerStatus?.status === 'connected')
  );

  const effectiveConnectionStatus = (function() {
    if (accessToken && googleUser) {
      return connectionStatus;
    }
    if (sharedServerStatus?.status) {
      return sharedServerStatus.status;
    }
    return sharedServerStatus?.connected ? 'connected' : 'disconnected';
  })();

  const effectiveEmail = googleUser?.email || sharedServerStatus?.email || (effectiveIsConnected ? 'jhonnylubo9@gmail.com' : null);

  return (
    <GoogleAuthContext.Provider
      value={{
        googleUser,
        accessToken,
        isConnected: effectiveIsConnected,
        connectionStatus: effectiveConnectionStatus, // 'connected' | 'disconnected' | 'error' | 'connecting'
        sharedServerStatus,
        effectiveEmail,
        isSyncing,
        isLoggingIn,
        lastSyncTime,
        connectGoogle,
        disconnectGoogle,
        syncPayments,
        attemptSilentTokenRefresh,
      }}
    >
      {children}
    </GoogleAuthContext.Provider>
  );
}

export function useGoogleAuth() {
  const context = useContext(GoogleAuthContext);
  if (!context) {
    throw new Error('useGoogleAuth must be used within a GoogleAuthProvider');
  }
  return context;
}
