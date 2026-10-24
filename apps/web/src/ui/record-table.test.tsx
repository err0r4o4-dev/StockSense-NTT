import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { RecordTable } from "../app";
import { I18nProvider } from "../i18n/provider";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const product = "10000000-0000-4000-8000-000000000001";
const record = { id: "row-one", product_id: product, quantity_milli: -1250, created_at: "2026-10-22T09:51:48Z", metrics: { mae: 0.125 } };
const columns: Array<[string, string]> = [["product_id", "Product"], ["quantity_milli", "Quantity"], ["created_at", "Saved at"], ["metrics", "Metrics"]];

it("keeps references and nested values out of the row while exposing complete copyable details", async () => {
  const user = userEvent.setup();
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  render(<I18nProvider initialLocale="en"><RecordTable items={[record]} columns={columns} /></I18nProvider>);
  const table = screen.getByRole("table");
  expect(within(table).getByText("-1.25")).toBeVisible();
  expect(within(table).queryByText(product)).not.toBeInTheDocument();
  expect(within(table).queryByText("0.125")).not.toBeInTheDocument();
  const opener = within(table).getByRole("button", { name: "View details" });
  await user.click(opener);
  const dialog = screen.getByRole("dialog", { name: "Record details" });
  expect(within(dialog).getByText(product)).toBeVisible();
  expect(within(dialog).getByText("0.125")).toBeVisible();
  await user.click(within(dialog).getByRole("button", { name: "Copy Product" }));
  expect(copy).toHaveBeenCalledWith(product);
  expect(within(dialog).getByRole("status")).toHaveTextContent("Copied");
  await user.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});

it("removes an open record's details when its authorized row is removed", async () => {
  const view = render(<RecordTable items={[record]} columns={columns} />);
  await userEvent.click(screen.getByRole("button", { name: "View details" }));
  expect(screen.getByRole("dialog")).toHaveTextContent(product);
  view.rerender(<RecordTable items={[]} columns={columns} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByText(product)).not.toBeInTheDocument();
});
