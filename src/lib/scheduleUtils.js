// Utility functions for scheduled orders, relative date formatting, and intuitive day buttons

const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTH_NAMES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
];

/**
 * Extracts year, month, day, hour, minute for Caracas time (America/Caracas)
 */
export function getCaracasDateParts(date = new Date()) {
  if (!date) return null;
  if (typeof date === 'string') {
    // If it's a simple "YYYY-MM-DDTHH:mm" format without timezone offset, treat it directly as Caracas time
    const match = date.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (match && !date.endsWith('Z') && !date.includes('+') && !date.slice(10).includes('-')) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10);
      const day = parseInt(match[3], 10);
      const hour = parseInt(match[4], 10);
      const minute = parseInt(match[5], 10);
      const pad = (n) => String(n).padStart(2, '0');
      return {
        year,
        month,
        day,
        hour,
        minute,
        dateStr: `${year}-${pad(month)}-${pad(day)}`,
        timeStr: `${pad(hour)}:${pad(minute)}`,
        dateObj: new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00-04:00`),
      };
    }
  }

  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return null;

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hour12: false,
    });
    const parts = formatter.formatToParts(d);
    const map = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    const year = parseInt(map.year, 10);
    const month = parseInt(map.month, 10);
    const day = parseInt(map.day, 10);
    const rawHour = parseInt(map.hour, 10);
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = parseInt(map.minute, 10);
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${year}-${pad(month)}-${pad(day)}`;
    const timeStr = `${pad(hour)}:${pad(minute)}`;

    return { year, month, day, hour, minute, dateStr, timeStr, dateObj: d };
  } catch (_) {
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const hour = d.getHours();
    const minute = d.getMinutes();
    const pad = (n) => String(n).padStart(2, '0');
    return {
      year,
      month,
      day,
      hour,
      minute,
      dateStr: `${year}-${pad(month)}-${pad(day)}`,
      timeStr: `${pad(hour)}:${pad(minute)}`,
      dateObj: d,
    };
  }
}

/**
 * Calculates calendar day difference between target date and base date in Caracas time
 * 0 = today, 1 = tomorrow, 2 = day after tomorrow, etc.
 */
export function getCalendarDayDiff(targetDate, baseDate = new Date()) {
  const t = getCaracasDateParts(targetDate);
  const b = getCaracasDateParts(baseDate);
  if (!t || !b) return 0;

  const targetUtc = Date.UTC(t.year, t.month - 1, t.day);
  const baseUtc = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((targetUtc - baseUtc) / (1000 * 60 * 60 * 24));
}

/**
 * Returns true if the scheduled date is for a future calendar day (tomorrow or later) in Caracas time.
 */
export function isScheduledForFutureDay(targetDate, baseDate = new Date()) {
  if (!targetDate) return false;
  return getCalendarDayDiff(targetDate, baseDate) > 0;
}

/**
 * Formats time in 12-hour format with a. m. / p. m. in Caracas timezone
 */
export function formatTimeCaracas(date) {
  if (!date) return '';
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';

  try {
    return d.toLocaleTimeString('es-VE', {
      timeZone: 'America/Caracas',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch (_) {
    let h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    const ampm = h >= 12 ? 'p. m.' : 'a. m.';
    h = h % 12 || 12;
    return `${String(h).padStart(2, '0')}:${m} ${ampm}`;
  }
}

/**
 * Formats a scheduled date into a friendly, intuitive string:
 * - "Hoy a las 09:00 a. m."
 * - "Mañana a las 09:00 a. m."
 * - "Viernes a las 09:00 a. m." (if within next 2-6 days)
 * - "18 de agosto a las 09:00 a. m." (if further ahead or past)
 */
export function formatScheduledDate(scheduledFor, baseDate = new Date()) {
  if (!scheduledFor) return '';
  const d = typeof scheduledFor === 'string' || typeof scheduledFor === 'number' ? new Date(scheduledFor) : scheduledFor;
  if (isNaN(d.getTime())) return '';

  const tParts = getCaracasDateParts(d);
  if (!tParts) return '';

  const diff = getCalendarDayDiff(d, baseDate);
  const timeStr = formatTimeCaracas(d);

  const targetUtcDate = new Date(Date.UTC(tParts.year, tParts.month - 1, tParts.day));
  const dayOfWeekIndex = targetUtcDate.getUTCDay();
  const dayName = DAY_NAMES[dayOfWeekIndex];
  const monthName = MONTH_NAMES[tParts.month - 1] || '';

  if (diff === 0) {
    return `Hoy a las ${timeStr}`;
  }
  if (diff === 1) {
    return `Mañana a las ${timeStr}`;
  }
  if (diff >= 2 && diff <= 6) {
    return `${dayName} a las ${timeStr}`;
  }
  if (diff === -1) {
    return `Ayer a las ${timeStr}`;
  }

  return `${tParts.day} de ${monthName} a las ${timeStr}`;
}

/**
 * Format specifically for map markers / pins:
 * When the scheduled date is TODAY (the same day), ONLY show the time (e.g., "09:00 a. m.").
 * For other days, format with day reference.
 */
export function formatMapScheduleLabel(scheduledFor, baseDate = new Date()) {
  if (!scheduledFor) return null;
  const d = typeof scheduledFor === 'string' || typeof scheduledFor === 'number' ? new Date(scheduledFor) : scheduledFor;
  if (isNaN(d.getTime())) return null;

  const diff = getCalendarDayDiff(d, baseDate);
  const timeStr = formatTimeCaracas(d);

  if (diff === 0) {
    return timeStr;
  }
  return formatScheduledDate(d, baseDate);
}

/**
 * Generates intuitive quick-select day options based on the current date:
 * - Hoy
 * - Mañana [Día] (e.g. "Mañana viernes")
 * - Rest of the days of the week (e.g. "Sábado", "Domingo", etc.)
 * - "Otra fecha"
 */
export function getRemainingDaysOfWeek(baseDate = new Date()) {
  const bParts = getCaracasDateParts(baseDate);
  if (!bParts) return [];

  const baseUtc = new Date(Date.UTC(bParts.year, bParts.month - 1, bParts.day));
  const baseDayOfWeek = baseUtc.getUTCDay(); // 0 = Domingo, 1 = Lunes, ..., 6 = Sábado

  const options = [];
  const pad = (n) => String(n).padStart(2, '0');

  // Option 0: Hoy
  const todayDateStr = `${bParts.year}-${pad(bParts.month)}-${pad(bParts.day)}`;
  options.push({
    id: todayDateStr,
    dateStr: todayDateStr,
    label: 'Hoy',
    dayName: DAY_NAMES[baseDayOfWeek],
    diffDays: 0,
    isToday: true,
    isTomorrow: false,
  });

  // Calculate days to generate:
  // If today is Sunday (0): tomorrow is Monday (1), and remaining are Tue, Wed, Thu, Fri, Sat (until end of week)
  // If today is Monday-Thursday: tomorrow is next day, and then remaining days until Sunday
  // If today is Friday or Saturday: tomorrow is next day, plus next 2-3 upcoming days so there are always useful quick buttons
  let totalDaysToGenerate = 0;
  if (baseDayOfWeek === 0) {
    // Sunday -> 6 days ahead (Mon to Sat)
    totalDaysToGenerate = 6;
  } else if (baseDayOfWeek === 5) {
    // Friday -> tomorrow Saturday, plus Sunday, plus Monday, Tuesday (4 days ahead)
    totalDaysToGenerate = 4;
  } else if (baseDayOfWeek === 6) {
    // Saturday -> tomorrow Sunday, plus Monday, Tuesday, Wednesday (4 days ahead)
    totalDaysToGenerate = 4;
  } else {
    // Monday to Thursday -> all days until Sunday (7 - baseDayOfWeek)
    totalDaysToGenerate = 7 - baseDayOfWeek;
  }

  for (let i = 1; i <= totalDaysToGenerate; i++) {
    const targetUtc = new Date(baseUtc.getTime() + i * 24 * 60 * 60 * 1000);
    const tYear = targetUtc.getUTCFullYear();
    const tMonth = targetUtc.getUTCMonth() + 1;
    const tDay = targetUtc.getUTCDate();
    const tDayOfWeek = targetUtc.getUTCDay();
    const dateStr = `${tYear}-${pad(tMonth)}-${pad(tDay)}`;
    const dayName = DAY_NAMES[tDayOfWeek];

    if (i === 1) {
      options.push({
        id: dateStr,
        dateStr,
        label: `Mañana ${dayName.toLowerCase()}`,
        dayName,
        diffDays: 1,
        isToday: false,
        isTomorrow: true,
      });
    } else {
      options.push({
        id: dateStr,
        dateStr,
        label: dayName,
        dayName,
        diffDays: i,
        isToday: false,
        isTomorrow: false,
      });
    }
  }

  return options;
}

/**
 * Returns today's date in Caracas (America/Caracas) as 'YYYY-MM-DD'
 */
export function getCaracasTodayStr() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(new Date());
  } catch (_) {
    const p = getCaracasDateParts(new Date());
    return p ? p.dateStr : new Date().toISOString().substring(0, 10);
  }
}

/**
 * Returns current month in Caracas (America/Caracas) as 'YYYY-MM'
 */
export function getCaracasMonthStr() {
  return getCaracasTodayStr().substring(0, 7);
}

/**
 * Robust formatter for date and time in Caracas timezone
 */
export function formatCaracasDateTime(iso, options = {}) {
  if (!iso) return '';
  const parts = getCaracasDateParts(iso);
  if (!parts) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${pad(parts.day)}/${pad(parts.month)}/${parts.year}`;
  const timeStr = formatTimeCaracas(iso);
  if (options.multiline) {
    return { dateStr, timeStr };
  }
  return `${dateStr}, ${timeStr}`;
}

/**
 * Detects if an order originated from the public web store
 */
export function isWebOrder(order) {
  if (!order) return false;
  return Boolean(
    order.created_by === 'public_online' ||
    String(order.order_number || '').startsWith('WEB-') ||
    String(order.quote_description || '').startsWith('ONLINE_ORDER') ||
    String(order.notes || '').includes('[PEDIDO EN LÍNEA')
  );
}
