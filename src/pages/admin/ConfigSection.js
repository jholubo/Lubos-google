import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import api, { formatVES } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Loader2, RefreshCw, MapPin, Truck, Radio, Smartphone, Copy, Check, Clock, QrCode, Power, ShieldCheck, Sun, Moon, Calendar, Sparkles, Store
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { saveCentralPointCoords } from '@/lib/centralPoint';
import { setLocalCache } from '@/lib/cache';
import GoogleContactsSyncCard from '@/pages/admin/GoogleContactsSyncCard';

export default function ConfigSection({ settings, exchangeRate, setExchangeRate, onSaved }) {
  const [fetchingRate, setFetchingRate] = useState(false);
  const [tomorrowRateInfo, setTomorrowRateInfo] = useState(null);
  const [centralPointUrl, setCentralPointUrl] = useState('');
  const [savingCentral, setSavingCentral] = useState(false);
  const [deliveryDriverPct, setDeliveryDriverPct] = useState(String(settings.delivery_driver_pct ?? 85));
  const [savingDriverPct, setSavingDriverPct] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [trackingEnabled, setTrackingEnabled] = useState(settings.tracking_enabled ?? true);
  const [savingTracking, setSavingTracking] = useState(false);
  const [trackingAutoSchedule, setTrackingAutoSchedule] = useState(settings.tracking_auto_schedule ?? true);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Estado maestro de apertura y cierre del negocio (ej. hoy que no vamos a trabajar)
  const [storeIsOpen, setStoreIsOpen] = useState(settings.store_is_open ?? true);
  const [savingStoreStatus, setSavingStoreStatus] = useState(false);
  const [storeClosedReason, setStoreClosedReason] = useState(settings.store_closed_reason || '');
  const [savingReason, setSavingReason] = useState(false);

  const traccarEndpoint = typeof window !== 'undefined' ? `${window.location.origin}/api/traccar` : 'https://.../api/traccar';

  const copyTraccarUrl = () => {
    try {
      navigator.clipboard.writeText(traccarEndpoint);
      setCopiedUrl(true);
      toast.success('URL del servidor Traccar copiada');
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      toast.error('No se pudo copiar automáticamente');
    }
  };

  useEffect(() => {
    if (settings.delivery_driver_pct !== undefined) {
      setDeliveryDriverPct(String(settings.delivery_driver_pct));
    }
  }, [settings.delivery_driver_pct]);

  useEffect(() => {
    if (settings.tracking_enabled !== undefined) {
      setTrackingEnabled(Boolean(settings.tracking_enabled));
    }
  }, [settings.tracking_enabled]);

  useEffect(() => {
    if (settings.tracking_auto_schedule !== undefined) {
      setTrackingAutoSchedule(Boolean(settings.tracking_auto_schedule));
    }
  }, [settings.tracking_auto_schedule]);

  useEffect(() => {
    if (settings.store_is_open !== undefined) {
      setStoreIsOpen(Boolean(settings.store_is_open));
    }
  }, [settings.store_is_open]);

  useEffect(() => {
    if (settings.store_closed_reason !== undefined) {
      setStoreClosedReason(settings.store_closed_reason || '');
    }
  }, [settings.store_closed_reason]);

  const handleToggleStoreStatus = async () => {
    const nextVal = !storeIsOpen;
    setSavingStoreStatus(true);
    try {
      const payload = {
        store_is_open: nextVal,
        store_closed_reason: storeClosedReason,
      };
      const { data } = await api.put('/settings', payload);
      const updatedVal = data?.store_is_open !== undefined ? Boolean(data.store_is_open) : nextVal;
      setStoreIsOpen(updatedVal);
      if (updatedVal) {
        toast.success('¡Negocio abierto! La tienda online está activa para recibir pedidos.');
      } else {
        toast.success('Negocio cerrado. La tienda online mostrará que el negocio está cerrado por hoy.');
      }
      onSaved && onSaved();
    } catch (err) {
      console.error('Error toggling store status:', err);
      toast.error('Error al cambiar el estado del negocio');
    } finally {
      setSavingStoreStatus(false);
    }
  };

  const handleSaveClosedReason = async (reasonToSave = storeClosedReason) => {
    setSavingReason(true);
    try {
      await api.put('/settings', {
        store_is_open: storeIsOpen,
        store_closed_reason: reasonToSave,
      });
      toast.success('Motivo de cierre actualizado');
      onSaved && onSaved();
    } catch {
      toast.error('Error al guardar motivo de cierre');
    } finally {
      setSavingReason(false);
    }
  };

  const handleToggleTracking = async () => {
    const nextVal = !trackingEnabled;
    setSavingTracking(true);
    try {
      const { data } = await api.put('/settings', { tracking_enabled: nextVal });
      const updatedVal = data?.tracking_enabled !== undefined ? Boolean(data.tracking_enabled) : nextVal;
      setTrackingEnabled(updatedVal);
      if (updatedVal) {
        toast.success('Rastreo GPS encendido manualmente. Los repartidores transmitirán su ubicación en vivo.');
      } else {
        toast.success('Rastreo GPS apagado manualmente (Modo Ahorro). Servidor protegido de consultas.');
      }
      onSaved && onSaved();
    } catch (err) {
      console.error('Error toggling GPS tracking:', err);
      toast.error('Error al cambiar el estado del rastreo GPS');
    } finally {
      setSavingTracking(false);
    }
  };

  const handleToggleAutoSchedule = async () => {
    const nextVal = !trackingAutoSchedule;
    setSavingSchedule(true);
    try {
      const { data } = await api.put('/settings', {
        tracking_auto_schedule: nextVal,
        tracking_auto_start: '10:00',
        tracking_auto_end: '19:15',
      });
      const updatedVal = data?.tracking_auto_schedule !== undefined ? Boolean(data.tracking_auto_schedule) : nextVal;
      setTrackingAutoSchedule(updatedVal);
      if (updatedVal) {
        toast.success('Horario automático activado (10:00 AM a 7:15 PM hora Venezuela)');
      } else {
        toast.success('Horario automático pausado. El rastreo se controlará solo de forma manual.');
      }
      onSaved && onSaved();
    } catch (err) {
      console.error('Error toggling auto schedule:', err);
      toast.error('Error al actualizar el horario automático');
    } finally {
      setSavingSchedule(false);
    }
  };

  useEffect(() => {
    // Initial fetch of bcv status to show upcoming rate if available (cached, no live crawl)
    api.get('/bcv-rate?cached=true').then(({ data }) => {
      if (data.tomorrowRate?.rate) {
        setTomorrowRateInfo(data.tomorrowRate);
      }
    }).catch(() => {});
  }, []);

  const fetchBCVRate = async () => {
    setFetchingRate(true);
    try {
      const { data } = await api.get('/bcv-rate');
      if (data.rate) {
        setExchangeRate(String(data.rate));
        setTomorrowRateInfo(data.tomorrowRate || null);
        if (data.tomorrowRate?.rate) {
          toast.success(`Tasa activa del día: ${data.rate} Bs (Próxima: ${data.tomorrowRate.rate} Bs)`);
        } else {
          toast.success(`Tasa del día sincronizada: ${data.rate} Bs`);
        }
        onSaved && onSaved();
      }
    } catch { toast.error('No se pudo obtener la tasa BCV'); }
    setFetchingRate(false);
  };

  const saveSettings = async () => {
    try {
      await api.put('/settings', { exchange_rate_ves: parseFloat(exchangeRate) });
      toast.success('Tasa guardada');
      onSaved && onSaved();
    } catch { toast.error('Error'); }
  };

  const saveDriverPct = async () => {
    const val = parseFloat(deliveryDriverPct);
    if (isNaN(val) || val < 0 || val > 100) {
      toast.error('Ingresa un porcentaje válido entre 0 y 100');
      return;
    }
    setSavingDriverPct(true);
    try {
      await api.put('/settings', { delivery_driver_pct: val });
      toast.success(`Porcentaje del repartidor actualizado a ${val}%`);
      onSaved && onSaved();
    } catch { toast.error('Error guardando porcentaje'); }
    setSavingDriverPct(false);
  };

  const saveCentralPoint = async () => {
    if (!centralPointUrl) { toast.error('Pega un link de Google Maps con la ubicacion de tu tienda'); return; }
    setSavingCentral(true);
    try {
      const res = await api.put('/settings', { central_point_url: centralPointUrl });
      if (res.data?.central_point_lat && res.data?.central_point_lng) {
        saveCentralPointCoords(res.data.central_point_lat, res.data.central_point_lng, centralPointUrl);
      }
      toast.success('Punto central guardado');
      setCentralPointUrl('');
      onSaved && onSaved();
    } catch (err) { toast.error(err.response?.data?.detail || 'Error guardando'); }
    setSavingCentral(false);
  };

  const clearCentralPoint = async () => {
    if (!window.confirm('Quitar el punto central? El delivery volvera a usar costos fijos por zona.')) return;
    try {
      await api.put('/settings', { central_point_url: '' });
      setLocalCache('store_central_point', null);
      window.dispatchEvent(new CustomEvent('lubos:settings-changed'));
      toast.success('Punto central eliminado');
      onSaved && onSaved();
    } catch { toast.error('Error'); }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-start">
      {/* ── INTERRUPTOR MAESTRO: APERTURA Y CIERRE DEL NEGOCIO (EJ. HOY NO VAMOS A TRABAJAR) ── */}
      <div
        className={`rounded-[1.5rem] border p-5 sm:p-6 shadow-[0_8px_30px_rgba(80,17,34,0.04)] md:col-span-2 lg:col-span-3 transition-all ${
          storeIsOpen
            ? 'bg-gradient-to-br from-emerald-50/70 via-white to-emerald-50/40 border-emerald-500/25'
            : 'bg-gradient-to-br from-red-50/80 via-white to-amber-50/50 border-red-500/35'
        }`}
        data-testid="store-status-toggle-card"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#501122]/10">
          <div className="space-y-1.5 max-w-xl">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                  storeIsOpen
                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                    : 'bg-red-100 text-red-950 border border-red-300'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    storeIsOpen ? 'bg-emerald-500 animate-ping' : 'bg-red-500'
                  }`}
                />
                {storeIsOpen ? 'Negocio: ABIERTO / OPERANDO' : 'Negocio: CERRADO (Hoy no laboramos)'}
              </span>
              <span className="text-[11px] font-semibold text-[#78686C] flex items-center gap-1">
                <Power className="w-3.5 h-3.5 text-[#501122]" /> Control Maestro Inmediato
              </span>
            </div>

            <h3 className="font-heading text-lg sm:text-xl text-[#501122] flex items-center gap-2 pt-1">
              <Store className="h-5 w-5 text-[#501122]" />
              Apertura y Cierre de la Tienda
            </h3>
            <p className="text-xs text-[#78686C] leading-relaxed">
              {storeIsOpen ? (
                <>
                  La tienda online opera con normalidad según su horario habitual (10:00 AM a 7:00 PM). Si hoy o en cualquier momento <strong className="text-[#501122]">no van a trabajar</strong>, apaga este switch para cerrar la tienda de inmediato.
                </>
              ) : (
                <>
                  <strong className="text-red-900">La tienda online está cerrada manualmente.</strong> Los clientes verán la burbuja de estado en <strong className="text-red-800">Cerrados</strong> y el aviso de que el pedido se despachará al reanudar actividades. Puedes encenderlo aquí cuando vuelvan a abrir.
                </>
              )}
            </p>
          </div>

          {/* Toggle Switch */}
          <div className="flex items-center gap-3.5 shrink-0 self-start sm:self-center bg-white border border-[#501122]/15 rounded-2xl px-4 py-3 shadow-sm">
            <div className="text-right">
              <p className={`text-xs font-extrabold ${storeIsOpen ? 'text-emerald-700' : 'text-red-700'}`}>
                {storeIsOpen ? 'Abierto' : 'Cerrado'}
              </p>
              <p className="text-[10px] text-[#78686C]">
                {storeIsOpen ? 'Tienda activa' : 'Hoy cerrado'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={storeIsOpen}
              onClick={handleToggleStoreStatus}
              disabled={savingStoreStatus}
              className={`relative inline-flex h-9 w-16 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#501122] focus:ring-offset-2 ${
                storeIsOpen ? 'bg-emerald-600' : 'bg-red-600'
              } ${savingStoreStatus ? 'opacity-60 cursor-wait' : ''}`}
              title={storeIsOpen ? 'Clic para cerrar el negocio' : 'Clic para abrir el negocio'}
              data-testid="toggle-store-open-btn"
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none inline-block h-8 w-8 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out flex items-center justify-center ${
                  storeIsOpen ? 'translate-x-7' : 'translate-x-0'
                }`}
              >
                {savingStoreStatus ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#501122]" />
                ) : storeIsOpen ? (
                  <Check className="h-4 w-4 text-emerald-600 stroke-[3]" />
                ) : (
                  <Power className="h-4 w-4 text-red-600" />
                )}
              </span>
            </button>
          </div>
        </div>

        {/* Motivo de Cierre (Opcional) cuando está cerrado */}
        {!storeIsOpen && (
          <div className="mt-4 pt-3.5 border-t border-red-200/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in-50 duration-200">
            <div className="space-y-1 flex-1 min-w-0">
              <Label className="text-xs font-bold text-[#501122] flex items-center gap-1.5">
                <span>Mensaje o motivo de cierre para los clientes:</span>
              </Label>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {['Hoy no vamos a trabajar', 'Feriado no laborable', 'Mantenimiento / Inventario', 'Descanso del equipo'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setStoreClosedReason(tag);
                      handleSaveClosedReason(tag);
                    }}
                    className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                      storeClosedReason === tag
                        ? 'bg-[#501122] text-white border-[#501122]'
                        : 'bg-white hover:bg-[#501122]/10 text-[#501122] border-[#501122]/20'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2 w-full sm:w-auto items-center">
              <Input
                type="text"
                value={storeClosedReason}
                onChange={(e) => setStoreClosedReason(e.target.value)}
                placeholder="Ej. Hoy no vamos a trabajar"
                className="bg-white border-[#501122]/20 text-[#1F1517] h-9 text-xs rounded-xl flex-1 sm:w-64"
                data-testid="store-closed-reason-input"
              />
              <Button
                type="button"
                size="sm"
                onClick={() => handleSaveClosedReason(storeClosedReason)}
                disabled={savingReason}
                className="bg-[#501122] hover:bg-[#3D0C19] text-white text-xs h-9 px-3 rounded-xl shrink-0"
              >
                {savingReason ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                Guardar
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
        <p className="font-heading text-lg text-[#501122] mb-5">Tasa de Cambio BCV</p>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">1 USD = ? VES</Label>
            <div className="flex gap-2">
              <Input type="number" step="0.0001" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)}
                className="bg-white border-[#501122]/15 text-[#1F1517] h-12 rounded-2xl px-4 flex-1" data-testid="exchange-rate-input" />
              <Button onClick={fetchBCVRate} disabled={fetchingRate} variant="outline"
                className="border-[#501122]/15 text-[#501122] h-12 w-12 rounded-full p-0" data-testid="fetch-bcv-btn">
                {fetchingRate ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </Button>
            </div>
          </div>
          <div className="bg-[#F3EBE0] rounded-2xl p-4 text-sm text-[#78686C]">
            <p>Ejemplo: $10.00 = {formatVES(10, parseFloat(exchangeRate) || 0)}</p>
          </div>
          {tomorrowRateInfo?.rate ? (
            <div className="bg-[#3F634A]/10 border border-[#3F634A]/25 rounded-2xl p-3.5 text-xs text-[#3F634A] flex items-start gap-2.5">
              <Clock className="h-4 w-4 shrink-0 mt-0.5 text-[#3F634A]" />
              <div className="space-y-0.5">
                <p className="font-bold text-[#3F634A]">Próxima tasa programada:</p>
                <p className="text-sm font-extrabold text-[#1F1517]">{tomorrowRateInfo.rate.toFixed(4)} Bs/USD</p>
                <p className="text-[11px] text-[#78686C] leading-snug">
                  Fecha valor BCV: <span className="font-semibold">{tomorrowRateInfo.fechaValor}</span>. Se activará automáticamente a las 00:00 del día correspondiente.
                </p>
              </div>
            </div>
          ) : null}
          {settings.updated_at && <p className="text-[10px] text-[#78686C]">Ultima actualizacion: {new Date(settings.updated_at).toLocaleString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>}
          <Button onClick={saveSettings} className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full font-semibold shadow-md" data-testid="save-settings-btn">Guardar Tasa</Button>
        </div>
      </div>

      {/* Delivery Fee Split Configuration */}
      <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)]" data-testid="delivery-pct-card">
        <p className="font-heading text-lg text-[#501122] mb-1 flex items-center gap-2">
          <Truck className="h-5 w-5 text-[#3F634A]" />Repartición del Cobro de Delivery
        </p>
        <p className="text-xs text-[#78686C] mb-4">
          Porcentaje que recibe el repartidor. Los repartidores verán únicamente la ganancia que les corresponde.
        </p>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Porcentaje Repartidor (%)</Label>
            <div className="flex gap-2 items-center">
              <Input
                type="number"
                min="0"
                max="100"
                step="1"
                value={deliveryDriverPct}
                onChange={(e) => setDeliveryDriverPct(e.target.value)}
                className="bg-white border-[#501122]/15 text-[#1F1517] h-12 rounded-2xl px-4 flex-1 text-base font-bold text-[#3F634A]"
                data-testid="delivery-driver-pct-input"
              />
              <span className="font-bold text-[#501122] text-lg">%</span>
            </div>
          </div>

          {(() => {
            const pct = parseFloat(deliveryDriverPct) || 85;
            const companyPct = Math.max(0, 100 - pct);
            const exampleFee = 10.0;
            const driverEarn = (exampleFee * pct) / 100;
            const companyEarn = (exampleFee * companyPct) / 100;
            return (
              <div className="bg-[#F3EBE0]/70 border border-[#501122]/5 rounded-2xl p-4 space-y-2 text-xs">
                <p className="font-bold text-[#501122]">Desglose del cobro:</p>
                <div className="grid grid-cols-2 gap-2 text-center pt-1">
                  <div className="bg-[#3F634A]/10 border border-[#3F634A]/20 rounded-xl p-2.5">
                    <p className="text-[10px] uppercase font-bold text-[#3F634A]">Repartidor ({pct}%)</p>
                    <p className="font-heading text-base font-bold text-[#3F634A]">${driverEarn.toFixed(2)}</p>
                  </div>
                  <div className="bg-[#501122]/10 border border-[#501122]/20 rounded-xl p-2.5">
                    <p className="text-[10px] uppercase font-bold text-[#501122]">Empresa ({companyPct}%)</p>
                    <p className="font-heading text-base font-bold text-[#501122]">${companyEarn.toFixed(2)}</p>
                  </div>
                </div>
                <p className="text-[10px] text-[#78686C] pt-1">
                  * Ejemplo sobre un flete de ${exampleFee.toFixed(2)}. El repartidor solo verá ${driverEarn.toFixed(2)} en sus pedidos.
                </p>
              </div>
            );
          })()}

          <Button
            onClick={saveDriverPct}
            disabled={savingDriverPct}
            className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full font-semibold shadow-md"
            data-testid="save-delivery-pct-btn"
          >
            {savingDriverPct ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}Guardar Porcentaje
          </Button>
        </div>
      </div>

      {/* Central Point for Distance-based Delivery */}
      <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)]" data-testid="central-point-card">
        <p className="font-heading text-lg text-[#501122] mb-1 flex items-center gap-2"><MapPin className="h-5 w-5" />Punto Central de Delivery</p>
        <p className="text-xs text-[#78686C] mb-4">El costo del delivery se calcula segun la distancia desde este punto.</p>

        {settings.central_point_lat && settings.central_point_lng ? (
          <div className="bg-[#3F634A]/10 border border-[#3F634A]/20 rounded-2xl p-4 mb-4">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#3F634A]">Configurado</p>
              <button onClick={clearCentralPoint} className="text-[10px] font-semibold text-red-500 hover:text-red-600" data-testid="clear-central-btn">Quitar</button>
            </div>
            <p className="text-xs text-[#501122] font-mono">{settings.central_point_lat.toFixed(6)}, {settings.central_point_lng.toFixed(6)}</p>
            <a href={`https://maps.google.com/?q=${settings.central_point_lat},${settings.central_point_lng}`} target="_blank" rel="noopener noreferrer" className="text-[10px] text-[#3F634A] hover:underline mt-1 inline-block">Ver en Google Maps &rarr;</a>
          </div>
        ) : (
          <div className="bg-[#C27A29]/10 border border-[#C27A29]/20 rounded-2xl p-4 mb-4 text-xs text-[#C27A29]">
            No configurado. Sin punto central, el costo del delivery sera el valor fijo de cada zona.
          </div>
        )}

        <div className="space-y-3">
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C]">Link de Google Maps</Label>
            <Input value={centralPointUrl} onChange={(e) => setCentralPointUrl(e.target.value)}
              placeholder="https://maps.google.com/?q=10.2469,-67.5958"
              className="bg-white border-[#501122]/15 text-[#1F1517] h-12 rounded-2xl px-4 text-xs" data-testid="central-point-input" />
          </div>
          <Button onClick={saveCentralPoint} disabled={savingCentral} className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-12 rounded-full font-semibold shadow-md" data-testid="save-central-btn">
            {savingCentral ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}Guardar Punto Central
          </Button>
          <div className="bg-[#F3EBE0] rounded-2xl p-3 text-[10px] text-[#78686C] space-y-1">
            <p className="font-bold text-[#501122]">Formula de costo:</p>
            <p>&middot; 0 a 1 km: <span className="font-bold">$0.50</span> (tarifa plana)</p>
            <p>&middot; 1 a 2 km: <span className="font-bold">$1.50</span> (tarifa plana)</p>
            <p>&middot; A partir de 2 km: <span className="font-bold">+$0.50 por km</span></p>
            <p>&middot; Ejemplo: 0.8 km = $0.50 &middot; 1.5 km = $1.50 &middot; 4 km = $2.50 &middot; 10 km = $5.50</p>
          </div>
        </div>
      </div>

      {/* Traccar Client GPS Tracking Info & QR Generator Card */}
      <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-6 shadow-[0_8px_30px_rgba(80,17,34,0.03)] md:col-span-2 lg:col-span-3" data-testid="traccar-config-card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <p className="font-heading text-lg text-[#501122] flex items-center gap-2">
            <Radio className="h-5 w-5 text-emerald-600 animate-pulse" />
            Configuración Rápida por Código QR (Traccar Client)
          </p>
          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span> Vincular Servidor con QR
          </span>
        </div>
        <p className="text-xs text-[#78686C] mb-6">
          Abre la app <strong className="text-[#501122]">Traccar Client</strong> en el teléfono del repartidor, ingresa en <strong className="text-[#501122]">Ajustes</strong>, toca el botón de <strong className="text-[#501122]">Código QR</strong> al lado de "URL del servidor" y escanea este código:
        </p>

        {/* Interruptor Maestro de Rastreo en Tiempo Real (Manual) */}
        <div
          className={`p-4 sm:p-5 rounded-2xl border transition-all mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm ${
            trackingEnabled
              ? 'bg-emerald-50/70 border-emerald-300/80'
              : 'bg-amber-50/70 border-amber-300/80'
          }`}
          data-testid="gps-tracking-master-switch-card"
        >
          <div className="space-y-1.5 max-w-xl">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                  trackingEnabled
                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                    : 'bg-amber-100 text-amber-950 border border-amber-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    trackingEnabled ? 'bg-emerald-500 animate-ping' : 'bg-amber-500'
                  }`}
                />
                {trackingEnabled ? 'Rastreo en Vivo: ENCENDIDO' : 'Rastreo en Vivo: APAGADO (Modo Ahorro)'}
              </span>
              <span className="text-[11px] font-semibold text-[#78686C] flex items-center gap-1">
                <Power className="w-3.5 h-3.5 text-[#501122]" /> Control Manual Inmediato
              </span>
            </div>
            <p className="text-xs text-[#1F1517] leading-relaxed">
              {trackingEnabled ? (
                <>
                  Los repartidores transmiten coordenadas en tiempo real al mapa. Puedes <strong className="text-[#501122]">apagarlo manualmente</strong> aquí en cualquier momento cuando desees pausar la transmisión.
                </>
              ) : (
                <>
                  <strong className="text-amber-900">Rastreo pausado.</strong> El servidor descarta los pings de los repartidores sin escribir en la base de datos (0 consumo de recursos). Puedes <strong className="text-emerald-800">encenderlo manualmente</strong> cuando lo requieras.
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-start sm:self-center bg-white/90 border border-black/5 rounded-2xl px-4 py-2.5 shadow-inner">
            <div className="text-right">
              <p className="text-xs font-bold text-[#501122]">
                {trackingEnabled ? 'En servicio' : 'Tienda cerrada'}
              </p>
              <p className="text-[10px] text-[#78686C]">
                {trackingEnabled ? 'Transmitiendo GPS' : 'Ahorro activo'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={trackingEnabled}
              onClick={handleToggleTracking}
              disabled={savingTracking}
              className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#501122] focus:ring-offset-2 ${
                trackingEnabled ? 'bg-emerald-600' : 'bg-gray-300'
              } ${savingTracking ? 'opacity-60 cursor-wait' : ''}`}
              title={trackingEnabled ? 'Haga clic para apagar el rastreo manualmente' : 'Haga clic para encender el rastreo manualmente'}
              data-testid="toggle-gps-tracking-btn"
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out flex items-center justify-center ${
                  trackingEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              >
                {savingTracking ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#501122]" />
                ) : trackingEnabled ? (
                  <Power className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Power className="h-3.5 w-3.5 text-gray-400" />
                )}
              </span>
            </button>
          </div>
        </div>

        {/* Tarjeta de Encendido y Apagado Automático por Horario (Venezuela) */}
        <div
          className="p-4 sm:p-5 rounded-2xl border border-[#501122]/15 bg-gradient-to-br from-[#FFFDF9] via-[#FAF5EE] to-[#F3EBE0]/80 mb-6 shadow-sm"
          data-testid="gps-tracking-auto-schedule-card"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3.5 border-b border-[#501122]/10">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#501122]/10 border border-[#501122]/20 flex items-center justify-center text-[#501122] shrink-0">
                <Clock className="w-5 h-5 text-[#501122]" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-[#501122]">
                    Encendido y Apagado Automático (Horario Venezuela)
                  </h4>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                    VET (Caracas)
                  </span>
                </div>
                <p className="text-xs text-[#78686C] mt-0.5">
                  El servidor gestiona automáticamente el estado del GPS sin necesidad de intervención manual diaria.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 self-start sm:self-center bg-white border border-[#501122]/15 rounded-2xl px-3.5 py-2 shadow-sm">
              <div className="text-right">
                <p className="text-xs font-bold text-[#501122]">
                  {trackingAutoSchedule ? 'Horario Automático' : 'Solo Manual'}
                </p>
                <p className="text-[10px] text-[#78686C]">
                  {trackingAutoSchedule ? 'Activado' : 'Desactivado'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={trackingAutoSchedule}
                onClick={handleToggleAutoSchedule}
                disabled={savingSchedule}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#501122] focus:ring-offset-2 ${
                  trackingAutoSchedule ? 'bg-[#501122]' : 'bg-gray-300'
                } ${savingSchedule ? 'opacity-60 cursor-wait' : ''}`}
                title={trackingAutoSchedule ? 'Haga clic para desactivar el horario automático' : 'Haga clic para activar el horario automático'}
                data-testid="toggle-auto-schedule-btn"
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out flex items-center justify-center ${
                    trackingAutoSchedule ? 'translate-x-5' : 'translate-x-0'
                  }`}
                >
                  {savingSchedule ? (
                    <Loader2 className="h-3 w-3 animate-spin text-[#501122]" />
                  ) : trackingAutoSchedule ? (
                    <Sparkles className="h-3 w-3 text-[#501122]" />
                  ) : (
                    <Clock className="h-3 w-3 text-gray-400" />
                  )}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3.5">
            {/* Box 1: Encendido 10:00 AM */}
            <div className="bg-white/90 border border-emerald-200 rounded-xl p-3 flex items-start gap-3 shadow-xs">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-800 shrink-0 mt-0.5">
                <Sun className="w-4 h-4 text-emerald-700" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                    Encendido Automático
                  </span>
                  <span className="text-xs font-black font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    10:00 AM
                  </span>
                </div>
                <p className="text-[11px] text-[#78686C] mt-1 leading-snug">
                  A las <strong>10:00 hrs</strong> (Caracas) el rastreo se activa solo para el inicio de despachos del día.
                </p>
              </div>
            </div>

            {/* Box 2: Apagado 7:15 PM */}
            <div className="bg-white/90 border border-amber-200 rounded-xl p-3 flex items-start gap-3 shadow-xs">
              <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-800 shrink-0 mt-0.5">
                <Moon className="w-4 h-4 text-amber-800" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-950">
                    Apagado Automático
                  </span>
                  <span className="text-xs font-black font-mono text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                    7:15 PM
                  </span>
                </div>
                <p className="text-[11px] text-[#78686C] mt-1 leading-snug">
                  A las <strong>19:15 hrs</strong> (Caracas) pasa al Modo Ahorro, protegiendo al servidor de pings nocturnos.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#501122]/10 text-xs">
            <div className="flex items-center gap-1.5 text-[#501122] font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>
                {trackingAutoSchedule
                  ? 'Programación en funcionamiento: Si necesitas cambiar el estado antes o después de estas horas, usa el interruptor manual.'
                  : 'Programación pausada: El estado del rastreo permanece fijo hasta que lo cambies manualmente.'}
              </span>
            </div>
            {settings.ve_current_time && (
              <span className="font-mono text-[11px] text-[#78686C] bg-white px-2 py-0.5 rounded-md border border-[#501122]/10">
                Hora VET actual: <strong>{settings.ve_current_time}</strong>
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* QR Server URL */}
          <div className="bg-[#F3EBE0]/60 border border-[#501122]/10 rounded-2xl p-5 flex flex-col items-center text-center space-y-4">
            <div className="w-full flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#501122] bg-white border border-[#501122]/15 px-2.5 py-1 rounded-full">
                QR DEL SERVIDOR
              </span>
              <QrCode className="h-4 w-4 text-[#501122]" />
            </div>

            <div className="bg-white p-4 rounded-2xl border border-[#501122]/15 shadow-sm flex items-center justify-center">
              <QRCodeSVG
                value={traccarEndpoint}
                size={180}
                bgColor={"#FFFFFF"}
                fgColor={"#501122"}
                level={"L"}
                includeMargin={false}
              />
            </div>

            <div className="w-full text-left space-y-2">
              <p className="text-xs font-bold text-[#501122] flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5 text-[#501122]" /> URL del Servidor
              </p>
              <p className="text-[11px] text-[#78686C]">
                Escanea dentro de Traccar: <strong className="text-[#1F1517]">Ajustes &rarr; URL del Servidor (escáner QR)</strong>
              </p>
              <div className="flex items-center gap-2 bg-white border border-[#501122]/15 rounded-xl p-2.5 shadow-inner mt-2">
                <code className="text-[11px] font-mono text-[#501122] flex-1 break-all font-semibold">{traccarEndpoint}</code>
                <Button
                  onClick={copyTraccarUrl}
                  type="button"
                  variant="outline"
                  className="h-8 px-2.5 rounded-lg border-[#501122]/20 text-[#501122] hover:bg-[#501122] hover:text-white shrink-0 text-[11px] font-bold transition-all"
                  data-testid="copy-traccar-url-btn"
                >
                  {copiedUrl ? <Check className="h-3 w-3 text-emerald-600 mr-1" /> : <Copy className="h-3 w-3 mr-1" />}
                  {copiedUrl ? 'Copiado' : 'Copiar'}
                </Button>
              </div>
            </div>
          </div>

          {/* Instructions & Checklist */}
          <div className="bg-white border border-[#501122]/10 rounded-2xl p-5 space-y-3.5 text-xs">
            <p className="font-bold text-[#501122] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-[#C27A29]" /> Configuración del Celular del Repartidor:
            </p>

            <ol className="space-y-2 text-[#1F1517] list-decimal list-inside leading-relaxed text-[11px]">
              <li>Abrir la app gratuita <strong className="text-[#501122]">Traccar Client</strong>.</li>
              <li>Entrar en <strong className="text-[#501122]">Ajustes</strong>.</li>
              <li>En <strong className="text-[#501122]">Identificador de dispositivo</strong>, colocar el nombre o usuario del repartidor (ej: <code className="bg-[#F3EBE0] px-1.5 py-0.5 rounded font-mono text-[11px] font-bold">Víctor</code>).</li>
              <li>Tocar el icono de <strong className="text-[#501122]">Código QR</strong> al lado de <strong>URL del Servidor</strong> y escanear el QR mostrado a la izquierda.</li>
              <li>Ajustes recomendados en la app:
                <ul className="pl-4 mt-1 space-y-0.5 text-[#78686C] list-disc text-[10.5px]">
                  <li>Precisión de ubicación: <strong>Máxima</strong></li>
                  <li>Distancia: <strong>0 a 10 metros</strong></li>
                  <li>Intervalo: <strong>5 segundos</strong></li>
                </ul>
              </li>
              <li>En la pantalla principal de Traccar Client, activar el switch <strong className="text-emerald-700">"Estado del servicio"</strong>.</li>
            </ol>

            <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-3 space-y-1.5 text-[11px]">
              <p className="font-bold text-amber-900 flex items-center gap-1">
                <Smartphone className="h-3.5 w-3.5 text-amber-700" /> Nota especial para iPhone (iOS):
              </p>
              <ul className="list-disc list-inside space-y-1 text-amber-800 text-[10.5px] leading-tight">
                <li><strong>Permisos de Ubicación:</strong> Al activar "Estado del servicio", iPhone te pedirá permiso de ubicación. Selecciona <strong>"Al usar la app"</strong> o <strong>"Siempre"</strong>.</li>
                <li><strong>Probar sin moverte:</strong> En iPhone, Traccar no envía señal si estás detenido. Si quieres probar sin caminar/manejar, cambia la <strong>Distancia a 0 metros</strong> en los Ajustes de Traccar.</li>
                <li><strong>Ahorro de batería:</strong> Desactiva el modo "Ahorro de batería" del teléfono para que el GPS siga enviando datos en segundo plano.</li>
              </ul>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-1">
              <p className="font-bold text-emerald-800 text-[11px]">¡Transmisión en vivo activa!</p>
              <p className="text-[10px] text-emerald-700">
                Al encender el servicio en la app, la posición del repartidor se actualizará automáticamente en el Mapa de Entregas.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ── SINCRONIZACIÓN AUTOMÁTICA CON GOOGLE CONTACTOS (WHATSAPP) ── */}
      <GoogleContactsSyncCard />
    </div>
  );
}
