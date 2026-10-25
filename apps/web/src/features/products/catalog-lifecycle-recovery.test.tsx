import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CatalogLifecycleAction } from "./catalog-lifecycle-recovery";

const org = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const archivedAt = "2026-10-22T09:00:00Z";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const saved = (archived: boolean, version: number) => ({ id, organization_id: org, name: "Catalog record", archived_at: archived ? archivedAt : null, lifecycle_version: version });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(write: (init?: RequestInit) => Promise<Response>, options: { readReady?: () => boolean; read?: () => Promise<Response> } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["organizations"], { items: [{ id: org, role: "organization_admin" }] });
  client.setQueryData(["me"], { subject: "catalog-owner", memberships: [{ organization_id: org, role: "organization_admin", branch_ids: [] }] });
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => init?.method === "POST" ? write(init) : options.read ? options.read() : json({ items: [] }));
  vi.stubGlobal("fetch", fetcher);
  const view = (archived: boolean, version: number) => <QueryClientProvider client={client}><table><tbody><tr><CatalogLifecycleAction organizationId={org} resource="products" id={id} archived={archived} version={version} readReady={options.readReady} /></tr></tbody></table></QueryClientProvider>;
  const rendered = render(view(false, 1));
  return { fetcher, client, show: (archived: boolean, version: number) => rendered.rerender(view(archived, version)) };
}

it("archives with an explicit lifecycle version and confirms the persisted transition", async () => {
  const { fetcher } = mount(async () => json(saved(true, 2)));
  const button = await screen.findByRole("button", { name: "Archive" });
  fireEvent.click(button);
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1));
  const [, init] = fetcher.mock.calls[0];
  expect(JSON.parse(String(init?.body))).toEqual({ expected_version: 1 });
  expect(new Headers(init?.headers).get("Idempotency-Key")).toHaveLength(36);
  expect(await screen.findByRole("button", { name: "Archive" })).toBeEnabled();
});

it("checks live directory readiness before sending a displayed action", async () => {
  let ready = true;
  const { fetcher } = mount(async () => json(saved(true, 2)), { readReady: () => ready });
  const button = await screen.findByRole("button", { name: "Archive" });
  ready = false;
  fireEvent.click(button);
  expect(fetcher).not.toHaveBeenCalled();
});

it("retains the original attempt when the directory becomes unreadable before confirmation", async () => {
  let ready = true;
  let finish!: (value: Response) => void;
  const { client } = mount(async () => new Promise<Response>((resolve) => { finish = resolve; }), { readReady: () => ready });
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  await waitFor(() => expect(finish).toBeDefined());
  ready = false;
  await act(async () => { finish(json(saved(true, 2))); });
  expect(await screen.findByRole("button", { name: "Retry lifecycle request" })).toBeDisabled();
  expect(client.getQueryData(["catalog-lifecycle-attempt", org, "products", id])).toMatchObject({ expectedVersion: 1, uncertain: true });
});

it("conceals lifecycle actions immediately when the cached role becomes read-only", async () => {
  const { client } = mount(async () => json(saved(true, 2)));
  await screen.findByRole("button", { name: "Archive" });
  await act(async () => {
    client.setQueryData(["me"], { subject: "catalog-owner", memberships: [{ organization_id: org, role: "viewer", branch_ids: [] }] });
  });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument());
});

it("refreshes denied access without stripping the shared session membership snapshot", async () => {
  const fresh = { subject: "catalog-owner", memberships: [{ id: org, organization_id: org, name: "Saved organization", role: "organization_admin", branch_ids: [] }] };
  const { client } = mount(async () => json({}, 403), { read: async () => json(fresh) });
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Refresh lifecycle access" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry lifecycle request" })).toBeEnabled());
  expect(client.getQueryData(["me"])).toEqual(fresh);
});

it("does not restore a previous actor's access when a permission refresh completes late", async () => {
  let finish!: (value: Response) => void;
  const { client } = mount(async () => json({}, 403), { read: async () => new Promise<Response>((resolve) => { finish = resolve; }) });
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Refresh lifecycle access" }));
  await waitFor(() => expect(finish).toBeDefined());
  const replacement = { subject: "replacement-actor", memberships: [{ organization_id: org, role: "organization_admin", branch_ids: [] }] };
  await act(async () => {
    client.setQueryData(["me"], replacement);
    finish(json({ subject: "catalog-owner", memberships: [{ organization_id: org, role: "organization_admin", branch_ids: [] }] }));
  });
  expect(client.getQueryData(["me"])).toEqual(replacement);
  expect(await screen.findByRole("button", { name: "Retry lifecycle request" })).toBeDisabled();
});

it("keeps an uncertain archive request immutable through same-key retry", async () => {
  let count = 0;
  const { fetcher } = mount(async () => ++count === 1 ? json({}, 503) : json(saved(true, 2)));
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  const retry = await screen.findByRole("button", { name: "Retry lifecycle request" });
  fireEvent.click(retry);
  await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2));
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("retains an unconfirmed lifecycle response when persisted state does not match", async () => {
  let finish!: (value: Response) => void;
  const { fetcher } = mount(async () => new Promise<Response>((resolve) => { finish = resolve; }));
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => { finish(json(saved(false, 2))); });
  expect(await screen.findByRole("button", { name: "Retry lifecycle request" })).toBeEnabled();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

it("reconciles the original archive key after a fresh row already shows archived", async () => {
  let count = 0;
  const { fetcher, show } = mount(async () => ++count === 1 ? json({}, 503) : json(saved(true, 2)));
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  await screen.findByRole("button", { name: "Retry lifecycle request" });
  show(true, 2);
  fireEvent.click(await screen.findByRole("button", { name: "Retry lifecycle request" }));
  await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2));
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts[1][0]).toBe(posts[0][0]);
  expect(posts[1][1]?.body).toBe(posts[0][1]?.body);
  expect(new Headers(posts[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(posts[0][1]?.headers).get("Idempotency-Key"));
});

it("keeps a late actor's result unconfirmed and disables retry for a different actor", async () => {
  let finish!: (value: Response) => void;
  const { client } = mount(async () => new Promise<Response>((resolve) => { finish = resolve; }));
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirm archive" }));
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => {
    client.setQueryData(["me"], { subject: "different-owner", memberships: [{ organization_id: org, role: "organization_admin", branch_ids: [] }] });
    finish(json(saved(true, 2)));
  });
  expect(await screen.findByRole("button", { name: "Retry lifecycle request" })).toBeDisabled();
  expect(client.getQueryData(["catalog-lifecycle-attempt", org, "products", id])).toMatchObject({ subject: "catalog-owner", expectedVersion: 1 });
});
