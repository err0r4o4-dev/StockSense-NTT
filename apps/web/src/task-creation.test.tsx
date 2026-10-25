import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OrganizationContext } from "./app";
import { Catalog } from "./features/products/catalog-page";
import { Locations } from "./features/operations";
import { I18nProvider } from "./i18n/provider";

const organization = "00000000-0000-4000-8000-000000000001";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function mount(kind: "products" | "suppliers" | "branches" | "storage", locale: "en" | "th" = "en") {
  sessionStorage.setItem("stocksense.organizationId", organization);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["organizations"], { items: [{ id: organization, role: "organization_admin" }] });
  client.setQueryData(["me"], { subject: "creation-fixture", memberships: [{ organization_id: organization, name: "Test organization", role: "organization_admin", branch_ids: [] }] });
  return render(<I18nProvider initialLocale={locale}><QueryClientProvider client={client}><MemoryRouter><OrganizationContext>
    {kind === "products" || kind === "suppliers" ? <Catalog view={kind} /> : <Locations view={kind} />}
  </OrganizationContext></MemoryRouter></QueryClientProvider></I18nProvider>);
}

// Losing the mounted form when hiding it would silently discard an unsaved draft.
it.each([
  ["products", "Add product", "Create product", "SKU"],
  ["suppliers", "Add supplier", "Create supplier", "Supplier name"],
  ["branches", "Add branch", "Create branch", "Branch name"],
  ["storage", "Add location", "Create location", "Location name"],
] as const)("opens %s creation by keyboard and protects its unsaved draft", async (kind, label, formName, field) => {
  mount(kind);
  const trigger = screen.getByRole("button", { name: label, expanded: false });
  expect(screen.queryByRole("form", { name: formName })).not.toBeInTheDocument();
  trigger.focus();
  await userEvent.keyboard("{Enter}");
  const form = await screen.findByRole("form", { name: formName });
  expect(screen.getByRole("dialog", { name: label })).toBeVisible();
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(document.getElementById(trigger.getAttribute("aria-controls")!)).toContainElement(form);
  await userEvent.type(within(form).getByLabelText(field), "Unsaved draft");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(within(form).getByLabelText(field)).toHaveValue("Unsaved draft");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(form).not.toBeVisible();
  await userEvent.keyboard(" ");
  expect(form).toBeVisible();
  expect(within(form).getByLabelText(field)).toHaveValue("");
});

it("provides Thai action labels and an accessible expanded state", async () => {
  mount("products", "th");
  const trigger = screen.getByRole("button", { name: "เพิ่มสินค้า", expanded: false });
  await userEvent.click(trigger);
  expect(await screen.findByRole("form", { name: "สร้างสินค้า" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});
