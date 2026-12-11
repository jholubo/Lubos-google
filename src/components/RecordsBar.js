import { useState, useEffect, useCallback, useRef } from 'react';
import confetti from 'canvas-confetti';
import api, { formatUSD } from '@/lib/api';
import { getLocalCache, setLocalCache } from '@/lib/cache';
import { useAuth } from '@/contexts/AuthContext';

const fireConfetti = () => {
  const end = Date.now() + 2000;
  const colors = ['#16a34a', '#22c55e', '#4ade80', '#bbf7d0'];
  (function frame() {
    confetti({ particleCount: 5, angle: 60, spread: 70, origin: { x: 0, y: 0.92 }, colors });
    confetti({ particleCount: 5, angle: 120, spread: 70, origin: { x: 1, y: 0.92 }, colors });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
};

function getStageStyles(pct, broken) {
  if (broken || pct > 75) {
    return {
      barClass: 'bg-gradient-to-r from-[#15803D] to-[#22C55E]',
      pinBg: '#16A34A',
      recordTextClass: broken ? 'text-[#15803D] font-extrabold' : 'text-[#501122]/85',
    };
  }
  if (pct > 50) {
    return {
      barClass: 'bg-gradient-to-r from-[#1D4ED8] to-[#3B82F6]',
      pinBg: '#2563EB',
      recordTextClass: 'text-[#501122]/85',
    };
  }
  return {
    barClass: 'bg-gradient-to-r from-[#501122] to-[#7A1D35]',
    pinBg: '#501122',
    recordTextClass: 'text-[#501122]/85',
  };
}

function LocationPinMarker({ pct, revenue, pinBg, broken, elevated = false, stemToLowerBar = false, title }) {
  const clampedPct = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
  const extraLiftPx = elevated ? 25 : 0;

  return (
    <div
      className="pointer-events-none absolute bottom-[17.5px] -translate-x-1/2 z-30 flex flex-col items-center transition-[left] duration-700 ease-out"
      style={{ left: `clamp(22px, ${clampedPct}%, calc(100% - 22px))` }}
      title={title}
    >
      {/* Burbuja centrada exactamente encima del puntero */}
      <div
        className={`flex flex-col items-center ${broken ? 'animate-record-pulse' : ''}`}
      >
        <div
          className="px-2 py-[2.5px] rounded-full text-[10px] font-extrabold tabular-nums text-white leading-none whitespace-nowrap shadow-[0_2px_6px_rgba(0,0,0,0.22)] ring-1 ring-white/85 transition-colors duration-500"
          style={{ backgroundColor: pinBg }}
        >
          {formatUSD(revenue)}
        </div>

        {/* Puntero triangular centrado exactamente debajo de la burbuja y justo sobre el borde de la barra */}
        <span
          aria-hidden="true"
          className="w-0 h-0 -mt-[0.5px] border-l-[4.5px] border-r-[4.5px] border-t-[6px] border-l-transparent border-r-transparent transition-[border-top-color] duration-500"
          style={{ borderTopColor: pinBg }}
        />

        {/* Tallo vertical fino solo si se eleva para no tapar el otro pin */}
        {extraLiftPx > 0 && (
          <span
            aria-hidden="true"
            className="w-[1.5px] rounded-full opacity-90 transition-colors duration-500"
            style={{ height: `${extraLiftPx}px`, backgroundColor: pinBg }}
          />
        )}
      </div>

      {/* Línea guía sutil hacia la barra inferior cuando corresponde al récord mensual */}
      {stemToLowerBar && (
        <span
          aria-hidden="true"
          className="absolute top-full left-1/2 -translate-x-1/2 w-[1.5px] h-[9.5px] opacity-80 pointer-events-none"
          style={{ backgroundColor: pinBg }}
        />
      )}
    </div>
  );
}

export default function RecordsBar() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [data, setData] = useState(() => (isAdmin ? getLocalCache('dashboard_records') : null));

  const lastDailyBrokenRef = useRef(false);
  const lastMonthlyBrokenRef = useRef(false);
  const initializedRef = useRef(false);
  const debounceRef = useRef(null);

  const applyRecordsData = useCallback((d) => {
    if (d && typeof d === 'object' && d.today && d.month) {
      setLocalCache('dashboard_records', d);
      if (!initializedRef.current) {
        lastDailyBrokenRef.current = Boolean(d.today?.broken);
        lastMonthlyBrokenRef.current = Boolean(d.month?.broken);
        initializedRef.current = true;
      } else {
        if (d.today?.broken && !lastDailyBrokenRef.current) fireConfetti();
        if (d.month?.broken && !lastMonthlyBrokenRef.current) fireConfetti();
        lastDailyBrokenRef.current = Boolean(d.today?.broken);
        lastMonthlyBrokenRef.current = Boolean(d.month?.broken);
      }
      setData(d);
    }
  }, []);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const r = await api.get('/dashboard/records');
      applyRecordsData(r.data);
    } catch { /* conservar último dato */ }
  }, [applyRecordsData, isAdmin]);

  // Hidratación por caché + bootstrap + SSE (sin polling)
  useEffect(() => {
    if (!isAdmin) return;
    const cRec = getLocalCache('dashboard_records');
    if (cRec && typeof cRec === 'object' && cRec.today && cRec.month) {
      applyRecordsData(cRec);
    }

    let bootstrapReceived = false;
    const onBootstrap = (e) => {
      if (e.detail?.records) {
        bootstrapReceived = true;
        applyRecordsData(e.detail.records);
      }
    };

    const onOrdersChanged = (e) => {
      const detail = e?.detail || {};
      const action = detail.action;
      const affectsRevenue =
        action === 'create' ||
        action === 'convert_quote' ||
        action === 'delete' ||
        action === 'update' ||
        action === 'edit' ||
        (action === 'status_change' &&
          (detail.status === 'cancelado' ||
            detail.previous_status === 'sin_pagar' ||
            detail.previous_status === 'cancelado'));

      if (!affectsRevenue) return;

      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        load();
      }, 1500);
    };

    window.addEventListener('lubos:bootstrap-ready', onBootstrap);
    window.addEventListener('lubos:orders-changed', onOrdersChanged);

    const fallbackTimer = setTimeout(() => {
      if (!bootstrapReceived && !getLocalCache('dashboard_records')) {
        load();
      }
    }, 1200);

    return () => {
      window.removeEventListener('lubos:bootstrap-ready', onBootstrap);
      window.removeEventListener('lubos:orders-changed', onOrdersChanged);
      clearTimeout(fallbackTimer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [applyRecordsData, isAdmin, load]);

  if (!isAdmin || !data || !data.today || !data.month) return null;

  const today = data.today || { record: 0, revenue: 0, broken: false };
  const month = data.month || { record: 0, revenue: 0, broken: false, is_first_month: true };

  const todayRecord = Number(today.record) || 0;
  const todayRevenue = Number(today.revenue) || 0;
  const monthRecord = Number(month.record) || 0;
  const monthRevenue = Number(month.revenue) || 0;

  const dailyPct = todayRecord > 0 ? Math.min(100, (todayRevenue / todayRecord) * 100) : (todayRevenue > 0 ? 100 : 0);
  const monthlyPct = month.is_first_month
    ? 100
    : monthRecord > 0
      ? Math.min(100, (monthRevenue / monthRecord) * 100)
      : (monthRevenue > 0 ? 100 : 0);
  const dailyBroken = Boolean(today.broken);
  const monthlyBroken = Boolean(month.broken);

  const dailyStyles = getStageStyles(dailyPct, dailyBroken);
  const monthlyStyles = getStageStyles(monthlyPct, monthlyBroken);

  const dailyRecordLabel = todayRecord > 0 ? formatUSD(todayRecord) : '--';
  const monthlyRecordLabel = month.is_first_month ? '---' : monthRecord > 0 ? formatUSD(monthRecord) : '--';

  const dailyTooltip = `Récord diario: ${formatUSD(todayRevenue)} / ${dailyRecordLabel} (${Math.round(dailyPct)}%)`;
  const monthlyTooltip = `Récord mensual: ${formatUSD(monthRevenue)} / ${monthlyRecordLabel} (${Math.round(monthlyPct)}%)`;

  // Si ambos marcadores están cerca horizontalmente, eleva el diario para evitar superposición
  const pinsAreClose = Math.abs(dailyPct - monthlyPct) < 11;

  return (
    <div
      className="fixed bottom-0 left-0 md:left-16 right-0 z-30 pointer-events-none select-none"
      data-testid="records-bar"
    >
      <div className="flex items-end w-full">
        {/* Bloque de las 2 barras pegadas abajo + pines de ubicación exactamente encima del borde de avance */}
        <div className="relative flex-1 min-w-0">
          {/* Pin Diario (exactamente sobre el borde superior donde va la barra diaria) */}
          <LocationPinMarker
            pct={dailyPct}
            revenue={todayRevenue}
            pinBg={dailyStyles.pinBg}
            broken={dailyBroken}
            elevated={pinsAreClose}
            stemToLowerBar={false}
            title={dailyTooltip}
          />
          {/* Pin Mensual (exactamente sobre el borde de avance con guía fina hacia la barra mensual) */}
          <LocationPinMarker
            pct={monthlyPct}
            revenue={monthRevenue}
            pinBg={monthlyStyles.pinBg}
            broken={monthlyBroken}
            elevated={false}
            stemToLowerBar={true}
            title={monthlyTooltip}
          />

          {/* Dos barras un poco más gruesas (8px c/u) pegadas juntas al borde inferior */}
          <div className="pointer-events-auto flex flex-col gap-[1.5px] w-full bg-white/90 shadow-[0_-1px_8px_rgba(80,17,34,0.08)]">
            {/* Barra superior: Récord diario */}
            <div
              className="relative w-full h-[8px] bg-[#501122]/12 overflow-hidden"
              data-testid="record-daily"
              title={dailyTooltip}
            >
              <div
                className={`h-full transition-[width,background-color] duration-700 ease-out ${dailyStyles.barClass} ${
                  dailyBroken ? 'animate-record-pulse' : ''
                }`}
                style={{ width: `${dailyPct}%` }}
              />
              <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[25%] w-[1.5px] -translate-x-1/2 bg-white/90 z-10" />
              <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[50%] w-[1.5px] -translate-x-1/2 bg-white/90 z-10" />
              <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[75%] w-[1.5px] -translate-x-1/2 bg-white/90 z-10" />
            </div>

            {/* Barra inferior: Récord mensual */}
            <div
              className="relative w-full h-[8px] bg-[#501122]/12 overflow-hidden"
              data-testid="record-monthly"
              title={monthlyTooltip}
            >
              <div
                className={`h-full transition-[width,background-color] duration-700 ease-out ${monthlyStyles.barClass} ${
                  monthlyBroken ? 'animate-record-pulse' : ''
                }`}
                style={{ width: `${monthlyPct}%` }}
              />
              <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[25%] w-[1.5px] -translate-x-1/2 bg-white/90 z-10" />
              <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[50%] w-[1.5px] -translate-x-1/2 bg-white/90 z-10" />
              <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[75%] w-[1.5px] -translate-x-1/2 bg-white/90 z-10" />
            </div>
          </div>
        </div>

        {/* Al final a la derecha: montos limpios de los récords actuales alineados con cada barra */}
        <div className="pointer-events-auto shrink-0 flex flex-col justify-center items-end gap-[1.5px] bg-[#FBF7F0]/92 backdrop-blur-xs pl-2 pr-2.5 h-[17.5px]">
          <span
            className={`text-[9.5px] font-bold tabular-nums leading-[8px] whitespace-nowrap transition-colors duration-500 ${dailyStyles.recordTextClass} ${
              dailyBroken ? 'animate-record-pulse' : ''
            }`}
            title={dailyTooltip}
          >
            {dailyRecordLabel}
          </span>
          <span
            className={`text-[9.5px] font-bold tabular-nums leading-[8px] whitespace-nowrap transition-colors duration-500 ${monthlyStyles.recordTextClass} ${
              monthlyBroken ? 'animate-record-pulse' : ''
            }`}
            title={monthlyTooltip}
          >
            {monthlyRecordLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
