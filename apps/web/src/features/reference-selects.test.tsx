import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationContext, useOrganization } from "../app";
import { ReferenceSelect } from "./reference-selects";
import { readBranchChoicePage } from "./locations/branch-choice-contract";

const orgA = "00000000-0000-4000-8000-000000000001";
const orgB = "00000000-0000-4000-8000-000000000002";

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const all101Branches = Array.from({ length: 101 }, (_, i) => {
  const num = String(i + 1).padStart(3, "0");
  return {
    id: `branch-${num}`,
    name: `Branch ${num}`,
    code: `B${num}`,
  };
});

function OrganizationSwitch({ target = orgB }: { target?: string }) {
  const { setOrganizationId } = useOrganization();
  return (
    <button type="button" onClick={() => setOrganizationId(target)}>
      Switch tenant
    </button>
  );
}

interface TestFormValues {
  branch_id: string;
}

function TestHarness({
  paginated = false,
  current,
  exclude,
  onSubmit = vi.fn(),
  showSwitch = false,
}: {
  paginated?: boolean;
  current?: { id: string; name: string };
  exclude?: string;
  onSubmit?: (values: TestFormValues) => void;
  showSwitch?: boolean;
}) {
  const { register, handleSubmit } = useForm<TestFormValues>({
    defaultValues: { branch_id: current?.id ?? "" },
  });

  return (
    <div>
      {showSwitch && <OrganizationSwitch />}
      <form onSubmit={handleSubmit(onSubmit)}>
        <ReferenceSelect
          paginated={paginated}
          resource="branches"
          label="Branch"
          name="branch_id"
          register={register}
          current={current}
          exclude={exclude}
        />
        <button type="submit">Submit</button>
      </form>
    </div>
  );
}

function renderWithClient(ui: React.ReactElement, initialOrg = orgA) {
  sessionStorage.setItem("stocksense.organizationId", initialOrg);
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <ChoiceBoundary><OrganizationContext>{ui}</OrganizationContext></ChoiceBoundary>
    </QueryClientProvider>
  );
  return client;
}

class ChoiceBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p>Choice rendering crashed</p> : this.props.children; }
}

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ReferenceSelect", () => {
  it("loads later supplier choices in operational forms without requiring a UUID", async () => {
    const choices = Array.from({ length: 101 }, (_, index) => ({ id: `supplier-${index}`, name: `Supplier ${index + 1}` }));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return jsonResponse({ items: choices.slice(offset, offset + 21) });
    }));
    function OperationalChoice() {
      const { register } = useForm<{ supplier_id: string }>();
      return <ReferenceSelect resource="suppliers" label="Supplier" name="supplier_id" register={register} paginated />;
    }
    renderWithClient(<OperationalChoice />);
    await screen.findByRole("option", { name: "Supplier 1" });
    await userEvent.click(screen.getByRole("button", { name: "Load more suppliers" }));
    expect(await screen.findByRole("option", { name: "Supplier 21" })).toBeInTheDocument();
  });

  it("loads generic and validated branch choices together without sharing observer contracts", async () => {
    const branch = { id: "10000000-0000-4000-8000-000000000001", name: "Main branch", code: "MAIN" };
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ items: [branch] })));
    function BothChoices() {
      const { register } = useForm<{ filter: string; creation: string }>();
      return <>
        <ReferenceSelect resource="branches" label="Creation branch" name="creation" register={register} paginated validatePage={readBranchChoicePage} />
        <ReferenceSelect resource="branches" label="Filter branch" name="filter" register={register} paginated />
      </>;
    }
    const client = renderWithClient(<BothChoices />);
    await waitFor(() => expect(screen.getAllByRole("option", { name: "Main branch (MAIN)" })).toHaveLength(2));
    expect(screen.getByLabelText("Filter branch")).toBeEnabled();
    expect(screen.getByLabelText("Creation branch")).toBeEnabled();
    await act(async () => { await client.invalidateQueries({ queryKey: ["branches", orgA] }); });
    await waitFor(() => expect(screen.getAllByRole("option", { name: "Main branch (MAIN)" })).toHaveLength(2));
    expect(screen.queryByText("Choice rendering crashed")).not.toBeInTheDocument();
  });

  it.each([false, true])("conceals cached and saved choice labels after denied refresh (paginated=%s)", async (paginated) => {
    let denied = false;
    vi.stubGlobal("fetch", vi.fn(async () => denied ? jsonResponse({ error: { code: "forbidden", message: "Private detail" } }, 403) : jsonResponse({ items: all101Branches.slice(0, 1) })));
    const client = renderWithClient(<TestHarness paginated={paginated} current={{ id: "saved-branch", name: "Private saved branch" }} />);
    await screen.findByRole("option", { name: "Branch 001 (B001)" });
    expect(screen.getByRole("option", { name: "Private saved branch (saved)" })).toBeInTheDocument();
    denied = true;
    await act(async () => { await client.invalidateQueries({ queryKey: ["branches", orgA] }); });
    const retry = await screen.findByRole("button", { name: "Retry loading branches" });
    expect(screen.getByLabelText("Branch")).toBeDisabled();
    expect(screen.queryByRole("option", { name: "Branch 001 (B001)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Private saved branch (saved)" })).not.toBeInTheDocument();
    expect(screen.queryByText("Private detail")).not.toBeInTheDocument();
    denied = false;
    await userEvent.click(retry);
    await screen.findByRole("option", { name: "Private saved branch (saved)" });
    expect(screen.getByLabelText("Branch")).toHaveValue("saved-branch");
  });

  it.each([401, 403])("denied additional page conceals earlier choices until explicit successful retry (%s)", async (status) => {
    let denied = true;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const offset = Number(new URL(String(input), "http://localhost").searchParams.get("offset") ?? 0);
      return offset && denied ? jsonResponse({}, status) : jsonResponse({ items: all101Branches.slice(offset, offset + 21) });
    }));
    renderWithClient(<TestHarness paginated />);
    await screen.findByRole("option", { name: "Branch 001 (B001)" });
    await userEvent.selectOptions(screen.getByLabelText("Branch"), "branch-001");
    await userEvent.click(screen.getByRole("button", { name: "Load more branches" }));
    const retry = await screen.findByRole("button", { name: "Retry loading branches" });
    expect(screen.getByLabelText("Branch")).toBeDisabled();
    expect(screen.queryByRole("option", { name: "Branch 001 (B001)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more branches" })).not.toBeInTheDocument();
    denied = false;
    await userEvent.click(retry);
    await screen.findByRole("option", { name: "Branch 001 (B001)" });
    expect(screen.getByLabelText("Branch")).toHaveValue("branch-001");
  });

  for (const paginated of [false, true]) {
    it.each([
      { items: null }, {}, { items: [null] }, { items: [{ id: "bad", name: {} }] },
    ])(`recovers malformed choices without a rendering failure (paginated=${paginated}) %j`, async (payload) => {
      let broken = true;
      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(broken ? payload : { items: all101Branches.slice(0, 1) })));
      renderWithClient(<TestHarness paginated={paginated} />);
      await waitFor(() => expect(screen.queryByText("Choice rendering crashed")).not.toBeInTheDocument());
      expect(await screen.findByRole("alert")).toHaveTextContent("Choices could not be loaded");
      expect(screen.getByLabelText("Branch")).toBeDisabled();
      broken = false;
      await userEvent.click(screen.getByRole("button", { name: "Retry loading branches" }));
      await screen.findByRole("option", { name: "Branch 001 (B001)" });
      expect(screen.getByLabelText("Branch")).toBeEnabled();
      expect(screen.queryByText("Choice rendering crashed")).not.toBeInTheDocument();
    });
  }

  it("rejects malformed additional choices and retries without losing the selected earlier page", async () => {
    let broken = true;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return jsonResponse(offset && broken ? { items: null } : { items: all101Branches.slice(offset, offset + 21) });
    }));
    const onSubmit = vi.fn();
    renderWithClient(<TestHarness paginated onSubmit={onSubmit} />);
    await screen.findByRole("option", { name: "Branch 001 (B001)" });
    await userEvent.selectOptions(screen.getByLabelText("Branch"), "branch-001");
    await userEvent.click(screen.getByRole("button", { name: "Load more branches" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load additional");
    expect(screen.getByLabelText("Branch")).toHaveValue("branch-001");
    broken = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry loading more branches" }));
    await screen.findByRole("option", { name: "Branch 021 (B021)" });
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ branch_id: "branch-001" }), expect.anything()));
    expect(screen.queryByText("Choice rendering crashed")).not.toBeInTheDocument();
  });

  it("preserves existing default non-paginated behavior for standard consumers", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/branches")) {
        return jsonResponse({
          items: all101Branches.slice(0, 100),
        });
      }
      return jsonResponse({ items: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithClient(<TestHarness paginated={false} />);

    await screen.findByRole("option", { name: "Branch 001 (B001)" });
    expect(screen.queryByRole("button", { name: /Load more branches/i })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/branches$/),
      expect.objectContaining({ credentials: "include" })
    );
  });

  it("loads genuine 101 branches across pages with 20 display, sentinel, and preserves earlier selections", async () => {
    const requestedOffsets: number[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/branches") {
        const limit = Number(url.searchParams.get("limit") ?? 100);
        const offset = Number(url.searchParams.get("offset") ?? 0);
        requestedOffsets.push(offset);
        const items = all101Branches.slice(offset, offset + limit);
        return jsonResponse({ items });
      }
      return jsonResponse({ items: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onSubmit = vi.fn();
    renderWithClient(<TestHarness paginated={true} onSubmit={onSubmit} />);

    // Page 0: returned 21 items, but only 20 displayed
    await screen.findByRole("option", { name: "Branch 001 (B001)" });
    expect(screen.getByRole("option", { name: "Branch 020 (B020)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Branch 021 (B021)" })).not.toBeInTheDocument();
    expect(requestedOffsets).toEqual([0]);

    // Select an option from the first page
    await userEvent.selectOptions(screen.getByLabelText("Branch"), "branch-005");

    // Load page 1 (offset 20)
    const loadMoreButton = screen.getByRole("button", { name: "Load more branches" });
    await userEvent.click(loadMoreButton);

    await screen.findByRole("option", { name: "Branch 021 (B021)" });
    expect(screen.getByRole("option", { name: "Branch 040 (B040)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Branch 041 (B041)" })).not.toBeInTheDocument();
    // Earlier selection is preserved
    expect(screen.getByLabelText("Branch")).toHaveValue("branch-005");

    // Load pages until offset 100 (which contains branch 101)
    await userEvent.click(screen.getByRole("button", { name: "Load more branches" })); // offset 40
    await screen.findByRole("option", { name: "Branch 060 (B060)" });

    await userEvent.click(screen.getByRole("button", { name: "Load more branches" })); // offset 60
    await screen.findByRole("option", { name: "Branch 080 (B080)" });

    await userEvent.click(screen.getByRole("button", { name: "Load more branches" })); // offset 80
    await screen.findByRole("option", { name: "Branch 100 (B100)" });

    await userEvent.click(screen.getByRole("button", { name: "Load more branches" })); // offset 100
    await screen.findByRole("option", { name: "Branch 101 (B101)" });

    // All 101 records reached; sentinel was not present on page 5, button should disappear
    expect(screen.queryByRole("button", { name: /Load more branches/i })).not.toBeInTheDocument();
    expect(requestedOffsets).toEqual([0, 20, 40, 60, 80, 100]);

    // Select branch 101 and submit form
    await userEvent.selectOptions(screen.getByLabelText("Branch"), "branch-101");
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ branch_id: "branch-101" }),
        expect.anything()
      );
    });
  });

  it("preserves saved missing option across pagination until it is fetched in page", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/branches") {
        const limit = Number(url.searchParams.get("limit") ?? 100);
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const items = all101Branches.slice(offset, offset + limit);
        return jsonResponse({ items });
      }
      return jsonResponse({ items: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const savedBranch = { id: "branch-035", name: "Branch 035" };
    renderWithClient(<TestHarness paginated={true} current={savedBranch} />);

    // Initially branch-035 is not in the first 20 records, so it shows as saved
    expect(await screen.findByRole("option", { name: "Branch 035 (saved)" })).toBeInTheDocument();
    expect(screen.getByLabelText("Branch")).toHaveValue("branch-035");

    // Wait for the initial page query to resolve and present the load more button
    const loadMoreButton = await screen.findByRole("button", { name: "Load more branches" });

    // Load page 1 (records 21-40, containing branch-035)
    await userEvent.click(loadMoreButton);

    // Now branch-035 is fetched from API; option with (saved) is replaced by normal option, selection preserved
    await screen.findByRole("option", { name: "Branch 035 (B035)" });
    expect(screen.queryByRole("option", { name: "Branch 035 (saved)" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Branch")).toHaveValue("branch-035");
  });

  it("handles later-page failure with retry without dropping earlier choices or claiming full completion", async () => {
    let failNextPage = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/branches") {
        const offset = Number(url.searchParams.get("offset") ?? 0);
        if (offset === 20 && failNextPage) {
          return jsonResponse({ error: { code: "internal", message: "Database busy" } }, 500);
        }
        const limit = Number(url.searchParams.get("limit") ?? 100);
        return jsonResponse({ items: all101Branches.slice(offset, offset + limit) });
      }
      return jsonResponse({ items: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithClient(<TestHarness paginated={true} />);

    await screen.findByRole("option", { name: "Branch 001 (B001)" });
    expect(screen.getByRole("option", { name: "Branch 020 (B020)" })).toBeInTheDocument();

    // User attempts to load page 1, which fails
    await userEvent.click(screen.getByRole("button", { name: "Load more branches" }));

    // Error alert and retry button are shown
    const retryButton = await screen.findByRole("button", { name: /retry loading/i });
    expect(screen.getByRole("alert")).toHaveTextContent(/could not load/i);

    // Earlier 20 options are still present
    expect(screen.getByRole("option", { name: "Branch 001 (B001)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Branch 020 (B020)" })).toBeInTheDocument();

    // Click retry with failure cleared
    failNextPage = false;
    await userEvent.click(retryButton);

    // Succeeded: branch 21-40 are appended
    await screen.findByRole("option", { name: "Branch 021 (B021)" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load more branches" })).toBeInTheDocument();
  });

  it("isolates tenant data and resets RHF selection when organization changes", async () => {
    const orgABranches = [
      { id: "branch-a-1", name: "Alpha Branch", code: "A1" },
      { id: "branch-a-2", name: "Alpha South", code: "A2" },
    ];
    const orgBBranches = [
      { id: "branch-b-1", name: "Beta Branch", code: "B1" },
      { id: "branch-b-2", name: "Beta North", code: "B2" },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const tenant = headers.get("X-Organization-ID");

      if (url.includes("/branches")) {
        const items = tenant === orgB ? orgBBranches : orgABranches;
        return jsonResponse({ items });
      }
      return jsonResponse({ items: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onSubmit = vi.fn();
    renderWithClient(<TestHarness paginated={true} showSwitch={true} onSubmit={onSubmit} />, orgA);

    // Org A loads
    await screen.findByRole("option", { name: "Alpha Branch (A1)" });
    await userEvent.selectOptions(screen.getByLabelText("Branch"), "branch-a-1");
    expect(screen.getByLabelText("Branch")).toHaveValue("branch-a-1");

    // Switch to Org B
    await userEvent.click(screen.getByRole("button", { name: "Switch tenant" }));

    // Org B options load, Org A options removed
    await screen.findByRole("option", { name: "Beta Branch (B1)" });
    expect(screen.queryByRole("option", { name: "Alpha Branch (A1)" })).not.toBeInTheDocument();

    // Field value was reset to empty
    expect(screen.getByLabelText("Branch")).toHaveValue("");

    // Submit the form in Org B without selecting; should submit empty, not previous tenant's branch
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ branch_id: "" }),
        expect.anything()
      );
    });
  });
});
