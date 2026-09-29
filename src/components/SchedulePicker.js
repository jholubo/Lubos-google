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
    // Default to tomorrow
    const nowParts = getCaracasDateParts(new Date());
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomParts = getCaracasDateParts(tomorrow);
    return tomParts ? tomParts.dateStr : (nowParts ? nowParts.dateStr : '');
  });

  const [selectedTime, setSelectedTime] = useState(() => {
    if (value) {
      const p = getCaracasDateParts(value);
      if (p) return p.timeStr;
    }
    return '09:00';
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

  return (
    <div className="space-y-3" data-testid={`${testIdPrefix}-schedule-picker`}>
      {/* Header controls: En cola vs Programar vs De esperar aviso */}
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
              // Ensure we have a default scheduled date & time
              if (!value) {
                const defaultDate = dayOptions.find((d) => d.isTomorrow)?.dateStr || dayOptions[0]?.dateStr || '';
                setSelectedDate(defaultDate);
                setSelectedTime('09:00');
                updateSchedule(defaultDate, '09:00');
              }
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

      {/* Programar Details Area */}
      {scheduleMode === 'scheduled' && !waitForNotice && (
        <div className="bg-white/90 border border-[#501122]/15 rounded-2xl p-3.5 space-y-3.5 shadow-sm">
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
                    className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 border ${
                      isSelected
                        ? 'bg-[#501122] text-white border-[#501122] shadow-sm font-bold scale-[1.02]'
                        : 'bg-[#F3EBE0]/80 text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0] hover:border-[#501122]/30'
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
                className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 border ${
                  isCustomDate
                    ? 'bg-[#501122] text-white border-[#501122] shadow-sm font-bold scale-[1.02]'
                    : 'bg-[#F3EBE0]/80 text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0] hover:border-[#501122]/30'
                }`}
              >
                {isCustomDate && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                <Calendar className="h-3.5 w-3.5" />
                <span>Otra fecha</span>
              </button>
            </div>

            {/* Custom date picker input if custom date is active */}
            {isCustomDate && (
              <div className="pt-1">
                <Input
                  type="date"
                  value={selectedDate}
                  min={dayOptions[0]?.dateStr}
                  onChange={(e) => handleSelectCustomDate(e.target.value)}
                  className="bg-[#F3EBE0] border-[#501122]/20 h-10 rounded-xl px-3 text-xs text-[#501122] font-semibold"
                  data-testid={`${testIdPrefix}-custom-date-input`}
                />
              </div>
            )}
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
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                      selectedTime === qh
                        ? 'bg-[#501122] text-white border-[#501122]'
                        : 'bg-[#F3EBE0]/60 text-[#78686C] border-[#501122]/10 hover:text-[#501122]'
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
      )}

      {/* Wait for notice info box */}
      {waitForNotice && (
        <div className="p-3 rounded-2xl bg-gray-100 border border-gray-300 text-gray-700 text-xs flex items-center gap-2">
          <Hourglass className="h-4 w-4 shrink-0 text-gray-500 animate-pulse" />
          <span>
            El pedido queda registrado como <strong>esperar aviso</strong> (aparecerá apagado en gris en el mapa y en la cola hasta que el cliente avise).
          </span>
        </div>
      )}
    </div>
  );
}
