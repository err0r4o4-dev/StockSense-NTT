import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LoginScreen } from "./login";

afterEach(() => cleanup());

describe("LoginScreen", () => {
  it("offers the BFF login endpoint without claiming Cognito is configured", () => {
    render(<LoginScreen />);

    expect(screen.getByRole("link", { name: /sign in securely/i })).toHaveAttribute("href", "/auth/login");
    expect(screen.getByRole("status")).toHaveTextContent(/if sign-in is unavailable, contact an administrator/i);
  });

  it("opens the email composer directly for the administrator", () => {
    render(<LoginScreen />);

    expect(screen.getByRole("link", { name: "Contact administrator" })).toHaveAttribute("href", "mailto:title.thirawat.dev@gmail.com");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});
