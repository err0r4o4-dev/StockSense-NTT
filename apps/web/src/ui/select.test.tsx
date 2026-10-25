import { createRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { afterEach, expect, it, vi } from "vitest";
import { Select } from "./select";
import { I18nProvider, useI18n } from "../i18n/provider";
import { Text } from "../i18n/text";
import { createMemoryRouter, Link, RouterProvider } from "react-router-dom";
import { NavigationGuard } from "../navigation-guard";

afterEach(cleanup);
const choices = <><option value="a">Alpha</option><option value="b" disabled>Blocked</option><option value="c">Charlie</option></>;

it("previews enabled choices without changing form data, cancels, then commits with Enter", async () => {
  render(<Select aria-label="Choice" defaultValue="a">{choices}</Select>);
  const control = screen.getByRole("combobox");
  control.focus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(control).toHaveValue("a");
  expect(screen.getByRole("option", { name: "Charlie" })).toHaveAttribute("data-active", "true");
  await userEvent.keyboard("{Escape}");
  expect(control).toHaveValue("a");
  expect(control).toHaveFocus();
  expect(screen.queryByRole("listbox")).toBeNull();
  await userEvent.keyboard("{Enter}{End}{Enter}");
  expect(control).toHaveValue("c");
  expect(control).toHaveFocus();
});

it("preserves native refs, reset, validation attributes and FormData in RHF forms", async () => {
  const ref = createRef<HTMLSelectElement>();
  function Form() {
    const { register, reset } = useForm({ defaultValues: { choice: "c" } });
    const registration = register("choice");
    return <form aria-label="Example"><label htmlFor="choice">Choice</label><small id="help">Required</small><Select id="choice" aria-invalid aria-describedby="help" {...registration} ref={(element) => { registration.ref(element); ref.current = element; }}>{choices}</Select><button type="button" onClick={() => reset({ choice: "a" })}>Reset</button></form>;
  }
  render(<Form />);
  expect(ref.current).toBe(screen.getByLabelText("Choice"));
  expect(ref.current).toHaveValue("c");
  expect(ref.current).toHaveAccessibleDescription("Required");
  await userEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(ref.current).toHaveValue("a");
  await userEvent.click(ref.current!);
  await userEvent.click(screen.getByRole("option", { name: "Charlie" }));
  expect(new FormData(screen.getByRole("form") as HTMLFormElement).get("choice")).toBe("c");
  expect(ref.current?.selectedOptions[0].text).toBe("Charlie");
});

it("lets native change events keep existing consumers and controlled rejection authoritative", async () => {
  const change = vi.fn();
  render(<Select aria-label="Choice" value="a" onChange={change}>{choices}</Select>);
  const control = screen.getByRole("combobox");
  await userEvent.selectOptions(control, "c");
  expect(change).toHaveBeenCalledOnce();
  expect(control).toHaveValue("a");
  expect(screen.queryByRole("listbox")).toBeNull();
  await userEvent.click(control);
  await userEvent.click(screen.getByRole("option", { name: "Charlie" }));
  expect(change).toHaveBeenCalledTimes(2);
  expect(control).toHaveValue("a");
});

it("searches only loaded choices, preserves selection on no results and cancels on outside click", async () => {
  render(<><Select aria-label="Product" searchable defaultValue="a">{choices}</Select><button>Outside</button></>);
  const control = screen.getByRole("combobox");
  await userEvent.click(control);
  const search = screen.getByRole("searchbox", { name: "Search loaded choices" });
  expect(search).toHaveFocus();
  await userEvent.type(search, "missing");
  expect(screen.getByRole("status")).toHaveTextContent("No loaded choices match.");
  expect(control).toHaveValue("a");
  await userEvent.click(screen.getByRole("button", { name: "Outside" }));
  expect(screen.queryByRole("listbox")).toBeNull();
  await userEvent.click(control);
  await userEvent.type(screen.getByRole("searchbox"), "char");
  expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(1);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(control).toHaveValue("c");
});

it("keeps normal Tab order from searchable lists and never submits a surrounding form", async () => {
  const submit = vi.fn((event) => event.preventDefault());
  render(<form onSubmit={submit}><Select aria-label="Choice" searchable>{choices}</Select><button type="button">Next</button></form>);
  await userEvent.click(screen.getByRole("combobox"));
  await userEvent.tab();
  expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
  expect(screen.queryByRole("listbox")).toBeNull();
  await userEvent.click(screen.getByRole("combobox"));
  await userEvent.keyboard("{End}{Enter}");
  expect(submit).not.toHaveBeenCalled();
});

it("renders updated async labels and localized option components without stale snapshots", async () => {
  function Example() {
    const { setLocale } = useI18n();
    const [extra, setExtra] = useState(false);
    return <><Select aria-label="Choice"><option value="a"><Text value="viewer" /></option>{extra && <option value="b">New choice</option>}</Select><button onClick={() => { setLocale("th"); setExtra(true); }}>Update</button></>;
  }
  render(<I18nProvider initialLocale="en"><Example /></I18nProvider>);
  await userEvent.click(screen.getByRole("button", { name: "Update" }));
  await userEvent.click(screen.getByRole("combobox"));
  expect(within(screen.getByRole("listbox")).getByRole("option", { name: "ผู้ดูข้อมูล" })).toBeVisible();
  expect(within(screen.getByRole("listbox")).getByRole("option", { name: "New choice" })).toBeVisible();
});

it("closes and discards visible choices when permissions disable the control", async () => {
  const view = render(<Select aria-label="Choice">{choices}</Select>);
  await userEvent.click(screen.getByRole("combobox"));
  view.rerender(<Select aria-label="Choice" disabled><option value="">Permission required</option></Select>);
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.queryByText("Charlie")).toBeNull();
  await userEvent.click(screen.getByRole("combobox"));
  expect(screen.queryByRole("listbox")).toBeNull();
  view.rerender(<Select aria-label="Choice">{choices}</Select>);
  expect(screen.queryByRole("listbox")).toBeNull();
  await userEvent.click(screen.getByRole("combobox"));
  expect(screen.getByRole("listbox")).toBeVisible();
});

it("opens only one dropdown and does not commit when focus moves to another", async () => {
  render(<><Select aria-label="First">{choices}</Select><Select aria-label="Second">{choices}</Select></>);
  const first = screen.getByRole("combobox", { name: "First" });
  await userEvent.click(first);
  await userEvent.keyboard("{End}");
  await userEvent.click(screen.getByRole("combobox", { name: "Second" }));
  expect(screen.getAllByRole("listbox")).toHaveLength(1);
  expect(first).toHaveValue("a");
  expect(first).toHaveAttribute("aria-expanded", "false");
});

it("reads imperative form values when opened and hides duplicate native options only while expanded", async () => {
  const ref = createRef<HTMLSelectElement>();
  render(<Select ref={ref} aria-label="Choice">{choices}</Select>);
  act(() => { ref.current!.value = "c"; });
  await userEvent.click(ref.current!);
  expect(screen.getAllByRole("option")).toHaveLength(3);
  expect(screen.getByRole("option", { name: "Charlie" })).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{Escape}");
  expect(screen.getAllByRole("option")).toHaveLength(3);
});

it("accepts an assistive click activation after a completed selection", async () => {
  render(<Select aria-label="Choice">{choices}</Select>);
  const control = screen.getByRole("combobox");
  await userEvent.click(control);
  await userEvent.click(screen.getByRole("option", { name: "Charlie" }));
  fireEvent.click(control);
  expect(screen.getByRole("listbox")).toBeVisible();
});

it("uses the first typed character to highlight a short-list choice without committing", async () => {
  render(<Select aria-label="Choice">{choices}</Select>);
  const control = screen.getByRole("combobox");
  control.focus();
  await userEvent.keyboard("c");
  expect(screen.getByRole("option", { name: "Charlie" })).toHaveAttribute("data-active", "true");
  expect(control).toHaveValue("a");
  await userEvent.keyboard("{Enter}");
  expect(control).toHaveValue("c");
});

it("protects committed dropdown drafts while allowing navigation after a cancelled preview", async () => {
  const router = createMemoryRouter([{ path: "*", element: <><NavigationGuard /><main id="main"><form><Select name="category" aria-label="Category">{choices}</Select></form><Link to="/next">Next page</Link><Link to="/last">Last page</Link></main></> }], { initialEntries: ["/first"] });
  render(<RouterProvider router={router} />);
  const control = screen.getByRole("combobox");
  await userEvent.click(control);
  await userEvent.keyboard("{End}{Escape}");
  await userEvent.click(screen.getByRole("link", { name: "Next page" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/next"));
  expect(screen.queryByRole("dialog")).toBeNull();
  await userEvent.click(control);
  await userEvent.click(screen.getByRole("option", { name: "Charlie" }));
  await userEvent.click(screen.getByRole("link", { name: "Last page" }));
  expect(await screen.findByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stay on page" }));
  expect(router.state.location.pathname).toBe("/next");
  expect(control).toHaveValue("c");
});
