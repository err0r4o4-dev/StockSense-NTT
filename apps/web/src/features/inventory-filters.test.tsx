import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../app";
import { InventoryFilters, LocationHistoryFilters } from "./inventory-filters";

const organization = "00000000-0000-4000-8000-000000000001";
const branch = "00000000-0000-4000-8000-000000000002";
const location = "00000000-0000-4000-8000-000000000003";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); sessionStorage.clear(); });

async function mount(history = false) {
  sessionStorage.setItem("stocksense.organizationId", organization);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url) => new Response(JSON.stringify({ items: [{
    id: String(url).includes("/branches") ? branch : location,
    organization_id: organization,
    name: String(url).includes("/branches") ? "Central branch" : "Main backroom",
  }] }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onApply = vi.fn();
  const view = render(<QueryClientProvider client={client}><OrganizationContext>{history ? <LocationHistoryFilters includeProduct onApply={onApply} /> : <InventoryFilters onApply={onApply} />}</OrganizationContext></QueryClientProvider>);
  await screen.findByRole("option", { name: "Central branch" });
  await screen.findAllByRole("option", { name: "Main backroom" });
  return { ...view, onApply, search: screen.queryByRole("searchbox", { name: "Search stock" })! };
}

it("applies history branch and location commits immediately, without initial application", async () => {
  const { onApply } = await mount(true);
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Branch (all by default)"), { target: { value: branch } });
  expect(onApply).toHaveBeenLastCalledWith({ branch_id: branch, location_id: "", product_id: "" });
  fireEvent.change(screen.getByLabelText("Location (all by default)"), { target: { value: location } });
  expect(onApply).toHaveBeenLastCalledWith({ branch_id: branch, location_id: location, product_id: "" });
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(onApply).toHaveBeenLastCalledWith({ branch_id: "", location_id: "", product_id: "" });
  expect(screen.queryByRole("button", { name: "Apply filters" })).not.toBeInTheDocument();
});

it("waits for a pause in typing and applies only the latest trimmed search", async () => {
  const { search, onApply } = await mount();
  expect(onApply).not.toHaveBeenCalled();
  vi.useFakeTimers();
  search.focus();
  fireEvent.change(search, { target: { value: "Rice" } });
  await act(() => vi.advanceTimersByTimeAsync(200));
  fireEvent.change(search, { target: { value: " ข้าว_% " } });
  await act(() => vi.advanceTimersByTimeAsync(349));
  expect(onApply).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ search: "ข้าว_%", branch_id: "", location_id: "", sort: "sku" });
  expect(search).toHaveFocus();
});

it.each([
  ["Branch (all by default)", branch, { branch_id: branch, location_id: "", sort: "sku" }],
  ["Location (all by default)", location, { branch_id: "", location_id: location, sort: "sku" }],
  ["Sort stock", "available_asc", { branch_id: "", location_id: "", sort: "available_asc" }],
])("applies %s immediately with the current search and cancels its pending timer", async (label, value, expected) => {
  const { search, onApply } = await mount();
  vi.useFakeTimers();
  fireEvent.change(search, { target: { value: "Rice" } });
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ search: "Rice", ...expected });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(onApply).toHaveBeenCalledTimes(1);
});

it("submits the current search immediately and cancels the pending automatic search", async () => {
  const { search, onApply } = await mount();
  vi.useFakeTimers();
  fireEvent.change(search, { target: { value: "00001" } });
  fireEvent.submit(search.closest("form")!);
  await act(async () => {});
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ search: "00001", branch_id: "", location_id: "", sort: "sku" });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(onApply).toHaveBeenCalledTimes(1);
});

it("clears every filter without allowing a pending search to restore them", async () => {
  const { search, onApply } = await mount();
  vi.useFakeTimers();
  fireEvent.change(screen.getByLabelText("Branch (all by default)"), { target: { value: branch } });
  fireEvent.change(screen.getByLabelText("Sort stock"), { target: { value: "name" } });
  fireEvent.change(search, { target: { value: "pending" } });
  onApply.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(search).toHaveValue("");
  expect(screen.getByLabelText("Branch (all by default)")).toHaveValue("");
  expect(screen.getByLabelText("Sort stock")).toHaveValue("sku");
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ search: "", branch_id: "", location_id: "", sort: "sku" });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(onApply).toHaveBeenCalledTimes(1);
});

it("cancels a pending search when the organization workspace unmounts", async () => {
  const { search, onApply, unmount } = await mount();
  vi.useFakeTimers();
  fireEvent.change(search, { target: { value: "old organization" } });
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(onApply).not.toHaveBeenCalled();
});

it("waits for IME composition to finish and does not submit an unfinished word", async () => {
  const { search, onApply } = await mount();
  vi.useFakeTimers();
  fireEvent.change(search, { target: { value: "pending" } });
  fireEvent.compositionStart(search);
  fireEvent.change(search, { target: { value: "ข้า" } });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.submit(search.closest("form")!);
  await act(async () => {});
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: "ข้าว" } });
  fireEvent.compositionEnd(search);
  await act(() => vi.advanceTimersByTimeAsync(350));
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ search: "ข้าว", branch_id: "", location_id: "", sort: "sku" });
});

it("rejects more than 200 Unicode characters during automatic search and recovers after correction", async () => {
  const { search, onApply } = await mount();
  vi.useFakeTimers();
  fireEvent.change(search, { target: { value: "🍚".repeat(201) } });
  await act(() => vi.advanceTimersByTimeAsync(350));
  expect(screen.getByRole("alert")).toHaveTextContent("Use at most 200 characters for inventory search.");
  expect(search).toHaveAttribute("aria-invalid", "true");
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: "🍚".repeat(200) } });
  await act(() => vi.advanceTimersByTimeAsync(350));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ search: "🍚".repeat(200), branch_id: "", location_id: "", sort: "sku" });
});
