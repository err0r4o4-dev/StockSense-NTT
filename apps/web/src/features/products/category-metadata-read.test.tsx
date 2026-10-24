import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { ProductMetadata } from "./product-metadata";

const org = "00000000-0000-4000-8000-000000000001";
const otherOrg = "00000000-0000-4000-8000-000000000002";
const category = "20000000-0000-4000-8000-000000000001";
const timestamp = "2026-10-22T08:00:00Z";
const row = { id: category, organization_id: org, name: "Pantry", created_at: timestamp, updated_at: timestamp };
const product = { id: "10000000-0000-4000-8000-000000000001", organization_id: org, name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 1000, category_id: null, created_at: timestamp };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
class Boundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Category rendering crashed</p> : this.props.children; }
}
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); sessionStorage.clear(); });
async function mount(read: () => Promise<Response> = async () => json({ items: [row] }), write: (init: RequestInit) => Promise<Response> = async () => json({}, 503), showProduct = false) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] });
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    if (init?.method === "POST" || init?.method === "PATCH") return write(init);
    if (new URL(String(input), "http://localhost").pathname.endsWith("/product-categories")) return read();
    if (showProduct && new URL(String(input), "http://localhost").pathname.endsWith("/products")) return json({ items: [product] });
    if (showProduct && new URL(String(input), "http://localhost").pathname.endsWith(`/products/${product.id}`)) return json(product);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<Boundary><QueryClientProvider client={client}><OrganizationContext><ProductMetadata /></OrganizationContext></QueryClientProvider></Boundary>);
  return { client, fetcher };
}
const retry = () => screen.findByRole("button", { name: "Retry categories" });
function rename() {
  fireEvent.click(within(screen.getByText("Pantry").closest("li")!).getByRole("button", { name: "Rename category" }));
  fireEvent.change(screen.getByLabelText("Rename category"), { target: { value: "My draft" } });
}

it.each([
  { items: [{ ...row, organization_id: otherOrg }] },
  { items: [{ ...row, id: "not-uuid" }] },
  { items: [{ ...row, name: "" }] },
  { items: [{ ...row, name: "x".repeat(121) }] },
  { items: [row, row] },
  { items: Array.from({ length: 22 }, (_, i) => ({ ...row, id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}` })) },
])("rejects unsafe category HTTP pages and recovers explicitly (%j)", async (invalid) => {
  let broken = true;
  await mount(async () => json(broken ? invalid : { items: [row] }));
  const button = await retry();
  expect(screen.queryByText("Pantry")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Rename category" })).not.toBeInTheDocument();
  broken = false;
  fireEvent.click(button);
  await screen.findByText("Pantry");
});

it.each([{ items: null }, { items: [{ ...row, organization_id: otherOrg }] }])("validates shared category cache before rendering and preserves rename draft (%j)", async (invalid) => {
  const { client } = await mount();
  await screen.findByText("Pantry"); rename();
  await act(async () => { client.setQueryData(["product-metadata-categories", org, 0], invalid); });
  expect(screen.queryByText("Category rendering crashed")).not.toBeInTheDocument();
  await retry();
  expect(screen.queryByText("Pantry")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  fireEvent.click(await retry());
  expect(await screen.findByLabelText("Rename category")).toHaveValue("My draft");
});

it.each([false, true])("conceals cached categories and rename fields while refresh is pending or paused (%s)", async (offline) => {
  let held = false;
  let finish!: (value: Response) => void;
  const { client } = await mount(async () => held ? new Promise<Response>((resolve) => { finish = resolve; }) : json({ items: [row] }));
  await screen.findByText("Pantry"); rename();
  held = true;
  let pending!: Promise<void>;
  if (offline) onlineManager.setOnline(false);
  act(() => {
    pending = client.invalidateQueries({ queryKey: ["product-metadata-categories", org, 0], exact: true });
  });
  await waitFor(() => expect(client.getQueryState(["product-metadata-categories", org, 0])?.fetchStatus).toBe(offline ? "paused" : "fetching"));
  await screen.findByText("Loading categories…");
  expect(screen.queryByText("Pantry")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  if (offline) await act(async () => { onlineManager.setOnline(true); });
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => { finish(json({ items: [row] })); await pending; });
  expect(await screen.findByLabelText("Rename category")).toHaveValue("My draft");
});

it("rechecks current category page before starting a batched rename", async () => {
  const { client, fetcher } = await mount();
  await screen.findByText("Pantry");
  const button = screen.getByRole("button", { name: "Rename category" });
  act(() => {
    client.setQueryData(["product-metadata-categories", org, 0], { items: [{ ...row, organization_id: otherOrg }] });
    fireEvent.click(button);
  });
  await retry();
  expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
});

it.each([401, 403])("keeps category-read quarantine across a successful cache update until explicit retry (%s)", async (status) => {
  let denied = false;
  const { client } = await mount(async () => denied ? json({ error: { code: "forbidden", message: "Private diagnostic" } }, status) : json({ items: [row] }));
  await screen.findByText("Pantry"); rename();
  denied = true;
  await act(async () => { await client.invalidateQueries({ queryKey: ["product-metadata-categories", org] }); });
  await retry();
  await act(async () => { client.setQueryData(["product-metadata-categories", org, 0], { items: [row] }); });
  expect(await screen.findByRole("button", { name: "Retry categories" })).toBeVisible();
  expect(screen.queryByText("Pantry")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
  denied = false;
  fireEvent.click(await retry());
  expect(await screen.findByLabelText("Rename category")).toHaveValue("My draft");
});

it("retains uncertain rename and its original key through failed read recovery", async () => {
  let broken = false;
  let count = 0;
  const { client, fetcher } = await mount(async () => json(broken ? { items: null } : { items: [row] }), async () => ++count === 1 ? json({}, 503) : json({ ...row, name: "My draft" }));
  await screen.findByText("Pantry"); rename();
  fireEvent.click(screen.getByRole("button", { name: "Save category name" }));
  await screen.findByRole("button", { name: "Retry same category rename" });
  broken = true;
  await act(async () => { await client.invalidateQueries({ queryKey: ["product-metadata-categories", org] }); });
  await retry();
  expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  broken = false;
  fireEvent.click(await retry());
  expect(await screen.findByLabelText("Rename category")).toHaveValue("My draft");
  fireEvent.click(screen.getByRole("button", { name: "Retry same category rename" }));
  await screen.findByText("Saved. The server returned the persisted metadata.");
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");
  expect(posts).toHaveLength(2);
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("rechecks the live category read before a batched rename submit", async () => {
  const { client, fetcher } = await mount();
  await screen.findByText("Pantry"); rename();
  const form = screen.getByRole("form", { name: "Save category name" });
  act(() => {
    client.setQueryData(["product-metadata-categories", org, 0], { items: null });
    fireEvent.submit(form);
  });
  await retry();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
});

it("retains late rename confirmation while the category read is unavailable", async () => {
  let finish!: (response: Response) => void;
  let writes = 0;
  const { client, fetcher } = await mount(undefined, async () => ++writes === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json({ ...row, name: "My draft" }));
  await screen.findByText("Pantry"); rename();
  fireEvent.click(screen.getByRole("button", { name: "Save category name" }));
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => { client.setQueryData(["product-metadata-categories", org, 0], { items: [{ ...row, organization_id: otherOrg }] }); });
  await retry();
  await act(async () => { finish(json({ ...row, name: "My draft" })); });
  const same = await screen.findByRole("button", { name: "Retry same category rename" });
  expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Rename category")).toHaveValue("My draft");
  fireEvent.click(same);
  await screen.findByText("Saved. The server returned the persisted metadata.");
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");
  expect(posts).toHaveLength(2);
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("conceals category assignment during read failure without replacing its draft", async () => {
  const { client, fetcher } = await mount(undefined, undefined, true);
  fireEvent.change(await screen.findByLabelText("Product"), { target: { value: product.id } });
  fireEvent.click(await screen.findByRole("button", { name: "Assign category" }));
  fireEvent.change(await screen.findByLabelText("Category"), { target: { value: category } });
  const form = screen.getByRole("form", { name: "Category assignment" });
  act(() => {
    client.setQueryData(["product-metadata-categories", org, 0], { items: [{ ...row, organization_id: otherOrg }] });
    fireEvent.submit(form);
  });
  await retry();
  expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
  fireEvent.click(await retry());
  expect(await screen.findByLabelText("Category")).toHaveValue(category);
});

it("keeps read quarantine while explicit retry is paused offline and releases only on fresh resumed success", async () => {
  let denied = false;
  let held = false;
  let finish!: (response: Response) => void;
  const { client } = await mount(async () => denied ? json({ error: { code: "forbidden" } }, 403) : held ? new Promise<Response>((resolve) => { finish = resolve; }) : json({ items: [row] }));
  await screen.findByText("Pantry"); rename(); denied = true;
  await act(async () => { await client.invalidateQueries({ queryKey: ["product-metadata-categories", org, 0], exact: true }); });
  await retry(); denied = false; held = true;
  onlineManager.setOnline(false);
  fireEvent.click(await retry());
  await waitFor(() => expect(client.getQueryState(["product-metadata-categories", org, 0])?.fetchStatus).toBe("paused"));
  await screen.findByText("Loading categories…");
  expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  act(() => { onlineManager.setOnline(true); });
  await waitFor(() => expect(finish).toBeDefined());
  expect(screen.queryByLabelText("Rename category")).not.toBeInTheDocument();
  await act(async () => { finish(json({ items: [row] })); });
  expect(await screen.findByLabelText("Rename category")).toHaveValue("My draft");
});
