import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../lib/api";
import Login from "./Login";
import Signup from "./Signup";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

describe("Login", () => {
  it("shows visible field labels", () => {
    renderWithProviders(<Login />);
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
  });

  it("submits the typed credentials", async () => {
    const spy = vi.spyOn(api, "login").mockResolvedValue({ token: "t", user: aUser() });

    renderWithProviders(<Login />);
    await userEvent.type(screen.getByPlaceholderText("Email"), "ada@example.com");
    await userEvent.type(screen.getByPlaceholderText("Password"), "secret123");
    await userEvent.click(screen.getByRole("button", { name: /Log in/i }));

    expect(spy).toHaveBeenCalledWith({ email: "ada@example.com", password: "secret123" });
  });

  it("surfaces a failed login", async () => {
    vi.spyOn(api, "login").mockRejectedValue(new Error("Invalid credentials"));

    renderWithProviders(<Login />);
    await userEvent.type(screen.getByPlaceholderText("Email"), "ada@example.com");
    await userEvent.type(screen.getByPlaceholderText("Password"), "wrongpass");
    await userEvent.click(screen.getByRole("button", { name: /Log in/i }));

    expect(await screen.findByText("Invalid credentials")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Invalid credentials");
  });

  it("labels its inputs for assistive tech", () => {
    renderWithProviders(<Login />);
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  // Regression: both forms read the same auth.error, so a signup failure
  // used to greet you on the login page.
  it("clears an error left behind by the signup form", () => {
    const store = makeStore({ status: "error", error: "Email already registered" });

    renderWithProviders(<Login />, { store });

    expect(screen.queryByText("Email already registered")).not.toBeInTheDocument();
    expect(store.getState().auth.error).toBeNull();
  });
});

describe("Signup", () => {
  it("shows visible field labels", () => {
    renderWithProviders(<Signup />);
    for (const l of ["Full name", "Email", "Password"]) expect(screen.getByLabelText(l)).toBeInTheDocument();
  });

  it("defaults to the student role and submits the form", async () => {
    const spy = vi.spyOn(api, "signup").mockResolvedValue({ token: "t", user: aUser() });

    renderWithProviders(<Signup />);
    await userEvent.type(screen.getByPlaceholderText("Full name"), "Ada Lovelace");
    await userEvent.type(screen.getByPlaceholderText("Email"), "ada@example.com");
    await userEvent.type(screen.getByPlaceholderText(/Password/), "secret123");
    await userEvent.click(screen.getByRole("button", { name: /Sign up/i }));

    expect(spy).toHaveBeenCalledWith({
      name: "Ada Lovelace", email: "ada@example.com", password: "secret123", role: "student",
    });
  });

  it("can switch to the instructor role", async () => {
    const spy = vi.spyOn(api, "signup").mockResolvedValue({ token: "t", user: aUser() });

    renderWithProviders(<Signup />);
    await userEvent.type(screen.getByPlaceholderText("Full name"), "Grace");
    await userEvent.type(screen.getByPlaceholderText("Email"), "grace@example.com");
    await userEvent.type(screen.getByPlaceholderText(/Password/), "secret123");
    await userEvent.click(screen.getByRole("button", { name: "instructor" }));
    await userEvent.click(screen.getByRole("button", { name: /Sign up/i }));

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ role: "instructor" }));
  });

  it("exposes the selected role via aria-pressed", async () => {
    renderWithProviders(<Signup />);
    const student = screen.getByRole("button", { name: "student" });
    const instructor = screen.getByRole("button", { name: "instructor" });
    expect(student).toHaveAttribute("aria-pressed", "true");
    expect(instructor).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(instructor);
    expect(student).toHaveAttribute("aria-pressed", "false");
    expect(instructor).toHaveAttribute("aria-pressed", "true");
  });

  it("labels its inputs for assistive tech", () => {
    renderWithProviders(<Signup />);
    for (const l of ["Full name", "Email", "Password"]) expect(screen.getByLabelText(l)).toBeInTheDocument();
  });

  it("clears an error left behind by the login form", () => {
    const store = makeStore({ status: "error", error: "Invalid credentials" });

    renderWithProviders(<Signup />, { store });

    expect(screen.queryByText("Invalid credentials")).not.toBeInTheDocument();
    expect(store.getState().auth.error).toBeNull();
  });

  it("shows the password rule as visible help text tied to the input", () => {
    renderWithProviders(<Signup />);
    expect(screen.getByText("Use at least 6 characters.")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Password/)).toHaveAttribute("aria-describedby", "pw-help");
  });
});
