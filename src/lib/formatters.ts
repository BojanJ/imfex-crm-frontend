/**
 * Shared currency and 24-hour time formatting helpers (I18N-06).
 */

const mkdFormatter = new Intl.NumberFormat('mk-MK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats a number in Macedonian locale with 2 decimals and NO currency suffix
 * (used inside narrow PDF table cells where `(МКД)` is in the column header).
 */
export function formatAmountBare(amount: unknown): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  return mkdFormatter.format(safe);
}

export function formatCurrency(amount: unknown, showSign = false): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  const absFormatted = mkdFormatter.format(Math.abs(safe));
  if (safe < 0) return `-${absFormatted} МКД`;
  if (showSign && safe > 0) return `+${absFormatted} МКД`;
  return `${absFormatted} МКД`;
}

export function formatMkd(amount: unknown): string {
  return formatCurrency(amount, false);
}

/**
 * Formats an ISO timestamp, Date, 12h AM/PM string, or "HH:mm" string strictly as 24-hour "HH:mm".
 */
export function formatTime24(val?: string | Date | null, fallback = ''): string {
  if (!val) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    // Handle legacy 12-hour AM/PM strings (e.g. "2:15:30 PM" or "12:05 AM")
    const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|am|pm)$/i);
    if (ampmMatch) {
      let hours = parseInt(ampmMatch[1], 10);
      const mins = ampmMatch[2];
      const meridiem = ampmMatch[3].toUpperCase();
      if (meridiem === 'PM' && hours < 12) hours += 12;
      if (meridiem === 'AM' && hours === 12) hours = 0;
      return `${String(hours).padStart(2, '0')}:${mins}`;
    }
    const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})/);
    if (hhmmMatch) {
      return `${hhmmMatch[1].padStart(2, '0')}:${hhmmMatch[2]}`;
    }
    // Parse full ISO timestamps via Date so local timezone hours are respected
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
      const d = new Date(trimmed);
      if (!Number.isNaN(d.getTime())) {
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
    }
  }
  try {
    const d = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(d.getTime())) return fallback;
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return fallback;
  }
}

/**
 * 24-hour time slots (00:00 to 23:30 in 30-min increments) for locale-independent 24h pickers.
 */
export const TIME_SLOTS_24H: string[] = Array.from({ length: 48 }, (_, i) => {
  const h = String(Math.floor(i / 2)).padStart(2, '0');
  const m = i % 2 === 0 ? '00' : '30';
  return `${h}:${m}`;
});
