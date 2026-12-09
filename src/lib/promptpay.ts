/**
 * Thai PromptPay QR (EMVCo Merchant-Presented QR, BOT "Thai QR Payment" tag 29).
 * Builds the text payload; any QR renderer turns it into the image every Thai bank app can scan.
 *
 * Limitation: a PromptPay QR only tells the payer's bank where/how much to pay. The clinic's
 * system is NOT told when the money arrives — confirming payment needs a bank / payment-gateway
 * API (webhook) or slip verification service. Staff confirm on the bank app / slip, then close the bill.
 */

const AID_PROMPTPAY = "A000000677010111";

const tlv = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value;

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), as required by EMVCo tag 63. */
export function crc16(s: string) {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export type PromptPayKind = "mobile" | "national_id" | "ewallet";

/** Digits-only PromptPay id, or null: mobile 0XXXXXXXXX (10), citizen/tax id (13), e-wallet (15). */
export function normalizePromptPayId(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  if (/^0\d{9}$/.test(d) || /^\d{13}$/.test(d) || /^\d{15}$/.test(d)) return d;
  return null;
}
export const promptPayKind = (id: string): PromptPayKind => (id.length === 10 ? "mobile" : id.length === 13 ? "national_id" : "ewallet");

/** EMVCo payload. With an amount the QR is single-use style ("dynamic", tag 01 = 12) and the app pre-fills it. */
export function promptPayPayload(id: string, amount?: number | null) {
  const pid = normalizePromptPayId(id);
  if (!pid) throw new Error("invalid PromptPay id");
  const target =
    pid.length === 10
      ? tlv("01", "0066" + pid.slice(1)) // mobile → 0066 + number without the leading 0 (13 chars)
      : pid.length === 13
        ? tlv("02", pid) // citizen id / tax id
        : tlv("03", pid); // e-wallet id
  const hasAmount = amount != null && amount > 0;
  let p =
    tlv("00", "01") +
    tlv("01", hasAmount ? "12" : "11") +
    tlv("29", tlv("00", AID_PROMPTPAY) + target) +
    tlv("53", "764") + // THB
    (hasAmount ? tlv("54", amount.toFixed(2)) : "") +
    tlv("58", "TH");
  p += "6304";
  return p + crc16(p);
}
