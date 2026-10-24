import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { TaskNavigation } from "./task-navigation";

const storageKey = "stocksense.navigation.expanded.v1";
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

function mount(path = "/dashboard") {
  return render(<MemoryRouter initialEntries={[path]}><TaskNavigation onNavigate={() => undefined} /><Link to="/catalog/products">Open products fixture</Link></MemoryRouter>);
}

it("opens every submenu by default on the first visit", () => {
  mount();
  expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(9);
  expect(screen.getByRole("link", { name: "Products" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Transfer receipt history" })).toBeVisible();
});

it("restores the latest independent choices after remounting, including a closed active group", async () => {
  const view = mount();
  await userEvent.click(screen.getByRole("button", { name: "Catalog" }));
  await userEvent.click(screen.getByRole("button", { name: "Transfers" }));
  await userEvent.click(screen.getByRole("button", { name: "Transfers" }));
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toMatchObject({ "/catalog": false, "/transfers": true });
  view.unmount();
  mount("/catalog/products");
  expect(screen.getByRole("button", { name: "Catalog", expanded: false })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Products" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Transfers", expanded: true })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Catalog" }));
  expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute("aria-current", "page");
});

it("does not reopen a deliberately closed group on route changes", async () => {
  mount();
  const catalog = screen.getByRole("button", { name: "Catalog" });
  await userEvent.click(catalog);
  await userEvent.click(screen.getByRole("link", { name: "Open products fixture" }));
  expect(catalog).toHaveAttribute("aria-expanded", "false");
});

it.each(["not JSON", "null", "[]", '"text"', '{"/catalog":"false"}'])("uses open defaults for invalid stored preferences: %s", (saved) => {
  localStorage.setItem(storageKey, saved);
  mount();
  expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(9);
});

it("restores valid choices while leaving missing or invalid entries open", () => {
  localStorage.setItem(storageKey, '{"/catalog":false,"/inventory":null,"/unknown":false}');
  mount();
  expect(screen.getByRole("button", { name: "Catalog", expanded: false })).toBeVisible();
  expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(8);
  expect(JSON.parse(localStorage.getItem(storageKey)!)).not.toHaveProperty("/unknown");
});

it("keeps keyboard toggles usable when browser storage is unavailable", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage blocked"); });
  mount();
  const catalog = screen.getByRole("button", { name: "Catalog", expanded: true });
  catalog.focus();
  await userEvent.keyboard("{Enter}");
  expect(catalog).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard(" ");
  expect(screen.getByRole("link", { name: "Products" })).toBeVisible();
});
