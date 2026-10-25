import { z } from "zod";

type DecimalBounds = { decimals: number; minimum: number; maximum: number; signed?: boolean };

/** Format integer API units for editing. Never round through a floating point division. */
export function scaledToInput(integer: number, decimals = 3): string {
  if (!Number.isSafeInteger(integer) || !Number.isInteger(decimals) || decimals < 0 || decimals > 6) throw new Error("Invalid exact amount.");
  const amount = BigInt(integer), magnitude = amount < 0n ? -amount : amount;
  const scale = 10n ** BigInt(decimals);
  const fraction = decimals ? (magnitude % scale).toString().padStart(decimals, "0").replace(/0+$/, "") : "";
  return `${amount < 0n ? "-" : ""}${magnitude / scale}${fraction ? `.${fraction}` : ""}`;
}

/** User decimal text → bounded integer API units; no float multiplication or truncation. */
export function decimalText({ decimals, minimum, maximum, signed = false }: DecimalBounds) {
  const message = "Enter an exact amount within the supported range.";
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6 || !Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum) || minimum > maximum) throw new Error("Invalid decimal bounds.");
  const pattern = new RegExp(`^${signed ? "[+-]?" : ""}\\d+${decimals ? `(?:\\.\\d{1,${decimals}})?` : ""}$`);
  return z.string().max(32, message).transform((text, context) => {
    if (!pattern.test(text)) { context.addIssue({ code: "custom", message }); return z.NEVER; }
    const negative = text.startsWith("-");
    const [whole, fraction = ""] = text.replace(/^[+-]/, "").split(".");
    const scale = 10n ** BigInt(decimals);
    const magnitude = BigInt(whole) * scale + BigInt(fraction.padEnd(decimals, "0") || "0");
    const value = negative ? -magnitude : magnitude;
    if (value < BigInt(minimum) || value > BigInt(maximum)) { context.addIssue({ code: "custom", message }); return z.NEVER; }
    return Number(value);
  });
}

export const quantityText = (minimum = 0, maximum = 1_000_000_000_000) => decimalText({ decimals: 3, minimum, maximum });

export function currencyDecimals(currency: string): number {
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Currency unavailable");
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  if (digits === undefined) throw new Error("Currency unavailable");
  return digits;
}

export function moneyText(currency: string | undefined, minimum = 0, maximum = 1_000_000_000) {
  if (!currency || !/^[A-Z]{3}$/.test(currency)) return z.string().transform((_text, context) => {
    context.addIssue({ code: "custom", message: "Currency unavailable" });
    return z.NEVER;
  });
  return decimalText({ decimals: currencyDecimals(currency), minimum, maximum });
}
