import { expect, it } from "vitest";
import { currencyDecimals, decimalText, moneyText, quantityText, scaledToInput } from "./decimal-input";

it.each([["1.25", 1250], ["0.001", 1], ["0001.050", 1050], ["1000000000", 1_000_000_000_000], ["0", 0]])("converts product units %s to exact API thousandths", (value, expected) => {
  expect(quantityText().parse(value)).toBe(expected);
});
it.each(["1e3", "1,000", " 1", "1 ", "", "NaN", "-1", "1.0001", "999999999.99999999", "1000000000.001", "000000000000000000000000000000001"]) ("rejects malformed or out-of-range quantity %s", value => {
  expect(quantityText().safeParse(value).success).toBe(false);
});
it("enforces positive quantities and exact signed adjustments", () => {
  expect(quantityText(1).safeParse("0").success).toBe(false);
  const signed = decimalText({ decimals: 3, minimum: -1_000_000_000_000, maximum: 1_000_000_000_000, signed: true });
  expect(signed.parse("-0.001")).toBe(-1);
  expect(signed.parse("+1.25")).toBe(1250);
  expect(signed.safeParse("-1000000000.001").success).toBe(false);
});
it("uses actual currency precision and never invents missing currency", () => {
  expect(currencyDecimals("JPY")).toBe(0);
  expect(currencyDecimals("KWD")).toBe(3);
  expect(moneyText("EUR").parse("1.25")).toBe(125);
  expect(moneyText("JPY").parse("125")).toBe(125);
  expect(moneyText("JPY").safeParse("1.25").success).toBe(false);
  expect(moneyText("KWD").parse("1.025")).toBe(1025);
  expect(moneyText(undefined).safeParse("1").success).toBe(false);
});
it("round-trips large safe integer values and smallest signed units without floating point", () => {
  for (const value of [0, 1, -1, 1250, 999_999_999_999, 1_000_000_000_000]) {
    const text = scaledToInput(value);
    expect(decimalText({ decimals: 3, minimum: -1_000_000_000_000, maximum: 1_000_000_000_000, signed: true }).parse(text)).toBe(value);
  }
  expect(scaledToInput(1250)).toBe("1.25");
  expect(scaledToInput(1, 2)).toBe("0.01");
});
