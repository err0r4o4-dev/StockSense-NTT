import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { I18nProvider } from "../../i18n/provider";
import { MetadataPager } from "./metadata-pager";

afterEach(() => { cleanup(); localStorage.clear(); });

function Browsing({ name, initialOffset, more = true }: { name: string; initialOffset: number; more?: boolean }) {
  const [offset, setOffset] = useState(initialOffset);
  const [draft, setDraft] = useState("unsaved metadata");
  return <>
    <label>Metadata draft<input value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
    <output aria-label="Requested offset">{offset}</output>
    <MetadataPager name={name} offset={offset} more={more} setOffset={setOffset} />
  </>;
}

// Without the guard, the next action emits 100020, which Go bounds() resets to 0.
// Exercise the same production pager used by all four metadata collections.
it.each(["products", "categories", "barcodes", "units"])("stops %s at the API boundary and returns to the first page without replacing drafts", (name) => {
  render(<Browsing name={name} initialOffset={99980} />);
  fireEvent.change(screen.getByLabelText("Metadata draft"), { target: { value: "kept draft" } });
  fireEvent.click(screen.getByRole("button", { name: `More ${name}` }));
  expect(screen.getByLabelText("Requested offset")).toHaveTextContent(/^100000$/);
  expect(screen.queryByRole("button", { name: `More ${name}` })).not.toBeInTheDocument();
  expect(screen.getByText("The page limit has been reached. Return to the first page to continue browsing.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: `Previous ${name}` }));
  expect(screen.getByLabelText("Requested offset")).toHaveTextContent(/^99980$/);
  fireEvent.click(screen.getByRole("button", { name: `First page ${name}` }));
  expect(screen.getByLabelText("Requested offset")).toHaveTextContent(/^0$/);
  expect(screen.getByRole("button", { name: `Previous ${name}` })).toBeDisabled();
  expect(screen.queryByRole("button", { name: `First page ${name}` })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Metadata draft")).toHaveValue("kept draft");
});

it("offers first-page recovery on an empty later page without inventing another page", () => {
  render(<Browsing name="categories" initialOffset={20} more={false} />);
  expect(screen.queryByRole("button", { name: "More categories" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "First page categories" }));
  expect(screen.getByLabelText("Requested offset")).toHaveTextContent(/^0$/);
});

it("keeps first-page recovery available at the cap without a lookahead", () => {
  render(<Browsing name="units" initialOffset={100000} more={false} />);
  expect(screen.getByText("The page limit has been reached. Return to the first page to continue browsing.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "More units" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "First page units" }));
  expect(screen.getByLabelText("Requested offset")).toHaveTextContent(/^0$/);
});

it("provides Thai boundary guidance and navigation", () => {
  render(<I18nProvider initialLocale="th"><Browsing name="barcodes" initialOffset={100000} /></I18nProvider>);
  expect(screen.getByText("ถึงขีดจำกัดหน้ารายการแล้ว กลับไปหน้าแรกเพื่อเรียกดูต่อ")).toBeVisible();
  expect(screen.queryByRole("button", { name: "เพิ่มเติม บาร์โค้ด" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "หน้าแรก บาร์โค้ด" }));
  expect(screen.getByLabelText("Requested offset")).toHaveTextContent(/^0$/);
});
