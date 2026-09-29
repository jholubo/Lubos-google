import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { GoogleAuthProvider } from '@/context/GoogleAuthContext';
import { NotificationProvider } from '@/hooks/useNotifications';
import { Toaster } from '@/components/ui/sonner';
import Layout from '@/components/Layout';
import LoginPage from '@/pages/LoginPage';
import VendorDashboard from '@/pages/VendorDashboard';
import DeliveryDashboard from '@/pages/DeliveryDashboard';
import AdminDashboard from '@/pages/AdminDashboard';
import MapView from '@/pages/MapView';
import DeliveryRoomScreen from '@/pages/DeliveryRoomScreen';
import OnlineOrderPage from '@/pages/OnlineOrderPage';
import { initDataSync } from '@/lib/dataSync';
import { initBankLogosSync } from '@/lib/bankLogos';
import '@/App.css';

const roleRoutes = { admin: '/admin', operador: '/vendor', vendedor: '/vendor', delivery: '/delivery' };

function ProtectedRoute({ children, allowedRoles }) {
  const { user, loading } = useAuth();
  if (loading) return (
    <div className="min-h-screen bg-[#F9F5E9] flex items-center justify-center">
      <div className="w-8 h-8 border-4 border-[#4A2F22] border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (!user) return <Navigate to="/login" />;
  const effectiveRole = user.role === 'vendedor' ? 'operador' : user.role;
  const isAllowed = allowedRoles?.some(r => r === user.role || (r === 'operador' && user.role === 'vendedor') || (r === 'vendedor' && user.role === 'operador'));
  if (allowedRoles && !isAllowed) return <Navigate to={roleRoutes[user.role] || '/login'} />;
  return <Layout>{children}</Layout>;
}

function RoleRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#F9F5E9] flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#4A2F22] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" />;
  return <Navigate to={roleRoutes[user.role] || '/login'} />;
}

function App() {
  useEffect(() => {
    initDataSync();
    initBankLogosSync();
  }, []);

  return (
    <AuthProvider>
      <GoogleAuthProvider>
        <NotificationProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<RoleRedirect />} />
              <Route path="/vendor" element={<ProtectedRoute allowedRoles={['operador', 'vendedor']}><VendorDashboard /></ProtectedRoute>} />
              <Route path="/delivery" element={<ProtectedRoute allowedRoles={['delivery']}><DeliveryDashboard /></ProtectedRoute>} />
              <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />
              <Route path="/map-view" element={<ProtectedRoute allowedRoles={['admin', 'operador', 'vendedor', 'delivery']}><MapView /></ProtectedRoute>} />
              <Route path="/mapaentregas" element={<DeliveryRoomScreen />} />
              <Route path="/mapa-entregas" element={<Navigate to="/mapaentregas" replace />} />
              <Route path="/salaentregas" element={<Navigate to="/mapaentregas" replace />} />
              <Route path="/lubos" element={<OnlineOrderPage />} />
              <Route path="/pedir" element={<Navigate to="/lubos" replace />} />
              <Route path="/ordenar" element={<Navigate to="/lubos" replace />} />
              <Route path="/lubos/pedir" element={<Navigate to="/lubos" replace />} />
              <Route path="/lubos/ordenar" element={<Navigate to="/lubos" replace />} />
              <Route path="*" element={<RoleRedirect />} />
            </Routes>
          </BrowserRouter>
          <Toaster position="top-center" duration={3000} />
        </NotificationProvider>
      </GoogleAuthProvider>
    </AuthProvider>
  );
}

export default App;
