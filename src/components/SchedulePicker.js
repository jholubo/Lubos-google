import React, { useState, useEffect, useMemo } from 'react';
import { CalendarClock, Clock, Calendar, Hourglass, Check } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  getCaracasDateParts,
  formatScheduledDate,
  getRemainingDaysOfWeek,
} from '@/lib/scheduleUtils';

export default function SchedulePicker({
  value,
  onChange,
  scheduleMode = 'queue',
  onScheduleModeChange,
  waitForNotice = false,
  onWaitForNoticeChange,
  showQueueOption = true,
  showWaitNoticeOption = true,
  hideHeaderControls = false,
  testIdPrefix = 'of',
}) {
  // Parse current value or set defaults
  const currentParts = useMemo(() => {
    if (value) {
      const parts = getCaracasDateParts(value);
      if (parts) return parts;
    }
    const nowParts = getCaracasDateParts(new Date());
    // Default scheduled time: next full hour or tomorrow morning 09:00
    return nowParts;
  }, [value]);

  const [selectedDate, setSelectedDate] = useState(() => {
    if (value) {
      const p = getCaracasDateParts(value);
      if (p) return p.dateStr;
    }
    // Default to Hoy (today in Caracas time)
    const nowParts = getCaracasDateParts(new Date());
    return nowParts ? nowParts.dateStr : '';
  });

  const [selectedTime, setSelectedTime] = useState(() => {
    if (value) {
      const p = getCaracasDateParts(value);
      if (p) return p.timeStr;
    }
    const nowParts = getCaracasDateParts(new Date());
    if (nowParts) {
      const nextH = Math.min(20, Math.max(10, nowParts.hour + 1));
      return `${String(nextH).padStart(2, '0')}:00`;
    }
    return '11:00';
  });

  const [isCustomDate, setIsCustomDate] = useState(false);

  // Remaining days options for this week
  const dayOptions = useMemo(() => {
    return getRemainingDaysOfWeek(new Date());
  }, []);

  // Synchronize internal state with external value changes
  useEffect(() => {
    if (value) {
      const p = getCaracasDateParts(value);
      if (p) {
        setSelectedDate(p.dateStr);
        setSelectedTime(p.timeStr);
        const match = dayOptions.find((d) => d.dateStr === p.dateStr);
        setIsCustomDate(!match);
      }
    }
  }, [value, dayOptions]);

  // Emit updated datetime when date or time changes
  const updateSchedule = (newDate, newTime) => {
    const d = newDate || selectedDate;
    const t = newTime || selectedTime || '09:00';
    if (!d) return;
    const combinedStr = `${d}T${t}`;
    onChange(combinedStr);
  };

  const onChangeRef = React.useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Auto-initialize default date & time when switching to scheduled mode externally
  useEffect(() => {
    if (scheduleMode === 'scheduled' && !waitForNotice && !value) {
      const defaultDate = dayOptions.find((d) => d.isToday)?.dateStr || dayOptions[0]?.dateStr || '';
      const nowParts = getCaracasDateParts(new Date());
      let defaultTime = selectedTime;
      if (!defaultTime || defaultTime === '09:00') {
        if (nowParts) {
          const nextH = Math.min(20, Math.max(10, nowParts.hour + 1));
          defaultTime = `${String(nextH).padStart(2, '0')}:00`;
        } else {
          defaultTime = '11:00';
        }
      }
      if (defaultDate) {
        setIsCustomDate(false);
        setSelectedDate(defaultDate);
        setSelectedTime(defaultTime);
        onChangeRef.current?.(`${defaultDate}T${defaultTime}`);
      }
    }
  }, [scheduleMode, waitForNotice, value, dayOptions, selectedTime]);

  const handleSelectDay = (opt) => {
    setIsCustomDate(false);
    setSelectedDate(opt.dateStr);
    updateSchedule(opt.dateStr, selectedTime);
  };

  const handleSelectCustomDate = (dateVal) => {
    setIsCustomDate(true);
    setSelectedDate(dateVal);
    updateSchedule(dateVal, selectedTime);
  };

  const handleTimeChange = (timeVal) => {
    setSelectedTime(timeVal);
    updateSchedule(selectedDate, timeVal);
  };

  // Preview formatted text
  const scheduledPreviewText = useMemo(() => {
    if (!selectedDate || !selectedTime) return '';
    try {
      const isoLike = `${selectedDate}T${selectedTime}:00`;
      return formatScheduledDate(isoLike);
    } catch (_) {
      return '';
    }
  }, [selectedDate, selectedTime]);

  const quickHours = ['09:00', '11:00', '14:00', '16:00', '18:00', '20:00'];

  const isProgramarExpanded = scheduleMode === 'scheduled' && !waitForNotice;

  return (
    <div className={hideHeaderControls ? '' : 'space-y-3'} data-testid={`${testIdPrefix}-schedule-picker`}>
      {/* Header controls: En cola vs Programar vs De esperar aviso */}
      {!hideHeaderControls && (
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-[0.1em] text-[#78686C] flex items-center gap-1.5">
          <CalendarClock className="h-3.5 w-3.5" />
          Fecha de entrega
        </Label>
        <div className="flex flex-wrap gap-2 bg-[#F0E4D8] rounded-2xl p-1.5 w-fit">
          {showQueueOption && (
            <button
              type="button"
              onClick={() => {
                onScheduleModeChange?.('queue');
                onChange?.('');
                onWaitForNoticeChange?.(false);
              }}
              data-testid={`${testIdPrefix}-schedule-queue`}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-all ${
                scheduleMode === 'queue' && !waitForNotice
                  ? 'bg-[#501122] text-white shadow-md'
                  : 'text-[#78686C] hover:text-[#501122]'
              }`}
            >
              En cola (ASAP)
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onScheduleModeChange?.('scheduled');
              onWaitForNoticeChange?.(false);
              // Ensure we have a default scheduled date & time: "Hoy" por defecto
              const defaultDate = dayOptions.find((d) => d.isToday)?.dateStr || dayOptions[0]?.dateStr || '';
              const nowParts = getCaracasDateParts(new Date());
              let defaultTime = selectedTime;
              if (!defaultTime || defaultTime === '09:00') {
                if (nowParts) {
                  const nextH = Math.min(20, Math.max(10, nowParts.hour + 1));
                  defaultTime = `${String(nextH).padStart(2, '0')}:00`;
                } else {
                  defaultTime = '11:00';
                }
              }
              setIsCustomDate(false);
              setSelectedDate(defaultDate);
              setSelectedTime(defaultTime);
              updateSchedule(defaultDate, defaultTime);
            }}
            data-testid={`${testIdPrefix}-schedule-scheduled`}
            className={`px-4 py-2 rounded-full text-xs font-semibold transition-all ${
              scheduleMode === 'scheduled' && !waitForNotice
                ? 'bg-[#501122] text-white shadow-md'
                : 'text-[#78686C] hover:text-[#501122]'
            }`}
          >
            Programar
          </button>

          {showWaitNoticeOption && (
            <button
              type="button"
              onClick={() => onWaitForNoticeChange?.(!waitForNotice)}
              data-testid={`${testIdPrefix}-schedule-wait-notice`}
              className={`px-4 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
                waitForNotice
                  ? 'bg-gray-700 text-white shadow-md'
                  : 'text-[#78686C] hover:text-[#501122]'
              }`}
            >
              <Hourglass className="h-3.5 w-3.5" />
              De esperar aviso
            </button>
          )}
        </div>
      </div>
      )}

      {/* Programar Details Area (Smooth animated accordion) */}
      <div
        className={`grid transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isProgramarExpanded
            ? 'grid-rows-[1fr] opacity-100 pt-1'
            : 'grid-rows-[0fr] opacity-0 pt-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">
          <div className="bg-white/95 border border-[#501122]/15 rounded-2xl p-3.5 space-y-3.5 shadow-sm">
            {/* Day selection buttons */}
            <div className="space-y-2">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-[#501122] flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-[#501122]" />
                Día de entrega
              </Label>
              <div className="flex flex-wrap gap-1.5" data-testid={`${testIdPrefix}-day-buttons`}>
                {dayOptions.map((opt) => {
                  const isSelected = !isCustomDate && selectedDate === opt.dateStr;
                  return (
                    <button
                      key={opt.dateStr}
                      type="button"
                      onClick={() => handleSelectDay(opt)}
                      data-testid={`${testIdPrefix}-day-btn-${opt.diffDays}`}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all duration-200 flex items-center gap-1.5 border ${
                        isSelected
                          ? 'bg-[#501122] text-white border-[#501122] shadow-sm font-bold -translate-y-0.5 scale-[1.02]'
                          : 'bg-[#F3EBE0]/80 text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0] hover:border-[#501122]/30 active:scale-95'
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}

                {/* Custom date button */}
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomDate(true);
                    if (!selectedDate) {
                      const todayStr = dayOptions[0]?.dateStr || '';
                      setSelectedDate(todayStr);
                      updateSchedule(todayStr, selectedTime);
                    }
                  }}
                  data-testid={`${testIdPrefix}-custom-date-btn`}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all duration-200 flex items-center gap-1.5 border ${
                    isCustomDate
                      ? 'bg-[#501122] text-white border-[#501122] shadow-sm font-bold -translate-y-0.5 scale-[1.02]'
                      : 'bg-[#F3EBE0]/80 text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0] hover:border-[#501122]/30 active:scale-95'
                  }`}
                >
                  {isCustomDate && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Otra fecha</span>
                </button>
              </div>

              {/* Custom date picker input if custom date is active */}
              <div
                className={`grid transition-all duration-250 ease-out ${
                  isCustomDate ? 'grid-rows-[1fr] opacity-100 pt-1' : 'grid-rows-[0fr] opacity-0 pt-0 pointer-events-none'
                }`}
              >
                <div className="overflow-hidden">
                  <Input
                    type="date"
                    value={selectedDate}
                    min={dayOptions[0]?.dateStr}
                    onChange={(e) => handleSelectCustomDate(e.target.value)}
                    className="bg-[#F3EBE0] border-[#501122]/20 h-10 rounded-xl px-3 text-xs text-[#501122] font-semibold"
                    data-testid={`${testIdPrefix}-custom-date-input`}
                  />
                </div>
              </div>
            </div>

            {/* Time selection */}
            <div className="space-y-2">
              <Label className="text-[11px] font-bold uppercase tracking-wider text-[#501122] flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-[#501122]" />
                Hora de entrega
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  type="time"
                  value={selectedTime}
                  onChange={(e) => handleTimeChange(e.target.value)}
                  className="bg-[#F3EBE0] border-[#501122]/20 h-11 rounded-xl px-3 text-sm font-bold text-[#501122] w-36 text-center"
                  data-testid={`${testIdPrefix}-scheduled-time-input`}
                />
                {/* Quick time pills */}
                <div className="flex flex-wrap gap-1 flex-1 overflow-x-auto py-0.5">
                  {quickHours.map((qh) => (
                    <button
                      key={qh}
                      type="button"
                      onClick={() => handleTimeChange(qh)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all duration-200 ${
                        selectedTime === qh
                          ? 'bg-[#501122] text-white border-[#501122] -translate-y-0.5 shadow-2xs'
                          : 'bg-[#F3EBE0]/60 text-[#78686C] border-[#501122]/10 hover:text-[#501122] active:scale-95'
                      }`}
                    >
                      {qh}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Live formatted summary badge */}
            {scheduledPreviewText && (
              <div
                className="bg-[#501122]/10 border border-[#501122]/20 rounded-xl p-2.5 flex items-center gap-2 text-xs text-[#501122] font-bold"
                data-testid={`${testIdPrefix}-schedule-preview`}
              >
                <CalendarClock className="h-4 w-4 text-[#501122] shrink-0" />
                <span>
                  Programado para: <span className="underline decoration-[#501122]/40">{scheduledPreviewText}</span>
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Wait for notice info box (Smooth animated accordion) */}
      <div
        className={`grid transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          waitForNotice
            ? 'grid-rows-[1fr] opacity-100 pt-1'
            : 'grid-rows-[0fr] opacity-0 pt-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">
          <div className="p-3 rounded-2xl bg-gray-100 border border-gray-300 text-gray-700 text-xs flex items-center gap-2">
            <Hourglass className="h-4 w-4 shrink-0 text-gray-500 animate-pulse" />
            <span>
              El pedido queda registrado como <strong>esperar aviso</strong> (aparecerá apagado en gris en el mapa y en la cola hasta que el cliente avise).
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
