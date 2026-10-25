import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { AccountSettings } from "./account-settings";

const organization = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const branch = "00000000-0000-4000-8000-000000000003";
const membership = { id: organization, organization_id: organization, name: "Saved organization", role: "viewer", branch_ids: [branch] };
const snapshot = { subject: "saved-subject", memberships: [membership] };
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(fetcher: typeof fetch, tenant = organization, branchResponse = response({ items: [{ id: branch, name: "North branch", code: "N" }] })) {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, options) => String(input).includes("/branches?") ? Promise.resolve(branchResponse) : fetcher(input, options)));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = (id: string) => <QueryClientProvider client={client}><AccountSettings key={id} organizationId={id} /></QueryClientProvider>;
  const view = render(content(tenant));
  return { switchTenant: (id: string) => view.rerender(content(id)) };
}

it("shows the persisted subject and only the selected membership without mutation controls", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => String(input).includes("/branches?") ? response({ items: [{ id: branch, name: "North branch", code: "N" }] }) : response({ ...snapshot, memberships: [...snapshot.memberships, { ...membership, id: other, organization_id: other, name: "Other private organization" }] }));
  mount(fetcher);
  expect(await screen.findByText("Saved organization")).toBeVisible();
  expect(screen.getByText("saved-subject")).not.toBeVisible();
  expect(screen.getByText(branch)).not.toBeVisible();
  await userEvent.click(screen.getByText("Technical details"));
  expect(screen.getByText("saved-subject")).toBeVisible();
  expect(screen.getByText("Saved organization")).toBeVisible();
  expect(screen.getByText("viewer")).toBeVisible();
  expect(await screen.findByText("North branch")).toBeVisible();
  expect(screen.getByText(branch)).toBeVisible();
  expect(screen.queryByText("Other private organization")).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Copy Signed-in subject" })).toBeVisible();
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe("/api/v1/me");
  expect(options?.method).toBe("GET");
  expect(options?.credentials).toBe("include");
  expect(new Headers(options?.headers).has("X-Organization-ID")).toBe(false);
  expect(options?.signal).toBeInstanceOf(AbortSignal);
});

it("does not request or expose account details without an organization selection", () => {
  const fetcher = vi.fn<typeof fetch>();
  mount(fetcher, "");
  expect(screen.getByText(/select an organization/i)).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it("does not mistake unrestricted branches for administrator authority", async () => {
  mount(vi.fn(async () => response({ ...snapshot, memberships: [{ ...membership, branch_ids: [] }] })));
  expect(await screen.findByText(/no branch restriction recorded/i)).toBeVisible();
  expect(screen.getByText("viewer")).toBeVisible();
  await userEvent.click(screen.getByText("About account access"));
  expect(screen.getByText(/Each action still requires current role and branch access/i)).toBeVisible();
});

it("fails closed to a copyable branch ID when branch-name access is denied", async () => {
  mount(vi.fn<typeof fetch>(async () => response(snapshot)), organization, response({ error: { message: "private" } }, 403));
  expect(await screen.findByText("Branch names are unavailable for this session.")).toBeVisible();
  expect(screen.getByText("Branch name unavailable")).toBeVisible();
  expect(screen.getByText(branch)).not.toBeVisible();
  await userEvent.click(screen.getByText("Technical details"));
  expect(screen.getByText(branch)).toBeVisible();
  expect(screen.queryByText("private")).not.toBeInTheDocument();
});

it("reports no current membership rather than falling back to another organization", async () => {
  mount(vi.fn(async () => response(snapshot)), other);
  expect(await screen.findByText(/no current membership/i)).toBeVisible();
  expect(screen.queryByText("Saved organization")).not.toBeInTheDocument();
  expect(screen.queryByText("saved-subject")).not.toBeInTheDocument();
});

it.each([
  ["unknown role", { ...snapshot, memberships: [{ ...membership, role: "superadmin" }] }],
  ["duplicate organizations", { ...snapshot, memberships: [membership, membership] }],
  ["duplicate branches", { ...snapshot, memberships: [{ ...membership, branch_ids: [branch, branch] }] }],
  ["invalid branch UUID", { ...snapshot, memberships: [{ ...membership, branch_ids: ["bad"] }] }],
  ["mismatched alias", { ...snapshot, memberships: [{ ...membership, id: other }] }],
  ["missing subject", { memberships: [membership] }],
  ["over-cap memberships", { ...snapshot, memberships: Array.from({ length: 501 }, () => membership) }],
  ["over-cap branches", { ...snapshot, memberships: [{ ...membership, branch_ids: Array.from({ length: 501 }, (_, index) => `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`) }] }],
] as const)("rejects the whole %s snapshot without leaking partial details", async (_name, payload) => {
  mount(vi.fn(async () => response(payload)));
  expect(await screen.findByRole("alert")).toHaveTextContent(/unable to load/i);
  expect(screen.queryByText("Saved organization")).not.toBeInTheDocument();
  expect(screen.queryByText("saved-subject")).not.toBeInTheDocument();
});

it("accepts the documented 500-membership boundary without displaying other memberships", async () => {
  mount(vi.fn(async () => response({ ...snapshot, memberships: [membership, ...Array.from({ length: 499 }, (_, index) => ({ ...membership, id: undefined, organization_id: `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`, name: "Hidden other membership" }))] })));
  expect(await screen.findByText("Saved organization")).toBeVisible();
  expect(screen.queryByText("Hidden other membership")).not.toBeInTheDocument();
});

it("returns a safe retry state on transport failure", async () => {
  mount(vi.fn(async () => { throw new Error("Private transport diagnostic"); }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load account details");
  expect(screen.queryByText("Private transport diagnostic")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry account details" })).toBeEnabled();
});

it.each([401, 403, 503])("hides cached details during refresh and after HTTP %s, then recovers", async (status) => {
  let finish!: (value: Response) => void;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(snapshot)).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(response({ ...snapshot, subject: "refreshed-subject" }));
  mount(fetcher);
  await screen.findByText("saved-subject");
  await userEvent.click(screen.getByRole("button", { name: "Refresh account details" }));
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  expect(screen.queryByText("saved-subject")).not.toBeInTheDocument();
  await act(async () => finish(response({ error: { message: "private server error" } }, status)));
  expect(await screen.findByRole("alert")).not.toHaveTextContent("private server error");
  expect(screen.queryByText("Saved organization")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry account details" }));
  await screen.findByText("refreshed-subject");
  await userEvent.click(screen.getByText("Technical details"));
  expect(screen.getByText("refreshed-subject")).toBeVisible();
});

it("discards a late previous-organization response and cancels its request", async () => {
  let finish!: (value: Response) => void;
  const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(response({ subject: "current-subject", memberships: [{ ...membership, id: other, organization_id: other, name: "Current organization" }] }));
  const view = mount(fetcher);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  view.switchTenant(other);
  expect(await screen.findByText("Current organization")).toBeVisible();
  await act(async () => finish(response(snapshot)));
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(screen.queryByText("Saved organization")).not.toBeInTheDocument();
  expect(screen.getByText("current-subject")).not.toBeVisible();
  await userEvent.click(screen.getByText("Technical details"));
  expect(screen.getByText("current-subject")).toBeVisible();
});
