/**
 * Sidebar vertical compacta (siempre cerrada) para desktop/tablet.
 *
 * Orden exacto de arriba a abajo:
 *   1. Logo (isotipo)
 *   2. Íconos de navegación + Pago Móvil
 *   3. Abajo fijo:
 *      - Ícono de pantalla completa / girar pantalla (tablets)
 *      - Tasa BCV
 *      - Foto de perfil
 *      - Botón de salir
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { LogOut, Loader2, Smartphone, Maximize2, Minimize2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import Avatar from '@/components/Avatar';
import PagoMovilModal from '@/components/PagoMovilModal';
import BankLogo from '@/components/BankLogo';
import { playPaymentPing } from '@/lib/soundUtils';

const roleLabels = { admin: 'Administrador', operador: 'Operador', vendedor: 'Operador', delivery: 'Repartidor' };

// La columna lateral permanece siempre cerrada (compacta)
export function getSidebarCollapsed() {
  return true;
}

export function useSidebarCollapsed() {
  return true;
}

export default function Sidebar({ items, activeId, onSelect, testIdPrefix = 'nav' }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [rate, setRate] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pagoMovilOpen, setPagoMovilOpen] = useState(false);
  const [unverifiedCount, setUnverifiedCount] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const pagoMovilBtnRef = useRef(null);
  const recentPagoMovilToastsRef = useRef(new Map());
  const knownNotifIdsRef = useRef(new Set());
  const initialNotifLoadDoneRef = useRef(false);

  const isPaymentRole = user?.role === 'admin' || user?.role === 'vendedor' || user?.role === 'operador';

  // Sincronización inicial vía bootstrap y al volver a la pestaña (sin polling)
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

  // Escucha en tiempo real de eventos SSE para Pago Móvil (admin y operador/vendedor)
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
        const toastKey = item.id || `${item.bank || ''}-${item.reference || ''}-${item.amount_ves || ''}`;
        const now = Date.now();
        if (recentPagoMovilToastsRef.current.has(toastKey)) {
          const prevTs = recentPagoMovilToastsRef.current.get(toastKey);
          if (now - prevTs < 8000) {
            return;
          }
        }
        recentPagoMovilToastsRef.current.set(toastKey, now);

        for (const [k, ts] of recentPagoMovilToastsRef.current.entries()) {
          if (now - ts > 15000) recentPagoMovilToastsRef.current.delete(k);
        }

        let allowSound = true;
        try {
          allowSound = localStorage.getItem('lubos-sound-enabled') !== 'false';
        } catch {
          allowSound = true;
        }
        if (allowSound) {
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
  }, [isPaymentRole]);

  const isDelivery = user?.role === 'delivery';
  const showBcv = !isDelivery;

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
    } catch {
      toast.error('No se pudo actualizar la tasa');
    }
    setRefreshing(false);
  };

  const handleLogout = () => {
    logout();
    navigate('/app');
  };

  // Detección y control de pantalla completa + orientación (para tablets)
  const getIsLandscape = () => {
    if (typeof window === 'undefined') return false;
    if (window.screen?.orientation?.type) {
      return window.screen.orientation.type.includes('landscape');
    }
    return window.innerWidth > window.innerHeight;
  };

  const [isLandscape, setIsLandscape] = useState(getIsLandscape);

  useEffect(() => {
    const handleOrientationChange = () => setIsLandscape(getIsLandscape());
    const handleFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));

    window.addEventListener('resize', handleOrientationChange);
    window.addEventListener('orientationchange', handleOrientationChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    if (window.screen?.orientation?.addEventListener) {
      window.screen.orientation.addEventListener('change', handleOrientationChange);
    }
    return () => {
      window.removeEventListener('resize', handleOrientationChange);
      window.removeEventListener('orientationchange', handleOrientationChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      if (window.screen?.orientation?.removeEventListener) {
        window.screen.orientation.removeEventListener('change', handleOrientationChange);
      }
    };
  }, []);

  const toggleOrientation = async () => {
    try {
      const nextLandscape = !isLandscape;
      let locked = false;

      if (window.screen?.orientation && typeof window.screen.orientation.lock === 'function') {
        try {
          await window.screen.orientation.lock(nextLandscape ? 'landscape' : 'portrait');
          locked = true;
        } catch {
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

      if (!nextLandscape && typeof window.screen.orientation?.unlock === 'function') {
        try {
          window.screen.orientation.unlock();
        } catch { /* ignore */ }
      }

      if (locked) {
        setIsLandscape(nextLandscape);
        toast.success(nextLandscape ? 'Pantalla cambiada a Horizontal' : 'Pantalla cambiada a Vertical');
        return;
      }

      if (document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
          toast.info('Pantalla completa desactivada');
          return;
        } catch { /* ignore */ }
      }

      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        try {
          await document.documentElement.requestFullscreen();
          toast.info(
            nextLandscape
              ? 'Pantalla completa activada. Gira tu tablet a horizontal'
              : 'Pantalla completa activada',
            { duration: 4000 }
          );
          return;
        } catch { /* ignore */ }
      }

      toast.info(
        nextLandscape
          ? 'Para usar en horizontal, rota tu tablet o activa el "Giro automático" en los ajustes de tu dispositivo'
          : 'Para usar en vertical, rota tu tablet o activa el "Giro automático"',
        { duration: 5000 }
      );
    } catch (error) {
      console.error('Error al cambiar orientación:', error);
      toast.error('No se pudo activar pantalla completa o girar');
    }
  };

  return (
    <aside
      className="hidden md:flex flex-col items-center shrink-0 fixed left-0 top-0 h-screen w-16 py-3 px-1.5 z-40 bg-white border-r border-[#501122]/10 shadow-[0_8px_30px_rgba(80,17,34,0.03)] select-none"
      data-testid={`${testIdPrefix}-sidebar`}
      data-collapsed="1"
    >
      {/* 1. Logo arriba */}
      <div className="flex flex-col items-center shrink-0 pb-2.5 w-full">
        <div
          className="w-10 h-10 rounded-2xl bg-[#501122] flex items-center justify-center shadow-sm overflow-hidden"
          title="Lubo's Tiramisú"
          data-testid="sidebar-logo-collapsed"
        >
          <img
            src="/isotipo-collapsed.svg"
            alt="Lubo's"
            className="w-8 h-8 object-contain"
          />
        </div>
        <div className="w-7 h-px bg-[#501122]/12 mt-3" />
      </div>

      {/* 2. Íconos de navegación + Pago Móvil */}
      <nav className="flex-1 min-h-0 overflow-y-auto w-full flex flex-col items-center gap-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => onSelect(n.id)}
            data-testid={`${testIdPrefix}-${n.id}`}
            title={n.label}
            aria-label={n.label}
            className={`flex items-center justify-center w-10 h-10 rounded-xl transition-all duration-200 shrink-0
              ${activeId === n.id
                ? 'bg-[#501122] text-white shadow-sm'
                : 'text-[#78686C] hover:bg-[#F3EBE0] hover:text-[#501122]'}`}
          >
            <n.icon className="h-[18px] w-[18px] shrink-0" />
          </button>
        ))}

        {isPaymentRole && (
          <>
            <div className="w-7 h-px bg-[#501122]/12 my-1 shrink-0" />
            <button
              ref={pagoMovilBtnRef}
              type="button"
              onClick={() => setPagoMovilOpen((prev) => !prev)}
              data-testid="sidebar-pagomovil-btn"
              title={unverifiedCount > 0 ? 'Pago Móvil · Hay pagos pendientes por verificar' : 'Pago Móvil'}
              className="relative flex flex-col items-center justify-center w-full py-1.5 px-0.5 rounded-xl text-[#501122] hover:bg-[#F3EBE0] transition-all duration-200 active:scale-95 shrink-0"
            >
              <div className="relative flex items-center justify-center">
                <Smartphone className="h-[18px] w-[18px] text-[#501122]" />
                {unverifiedCount > 0 && (
                  <span
                    className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-[#E53935] ring-2 ring-white"
                    aria-label="Hay pagos móviles pendientes por verificar"
                    data-testid="sidebar-pagomovil-dot"
                  />
                )}
              </div>
              <span className="text-[8.5px] font-bold leading-tight text-[#501122]/80 mt-0.5 text-center whitespace-nowrap">
                Pago Móvil
              </span>
            </button>
          </>
        )}
      </nav>

      {/* 3. Bloque inferior fijo: Pantalla completa -> Tasa BCV -> Foto de perfil -> Salir */}
      <div className="mt-auto pt-2.5 border-t border-[#501122]/10 w-full flex flex-col items-center gap-2 shrink-0">
        {/* Pantalla completa / voltear pantalla en tablets */}
        <button
          type="button"
          onClick={toggleOrientation}
          className="w-10 h-10 flex items-center justify-center rounded-xl text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0] transition-all active:scale-90"
          title={isFullscreen ? 'Salir de pantalla completa / Girar pantalla' : 'Pantalla completa / Girar pantalla (tablets)'}
          aria-label="Pantalla completa y girar pantalla"
          data-testid="sidebar-orientation-toggle"
        >
          {isFullscreen ? (
            <Minimize2 className="h-[17px] w-[17px]" />
          ) : (
            <Maximize2 className="h-[17px] w-[17px]" />
          )}
        </button>

        {/* Tasa BCV */}
        {showBcv && rate !== null && (
          <button
            type="button"
            onClick={refreshRate}
            disabled={refreshing}
            className="w-full py-1.5 px-1 flex flex-col items-center justify-center bg-[#501122]/[0.04] hover:bg-[#501122]/10 border border-[#501122]/15 rounded-2xl transition-all active:scale-95 disabled:opacity-60"
            title={`Tasa BCV: ${rate.toFixed(2)} Bs (Haz clic para actualizar)`}
            data-testid="sidebar-bcv-rate"
          >
            {refreshing ? (
              <Loader2 className="h-3.5 w-3.5 text-[#501122] animate-spin my-1" />
            ) : (
              <>
                <span className="text-[8px] font-bold uppercase tracking-wider text-[#78686C] leading-none">
                  BCV
                </span>
                <span className="text-[10.5px] font-extrabold text-[#501122] tabular-nums leading-tight mt-0.5">
                  {Number(rate).toFixed(2)}
                </span>
              </>
            )}
          </button>
        )}

        {/* Foto del perfil */}
        <div
          className="rounded-full ring-2 ring-[#501122]/15 p-0.5 shrink-0"
          title={`${user?.name || 'Usuario'} · ${roleLabels[user?.role] || user?.role || ''}`}
        >
          <Avatar src={user?.photo_data_url} name={user?.name} size={34} testId="sidebar-user-avatar" />
        </div>

        {/* Botón de salir */}
        <button
          type="button"
          onClick={handleLogout}
          className="w-10 h-10 flex items-center justify-center rounded-xl text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/8 transition-all active:scale-90"
          title="Cerrar sesión"
          aria-label="Cerrar sesión"
          data-testid="sidebar-logout"
        >
          <LogOut className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* Modal/Popover de Notificaciones Pago Móvil */}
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
