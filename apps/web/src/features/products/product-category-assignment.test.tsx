import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "../../app";
import { ProductMetadata } from "./product-metadata";

const org = "00000000-0000-4000-8000-000000000001";
const otherOrg = "00000000-0000-4000-8000-000000000002";
const product = "10000000-0000-4000-8000-000000000001";
const otherProduct = "10000000-0000-4000-8000-000000000002";
const category = "20000000-0000-4000-8000-000000000001";
const laterCategory = "20000000-0000-4000-8000-000000000002";
const original = { id: product, organization_id: org, created_at: "2026-10-22T08:00:00Z", name: "Apple", sku: "APPLE", unit: "each", safety_stock_milli: 1000, category_id: null };
const persisted = { ...original, category_id: category };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
async function mount(write: (init: RequestInit) => Promise<Response>) {
  sessionStorage.setItem("stocksense.organizationId", org);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const memberships = { items: [{ id: org, role: "organization_admin" }] };
  client.setQueryData(["organizations"], memberships);
  let savedCategory: string | null = null;
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/metadata") && init?.method === "PATCH") return write(init);
    if (url.pathname.endsWith("/organizations")) return json(memberships);
    if (url.pathname.endsWith("/products")) return json({ items: [{ ...original, category_id: savedCategory }, { ...original, id: otherProduct, name: "Bean", sku: "BEAN" }] });
    if (url.pathname.endsWith(`/products/${product}`)) return json({ ...original, category_id: savedCategory });
    if (url.pathname.endsWith(`/products/${otherProduct}`)) return json({ ...original, id: otherProduct, name: "Bean", sku: "BEAN" });
    if (url.pathname.endsWith("/product-categories")) return json({ items: [{ id: category, organization_id: new Headers(init?.headers).get("X-Organization-ID"), name: "Pantry", created_at: "2026-10-22T08:00:00Z", updated_at: "2026-10-22T08:00:00Z" }, { id: laterCategory, organization_id: new Headers(init?.headers).get("X-Organization-ID"), name: "Remote category", created_at: "2026-10-22T08:00:00Z", updated_at: "2026-10-22T08:00:00Z" }] });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={client}><OrganizationContext><ProductMetadata /></OrganizationContext></QueryClientProvider>);
  await screen.findByRole("option", { name: "Apple (APPLE)" });
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
  await screen.findByLabelText("Category");
  return { client, fetcher, setCategory: (value: string | null) => { savedCategory = value; } };
}
function submit(value = category) {
  const dialog = screen.queryByRole("dialog", { name: "Category assignment" });
  if (!dialog?.hasAttribute("open")) fireEvent.click(screen.getByRole("button", { name: "Assign category" }));
  fireEvent.change(screen.getByLabelText("Category"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save category" }));
}
const retry = () => screen.findByRole("button", { name: "Retry same category assignment" });
const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");

it("freezes an uncertain assignment and retries its exact category body/key after remote change and product remount", async () => {
  let writes = 0;
  const { client, fetcher, setCategory } = await mount(async () => ++writes === 1 ? json({}, 503) : json(persisted));
  submit();
  await retry();
  expect(screen.getByLabelText("Category")).toBeDisabled();
  setCategory(laterCategory);
  await act(async () => { await client.invalidateQueries({ queryKey: ["products", org] }); });
  expect(await screen.findByRole("button", { name: "Discard draft and reload category" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: otherProduct } });
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
  expect(screen.getByLabelText("Category")).toHaveValue(category);
  fireEvent.click(await retry());
  await screen.findByText("Saved. The server returned the persisted metadata.");
  expect(posts(fetcher)).toHaveLength(2);
  expect(posts(fetcher)[0][1]?.body).toBe('{"category_id":"20000000-0000-4000-8000-000000000001"}');
  expect(posts(fetcher)[1][1]?.body).toBe(posts(fetcher)[0][1]?.body);
  expect(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it("serializes pending remounts and reconciles late assignment success with its original key", async () => {
  let finish!: (response: Response) => void;
  let writes = 0;
  const { fetcher } = await mount(async () => ++writes === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : json(persisted));
  submit();
  await waitFor(() => expect(finish).toBeDefined());
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: otherProduct } });
  fireEvent.change(screen.getByLabelText("Product"), { target: { value: product } });
  expect(screen.getByLabelText("Category")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Save category" }));
  expect(posts(fetcher)).toHaveLength(1);
  await act(async () => { finish(json(persisted)); });
  expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
  fireEvent.click(await retry());
  await screen.findByText("Saved. The server returned the persisted metadata.");
  expect(posts(fetcher)).toHaveLength(2);
  expect(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it.each([{}, { ...persisted, organization_id: otherOrg }, { ...persisted, id: otherProduct }, { ...persisted, category_id: laterCategory }])("does not confirm an unmatched saved category assignment %j", async (response) => {
  await mount(async () => json(response));
  submit();
  await retry();
  expect(screen.queryByText("Saved. The server returned the persisted metadata.")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Category")).toHaveValue(category);
  expect(screen.getByLabelText("Category")).toBeDisabled();
});

it.each([401, 403])("quarantines denied assignments until explicit successful access refresh (%s)", async (status) => {
  let writes = 0;
  const { fetcher } = await mount(async () => ++writes === 1 ? json({ error: { code: "forbidden", message: "Private diagnostic" } }, status) : json(persisted));
  submit();
  const retryButton = await retry();
  expect(retryButton).toBeDisabled();
  expect(screen.queryByText("Private diagnostic")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Refresh category assignment access" }));
  await waitFor(() => expect(retryButton).toBeEnabled());
  fireEvent.click(retryButton);
  await screen.findByText("Saved. The server returned the persisted metadata.");
  expect(posts(fetcher)).toHaveLength(2);
  expect(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key"));
});

it("allows a new key after a first definitive conflict but retains the key after an uncertain conflict", async () => {
  let writes = 0;
  const { fetcher } = await mount(async () => ++writes === 1 || writes === 3 ? json({ error: { code: "conflict" } }, 409) : json({}, 503));
  submit();
  await waitFor(() => expect(screen.getByLabelText("Category")).toBeEnabled());
  submit(laterCategory);
  fireEvent.click(await retry());
  await waitFor(() => expect(posts(fetcher)).toHaveLength(3));
  expect(screen.getByLabelText("Category")).toBeDisabled();
  expect(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key")).not.toBe(new Headers(posts(fetcher)[0][1]?.headers).get("Idempotency-Key"));
  expect(new Headers(posts(fetcher)[2][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts(fetcher)[1][1]?.headers).get("Idempotency-Key"));
});

it("requires current unambiguous catalog authority before creating an assignment attempt", async () => {
  const { client, fetcher } = await mount(async () => json(persisted));
  await act(async () => { client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }, { id: org, role: "viewer" }] }); });
  submit();
  await waitFor(() => expect(screen.getByRole("button", { name: "Save category" })).toBeDisabled());
  expect(posts(fetcher)).toHaveLength(0);
});

it("retains explicit null when clearing an assignment through uncertainty", async () => {
  let writes = 0;
  const { client, fetcher, setCategory } = await mount(async () => ++writes === 1 ? json({}, 503) : json(original));
  setCategory(category);
  await act(async () => { await client.invalidateQueries({ queryKey: ["products", org] }); });
  fireEvent.click(await screen.findByRole("button", { name: "Discard draft and reload category" }));
  submit("");
  fireEvent.click(await retry());
  await screen.findByText("Saved. The server returned the persisted metadata.");
  expect(posts(fetcher)[0][1]?.body).toBe('{"category_id":null}');
  expect(posts(fetcher)[1][1]?.body).toBe(posts(fetcher)[0][1]?.body);
});

it("clears a definitive error when the user explicitly discards and reviews a newer saved category", async () => {
  const { client, setCategory } = await mount(async () => json({ error: { code: "conflict" } }, 409));
  submit();
  await screen.findByText("This record has changed. Refresh its saved state before trying again.");
  setCategory(laterCategory);
  await act(async () => { await client.invalidateQueries({ queryKey: ["products", org] }); });
  fireEvent.click(await screen.findByRole("button", { name: "Discard draft and reload category" }));
  expect(screen.getByLabelText("Category")).toHaveValue(laterCategory);
  expect(screen.queryByText("This record has changed. Refresh its saved state before trying again.")).not.toBeInTheDocument();
});
