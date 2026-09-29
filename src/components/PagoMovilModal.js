import React, { useState, useEffect, useRef } from 'react';
import { X, Check, Smartphone, RefreshCw, Trash2, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import BankLogo from './BankLogo';

/**
 * Helper to render the reference with the last 4 digits highlighted in bold green (same font size)
 */
function renderFormattedReference(ref) {
  if (!ref) {
    return <span className="text-[#78686C] text-[11px] italic">Sin ref</span>;
  }
  const str = String(ref).trim();
  if (str.length <= 4) {
    return (
      <span className="font-mono font-bold text-emerald-600 text-[11px]">
        {str}
      </span>
    );
  }
  const prefix = str.slice(0, -4);
  const last4 = str.slice(-4);
  return (
    <span className="font-mono text-[11px] leading-none">
      <span className="text-[#78686C] font-normal">{prefix}</span>
      <span className="font-bold text-emerald-600 ml-0.5">
        {last4}
      </span>
    </span>
  );
}

function formatNotificationTime(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return d.toLocaleTimeString('es-VE', {
      timeZone: 'America/Caracas',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export default function PagoMovilModal({
  isOpen,
  onClose,
  unverifiedCount,
  setUnverifiedCount,
  anchorRef,
}) {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [position, setPosition] = useState({ top: 120, left: 232 });
  const popoverRef = useRef(null);

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/pagomovil/notifications');
      if (data?.notifications) {
        setNotifications(data.notifications);
        if (typeof data.unverified_count === 'number') {
          setUnverifiedCount(data.unverified_count);
        }
      }
      setHasLoaded(true);
    } catch (err) {
      console.error('Error cargando notificaciones de pago:', err);
    } finally {
      setLoading(false);
    }
  };

  // Initial load once on mount only - ZERO queries on subsequent modal opens!
  useEffect(() => {
    if (!hasLoaded) {
      loadNotifications();
    }
  }, [hasLoaded]);

  // Real-time listener for SSE events (zero polling!)
  useEffect(() => {
    const handleReceived = (e) => {
      const newNotif = e.detail?.notification;
      const count = e.detail?.unverified_count;
      if (newNotif) {
        setNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== newNotif.id)]);
      }
      if (typeof count === 'number') {
        setUnverifiedCount(count);
      }
    };

    const handleUpdated = (e) => {
      const updatedNotif = e.detail?.notification;
      const count = e.detail?.unverified_count;
      if (updatedNotif) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === updatedNotif.id ? updatedNotif : n))
        );
      }
      if (typeof count === 'number') {
        setUnverifiedCount(count);
      }
    };

    const handleCleared = (e) => {
      setNotifications((prev) => prev.filter((n) => !n.verified));
      const count = e.detail?.unverified_count;
      if (typeof count === 'number') {
        setUnverifiedCount(count);
      }
    };

    window.addEventListener('lubos:pagomovil_received', handleReceived);
    window.addEventListener('lubos:pagomovil_updated', handleUpdated);
    window.addEventListener('lubos:pagomovil_cleared', handleCleared);

    return () => {
      window.removeEventListener('lubos:pagomovil_received', handleReceived);
      window.removeEventListener('lubos:pagomovil_updated', handleUpdated);
      window.removeEventListener('lubos:pagomovil_cleared', handleCleared);
    };
  }, [setUnverifiedCount]);

  // Calculate popover position next to the button
  useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      if (anchorRef?.current) {
        const rect = anchorRef.current.getBoundingClientRect();
        const popoverHeight = 460;
        let top = rect.top - 16;
        if (top + popoverHeight > window.innerHeight - 16) {
          top = Math.max(16, window.innerHeight - popoverHeight - 16);
        }
        setPosition({
          top: Math.max(16, top),
          left: rect.right + 12,
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, anchorRef]);

  // Close on click outside & Escape key
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target) &&
        anchorRef?.current &&
        !anchorRef.current.contains(e.target)
      ) {
        onClose();
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, anchorRef]);

  const toggleVerify = async (id, currentVerified) => {
    // Optimistic UI update: instantly opacity toggled
    setNotifications((prev) =>
      prev.map((n) =>
        n.id === id
          ? {
              ...n,
              verified: !currentVerified,
              verified_at: !currentVerified ? new Date().toISOString() : null,
            }
          : n
      )
    );
    setUnverifiedCount((prev) => Math.max(0, prev + (currentVerified ? 1 : -1)));

    try {
      const { data } = await api.patch(`/pagomovil/notifications/${id}/verify`);
      if (data?.notification) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === id ? data.notification : n))
        );
      }
    } catch (err) {
      // Revert optimistic update
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, verified: currentVerified } : n))
      );
      setUnverifiedCount((prev) => Math.max(0, prev + (currentVerified ? -1 : 1)));
      toast.error('Error al actualizar verificación');
    }
  };

  const handleClearVerified = async () => {
    const verifiedItems = notifications.filter((n) => n.verified);
    if (verifiedItems.length === 0) {
      toast.info('No hay notificaciones verificadas para limpiar');
      return;
    }

    const previous = notifications;
    setNotifications((prev) => prev.filter((n) => !n.verified));
    setClearing(true);

    try {
      const { data } = await api.delete('/pagomovil/notifications/verified');
      const deleted = data?.deleted_count ?? verifiedItems.length;
      toast.success(
        deleted === 1
          ? 'Se limpió 1 pago verificado'
          : `Se limpiaron ${deleted} pagos verificados`
      );
    } catch (err) {
      console.error('Error limpiando pagos verificados:', err);
      setNotifications(previous);
      toast.error('No se pudieron limpiar los pagos');
    } finally {
      setClearing(false);
    }
  };

  if (!isOpen) return null;

  const verifiedCount = notifications.filter((n) => n.verified).length;

  return (
    <div
      ref={popoverRef}
      style={{ top: `${position.top}px`, left: `${position.left}px` }}
      className="fixed z-50 w-[300px] max-w-[calc(100vw-24px)] bg-white rounded-xl shadow-[0_10px_35px_rgba(80,17,34,0.18)] border border-[#501122]/15 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
    >
      {/* Top minimal bar */}
      <div className="px-3 py-2 bg-[#FAF6F0] border-b border-[#501122]/10 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="font-heading text-xs font-bold text-[#501122]">
            Notificaciones de Pago
          </span>
          {unverifiedCount > 0 && (
            <span className="bg-[#E53935] text-white text-[9px] font-black px-1.5 py-0.2 rounded-full">
              {unverifiedCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {/* Botón para limpiar notificaciones verificadas */}
          <button
            type="button"
            onClick={handleClearVerified}
            disabled={clearing || verifiedCount === 0}
            title={
              verifiedCount > 0
                ? `Limpiar ${verifiedCount} pago(s) verificado(s)`
                : 'No hay pagos verificados para limpiar'
            }
            className={`p-1 rounded-lg transition-colors ${
              verifiedCount > 0
                ? 'text-[#78686C] hover:text-rose-600 hover:bg-rose-50 active:scale-95'
                : 'text-[#78686C]/30 cursor-not-allowed'
            }`}
          >
            {clearing ? (
              <Loader2 className="h-3 w-3 animate-spin text-rose-600" />
            ) : (
              <Trash2 className="h-3 w-3" />
            )}
          </button>

          <button
            onClick={onClose}
            className="p-1 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/5 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Notifications list */}
      <div className="max-h-[420px] overflow-y-auto p-1.5 space-y-1.5 bg-[#FBF9F7]/60">
        {loading && notifications.length === 0 ? (
          <div className="py-7 text-center text-[#78686C]">
            <RefreshCw className="h-4 w-4 mx-auto animate-spin text-[#501122] opacity-40 mb-1" />
            <p className="text-[11px] font-medium">Cargando...</p>
          </div>
        ) : notifications.length === 0 ? (
          <div className="py-7 text-center text-[#78686C]">
            <Smartphone className="h-7 w-7 mx-auto text-[#501122]/20 mb-1" />
            <p className="text-xs font-semibold text-[#501122]">No hay pagos registrados hoy</p>
          </div>
        ) : (
          notifications.map((item) => {
            const isVerified = Boolean(item.verified);
            const timeStr = formatNotificationTime(item.created_at);

            return (
              <div
                key={item.id}
                className={`relative flex items-center gap-2 p-1.5 px-2 rounded-lg border transition-all duration-200 ${
                  isVerified
                    ? 'opacity-35 bg-[#F3EBE0]/30 border-transparent'
                    : 'opacity-100 bg-white border-[#501122]/10 shadow-2xs hover:border-[#501122]/20'
                }`}
              >
                {/* Bank Logo */}
                <BankLogo bank={item.bank} size="xs" className="shrink-0" />

                {/* Content */}
                <div className="flex-1 min-w-0">
                  {/* Row 1: Bank & Time */}
                  <div className="flex items-center justify-between gap-1 leading-none">
                    <span className="font-heading text-[11px] font-bold text-[#501122] truncate">
                      {item.bank || 'Pago Móvil'}
                    </span>
                    {timeStr && (
                      <span className="text-[9.5px] text-[#78686C] shrink-0 font-medium tabular-nums">
                        {timeStr}
                      </span>
                    )}
                  </div>

                  {/* Row 2: Monto + Ref */}
                  <div className="flex items-center justify-between gap-1.5 mt-0.5 leading-none">
                    <div className="flex items-baseline gap-1 shrink-0">
                      <span className="text-[10px] text-[#78686C]">Monto:</span>
                      <span className="font-heading text-[11px] font-bold text-[#501122]">
                        {Math.round(item.amount_ves || 0).toLocaleString('es-VE')} bs
                      </span>
                    </div>

                    <div className="flex items-baseline gap-1 truncate text-right">
                      <span className="text-[10px] text-[#78686C]">Ref:</span>
                      {renderFormattedReference(item.reference)}
                    </div>
                  </div>
                </div>

                {/* Check action button */}
                <button
                  type="button"
                  onClick={() => toggleVerify(item.id, isVerified)}
                  title={isVerified ? 'Marcar como pendiente' : 'Marcar como verificado'}
                  className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center transition-all ${
                    isVerified
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'border border-[#501122]/20 text-[#501122]/30 hover:border-emerald-600 hover:text-emerald-600 hover:bg-emerald-50 active:scale-95'
                  }`}
                >
                  <Check className="h-3 w-3 stroke-[3]" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
