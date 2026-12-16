import { screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import Navbar from "./Navbar";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

describe("Navbar", () => {
  // jsdom has no layout, so assert the wrapping classes that keep narrow screens from overflowing.
  it("lets its link group wrap on narrow viewports", () => {
    renderWithProviders(<Navbar />, { store: makeStore({ user: aUser() }) });
    const group = screen.getByRole("link", { name: "Catalog" }).parentElement!;
    expect(group.className).toContain("flex-wrap");
    expect(group.parentElement!.className).toContain("flex-wrap");
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
  });
});
