import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { FileUp } from "lucide-react";
import { Page } from "../app";
import { I18nProvider } from "../i18n/provider";
import { ActionDialog } from "./action-dialog";

afterEach(cleanup);

it("keeps a nested operational launcher with the page heading without losing its draft", async () => {
  render(<I18nProvider initialLocale="en"><Page title="Products"><section aria-label="Records">
    <ActionDialog title="Import sales data" triggerLabel="Import sales data" placement="page" icon={FileUp} variant="primary">
      <label>Draft reference<input defaultValue="" /></label>
    </ActionDialog>
  </section></Page></I18nProvider>);
  const heading = screen.getByRole("heading", { level: 1 }).parentElement!.parentElement!;
  const launcher = within(heading).getByRole("button", { name: "Import sales data" });
  expect(within(screen.getByRole("region", { name: "Records" })).queryByRole("button")).not.toBeInTheDocument();
  expect(launcher).toHaveClass("button");
  expect(launcher.querySelector(".lucide-file-up")).toBeInTheDocument();
  expect(launcher.querySelector(".lucide-plus")).not.toBeInTheDocument();
  await userEvent.click(launcher);
  await userEvent.type(screen.getByLabelText("Draft reference"), "retained draft");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(launcher);
  expect(screen.getByLabelText("Draft reference")).toHaveValue("retained draft");
});
