import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import api, { formatUSD, formatVES } from '@/lib/api';
import {
  Wallet,
  RefreshCw,
  Loader2,
  Calendar,
  Package,
  Truck,
  ChevronDown,
  ChevronUp,
  IceCream2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getCaracasTodayStr } from '@/lib/scheduleUtils';

export default function FinanceManager({ rate = 36.5 }) {
  // ── CIERRE DE CAJA STATE ──
  const [cierrePreset, setCierrePreset] = useState('today');
  const [cierreStartDate, setCierreStartDate] = useState(() => getCaracasTodayStr());
  const [cierreEndDate, setCierreEndDate] = useState(() => getCaracasTodayStr());
  const [cierreData, setCierreData] = useState(null);
  const [loadingCierre, setLoadingCierre] = useState(false);
  const [expandedDelivery, setExpandedDelivery] = useState(null);
  const [excludedDriverIds, setExcludedDriverIds] = useState([]);

  const getCierreDates = useCallback((preset, customStart, customEnd) => {
    const todayStr = getCaracasTodayStr();
    const [y, m, d] = todayStr.split('-').map(Number);
    const baseUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

    const fmt = (dt) => {
      const cy = dt.getUTCFullYear();
      const cm = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const cd = String(dt.getUTCDate()).padStart(2, '0');
      return `${cy}-${cm}-${cd}`;
    };

    if (preset === 'today' || preset === 'hoy') {
      return { startDate: todayStr, endDate: todayStr, label: 'Hoy' };
    }
    if (preset === 'yesterday' || preset === 'ayer') {
      const yest = new Date(baseUtc.getTime() - 24 * 60 * 60 * 1000);
      return { startDate: fmt(yest), endDate: fmt(yest), label: 'Ayer' };
    }
    if (preset === 'this_week' || preset === 'semana') {
      const dayOfWeek = baseUtc.getUTCDay() || 7;
      const monday = new Date(baseUtc.getTime() - (dayOfWeek - 1) * 24 * 60 * 60 * 1000);
      return { startDate: fmt(monday), endDate: todayStr, label: 'Esta Semana' };
    }
    if (preset === 'last_week' || preset === 'semana_pasada') {
      const dayOfWeek = baseUtc.getUTCDay() || 7;
      const lastMon = new Date(baseUtc.getTime() - (dayOfWeek - 1 + 7) * 24 * 60 * 60 * 1000);
      const lastSun = new Date(baseUtc.getTime() - dayOfWeek * 24 * 60 * 60 * 1000);
      return { startDate: fmt(lastMon), endDate: fmt(lastSun), label: 'Semana Pasada' };
    }
    if (preset === 'this_month' || preset === 'mes_actual') {
      const startStr = `${y}-${String(m).padStart(2, '0')}-01`;
      return { startDate: startStr, endDate: todayStr, label: 'Mes Actual' };
    }
    if (preset === 'last_month' || preset === 'mes_pasado') {
      const prevDate = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0));
      const py = prevDate.getUTCFullYear();
      const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
      const lastDayOfPrevMonth = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0)).getUTCDate();
      return {
        startDate: `${py}-${pm}-01`,
        endDate: `${py}-${pm}-${String(lastDayOfPrevMonth).padStart(2, '0')}`,
        label: 'Mes Pasado',
      };
    }
    return {
      startDate: customStart || todayStr,
      endDate: customEnd || todayStr,
      label: 'Personalizado',
    };
  }, []);

  const loadCierre = useCallback(async () => {
    setLoadingCierre(true);
    try {
      const { startDate, endDate } = getCierreDates(cierrePreset, cierreStartDate, cierreEndDate);
      const res = await api.get('/finance/daily', { params: { startDate, endDate } });
      setCierreData(res.data);
    } catch {
      toast.error('Error al cargar cierre de caja');
    } finally {
      setLoadingCierre(false);
    }
  }, [cierrePreset, cierreStartDate, cierreEndDate, getCierreDates]);

  useEffect(() => {
    loadCierre();
  }, [loadCierre]);

  return (
    <div className="space-y-6" data-testid="finance-manager-root">
      {/* ── TOP HEADER & SINGLE TAB ── */}
      <div className="bg-white rounded-[1.8rem] border border-[#501122]/10 p-4 sm:p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-heading text-2xl text-[#501122] flex items-center gap-2.5">
              <Wallet className="h-6 w-6 text-[#501122]" /> Finanzas — Cierre de Caja
            </h2>
            <p className="text-xs text-[#78686C] mt-1">
              Facturación de productos, desglose de ventas por sabor y comisiones acumuladas de repartidores
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={loadCierre}
            disabled={loadingCierre}
            className="border-[#501122]/15 text-[#501122] rounded-full h-9 px-3.5 gap-1.5 cursor-pointer self-start md:self-auto"
          >
            {loadingCierre ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            <span className="text-xs">Actualizar</span>
          </Button>
        </div>

        {/* Single Active Tab: Cierre de Caja */}
        <div className="flex items-center gap-1.5 pt-4 mt-4 border-t border-[#501122]/5">
          <div className="flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold bg-[#501122] text-white shadow-xs">
            <Calendar className="h-3.5 w-3.5" />
            Cierre de Caja
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── CIERRE DE CAJA ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <div className="space-y-5 animate-in fade-in duration-150">
        {/* Date Preset Filter Bar for Cierre */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#501122]/10 p-3">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <span className="text-[11px] font-semibold text-[#78686C] mr-1 shrink-0 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-[#501122]" /> Período del Cierre:
            </span>
            {[
              { id: 'today', label: 'Hoy' },
              { id: 'yesterday', label: 'Ayer' },
              { id: 'this_week', label: 'Esta Semana' },
              { id: 'last_week', label: 'Semana Pasada' },
              { id: 'this_month', label: 'Mes Actual' },
              { id: 'last_month', label: 'Mes Pasado' },
              { id: 'custom', label: 'Personalizado' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setCierrePreset(p.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  cierrePreset === p.id
                    ? 'bg-[#501122] text-white shadow-xs'
                    : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {cierrePreset === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={cierreStartDate}
                onChange={(e) => setCierreStartDate(e.target.value)}
                className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
              />
              <span className="text-xs text-[#78686C]">a</span>
              <input
                type="date"
                value={cierreEndDate}
                onChange={(e) => setCierreEndDate(e.target.value)}
                className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
              />
            </div>
          )}
        </div>

        {loadingCierre && !cierreData ? (
          <div className="flex justify-center py-20">
            <Loader2 className="h-7 w-7 animate-spin text-[#501122]" />
          </div>
        ) : !cierreData ? (
          <p className="text-center py-20 text-[#78686C]">Sin datos registrados para este período</p>
        ) : (
          <>
            {/* Totals */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-[#501122] rounded-[1.5rem] p-5 shadow-[0_8px_30px_rgba(80,17,34,0.12)]">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/50">Facturación Total del Período</p>
                <p className="font-heading text-4xl text-white mt-2">{formatUSD(cierreData.totals.revenue_total)}</p>
                <p className="text-xs text-white/70 mt-1">{formatVES(cierreData.totals.revenue_total, rate)}</p>
              </div>
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-xl bg-[#3F634A] flex items-center justify-center">
                    <IceCream2 className="h-5 w-5 text-white" />
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Ventas Tiramisús</p>
                    <p className="font-heading text-2xl text-[#501122] mt-0.5">{formatUSD(cierreData.totals.revenue_products)}</p>
                  </div>
                </div>
                <p className="text-[10px] text-[#78686C]">Ingresos de productos (sin flete)</p>
              </div>
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-xl bg-[#4285F4] flex items-center justify-center">
                    <Truck className="h-5 w-5 text-white" />
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Delivery Cobrado</p>
                    <p className="font-heading text-2xl text-[#501122] mt-0.5">{formatUSD(cierreData.totals.revenue_delivery)}</p>
                  </div>
                </div>
                <p className="text-[10px] text-[#78686C]">Fletes cobrados a clientes</p>
              </div>
            </div>

            {/* Flavors summary */}
            <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
              <p className="font-heading text-base text-[#501122] mb-3 flex items-center gap-2">
                <IceCream2 className="h-4 w-4 text-[#501122]" /> Ventas por Sabor
              </p>
              {cierreData.flavors.length === 0 ? (
                <p className="text-center py-6 text-[#78686C] text-xs">Sin ventas registradas en este período</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {cierreData.flavors.map((f) => (
                    <div key={f.id} className="flex items-center justify-between p-3 bg-[#F3EBE0]/30 rounded-2xl border border-[#501122]/5">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-[#501122] text-xs truncate">{f.name}</p>
                        <p className="text-[11px] text-[#78686C]">{f.quantity} {f.quantity === 1 ? 'porción' : 'porciones'}</p>
                      </div>
                      <p className="font-heading text-base text-[#3F634A] shrink-0">{formatUSD(f.revenue)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Delivery payouts */}
            <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <p className="font-heading text-base text-[#501122] flex items-center gap-2">
                    <Truck className="h-4 w-4 text-[#4285F4]" /> Pagos a Deliverys del Período
                  </p>
                </div>
              </div>

              {(() => {
                const deliveries = cierreData.deliveries || [];
                const totalEarnedAll = cierreData.totals.total_driver_earnings ?? deliveries.reduce((s, d) => s + (d.earned || 0), 0);
                const totalDeliveredAll = deliveries.reduce((s, d) => s + (d.delivered_count || 0), 0);

                const includedDrivers = deliveries.filter((d) => !excludedDriverIds.includes(d.id));
                const activeIncludedDrivers = includedDrivers.filter((d) => (d.delivered_count || 0) > 0);
                const activeIncludedCount = activeIncludedDrivers.length;
                const totalEarnedIncluded = activeIncludedDrivers.reduce((s, d) => s + (d.earned || 0), 0);
                const avgEarned = activeIncludedCount > 0 ? Math.round((totalEarnedIncluded / activeIncludedCount) * 100) / 100 : 0;

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                    <div className="bg-[#3F634A]/10 border border-[#3F634A]/20 rounded-2xl p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#3F634A]">
                        Total Ganado por Deliverys
                      </p>
                      <p className="font-heading text-2xl text-[#3F634A] mt-1">{formatUSD(totalEarnedAll)}</p>
                      <p className="text-[10px] text-[#78686C] mt-0.5">{totalDeliveredAll} entregas realizadas en el período</p>
                    </div>

                    <div className="bg-[#4285F4]/10 border border-[#4285F4]/20 rounded-2xl p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#1a56db]">
                        Promedio por Repartidor
                      </p>
                      <p className="font-heading text-2xl text-[#1a56db] mt-1">{formatUSD(avgEarned)}</p>
                      <p className="text-[10px] text-[#78686C] mt-0.5">
                        Calculado entre {activeIncludedCount} {activeIncludedCount === 1 ? 'repartidor activo' : 'repartidores activos'}
                        {excludedDriverIds.length > 0 && (
                          <span className="text-amber-700 font-medium ml-1">
                            ({excludedDriverIds.length} {excludedDriverIds.length === 1 ? 'excluido' : 'excluidos'})
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-2">
                {cierreData.deliveries.length === 0 ? (
                  <p className="text-center py-6 text-[#78686C] text-xs">Sin entregas de repartidores en este período</p>
                ) : (
                  cierreData.deliveries.map((d) => {
                    const isExpanded = expandedDelivery === d.id;
                    const isExcluded = excludedDriverIds.includes(d.id);
                    const orderList = d.orders || [];

                    return (
                      <div
                        key={d.id}
                        className={`bg-[#FAF6F0]/40 rounded-2xl border transition-all shadow-2xs ${
                          isExcluded ? 'border-amber-300/80 opacity-80 bg-amber-50/20' : 'border-[#501122]/10'
                        }`}
                      >
                        {/* Driver Header Row */}
                        <button
                          type="button"
                          onClick={() => setExpandedDelivery(isExpanded ? null : d.id)}
                          className="w-full p-3.5 flex items-center justify-between text-left hover:bg-[#501122]/5 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            {/* Checkbox to include/exclude driver from average */}
                            <div
                              className="flex items-center justify-center p-1 cursor-pointer"
                              onClick={(e) => e.stopPropagation()}
                              title={isExcluded ? 'Marcar para incluir en el promedio' : 'Desmarcar para excluir del promedio'}
                            >
                              <input
                                type="checkbox"
                                checked={!isExcluded}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  if (isExcluded) {
                                    setExcludedDriverIds(excludedDriverIds.filter((id) => id !== d.id));
                                  } else {
                                    setExcludedDriverIds([...excludedDriverIds, d.id]);
                                  }
                                }}
                                className="h-4 w-4 rounded border-[#501122]/30 text-[#501122] focus:ring-[#501122] cursor-pointer accent-[#501122]"
                              />
                            </div>

                            <div className="w-8 h-8 rounded-full bg-[#501122]/10 text-[#501122] flex items-center justify-center font-bold text-xs shrink-0">
                              {d.name ? d.name.substring(0, 2).toUpperCase() : 'DEL'}
                            </div>
                            <div>
                              <p className="font-medium text-[#501122] text-xs font-bold flex items-center gap-2 flex-wrap">
                                {d.name}
                                <span className="text-[10px] font-normal text-[#78686C] bg-white border border-[#501122]/10 px-2 py-0.5 rounded-full">
                                  {d.delivered_count} {d.delivered_count === 1 ? 'pedido' : 'pedidos'}
                                </span>
                                {isExcluded && (
                                  <span className="text-[9px] font-semibold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.2 rounded-full">
                                    Fuera del promedio
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-[#78686C] mt-0.5">
                                Haz clic para {isExpanded ? 'ocultar' : 'ver'} el desglose de pedidos
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-3">
                            <div className="text-right">
                              <p className="font-heading text-base text-[#3F634A]">{formatUSD(d.earned)}</p>
                              {d.pending_amount > 0 && (
                                <p className="text-[10px] text-amber-600 font-medium">
                                  +{formatUSD(d.pending_amount)} pendientes
                                </p>
                              )}
                            </div>
                            <div className="text-[#501122]">
                              {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </div>
                          </div>
                        </button>

                        {/* Accordion Order Breakdown */}
                        {isExpanded && (
                          <div className="px-3.5 pb-3.5 pt-1 border-t border-[#501122]/10 bg-white/80 space-y-2 animate-in fade-in duration-150">
                            <p className="text-[10px] uppercase font-bold tracking-wider text-[#78686C] mt-2 mb-1.5 flex items-center gap-1.5">
                              <Package className="h-3.5 w-3.5 text-[#501122]" /> Pedidos Entregados ({orderList.length})
                            </p>

                            {orderList.length === 0 ? (
                              <p className="text-xs text-[#78686C] italic py-2">
                                No hay detalle de pedidos individuales registrado para este repartidor en el período.
                              </p>
                            ) : (
                              <div className="divide-y divide-[#501122]/10 border border-[#501122]/10 rounded-xl bg-white overflow-hidden text-xs shadow-2xs">
                                {orderList.map((ord, idx) => (
                                  <div
                                    key={ord.id || idx}
                                    className="p-2.5 flex items-center justify-between hover:bg-[#FAF6F0]/50 transition-colors"
                                  >
                                    <div className="space-y-0.5 min-w-0 pr-2">
                                      <div className="flex items-center gap-2">
                                        <span className="font-bold text-[#501122] text-xs truncate">
                                          {ord.customer_name || 'Cliente sin nombre'}
                                        </span>
                                        {ord.order_number && (
                                          <span className="text-[10px] text-[#78686C] bg-[#FAF6F0] border border-[#501122]/10 px-1.5 py-0.2 rounded font-mono shrink-0">
                                            #{ord.order_number}
                                          </span>
                                        )}
                                      </div>
                                      {ord.items && ord.items.length > 0 && (
                                        <p className="text-[10px] text-[#78686C] truncate">
                                          {ord.items.map((it) => `${it.quantity}x ${it.flavor_name}`).join(', ')}
                                        </p>
                                      )}
                                    </div>

                                    <div className="text-right shrink-0">
                                      <span className="font-heading font-bold text-[#3F634A] text-xs">
                                        +{formatUSD(ord.delivery_fee)}
                                      </span>
                                      {ord.delivered_at && (
                                        <p className="text-[9px] text-[#78686C]">
                                          {new Date(ord.delivered_at).toLocaleTimeString([], {
                                            hour: '2-digit',
                                            minute: '2-digit',
                                          })}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
