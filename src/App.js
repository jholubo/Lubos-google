import { useEffect, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { GoogleAuthProvider } from '@/context/GoogleAuthContext';
import { NotificationProvider } from '@/hooks/useNotifications';
import { Toaster } from '@/components/ui/sonner';
import Layout from '@/components/Layout';
import LubosIntroCurtain from '@/components/LubosIntroCurtain';
import { initDataSync } from '@/lib/dataSync';
import { initBankLogosSync } from '@/lib/bankLogos';
import ErrorBoundary from '@/components/ErrorBoundary';
import '@/App.css';

function isDynamicImportFailure(err) {
  const msg = String(err?.message || err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Loading chunk') ||
    msg.includes('ChunkLoadError')
  );
}

function lazyWithRetry(importer, chunkKey) {
  return lazy(async () => {
    const delays = [400, 1000];
    let lastError;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const mod = await importer();
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.removeItem(`lubos:chunk-reload:${chunkKey}`);
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isDynamicImportFailure(err)) {
          throw err;
        }
        if (attempt < delays.length) {
          await new Promise((r) => setTimeout(r, delays[attempt]));
        }
      }
    }

    if (typeof window !== 'undefined' && window.sessionStorage) {
      const storageKey = `lubos:chunk-reload:${chunkKey}`;
      const lastReload = Number(window.sessionStorage.getItem(storageKey) || '0');
      if (Date.now() - lastReload > 15000) {
        window.sessionStorage.setItem(storageKey, String(Date.now()));
        window.location.reload();
        return new Promise(() => {});
      }
    }
    throw lastError;
  });
}

const LoginPage = lazyWithRetry(() => import('@/pages/LoginPage'), 'LoginPage');
const VendorDashboard = lazyWithRetry(() => import('@/pages/VendorDashboard'), 'VendorDashboard');
const DeliveryDashboard = lazyWithRetry(() => import('@/pages/DeliveryDashboard'), 'DeliveryDashboard');
const AdminDashboard = lazyWithRetry(() => import('@/pages/AdminDashboard'), 'AdminDashboard');
const MapView = lazyWithRetry(() => import('@/pages/MapView'), 'MapView');
const DeliveryRoomScreen = lazyWithRetry(() => import('@/pages/DeliveryRoomScreen'), 'DeliveryRoomScreen');
const OnlineOrderPage = lazyWithRetry(() => import('@/pages/OnlineOrderPage'), 'OnlineOrderPage');
const OrderTrackingPage = lazyWithRetry(() => import('@/pages/OrderTrackingPage'), 'OrderTrackingPage');

const roleRoutes = { admin: '/admin', operador: '/vendor', vendedor: '/vendor', delivery: '/delivery' };

function isCustomerStorePath(pathname = '') {
  const p = pathname.toLowerCase();
  return (
    p === '/' ||
    p === '/lubos' ||
    p.startsWith('/lubos/') ||
    p === '/pedir' ||
    p.startsWith('/pedir/') ||
    p === '/ordenar' ||
    p.startsWith('/ordenar/') ||
    p === '/rastreo' ||
    p.startsWith('/rastreo/') ||
    p === '/pedido' ||
    p.startsWith('/pedido/')
  );
}

function AppIntroCurtainManager() {
  const { loading } = useAuth();
  const location = useLocation();
  // OnlineOrderPage already manages its own LubosIntroCurtain tied to storeData + banners preload
  if (isCustomerStorePath(location.pathname)) {
    return null;
  }
  return <LubosIntroCurtain isReady={!loading} />;
}

function ProtectedRoute({ children, allowedRoles }) {
  const { user, loading } = useAuth();
  if (loading) return (
    <div className="min-h-screen bg-[#FBF6CA]" />
  );
  if (!user) return <Navigate to="/app" />;
  const effectiveRole = user.role === 'vendedor' ? 'operador' : user.role;
  const isAllowed = allowedRoles?.some(r => r === user.role || (r === 'operador' && user.role === 'vendedor') || (r === 'vendedor' && user.role === 'operador'));
  if (allowedRoles && !isAllowed) return <Navigate to={roleRoutes[user.role] || '/app'} />;
  return <Layout>{children}</Layout>;
}

function AppLoginRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#FBF6CA]" />
    );
  }
  if (user) {
    return <Navigate to={roleRoutes[user.role] || '/admin'} replace />;
  }
  return <LoginPage />;
}

function UnknownRouteFallback() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#FBF6CA]" />
    );
  }
  if (user && roleRoutes[user.role]) {
    return <Navigate to={roleRoutes[user.role]} replace />;
  }
  return <Navigate to="/" replace />;
}

function App() {
  useEffect(() => {
    const path = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
    if (!isCustomerStorePath(path)) {
      initDataSync();
    }
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <GoogleAuthProvider>
          <NotificationProvider>
            <BrowserRouter>
              <AppIntroCurtainManager />
              <Suspense fallback={<div className="min-h-screen bg-[#FBF6CA]" />}>
                <Routes>
                  {/* Tienda de ventas pública principal en "/" */}
                  <Route path="/" element={<OnlineOrderPage />} />

                  {/* Acceso y Login a la aplicación en "/app" (con alias "/login") */}
                  <Route path="/app" element={<AppLoginRoute />} />
                  <Route path="/login" element={<Navigate to="/app" replace />} />

                  {/* Paneles internos protegidos de la app */}
                  <Route path="/vendor" element={<ProtectedRoute allowedRoles={['operador', 'vendedor']}><VendorDashboard /></ProtectedRoute>} />
                  <Route path="/delivery" element={<ProtectedRoute allowedRoles={['delivery']}><DeliveryDashboard /></ProtectedRoute>} />
                  <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />
                  <Route path="/map-view" element={<ProtectedRoute allowedRoles={['admin', 'operador', 'vendedor', 'delivery']}><MapView /></ProtectedRoute>} />
                  <Route path="/mapaentregas" element={<DeliveryRoomScreen />} />
                  <Route path="/mapa-entregas" element={<Navigate to="/mapaentregas" replace />} />
                  <Route path="/salaentregas" element={<Navigate to="/mapaentregas" replace />} />

                  {/* Compatibilidad de tienda de ventas y rastreo */}
                  <Route path="/lubos" element={<OnlineOrderPage />} />
                  <Route path="/rastreo/:orderId" element={<OrderTrackingPage />} />
                  <Route path="/pedido/:orderId" element={<OrderTrackingPage />} />
                  <Route path="/pedir" element={<Navigate to="/" replace />} />
                  <Route path="/ordenar" element={<Navigate to="/" replace />} />
                  <Route path="/lubos/pedir" element={<Navigate to="/" replace />} />
                  <Route path="/lubos/ordenar" element={<Navigate to="/" replace />} />
                  <Route path="*" element={<UnknownRouteFallback />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
            <Toaster position="top-center" duration={3000} />
          </NotificationProvider>
        </GoogleAuthProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
