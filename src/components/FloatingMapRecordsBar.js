import { useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';

const fireCelebrationConfetti = () => {
  const end = Date.now() + 2000;
  const colors = ['#16a34a', '#22c55e', '#4ade80', '#bbf7d0'];
  (function frame() {
    confetti({ particleCount: 5, angle: 60, spread: 70, origin: { x: 0.3, y: 0.92 }, colors });
    confetti({ particleCount: 5, angle: 120, spread: 70, origin: { x: 0.95, y: 0.92 }, colors });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
};

function getStageStyles(barPct, broken) {
  if (broken || barPct > 75) {
    return {
      barClass: 'bg-gradient-to-r from-[#15803D] to-[#22C55E]',
      pinBg: '#16A34A',
      pinRing: 'ring-emerald-200/80',
    };
  }
  if (barPct > 50) {
    return {
      barClass: 'bg-gradient-to-r from-[#1D4ED8] to-[#3B82F6]',
      pinBg: '#2563EB',
      pinRing: 'ring-blue-200/80',
    };
  }
  return {
    barClass: 'bg-gradient-to-r from-[#6B172E] to-[#9E2445]',
    pinBg: '#7A1D35',
    pinRing: 'ring-[#FBF6CA]/60',
  };
}

function MapPinMarker({
  barPct,
  displayPct,
  pinBg,
  pinRing,
  broken,
  elevated = false,
  stemToLowerBar = false,
  title,
}) {
  const clampedLeft = Math.min(100, Math.max(0, Number.isFinite(barPct) ? barPct : 0));
  const extraLiftPx = elevated ? 24 : 0;

  return (
    <div
      className="pointer-events-none absolute bottom-[18px] -translate-x-1/2 z-30 flex flex-col items-center transition-[left] duration-700 ease-out"
      style={{ left: `${clampedLeft}%` }}
      title={title}
    >
      <div className={`flex flex-col items-center ${broken ? 'animate-record-pulse' : ''}`}>
        <div
          className={`px-2 py-[2.5px] rounded-full text-[10px] font-extrabold tabular-nums text-white leading-none whitespace-nowrap shadow-[0_3px_10px_rgba(0,0,0,0.45)] ring-1 ${pinRing} transition-colors duration-500`}
          style={{ backgroundColor: pinBg }}
        >
          {displayPct}%
        </div>

        <span
          aria-hidden="true"
          className="w-0 h-0 -mt-[0.5px] border-l-[4.5px] border-r-[4.5px] border-t-[6px] border-l-transparent border-r-transparent transition-[border-top-color] duration-500"
          style={{ borderTopColor: pinBg }}
        />

        {extraLiftPx > 0 && (
          <span
            aria-hidden="true"
            className="w-[1.5px] rounded-full opacity-90 transition-colors duration-500"
            style={{ height: `${extraLiftPx}px`, backgroundColor: pinBg }}
          />
        )}
      </div>

      {stemToLowerBar && (
        <span
          aria-hidden="true"
          className="absolute top-full left-1/2 -translate-x-1/2 w-[1.5px] h-[10px] opacity-85 pointer-events-none"
          style={{ backgroundColor: pinBg }}
        />
      )}
    </div>
  );
}

export default function FloatingMapRecordsBar({ recordsProgress }) {
  const initializedRef = useRef(false);
  const lastDailyBrokenRef = useRef(false);
  const lastMonthlyBrokenRef = useRef(false);

  const todayBroken = Boolean(recordsProgress?.today?.broken);
  const monthBroken = Boolean(recordsProgress?.month?.broken);

  useEffect(() => {
    if (!recordsProgress) return;
    if (!initializedRef.current) {
      lastDailyBrokenRef.current = todayBroken;
      lastMonthlyBrokenRef.current = monthBroken;
      initializedRef.current = true;
      return;
    }
    if ((todayBroken && !lastDailyBrokenRef.current) || (monthBroken && !lastMonthlyBrokenRef.current)) {
      fireCelebrationConfetti();
    }
    lastDailyBrokenRef.current = todayBroken;
    lastMonthlyBrokenRef.current = monthBroken;
  }, [recordsProgress, todayBroken, monthBroken]);

  if (!recordsProgress?.today || !recordsProgress?.month) return null;

  const dailyDisplayPct = Math.max(0, Math.round(Number(recordsProgress.today.pct) || 0));
  const monthlyDisplayPct = Math.max(0, Math.round(Number(recordsProgress.month.pct) || 0));

  // Barra y puntero avanzan de 0 a 100% y se quedan en el final cuando se rompe el récord
  const dailyBarPct = Math.min(100, dailyDisplayPct);
  const monthlyBarPct = Math.min(100, monthlyDisplayPct);

  const dailyStyles = getStageStyles(dailyBarPct, todayBroken);
  const monthlyStyles = getStageStyles(monthlyBarPct, monthBroken);

  const pinsAreClose = Math.abs(dailyBarPct - monthlyBarPct) < 16;

  return (
    <div
      className="hidden sm:flex pointer-events-none absolute bottom-3 sm:left-[440px] md:left-[460px] right-3 z-30 justify-center select-none"
      data-testid="delivery-room-records-bar"
    >
      <div className="pointer-events-auto relative w-full max-w-[720px] rounded-2xl bg-[#160E12]/60 backdrop-blur-md border border-white/12 shadow-[0_12px_40px_rgba(0,0,0,0.45)] px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          {/* Ancla 0% */}
          <span className="shrink-0 text-[10px] font-bold tabular-nums text-[#FBF6CA]/75 leading-none">
            0%
          </span>

          {/* Bloque de las 2 barras pegadas (diaria arriba, mensual abajo) + punteros animados de porcentaje */}
          <div className="relative flex-1 min-w-0">
            <MapPinMarker
              barPct={dailyBarPct}
              displayPct={dailyDisplayPct}
              pinBg={dailyStyles.pinBg}
              pinRing={dailyStyles.pinRing}
              broken={todayBroken}
              elevated={pinsAreClose}
              stemToLowerBar={false}
              title={`Avance diario: ${dailyDisplayPct}%`}
            />

            <MapPinMarker
              barPct={monthlyBarPct}
              displayPct={monthlyDisplayPct}
              pinBg={monthlyStyles.pinBg}
              pinRing={monthlyStyles.pinRing}
              broken={monthBroken}
              elevated={false}
              stemToLowerBar={true}
              title={`Avance mensual: ${monthlyDisplayPct}%`}
            />

            <div className="flex flex-col gap-[2px] w-full">
              {/* Barra superior: Récord diario */}
              <div
                className="relative w-full h-[8px] rounded-full bg-[#FBF6CA]/25 ring-1 ring-inset ring-white/15 overflow-hidden"
                data-testid="map-record-daily"
                title={`Avance diario: ${dailyDisplayPct}%`}
              >
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-700 ease-out ${dailyStyles.barClass} ${
                    todayBroken ? 'animate-record-pulse' : ''
                  }`}
                  style={{ width: `${dailyBarPct}%` }}
                />
                <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[25%] w-[1.5px] -translate-x-1/2 bg-[#160E12]/70 z-10" />
                <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[50%] w-[1.5px] -translate-x-1/2 bg-[#160E12]/70 z-10" />
                <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[75%] w-[1.5px] -translate-x-1/2 bg-[#160E12]/70 z-10" />
              </div>

              {/* Barra inferior: Récord mensual */}
              <div
                className="relative w-full h-[8px] rounded-full bg-[#FBF6CA]/25 ring-1 ring-inset ring-white/15 overflow-hidden"
                data-testid="map-record-monthly"
                title={`Avance mensual: ${monthlyDisplayPct}%`}
              >
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-700 ease-out ${monthlyStyles.barClass} ${
                    monthBroken ? 'animate-record-pulse' : ''
                  }`}
                  style={{ width: `${monthlyBarPct}%` }}
                />
                <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[25%] w-[1.5px] -translate-x-1/2 bg-[#160E12]/70 z-10" />
                <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[50%] w-[1.5px] -translate-x-1/2 bg-[#160E12]/70 z-10" />
                <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[75%] w-[1.5px] -translate-x-1/2 bg-[#160E12]/70 z-10" />
              </div>
            </div>
          </div>

          {/* Ancla 100% */}
          <span
            className={`shrink-0 text-[10px] font-bold tabular-nums leading-none transition-colors duration-500 ${
              todayBroken || monthBroken ? 'text-emerald-400 animate-record-pulse' : 'text-[#FBF6CA]/75'
            }`}
          >
            100%
          </span>
        </div>
      </div>
    </div>
  );
}
