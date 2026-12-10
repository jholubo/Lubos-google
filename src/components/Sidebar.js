/**
 * Sidebar vertical para desktop.
 *
 * Contiene TODO el chrome de navegación / identidad: logo, avatar del usuario,
 * nav, RecordsBar y footer (BCV + sonido + logout). En móvil se oculta.
 *
 * Props:
 *   - items: [{ id, icon, label }]
 *   - activeId: string
 *   - onSelect: (id) => void
 *   - testIdPrefix: string (ej: "admin-tab")
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { LogOut, Volume2, VolumeX, RefreshCw, Loader2, ChevronsLeft, ChevronsRight, Smartphone, RotateCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import Avatar from '@/components/Avatar';
import RecordsBar from '@/components/RecordsBar';
import PagoMovilModal from '@/components/PagoMovilModal';
import BankLogo from '@/components/BankLogo';
import { playPaymentPing } from '@/lib/soundUtils';

const roleLabels = { admin: 'Administrador', operador: 'Operador', vendedor: 'Operador', delivery: 'Repartidor' };

// Read the persisted collapse state (kept outside so dashboards can also read it if needed)
export function getSidebarCollapsed() {
  try { return localStorage.getItem('lubos-sidebar-collapsed') === '1'; } catch { return false; }
}
// Subscribe to sidebar collapse changes so main content can shift.
export function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState(() => getSidebarCollapsed());
  useEffect(() => {
    const onChange = (e) => setCollapsed(!!e.detail);
    window.addEventListener('lubos:sidebar-toggle', onChange);
    return () => window.removeEventListener('lubos:sidebar-toggle', onChange);
  }, []);
  return collapsed;
}

export default function Sidebar({ items, activeId, onSelect, testIdPrefix = 'nav' }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [rate, setRate] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [collapsed, setCollapsed] = useState(() => getSidebarCollapsed());
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try { return localStorage.getItem('lubos-sound-enabled') !== 'false'; } catch { return true; }
  });
  const [pagoMovilOpen, setPagoMovilOpen] = useState(false);
  const [unverifiedCount, setUnverifiedCount] = useState(0);
  const pagoMovilBtnRef = useRef(null);
  const recentPagoMovilToastsRef = useRef(new Map());
  const knownNotifIdsRef = useRef(new Set());
  const initialNotifLoadDoneRef = useRef(false);

  const isPaymentRole = user?.role === 'admin' || user?.role === 'vendedor' || user?.role === 'operador';

  // Initial load via bootstrap & periodic sync of unverified Pago Móvil notifications on tab visibility
  useEffect(() => {
    if (!isPaymentRole) return;

    const applyPagoMovilData = (data) => {
      if (!data) return;
      if (typeof data?.unverified_count === 'number') {
        setUnverifiedCount(data.unverified_count);
      }
      const list = Array.isArray(data?.notifications) ? data.notifications : [];
      if (!initialNotifLoadDoneRef.current) {
        list.forEach((n) => {
          if (n?.id) knownNotifIdsRef.current.add(n.id);
        });
        initialNotifLoadDoneRef.current = true;
      } else {
        // Detect any newly arrived unverified notification from database (e.g. via CloudMailin webhook)
        for (const n of list) {
          if (n?.id && !knownNotifIdsRef.current.has(n.id)) {
            knownNotifIdsRef.current.add(n.id);
            if (!n.verified) {
              window.dispatchEvent(
                new CustomEvent('lubos:pagomovil_received', {
                  detail: {
                    notification: n,
                    unverified_count: data.unverified_count,
                  },
                })
              );
            }
          }
        }
      }
    };

    const checkNotifications = () => {
      api.get('/pagomovil/notifications')
        .then(({ data }) => applyPagoMovilData(data))
        .catch(() => {});
    };

    const onBootstrap = (e) => {
      if (e.detail?.pagomovil) {
        applyPagoMovilData(e.detail.pagomovil);
      }
    };

    window.addEventListener('lubos:bootstrap-ready', onBootstrap);
    window.addEventListener('lubos:tab_visible', checkNotifications);

    return () => {
      window.removeEventListener('lubos:bootstrap-ready', onBootstrap);
      window.removeEventListener('lubos:tab_visible', checkNotifications);
    };
  }, [isPaymentRole]);

  // Real-time listener for SSE events (only for admin and vendedor/operador!)
  useEffect(() => {
    if (!isPaymentRole) return;

    const handleReceived = (e) => {
      const item = e.detail?.notification;
      const count = e.detail?.unverified_count;
      if (typeof count === 'number') {
        setUnverifiedCount(count);
      } else {
        setUnverifiedCount((c) => c + 1);
      }

      if (item) {
        // Strict deduplication: do not double-toast or double-ring for the same transaction
        const toastKey = item.id || `${item.bank || ''}-${item.reference || ''}-${item.amount_ves || ''}`;
        const now = Date.now();
        if (recentPagoMovilToastsRef.current.has(toastKey)) {
          const prevTs = recentPagoMovilToastsRef.current.get(toastKey);
          if (now - prevTs < 8000) {
            return; // Skip duplicate notification
          }
        }
        recentPagoMovilToastsRef.current.set(toastKey, now);

        // Clean cache entries older than 15 seconds
        for (const [k, ts] of recentPagoMovilToastsRef.current.entries()) {
          if (now - ts > 15000) recentPagoMovilToastsRef.current.delete(k);
        }

        if (soundEnabled) {
          playPaymentPing();
        }

        const last4 = item.reference ? String(item.reference).slice(-4) : '';
        const prefix = item.reference && String(item.reference).length > 4 ? String(item.reference).slice(0, -4) : '';
        const toastId = `pm-${toastKey}`;

        const notificationTime = item.created_at
          ? (() => {
              try {
                return new Date(item.created_at).toLocaleTimeString('es-VE', {
                  timeZone: 'America/Caracas',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                });
              } catch {
                return '';
              }
            })()
          : '';

        toast.custom(
          (t) => (
            <div
              data-pagomovil-toast=""
              onClick={() => {
                setPagoMovilOpen(true);
                toast.dismiss(t);
              }}
              className="cursor-pointer group flex items-center gap-3 px-4 py-3 bg-[#501122] text-white rounded-2xl shadow-2xl border border-white/25 hover:bg-[#3D0D1A] transition-all select-none w-auto min-w-[300px] max-w-[380px]"
            >
              <div className="shrink-0 relative">
                <BankLogo bank={item.bank} size="sm" className="ring-2 ring-white/30 rounded-xl" />
                <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                </span>
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-bold text-white truncate max-w-[120px]">
                      {item.bank || 'Pago Móvil'}
                    </span>
                    {notificationTime && (
                      <span className="text-[10px] text-white/70 font-mono tabular-nums shrink-0">
                        {notificationTime}
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-extrabold text-amber-300 font-mono tracking-tight whitespace-nowrap">
                    Bs. {Math.round(item.amount_ves || 0).toLocaleString('es-VE')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1 text-[11px]">
                  {item.reference ? (
                    <span className="text-white/80 font-mono text-[11px] whitespace-nowrap">
                      Ref: {prefix}<strong className="text-emerald-300 font-bold">{last4}</strong>
                    </span>
                  ) : (
                    <span className="text-white/60 text-[10px]">Pago recibido</span>
                  )}
                  <span className="text-[10px] font-semibold text-white/70 group-hover:text-white group-hover:underline flex items-center gap-0.5 shrink-0">
                    Verificar →
                  </span>
                </div>
              </div>
            </div>
          ),
          { id: toastId, duration: 5000, unstyled: true }
        );
      }
    };

    const handleUpdated = (e) => {
      const count = e.detail?.unverified_count;
      if (typeof count === 'number') {
        setUnverifiedCount(count);
      }
    };

    window.addEventListener('lubos:pagomovil_received', handleReceived);
    window.addEventListener('lubos:pagomovil_updated', handleUpdated);
    window.addEventListener('lubos:pagomovil_cleared', handleUpdated);

    return () => {
      window.removeEventListener('lubos:pagomovil_received', handleReceived);
      window.removeEventListener('lubos:pagomovil_updated', handleUpdated);
      window.removeEventListener('lubos:pagomovil_cleared', handleUpdated);
    };
  }, [isPaymentRole, soundEnabled]);

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('lubos-sidebar-collapsed', next ? '1' : '0'); } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent('lubos:sidebar-toggle', { detail: next }));
      return next;
    });
  };

  const toggleSound = () => {
    setSoundEnabled(prev => {
      const next = !prev;
      try { localStorage.setItem('lubos-sound-enabled', String(next)); } catch { /* storage unavailable */ }
      toast.success(next ? 'Notificaciones activadas' : 'Notificaciones silenciadas');
      return next;
    });
  };

  const isDelivery = user?.role === 'delivery';
  const showBcv = !isDelivery;
  const showRecords = user?.role === 'admin';

  const loadRate = useCallback(async () => {
    if (!showBcv) return;
    const cSettings = getLocalCache('settings');
    if (cSettings && cSettings.exchange_rate_ves) {
      setRate(cSettings.exchange_rate_ves);
    }

    try {
      const { data } = await api.get('/settings');
      if (data && data.exchange_rate_ves) {
        setRate(data.exchange_rate_ves);
        setLocalCache('settings', data);
      }
    } catch { /* ignore */ }
  }, [showBcv]);

  useEffect(() => {
    if (showBcv) {
      const cSettings = getLocalCache('settings');
      if (cSettings && cSettings.exchange_rate_ves) {
        setRate(cSettings.exchange_rate_ves);
      }
      const onBootstrap = (e) => {
        if (e.detail?.settings?.exchange_rate_ves) {
          setRate(e.detail.settings.exchange_rate_ves);
        }
      };
      window.addEventListener('lubos:bootstrap-ready', onBootstrap);
      window.addEventListener('lubos:settings-changed', loadRate);
      return () => {
        window.removeEventListener('lubos:bootstrap-ready', onBootstrap);
        window.removeEventListener('lubos:settings-changed', loadRate);
      };
    }
  }, [loadRate, showBcv]);

  const refreshRate = async () => {
    setRefreshing(true);
    try {
      const { data } = await api.get('/bcv-rate');
      setRate(data.rate);
      if (data.tomorrowRate?.rate) {
        toast.success(`Tasa del día: ${data.rate.toFixed(2)} Bs (Mañana: ${data.tomorrowRate.rate.toFixed(2)} Bs)`);
      } else {
        toast.success(`Tasa BCV activa: ${data.rate.toFixed(2)} Bs`);
      }
    } catch { toast.error('No se pudo actualizar la tasa'); }
    setRefreshing(false);
  };

  const handleLogout = () => { logout(); navigate('/app'); };

  // Detección y control de orientación de pantalla
  const getIsLandscape = () => {
    if (typeof window === 'undefined') return false;
    if (window.screen?.orientation?.type) {
      return window.screen.orientation.type.includes('landscape');
    }
    return window.innerWidth > window.innerHeight;
  };

  const [isLandscape, setIsLandscape] = useState(getIsLandscape);

  useEffect(() => {
    const handleOrientationChange = () => {
      setIsLandscape(getIsLandscape());
    };
    window.addEventListener('resize', handleOrientationChange);
    window.addEventListener('orientationchange', handleOrientationChange);
    if (window.screen?.orientation?.addEventListener) {
      window.screen.orientation.addEventListener('change', handleOrientationChange);
    }
    return () => {
      window.removeEventListener('resize', handleOrientationChange);
      window.removeEventListener('orientationchange', handleOrientationChange);
      if (window.screen?.orientation?.removeEventListener) {
        window.screen.orientation.removeEventListener('change', handleOrientationChange);
      }
    };
  }, []);

  const toggleOrientation = async () => {
    try {
      const nextLandscape = !isLandscape;
      let locked = false;

      // 1. Intentar bloquear orientación por Screen Orientation API
      if (window.screen?.orientation && typeof window.screen.orientation.lock === 'function') {
        try {
          await window.screen.orientation.lock(nextLandscape ? 'landscape' : 'portrait');
          locked = true;
        } catch (err) {
          // Chrome en Android exige pantalla completa para permitir lock()
          if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            try {
              await document.documentElement.requestFullscreen();
              await window.screen.orientation.lock(nextLandscape ? 'landscape' : 'portrait');
              locked = true;
            } catch (fsErr) {
              console.warn('Pantalla completa + bloqueo falló:', fsErr);
            }
          }
        }
      }

      if (!nextLandscape && typeof window.screen.orientation.unlock === 'function') {
        try { window.screen.orientation.unlock(); } catch (e) {}
      }

      if (locked) {
        setIsLandscape(nextLandscape);
        toast.success(nextLandscape ? 'Pantalla cambiada a Horizontal' : 'Pantalla cambiada a Vertical');
        return;
      }

      // 2. Si no se puede bloquear por API directa (ej. Safari iPad o PWA instalada):
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        try {
          await document.documentElement.requestFullscreen();
          toast.info(
            nextLandscape 
              ? 'Pantalla completa activada. Gira tu tablet a horizontal' 
              : 'Gira tu tablet a vertical',
            { duration: 4000 }
          );
          return;
        } catch (e) {}
      }

      toast.info(
        nextLandscape 
          ? 'Para usar en horizontal, rota tu tablet o activa el "Giro automático" en los ajustes de tu dispositivo' 
          : 'Para usar en vertical, rota tu tablet o activa el "Giro automático"',
        { duration: 5000 }
      );
    } catch (error) {
      console.error('Error al cambiar orientación:', error);
      toast.error('No se pudo forzar el giro automático');
    }
  };

  return (
    <aside
      className={`hidden md:flex flex-col shrink-0 fixed left-0 top-0 h-screen z-40 bg-white border-r border-[#501122]/10 shadow-[0_8px_30px_rgba(80,17,34,0.03)] transition-[width] duration-200 ease-out ${collapsed ? 'w-16 p-2 gap-2 items-center' : 'w-56 p-3 gap-2.5'}`}
      data-testid={`${testIdPrefix}-sidebar`}
      data-collapsed={collapsed ? '1' : '0'}
    >
      {/* Collapse toggle — kept ON the sidebar edge without being clipped */}
      <button
        type="button"
        onClick={toggleCollapsed}
        title={collapsed ? 'Expandir' : 'Colapsar'}
        className="absolute -right-3 top-6 z-[60] h-6 w-6 rounded-full bg-white border border-[#501122]/15 shadow-md flex items-center justify-center text-[#501122] hover:bg-[#F3EBE0]"
        data-testid="sidebar-collapse-toggle"
      >
        {collapsed ? <ChevronsRight className="h-3.5 w-3.5" /> : <ChevronsLeft className="h-3.5 w-3.5" />}
      </button>

      {/* Scrollable inner container */}
      <div className={`flex-1 flex flex-col ${collapsed ? 'items-center gap-2' : 'gap-2.5'} min-h-0 overflow-y-auto -mx-1 px-1 w-full`}>
        {/* Logo + user header */}
        <div className="flex flex-col items-center gap-2 pb-2.5 border-b border-[#501122]/10 w-full">
          {!collapsed ? (
            <div className="flex items-center justify-between w-full px-0.5">
              <img src="/logo.svg" alt="Lubo's" className="h-7 max-h-7 w-auto object-contain" data-testid="sidebar-logo" />
              <span className="text-[9px] font-extrabold uppercase tracking-wider bg-[#501122]/10 text-[#501122] px-2 py-0.5 rounded-full" data-testid="sidebar-user-role">
                {roleLabels[user?.role] || user?.role}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-center py-0.5">
              <img
                src="/isotipo-collapsed.svg"
                alt="Lubo's"
                className="w-8 h-8 object-contain rounded-xl shadow-2xs shrink-0"
                title="Lubo's Tiramisú"
                data-testid="sidebar-logo-collapsed"
              />
            </div>
          )}

          <div className={`flex ${collapsed ? 'flex-col items-center gap-1' : 'items-center gap-2.5 w-full bg-[#501122]/5 p-2 rounded-2xl border border-[#501122]/10'}`}>
            <Avatar src={user?.photo_data_url} name={user?.name} size={collapsed ? 36 : 40} testId="sidebar-user-avatar" />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="font-heading text-xs font-bold text-[#501122] truncate leading-tight" data-testid="sidebar-user-name">{user?.name}</p>
                <p className="text-[10px] text-[#78686C] font-mono truncate">@{user?.username}</p>
              </div>
            )}
          </div>
        </div>

        {/* Nav */}
        <nav className={`flex flex-col gap-1 ${collapsed ? 'w-full items-center' : 'w-full'}`}>
          {items.map(n => (
            <button key={n.id} onClick={() => onSelect(n.id)} data-testid={`${testIdPrefix}-${n.id}`}
              title={collapsed ? n.label : undefined}
              className={`flex items-center ${collapsed ? 'justify-center w-10 h-10' : 'gap-2.5 px-3 py-2.5'} rounded-xl text-xs font-bold transition-all duration-200 text-left
                ${activeId === n.id
                  ? 'bg-[#501122] text-white shadow-sm scale-[1.02]'
                  : 'text-[#78686C] hover:bg-[#F3EBE0] hover:text-[#501122]'}`}>
              <n.icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{n.label}</span>}
            </button>
          ))}

          {/* Botón Pago Móvil - Abajo de Config y arriba de Records (Sólo Admin y Vendedor/Operador) */}
          {isPaymentRole && (() => {
            const statusTooltip = unverifiedCount > 0
              ? 'Pago Móvil · Hay pagos pendientes por verificar'
              : 'Pago Móvil';

            return (
              <button
                ref={pagoMovilBtnRef}
                onClick={() => setPagoMovilOpen(prev => !prev)}
                data-testid="sidebar-pagomovil-btn"
                title={statusTooltip}
                className={`relative flex items-center ${
                  collapsed ? 'justify-center w-10 h-10' : 'gap-2.5 px-3 py-2.5'
                } rounded-xl text-xs font-bold transition-all duration-200 text-left text-[#501122] bg-[#F3EBE0]/80 hover:bg-[#F3EBE0] border border-[#501122]/15 hover:border-[#501122]/30 active:scale-[0.98] mt-1`}
              >
                <div className="relative shrink-0 flex items-center justify-center">
                  <Smartphone className="h-4 w-4 text-[#501122]" />
                  {unverifiedCount > 0 && collapsed && (
                    <span
                      className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E53935] ring-2 ring-white shadow-xs"
                      aria-label="Hay pagos móviles pendientes por verificar"
                      data-testid="sidebar-pagomovil-dot"
                    />
                  )}
                </div>
                {!collapsed && (
                  <div className="flex items-center justify-between flex-1 min-w-0">
                    <span className="truncate">Pago Móvil</span>
                    {unverifiedCount > 0 && (
                      <span
                        className="w-2.5 h-2.5 rounded-full bg-[#E53935] shrink-0 shadow-xs"
                        aria-label="Hay pagos móviles pendientes por verificar"
                        data-testid="sidebar-pagomovil-dot"
                      />
                    )}
                  </div>
                )}
              </button>
            );
          })()}
        </nav>

        {/* Records bar (solo admin) - Justified to bottom */}
        {showRecords && (
          <div className={`mt-auto pt-2 border-t border-[#501122]/10 ${collapsed ? 'w-full' : 'w-full'}`}>
            <RecordsBar collapsed={collapsed} />
          </div>
        )}

        {/* Footer: orientación + BCV + sound + logout */}
        <div className={`pt-2 border-t border-[#501122]/10 space-y-2 ${collapsed ? 'w-full flex flex-col items-center' : 'w-full'}`}>
          {/* Botón de Orientación (Horizontal / Vertical) */}
          {collapsed ? (
            <button
              type="button"
              onClick={toggleOrientation}
              className="w-9 h-9 flex flex-col items-center justify-center bg-[#501122]/5 hover:bg-[#501122]/10 border border-[#501122]/15 rounded-xl text-[#501122] transition-all active:scale-90"
              title={isLandscape ? 'Cambiar a Vertical' : 'Cambiar a Horizontal'}
              data-testid="sidebar-orientation-toggle"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="text-[7px] font-bold leading-none uppercase mt-0.5">
                {isLandscape ? 'HOR' : 'VER'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleOrientation}
              className="w-full flex items-center justify-between gap-1.5 bg-[#501122]/5 hover:bg-[#501122]/10 border border-[#501122]/15 rounded-full px-3 py-1.5 transition-all active:scale-95 text-[#501122] group"
              title="Cambiar orientación de pantalla (Horizontal / Vertical)"
              data-testid="sidebar-orientation-toggle"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <RotateCw className="h-3.5 w-3.5 text-[#501122] group-hover:rotate-90 transition-transform duration-300 shrink-0" />
                <span className="text-[11px] font-semibold text-[#501122] truncate">Orientación</span>
              </div>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-[#501122]/10 uppercase tracking-wider text-[#501122] shrink-0">
                {isLandscape ? 'Horizontal' : 'Vertical'}
              </span>
            </button>
          )}

          {showBcv && rate !== null && (
            collapsed ? (
              <button
                onClick={refreshRate}
                disabled={refreshing}
                className="w-9 h-9 flex flex-col items-center justify-center bg-[#3F634A]/10 hover:bg-[#3F634A]/20 border border-[#3F634A]/20 rounded-xl text-[#3F634A] transition-all active:scale-90 disabled:opacity-60"
                title={`Tasa BCV: ${rate.toFixed(2)} Bs (Haz clic para actualizar)`}
                data-testid="sidebar-bcv-rate"
              >
                {refreshing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <>
                    <span className="text-[8px] font-black leading-none uppercase">BCV</span>
                    <span className="text-[9px] font-extrabold leading-none mt-0.5">{Math.round(rate)}</span>
                  </>
                )}
              </button>
            ) : (
              <button
                onClick={refreshRate}
                disabled={refreshing}
                className="w-full flex items-center justify-between gap-1.5 bg-[#3F634A]/10 hover:bg-[#3F634A]/15 border border-[#3F634A]/20 rounded-full px-3 py-1.5 transition-all active:scale-95 disabled:opacity-60 group"
                data-testid="sidebar-bcv-rate"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#3F634A]">BCV</span>
                <span className="text-xs font-bold text-[#501122] tabular-nums">
                  {rate.toFixed(2)} <span className="text-[9px] font-semibold text-[#78686C]">Bs</span>
                </span>
                {refreshing ? <Loader2 className="h-3 w-3 text-[#3F634A] animate-spin" /> : <RefreshCw className="h-3 w-3 text-[#3F634A] opacity-40 group-hover:opacity-100" />}
              </button>
            )
          )}
          <div className={`flex gap-2 ${collapsed ? 'flex-col items-center' : 'w-full'}`}>
            <button
              onClick={toggleSound}
              className={`flex-1 flex items-center justify-center h-9 ${collapsed ? 'w-9' : ''} rounded-full transition-all active:scale-90 ${soundEnabled ? 'bg-[#3F634A]/10 text-[#3F634A] border border-[#3F634A]/20' : 'bg-[#78686C]/10 text-[#78686C] border border-[#78686C]/20'}`}
              title={soundEnabled ? 'Silenciar' : 'Activar sonido'}
              data-testid="sidebar-sound-toggle"
            >
              {soundEnabled ? <Volume2 className="h-[16px] w-[16px]" /> : <VolumeX className="h-[16px] w-[16px]" />}
            </button>
            <button
              onClick={handleLogout}
              className={`flex-1 flex items-center justify-center h-9 ${collapsed ? 'w-9' : ''} rounded-full bg-[#501122]/5 hover:bg-[#501122]/10 text-[#501122] transition-all active:scale-90`}
              title="Cerrar sesión"
              data-testid="sidebar-logout"
            >
              <LogOut className="h-[16px] w-[16px]" />
            </button>
          </div>
        </div>
      </div>

      {/* Modal/Popover de Notificaciones Pago Móvil - sólo para admin y vendedor/operador */}
      {isPaymentRole && (
        <PagoMovilModal
          isOpen={pagoMovilOpen}
          onClose={() => setPagoMovilOpen(false)}
          unverifiedCount={unverifiedCount}
          setUnverifiedCount={setUnverifiedCount}
          anchorRef={pagoMovilBtnRef}
        />
      )}
    </aside>
  );
}
