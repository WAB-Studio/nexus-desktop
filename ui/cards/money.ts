// Amounts travel as integer cents (never floats); the card shows and takes them as ordinary amounts.

export function formatMoney(cents: number, currency: string | undefined, locale: string) {
  // Past what JavaScript holds exactly the last digits are noise, not cents: no ",00" on a huge amount.
  const digits = cents % 100 === 0 || !Number.isSafeInteger(cents) ? 0 : 2;
  // "always": Spanish groups 4-digit amounts too ("3.300", not "3300"), as Colombian amounts are read.
  const options: Intl.NumberFormatOptions = {
    minimumFractionDigits: digits,
    maximumFractionDigits: 2,
    useGrouping: "always",
  };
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
 * a number; a minus sign is refused rather than dropped. The range is the core's (`card_problems`).
 */
export function parseMoney(text: string): number | null {
  if (text.includes("-")) return null;
  const clean = text.replace(/[^\d.,]/g, "");
  const point = Math.max(clean.lastIndexOf("."), clean.lastIndexOf(","));
  const decimals = point >= 0 && /^\d{1,2}$/.test(clean.slice(point + 1));
  const number = decimals
    ? `${clean.slice(0, point).replace(/[.,]/g, "")}.${clean.slice(point + 1)}`
    : clean.replace(/[.,]/g, "");
  if (!/^\d+(\.\d+)?$/.test(number)) return null;
  return Math.round(Number(number) * 100);
}
