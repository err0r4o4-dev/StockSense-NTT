import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { concealServerData, isServerData, revalidateServerData, viewingOlderPage } from "./queries";

it("includes the approved transfers read used by the dispatch dialog", () => {
  expect(isServerData(["dispatch-transfers", "a", 0], "a")).toBe(true);
  expect(isServerData(["dispatch-transfers", "b", 0], "a")).toBe(false);
});

it("revalidates authorized server reads without touching other tenants, attempts or denial quarantine", async () => {
  const client = new QueryClient(); const calls: string[] = [];
  const observed = [["inventory", "a", 0], ["inventory", "b", 0], ["receipt-attempt", "a"], ["inventory-adjustment-denied", "a"]];
  const subscriptions = observed.map((queryKey) => {
    client.setQueryData(queryKey, "original");
    return new QueryObserver(client, { queryKey, staleTime: Infinity, queryFn: async () => { calls.push(queryKey.join("/")); return "fresh"; } }).subscribe(() => undefined);
  });
  await revalidateServerData(client, "a");
  expect(calls).toEqual(["inventory/a/0"]);
  expect(client.getQueryData(["receipt-attempt", "a"])).toBe("original");
  expect(client.getQueryData(["inventory-adjustment-denied", "a"])).toBe("original");
  subscriptions.forEach((unsubscribe) => unsubscribe()); client.clear();
});

it("conceals active and inactive protected caches while retaining immutable attempts and denial flags", async () => {
  const client = new QueryClient();
  for (const key of [["inventory", "a", 0], ["product", "a", "saved-id"], ["organizations"], ["receipt-attempt", "a"], ["inventory-adjustment-denied", "a"], ["inventory", "b", 0]]) client.setQueryData(key, { saved: true });
  await concealServerData(client, "a", 403);
  expect(client.getQueryData(["inventory", "a", 0])).toBeUndefined();
  expect(client.getQueryData(["product", "a", "saved-id"])).toBeUndefined();
  expect(client.getQueryData(["organizations"])).toBeUndefined();
  expect(client.getQueryData(["receipt-attempt", "a"])).toEqual({ saved: true });
  expect(client.getQueryData(["inventory-adjustment-denied", "a"])).toEqual({ saved: true });
  expect(client.getQueryData(["inventory", "b", 0])).toEqual({ saved: true }); client.clear();
});

it("detects active older pages without treating IDs or inactive cached pages as offsets", () => {
  const client = new QueryClient(); client.setQueryData(["inventory", "a", 20], []);
  expect(viewingOlderPage(client, "a")).toBe(false);
  const observer = new QueryObserver(client, { queryKey: ["inventory", "a", 20], queryFn: async () => [], staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => undefined);
  expect(viewingOlderPage(client, "a")).toBe(true);
  expect(isServerData(["catalog-create-attempt", "a"], "a")).toBe(false);
  unsubscribe(); client.clear();
});
