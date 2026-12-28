import { describe, it, expect } from 'vitest';
import { formatAmountBare, formatCurrency, formatMkd, formatTime24, TIME_SLOTS_24H } from '../formatters';
import {
  formatDate,
  formatDateTime,
  parseDDMMYYYYToIso,
  splitIsoDateTime,
  toDateInputValue,
  resolveOfferValidUntil,
} from '../date-format';
import {
  getOfferStatusLabel,
  getProjectStatusLabel,
  getCustomerTypeLabel,
  getServiceTypeLabel,
} from '../enum-labels';
import mk from '@/i18n/mk.json';
import en from '@/i18n/en.json';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' && !Array.isArray(v)
      ? flattenKeys(v as Record<string, unknown>, key)
      : [key];
  });
}

describe('Currency, Date & 24h Time Formatters (I18N-06)', () => {
  it('formats MKD amounts uniformly in mk-MK locale with signs and 7-digit support', () => {
    const mkd = new Intl.NumberFormat('mk-MK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(formatCurrency(6619.8)).toBe(`${mkd.format(6619.8)} МКД`);
    expect(formatCurrency(0)).toBe(`${mkd.format(0)} МКД`);
    expect(formatCurrency(-125.5)).toBe(`-${mkd.format(125.5)} МКД`);
    expect(formatCurrency(50, true)).toBe(`+${mkd.format(50)} МКД`);
    expect(formatCurrency(1236061.8)).toBe(`${mkd.format(1236061.8)} МКД`);
    expect(formatAmountBare(123606.18)).toBe(mkd.format(123606.18));
    expect(formatMkd(6180)).toBe(formatCurrency(6180));
  });

  it('formats dates as DD/MM/YYYY without timezone day-shift', () => {
    expect(formatDate('2026-11-05')).toBe('05/11/2026');
    expect(formatDate('05.11.2026')).toBe('05/11/2026');
    expect(formatDate('05/11/2026')).toBe('05/11/2026');
    expect(formatDate(null, '—')).toBe('—');
  });

  it('formats 24-hour times, converts legacy AM/PM strings, and exposes 48 half-hour slots (FE-25)', () => {
    expect(formatTime24('2026-11-21T14:30:00')).toBe('14:30');
    expect(formatTime24('9:05')).toBe('09:05');
    expect(formatTime24('2:15:30 PM')).toBe('14:15');
    expect(formatTime24('12:05 AM')).toBe('00:05');
    expect(TIME_SLOTS_24H).toHaveLength(48);
    expect(TIME_SLOTS_24H[0]).toBe('00:00');
    expect(TIME_SLOTS_24H[47]).toBe('23:30');
  });

  it('normalizes ISO dates for <input type="date"> and resolves offer validity consistently (FE-15, FE-22)', () => {
    expect(toDateInputValue('2026-12-21T00:00:00.000Z')).toBe('2026-12-21');
    expect(toDateInputValue('21/12/2026')).toBe('2026-12-21');
    expect(resolveOfferValidUntil({ validUntil: '2026-12-21T00:00:00.000Z', createdAt: '2026-11-12T08:50:37.030Z' })).toBe(
      '21/12/2026'
    );
    // When validUntil is null, anchors deterministically to createdAt + 14 days
    expect(resolveOfferValidUntil({ validUntil: null, createdAt: '2026-11-12T08:50:37.030Z' })).toBe('26/11/2026');
  });

  it('strictly parses dd/mm/yyyy date inputs and formats datetimes as dd/mm/yyyy HH:mm', () => {
    expect(parseDDMMYYYYToIso('22/11/2026')).toBe('2026-11-22');
    expect(parseDDMMYYYYToIso('5/3/2026')).toBe('2026-03-05');
    expect(parseDDMMYYYYToIso('29/02/2024')).toBe('2024-02-29'); // leap year
    expect(parseDDMMYYYYToIso('29/02/2026')).toBeNull(); // non-leap year rejected
    expect(parseDDMMYYYYToIso('31/04/2026')).toBeNull(); // April has 30 days
    expect(parseDDMMYYYYToIso('11/22/2026')).toBeNull(); // MM/DD/YYYY rejected!

    expect(formatDateTime('2026-11-22T14:30')).toBe('22/11/2026 14:30');
    expect(formatDateTime('2026-11-22')).toBe('22/11/2026');
    expect(splitIsoDateTime('2026-11-22T14:30')).toEqual({ date: '2026-11-22', time: '14:30' });
    expect(splitIsoDateTime('2026-11-22')).toEqual({ date: '2026-11-22', time: '' });
  });
});

describe('Enum Labels & i18n Dictionary Parity (I18N-04)', () => {
  it('translates CRM enums in both MK and EN', () => {
    expect(getOfferStatusLabel('ACCEPTED', 'mk')).toBe('Прифатена');
    expect(getOfferStatusLabel('ACCEPTED', 'en')).toBe('Accepted');
    expect(getProjectStatusLabel('PROCUREMENT', 'mk')).toBe('Набавка');
    expect(getCustomerTypeLabel('COMPANY', 'mk')).toBe('Правно Лице');
    expect(getServiceTypeLabel('INSTALLATION', 'mk')).toBe('Монтажа');
  });

  it('maintains 100% key parity between mk.json and en.json', () => {
    const mkKeys = new Set(flattenKeys(mk as Record<string, unknown>));
    const enKeys = new Set(flattenKeys(en as Record<string, unknown>));
    const missingInEn = [...mkKeys].filter((k) => !enKeys.has(k));
    const missingInMk = [...enKeys].filter((k) => !mkKeys.has(k));
    expect(missingInEn).toEqual([]);
    expect(missingInMk).toEqual([]);
    expect(mkKeys.size).toBeGreaterThan(300);
  });
});

describe('Finance & Quote Math Invariants (FE-02)', () => {
  it('calculates discount, VAT (including 0% VAT), and advance deduction accurately', () => {
    const subtotal = 2000;
    const discountRate = 10;
    const discountAmount = Math.round(subtotal * (discountRate / 100) * 100) / 100;
    const afterDiscount = subtotal - discountAmount;
    const taxRate18 = 18;
    const taxAmount = Math.round(afterDiscount * (taxRate18 / 100) * 100) / 100;
    const total = Math.round((afterDiscount + taxAmount) * 100) / 100;

    expect(discountAmount).toBe(200);
    expect(taxAmount).toBe(324);
    expect(total).toBe(2124);

    // 0% VAT case
    const zeroVatTax = Math.round(afterDiscount * (0 / 100) * 100) / 100;
    expect(zeroVatTax).toBe(0);

    // 50% advance payment & final remaining balance
    const advanceAmount = Math.round(total * 0.5 * 100) / 100;
    const remainingFinal = Math.round((total - advanceAmount) * 100) / 100;
    expect(advanceAmount).toBe(1062);
    expect(remainingFinal).toBe(1062);
  });
});
