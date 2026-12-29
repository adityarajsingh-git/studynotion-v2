import { describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, SESSION_EXPIRED } from "./lib/api";
import App from "./App";
import { aUser, makeStore, renderWithProviders } from "./test/utils";

describe("routing", () => {
  it("renders the landing page at /", () => {
    renderWithProviders(<App />, { route: "/" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/Learn. Build. Ship./);
  });

  it("has a skip link that moves focus to the page content", async () => {
    renderWithProviders(<App />, { route: "/login" });
    const link = screen.getByRole("link", { name: "Skip to content" });
    expect(link).toHaveAttribute("href", "#content");
    expect(link).toHaveClass("sr-only"); // hidden until focused
    await userEvent.click(link);
    expect(document.getElementById("content")).toHaveFocus();
  });

  it("renders the login page at /login", () => {
    renderWithProviders(<App />, { route: "/login" });
    expect(screen.getByRole("heading", { name: /Welcome back/i })).toBeInTheDocument();
  });

  // Regression: without a catch-all, an unknown URL rendered a blank page
  // between the navbar and the footer.
  it.each(["/nope", "/courses/x/y/z", "/dashboard/settings"])(
    "renders a 404 page at %s",
    (route) => {
      renderWithProviders(<App />, { route });
      expect(screen.getByText("404")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: /Page not found/i })).toBeInTheDocument();
    }
  );

  it("offers a way out of the 404 page", () => {
    renderWithProviders(<App />, { route: "/nope" });
    expect(screen.getByRole("link", { name: /Back home/i })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: /Browse catalog/i })).toHaveAttribute("href", "/courses");
  });

  it("keeps the navbar and footer around the 404 page", () => {
    renderWithProviders(<App />, { route: "/nope" });
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    expect(screen.getByText(/built by Adityaraj Singh/)).toBeInTheDocument();
  });

  it("bounces an anonymous visitor off /dashboard", () => {
    renderWithProviders(<App />, { store: makeStore({ user: null, booted: true }), route: "/dashboard" });
    expect(screen.getByRole("heading", { name: /Welcome back/i })).toBeInTheDocument();
  });

  it("shows the dashboard to a signed-in user (lazy chunk, with a Loading fallback first)", async () => {
    // The chunk loads after App's boot runs, so boot must resolve to this user (not anonymous).
    localStorage.setItem("sn2_token", "t");
    vi.spyOn(api, "me").mockResolvedValue({ user: aUser() } as never);
    renderWithProviders(<App />, { store: makeStore({ user: aUser(), booted: true }), route: "/dashboard" });
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /Hi, Ada/ }, { timeout: 5000 })).toBeInTheDocument();
    localStorage.removeItem("sn2_token");
    vi.restoreAllMocks();
  });
});

describe("Navbar", () => {
  it("shows auth links when signed out", () => {
    renderWithProviders(<App />, { route: "/" });
    expect(screen.getByRole("link", { name: /Log in/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Sign up/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Log out/i })).not.toBeInTheDocument();
  });

  it("shows dashboard and logout when signed in", () => {
    renderWithProviders(<App />, { store: makeStore({ user: aUser(), booted: true }), route: "/" });
    expect(screen.getByRole("link", { name: /Dashboard/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Log out/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Log in$/i })).not.toBeInTheDocument();
  });
});

describe("session expiry", () => {
  it("sends a signed-in user to login with a notice", () => {
    const { store } = renderWithProviders(<App />, { store: makeStore({ user: aUser(), booted: true }), route: "/courses" });
    act(() => { window.dispatchEvent(new Event(SESSION_EXPIRED)); });
    expect(store.getState().auth.user).toBeNull();
    expect(screen.getByRole("heading", { name: /Welcome back/i })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/session expired/i);
  });

  it("leaves an anonymous visitor where they are", () => {
    renderWithProviders(<App />, { route: "/courses" });
    act(() => { window.dispatchEvent(new Event(SESSION_EXPIRED)); });
    expect(screen.queryByRole("heading", { name: /Welcome back/i })).not.toBeInTheDocument();
  });
});

describe("focus on navigation", () => {
  it("does not steal focus on first load", () => {
    renderWithProviders(<App />, { route: "/" });
    expect(document.body).toHaveFocus();
  });

  it("moves focus to the page container after a route change", async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, { route: "/" });
    await user.click(screen.getAllByRole("link", { name: /Catalog/i })[0]);
    expect(document.querySelector("div[tabindex='-1']")).toHaveFocus();
  });
});
