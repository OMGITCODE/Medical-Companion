/**
 * Mobile number -> E.164 ("+919876543210"). India is the default country:
 *   "98765 43210", "098765-43210", "919876543210", "+91 98765 43210"  -> "+919876543210"
 * Numbers with another country code must start with "+" (or "00"): "+1 415 555 0100".
 * Returns null when the input can't be a valid mobile number.
 */
export function normalizePhone(input: string, defaultCountryCode = "91"): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (!/^[+\d\s().-]+$/.test(raw)) return null;
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;

  if (digits.startsWith("+")) {
    const d = digits.slice(1);
    if (!/^[1-9]\d{7,14}$/.test(d)) return null;
    if (d.startsWith("91") && !/^91[6-9]\d{9}$/.test(d)) return null; // Indian mobiles: 10 digits, start 6–9
    return `+${d}`;
  }
  if (digits.includes("+")) return null;

  if (defaultCountryCode === "91") {
    if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
    if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`;
    if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
    return null;
  }
  return /^\d{6,14}$/.test(digits) ? `+${defaultCountryCode}${digits}` : null;
}

/** "+919876543210" -> "+91 98765 43210" for display. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = e164.match(/^\+91(\d{5})(\d{5})$/);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}
