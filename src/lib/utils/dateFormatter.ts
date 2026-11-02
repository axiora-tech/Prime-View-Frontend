/**
 * Strict DD/MM/YYYY date formatter using Asia/Karachi calendar date.
 * - Date-only values (YYYY-MM-DD) are split directly into parts and never passed through
 *   new Date() in the browser timezone (zero off-by-one errors).
 * - Timestamps convert to Karachi time (UTC+5) first.
 * - Never shows "T00:00:00.000Z", a timezone offset, or seconds.
 */
export function formatDateDDMMYYYY(value: string | Date | null | undefined): string {
  if (!value) return '—';

  // 1. If Date instance
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '—';
    return formatKarachiTimestamp(value.getTime());
  }

  const raw = String(value).trim();
  if (!raw || raw === 'null' || raw === 'undefined') return '—';

  // 2. Already DD/MM/YYYY
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
    return raw;
  }

  // 3. Date-only pattern: YYYY-MM-DD or midnight timestamp
  // "2026-10-30", "2026-10-30T00:00:00", "2026-10-30T00:00:00.000Z"
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]00:00:00(?:\.000)?(?:Z|[+-]00:?00)?)?$/.exec(raw);
  if (dateOnlyMatch) {
    const [, year, month, day] = dateOnlyMatch;
    return `${day}/${month}/${year}`;
  }

  // 4. Other timestamp formats
  const parsedTime = Date.parse(raw);
  if (isNaN(parsedTime)) {
    return raw;
  }

  return formatKarachiTimestamp(parsedTime);
}

function formatKarachiTimestamp(ms: number): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    return formatter.format(new Date(ms));
  } catch {
    // Fallback if Intl timeZone unavailable
    const d = new Date(ms + 5 * 3600 * 1000);
    const day = String(d.getUTCDate()).padStart(2, '0');
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const year = d.getUTCFullYear();
    return `${day}/${month}/${year}`;
  }
}

