import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import { I18nProvider } from "./provider";
import { ErrorText } from "./error-text";
import { createTranslator, localizeMessage, thai } from "./core";

afterEach(cleanup);
it("localizes known API codes and conceals unknown server diagnostics", () => {
  const view = render(<I18nProvider initialLocale="th"><ErrorText error={new ApiError("conflict", "private database detail", 409)} /></I18nProvider>);
  expect(screen.getByText("ระเบียนนี้มีการเปลี่ยนแปลง รีเฟรชข้อมูลที่บันทึกไว้ก่อนลองอีกครั้ง")).toBeVisible();
  expect(screen.queryByText("private database detail")).not.toBeInTheDocument();
  view.rerender(<I18nProvider initialLocale="th"><ErrorText error={new ApiError("new_code", "private token detail", 500)} /></I18nProvider>);
  expect(screen.getByText("ไม่สามารถดำเนินการตามคำขอได้")).toBeVisible();
});
it("keeps interpolated data literal and translates retained validation diagnostics", () => {
  const t = createTranslator("th");
  expect(t("Edit terms for {p0}", { p0: "Dashboard <script>" })).toBe("แก้ไขเงื่อนไขสำหรับ Dashboard <script>");
  expect(localizeMessage("Enter a whole number from 0 to 89.", "th")).toBe("กรอกจำนวนเต็มตั้งแต่ 0 ถึง 89");
  expect(localizeMessage("String must contain at least 3 character(s)", "th")).toBe("กรอกอย่างน้อย 3 ตัวอักษร");
});
it("keeps interpolation arguments present in every dictionary translation", () => {
  for (const [key, translated] of Object.entries(thai)) {
    expect([...translated.matchAll(/\{p\d+\}/g)].map((m) => m[0]).sort(), key).toEqual([...key.matchAll(/\{p\d+\}/g)].map((m) => m[0]).sort());
  }
});
