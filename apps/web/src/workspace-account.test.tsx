import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceAccount } from "./workspace-account";

afterEach(cleanup);

it("keeps dirty work until an explicit discard-and-sign-out action", async () => {
  const signOut = vi.fn();
  render(<MemoryRouter><WorkspaceAccount pending={false} failed={false} onSignOut={signOut} hasUnsavedChanges={() => true} /></MemoryRouter>);
  await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(signOut).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Sign out with unsaved changes?" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(signOut).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Sign out" })).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await userEvent.click(screen.getByRole("button", { name: "Discard changes and sign out" }));
  expect(signOut).toHaveBeenCalledOnce();
});

it("signs out directly when no changes exist", async () => {
  const signOut = vi.fn();
  render(<MemoryRouter><WorkspaceAccount pending={false} failed={false} onSignOut={signOut} hasUnsavedChanges={() => false} /></MemoryRouter>);
  await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(signOut).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
