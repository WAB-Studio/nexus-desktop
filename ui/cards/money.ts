// Amounts travel as integer cents (never floats); the card shows and takes them as ordinary amounts.

export function formatMoney(cents: number, currency: string | undefined, locale: string) {
  const digits = cents % 100 === 0 ? 0 : 2;
  const options = { minimumFractionDigits: digits, maximumFractionDigits: 2 };
  try {
    if (currency) return new Intl.NumberFormat(locale, { ...options, style: "currency", currency }).format(cents / 100);
  } catch {
    // Not an ISO currency: the amount alone.
  }
  return new Intl.NumberFormat(locale, options).format(cents / 100);
}

/**
 * Cents from what the person typed, in any locale: the last `.` or `,` is the decimal point only when one or two
 * digits follow it ("12,5", "1.234,56"); otherwise separators group thousands ("8.500", "1,234"). Null if it isn't
 * an amount.
 */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[^\d.,]/g, "");
  const point = Math.max(clean.lastIndexOf("."), clean.lastIndexOf(","));
  const decimals = point >= 0 && /^\d{1,2}$/.test(clean.slice(point + 1));
  const number = decimals
    ? `${clean.slice(0, point).replace(/[.,]/g, "")}.${clean.slice(point + 1)}`
    : clean.replace(/[.,]/g, "");
  return /^\d+(\.\d+)?$/.test(number) ? Math.round(Number(number) * 100) : null;
}
