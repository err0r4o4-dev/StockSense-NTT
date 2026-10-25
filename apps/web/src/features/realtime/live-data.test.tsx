import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { LiveDataBoundary, LiveDataProvider, LiveDataStatus, LiveRefresh } from "./live-data";
import { I18nProvider } from "../../i18n/provider";
import { useState } from "react";

const organizationId = "00000000-0000-4000-8000-000000000001";
const scope = "b".repeat(64);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(offset = 0) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  let writer: ReadableStreamDefaultController<Uint8Array>; let value = "original"; let holdAccess = false; let finishAccess: (() => void) | undefined; let failAccess = false; const reads: string[] = []; const connections: AbortSignal[] = [];
  const emit = (revision: string, accessScope = scope) => act(() => { writer.enqueue(new TextEncoder().encode(`event: revision\ndata: ${JSON.stringify({ revision: revision.repeat(64), scope: accessScope })}\n\n`)); });
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/realtime") { connections.push(options!.signal as AbortSignal); const stream = new ReadableStream<Uint8Array>({ start(controller) { writer = controller; } }); return new Response(stream, { headers: { "Content-Type": "text/event-stream" } }); }
    if (holdAccess && url === "/api/v1/me") await new Promise<void>((resolve) => { finishAccess = resolve; });
    if (failAccess && url === "/api/v1/me") return new Response("", { status: 503 });
    return Response.json(url === "/api/v1/me" ? { subject: "owner", memberships: [{ organization_id: organizationId, role: "viewer", branch_ids: [] }] } : { items: [{ id: organizationId }] });
  });
  function Data() {
    const query = useQuery({ queryKey: ["inventory", organizationId, offset, "search=rice"], queryFn: async () => { reads.push(value); return value; } });
    return <><p data-testid="saved-value">{query.data}</p><GuardedDraft /><LiveRefresh className="secondary-button" onClick={() => { throw new Error("legacy refresh must be suppressed"); }}>Refresh data</LiveRefresh></>;
  }
  function DraftInput() { const [text, setText] = useState(""); return <input aria-label="Guarded draft" value={text} onChange={(event) => setText(event.target.value)} />; }
  function GuardedDraft() {
    const access = useQuery({ queryKey: ["organizations"], queryFn: async () => (await fetch("/api/v1/organizations")).json() });
    return access.isSuccess ? <DraftInput /> : null;
  }
  const tree = (org: string) => <QueryClientProvider client={client}><I18nProvider initialLocale="en"><LiveDataProvider organizationId={org}><LiveDataStatus /><LiveDataBoundary><Data /></LiveDataBoundary></LiveDataProvider></I18nProvider></QueryClientProvider>;
  const view = render(tree(organizationId));
  return { client, emit, reads, connections, disconnect: () => act(() => writer.error(new Error("Connection lost"))), setValue: (next: string) => { value = next; }, failAccess: () => { failAccess = true; }, restoreAccess: () => { failAccess = false; }, holdAccess: () => { holdAccess = true; }, releaseAccess: () => finishAccess?.(), view, tree };
}

it("silently reconnects a lost update stream while keeping loaded data available", async () => {
  const state = mount(); await screen.findByText("original"); state.emit("a"); await screen.findByText("Live updates");
  state.disconnect();
  await waitFor(() => expect(state.connections[0].aborted).toBe(true));
  expect(screen.queryByText("Reconnecting updates…")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Reconnect updates" })).not.toBeInTheDocument();
  expect(screen.getByTestId("saved-value")).toBeVisible();
  await waitFor(() => expect(state.connections).toHaveLength(2), { timeout: 2500 });
  state.setValue("recovered"); state.emit("c");
  await screen.findByText("Live updates"); await screen.findByText("recovered");
});

it("updates active data after a revision and coalesces duplicates without routine refresh controls", async () => {
  const state = mount(); await screen.findByText("original"); state.emit("a");
  await screen.findByText("Live updates");
  expect(screen.queryByRole("button", { name: "Refresh data" })).not.toBeInTheDocument();
  state.setValue("fresh"); state.emit("c"); state.emit("c");
  await screen.findByText("fresh");
  expect(state.client.getQueryData(["inventory", organizationId, 0, "search=rice"])).toBe("fresh");
  expect(state.reads.filter((value) => value === "fresh")).toHaveLength(1);
});

it("defers changes while a dialog is open and resumes without losing its input", async () => {
  const state = mount(); await screen.findByText("original"); state.emit("a"); await screen.findByText("Live updates");
  const dialog = document.createElement("dialog"); dialog.open = true; dialog.innerHTML = '<input aria-label="Draft" value="keep this" />'; document.body.append(dialog);
  state.setValue("fresh"); state.emit("c");
  await screen.findByText("New data available");
  expect(screen.getByTestId("saved-value")).toHaveTextContent("original");
  expect(screen.getByLabelText("Draft")).toHaveValue("keep this");
  expect(screen.getByRole("button", { name: "Update data" })).toBeDisabled();
  act(() => dialog.remove()); await screen.findByText("fresh");
});

it("requires an explicit update on older pages and preserves the offset and filters", async () => {
  const state = mount(20); await screen.findByText("original"); state.emit("a"); await screen.findByText("Live updates");
  state.setValue("fresh older page"); state.emit("c"); await screen.findByText("New data available");
  expect(screen.getByTestId("saved-value")).toHaveTextContent("original");
  await userEvent.click(screen.getByRole("button", { name: "Update data" }));
  await screen.findByText("fresh older page");
  expect(state.client.getQueryData(["inventory", organizationId, 20, "search=rice"])).toBe("fresh older page");
  expect(state.client.getQueryData(["inventory", organizationId, 0, "search=rice"])).toBeUndefined();
});

it("conceals old scope data before awaiting access revalidation and preserves retained attempts", async () => {
  const state = mount(); await screen.findByText("original"); state.emit("a"); await screen.findByText("Live updates");
  state.client.setQueryData(["receipt-attempt", organizationId], { key: "immutable", uncertain: true });
  state.client.setQueryData(["product", organizationId, "inactive"], { name: "previous access" });
  state.holdAccess(); state.emit("c", "d".repeat(64));
  await waitFor(() => expect(screen.getByTestId("saved-value").closest("[hidden]")).not.toBeNull());
  expect(state.client.getQueryData(["product", organizationId, "inactive"])).toBeUndefined();
  expect(state.client.getQueryData(["receipt-attempt", organizationId])).toEqual({ key: "immutable", uncertain: true });
  act(() => state.releaseAccess());
});

it("keeps access concealed and permits reconnect after a failed scope check", async () => {
  const state = mount(); await screen.findByText("original"); state.failAccess(); state.emit("a");
  await screen.findByText("Reconnecting updates…");
  expect(screen.getByTestId("saved-value").closest("[hidden]")).not.toBeNull();
  expect(screen.getByRole("button", { name: "Reconnect updates" })).toBeEnabled();
});

it("preserves mounted form state when concealed permission caches would normally unmount it", async () => {
  const state = mount(); await screen.findByText("original"); state.emit("a");
  await userEvent.type(await screen.findByLabelText("Guarded draft"), "retain draft");
  state.holdAccess(); state.emit("c", "d".repeat(64));
  await waitFor(() => expect(state.client.getQueryData(["organizations"])).toBeUndefined());
  expect(screen.getByLabelText("Guarded draft")).toHaveValue("retain draft");
  act(() => state.releaseAccess());
  await waitFor(() => expect(screen.getByTestId("saved-value").closest("[hidden]")).toBeNull());
  expect(screen.getByLabelText("Guarded draft")).toHaveValue("retain draft");
});

it("automatically reconnects after a transient access check failure without revealing old data", async () => {
  const state = mount(); await screen.findByText("original"); state.failAccess(); state.emit("a");
  await screen.findByText("Reconnecting updates…"); state.restoreAccess();
  await waitFor(() => expect(state.connections).toHaveLength(2), { timeout: 2500 });
  expect(screen.getByTestId("saved-value").closest("[hidden]")).not.toBeNull();
  state.setValue("recovered"); state.emit("c");
  await waitFor(() => expect(screen.getByTestId("saved-value")).toHaveTextContent("recovered"));
  expect(screen.getByTestId("saved-value").closest("[hidden]")).toBeNull();
});

it("aborts the previous source when the organization changes", async () => {
  const state = mount(); await screen.findByText("original");
  state.view.rerender(state.tree("00000000-0000-4000-8000-000000000002"));
  await waitFor(() => expect(state.connections).toHaveLength(2));
  expect(state.connections[0].aborted).toBe(true);
  expect(state.connections[1].aborted).toBe(false);
});

it("suppresses routine refresh controls in a workspace before an organization is selected", async () => {
  const state = mount(); await screen.findByText("original");
  state.view.rerender(state.tree(""));
  expect(screen.queryByRole("button", { name: "Refresh data" })).not.toBeInTheDocument();
});

it("treats client-side pagination as an older page and leaves it stable", async () => {
  const state = mount(); await screen.findByText("original"); state.emit("a"); await screen.findByText("Live updates");
  const pages = document.createElement("nav"); pages.dataset.livePage = "2"; document.body.append(pages);
  state.setValue("changed"); state.emit("c"); await screen.findByText("New data available");
  expect(screen.getByTestId("saved-value")).toHaveTextContent("original");
  act(() => pages.remove());
});
