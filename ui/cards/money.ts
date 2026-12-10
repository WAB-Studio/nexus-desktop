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

/** The schemas' cap (`MAX_CENTS` in `modules/homefund/schemas.rs`): 10^12 cents. */
export const MAX_CENTS = 1_000_000_000_000;

/** Why an amount can't be saved (an i18n key under `bar.errors`), or null when it can. */
export function amountProblem(cents: number | null): "amount" | "amountTooLarge" | null {
  if (cents === null || !Number.isInteger(cents) || cents <= 0) return "amount";
  return cents > MAX_CENTS ? "amountTooLarge" : null;
}

/**
 * Cents from what the person typed, in any locale: the last `.` or `,` is the decimal point only when one or two
 * digits follow it ("12,5", "1.234,56"); otherwise separators group thousands ("8.500", "1,234"). Null if it isn't
 * a number; a minus sign is refused rather than dropped. The range is `amountProblem`'s.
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
