import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoginScreen } from "./login";

describe("LoginScreen", () => {
  it("offers the BFF login endpoint without claiming Cognito is configured", () => {
    render(<LoginScreen />);

    expect(screen.getByRole("link", { name: /sign in securely/i })).toHaveAttribute("href", "/auth/login");
    expect(screen.getByRole("status")).toHaveTextContent(/if sign-in is unavailable, contact an administrator/i);
  });
});
