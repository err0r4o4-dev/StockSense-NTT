import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ActionDialog, DialogSubmit, useActionDialog, useDialogForm } from "./action-dialog";
import { Select } from "./select";
import { I18nProvider } from "../i18n/provider";

afterEach(cleanup);

function Draft({ busy = false, uncertain = false, saved = false, onDiscard = () => undefined }: { busy?: boolean; uncertain?: boolean; saved?: boolean; onDiscard?: () => void }) {
  const [name, setName] = useState("");
  const dialog = useActionDialog();
  useDialogForm({ dirty: Boolean(name), busy, uncertain, success: saved, successMessage: "Saved.", onDiscard: () => { setName(""); onDiscard(); } });
  return <form id={dialog.formId} onSubmit={(event) => event.preventDefault()}>
    <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label>Kind<Select defaultValue="a"><option value="a">Shelf</option><option value="b">Warehouse</option></Select></label>
    <DialogSubmit disabled={busy}>Save record</DialogSubmit>
  </form>;
}
function mount(props: Parameters<typeof Draft>[0] = {}) {
  return render(<I18nProvider initialLocale="en"><ActionDialog title="Add record" triggerLabel="Add record"><Draft {...props} /></ActionDialog></I18nProvider>);
}

it("opens a named modal, focuses its input, keeps footer submission associated and restores focus", async () => {
  mount();
  const trigger = screen.getByRole("button", { name: "Add record" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Add record" });
  expect(within(dialog).getByLabelText("Name")).toHaveFocus();
  const submit = within(dialog).getByRole("button", { name: "Save record" }) as HTMLButtonElement;
  expect(submit.form).toBe(within(dialog).getByLabelText("Name").closest("form"));
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it("guards dirty cancellation, preserves editing, and resets only after explicit discard", async () => {
  mount();
  await userEvent.click(screen.getByRole("button", { name: "Add record" }));
  await userEvent.type(screen.getByLabelText("Name"), "Retained draft");
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
  await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Retained draft");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await userEvent.click(screen.getByRole("button", { name: "Add record" }));
  expect(screen.getByLabelText("Name")).toHaveValue("");
});

it("does not dismiss pending work or discard an uncertain original attempt", async () => {
  const discard = vi.fn();
  const view = mount({ busy: true, onDiscard: discard });
  await userEvent.click(screen.getByRole("button", { name: "Add record" }));
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  view.rerender(<I18nProvider initialLocale="en"><ActionDialog title="Add record" triggerLabel="Add record"><Draft uncertain onDiscard={discard} /></ActionDialog></I18nProvider>);
  await userEvent.type(screen.getByLabelText("Name"), "Original attempt");
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await userEvent.click(screen.getByRole("button", { name: "Add record" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Original attempt");
  expect(discard).not.toHaveBeenCalled();
});

it("closes only on a new explicit success and announces the result on the page", async () => {
  const view = mount();
  await userEvent.click(screen.getByRole("button", { name: "Add record" }));
  view.rerender(<I18nProvider initialLocale="en"><ActionDialog title="Add record" triggerLabel="Add record"><Draft saved /></ActionDialog></I18nProvider>);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Saved.");
  await userEvent.click(screen.getByRole("button", { name: "Add record" }));
  expect(screen.getByRole("dialog")).toBeVisible();
});

it("keeps enhanced Select choices inside the active dialog", async () => {
  mount();
  await userEvent.click(screen.getByRole("button", { name: "Add record" }));
  await userEvent.click(screen.getByLabelText("Kind"));
  const choices = screen.getByRole("listbox");
  expect(screen.getByRole("dialog")).toContainElement(choices);
  await userEvent.click(within(choices).getByRole("option", { name: "Warehouse" }));
  expect(screen.getByLabelText("Kind")).toHaveValue("b");
});
