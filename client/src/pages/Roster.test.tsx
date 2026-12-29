import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api, RosterPage, RosterRow } from "../lib/api";
import Roster from "./Roster";
import * as exporter from "../lib/notesExport";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = () => renderWithProviders(
  <Routes><Route path="/instructor/courses/:id/roster" element={<Roster />} /></Routes>,
  { store: makeStore({ user: aUser({ role: "instructor" }) }), route: "/instructor/courses/c1/roster" },
);
const row = (name: string, o: Partial<RosterRow> = {}): RosterRow => ({
  name, enrolledAt: "2026-12-01T00:00:00.000Z", completed: 1, total: 2, percent: 50, completedAt: null, lastActiveAt: null, ...o,
});
const page = (rows: RosterRow[], o: Partial<RosterPage> = {}): RosterPage => ({
  roster: rows, page: 1, total: rows.length, enrolled: rows.length, hasMore: false, ...o,
});

describe("Roster page", () => {
  it("lists learners with progress and dates", async () => {
    vi.spyOn(api, "roster").mockResolvedValue(page([row("Amy"), row("Bob", { percent: 100, completed: 2, completedAt: "2026-12-20T00:00:00.000Z" })]));
    render();
    expect(screen.getByText("Loading students…")).toBeTruthy();
    expect(await screen.findByText("Amy")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Bob progress" }).getAttribute("aria-valuenow")).toBe("100");
    expect(screen.getByRole("status").textContent).toBe("2 students");
    expect(screen.getByText("2/2 · 100%")).toBeTruthy();
  });

  it("shows the empty state when nobody is enrolled", async () => {
    vi.spyOn(api, "roster").mockResolvedValue(page([]));
    render();
    expect(await screen.findByText("No students yet.")).toBeTruthy();
  });

  it("searches by name (debounced) and clears a no-match search", async () => {
    const spy = vi.spyOn(api, "roster").mockImplementation(async (_id, o = {}) =>
      o.q ? page([], { enrolled: 2 }) : page([row("Amy"), row("Bob")]));
    render();
    await screen.findByText("Amy");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search students" }), "zz");
    expect(await screen.findByText('No students match "zz".')).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith("c1", { q: "zz", sort: "name" });
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(await screen.findByText("Amy")).toBeTruthy();
  });

  it("shows last active dates and offers quietest-first sorting", async () => {
    const spy = vi.spyOn(api, "roster").mockResolvedValue(page([row("Amy", { lastActiveAt: "2026-12-10T00:00:00.000Z" }), row("Bob")]));
    render();
    await screen.findByText("Amy");
    expect(screen.getByRole("columnheader", { name: "Last active" })).toBeTruthy();
    expect(screen.getByText(new Date("2026-12-10T00:00:00.000Z").toLocaleDateString("en-IN", { dateStyle: "medium" }))).toBeTruthy();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sort students" }), "activity");
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith("c1", { q: "", sort: "activity", inactive: undefined }));
  });

  it("stalled toggle re-queries with inactive=14 and has its own empty state", async () => {
    const spy = vi.spyOn(api, "roster").mockImplementation(async (_id, o = {}) =>
      o.inactive ? page([], { enrolled: 2 }) : page([row("Amy"), row("Bob")]));
    render();
    await screen.findByText("Amy");
    await userEvent.click(screen.getByRole("checkbox", { name: /Stalled/ }));
    expect(await screen.findByText(/No stalled students/)).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith("c1", { q: "", sort: "name", inactive: 14 });
    await userEvent.click(screen.getByRole("button", { name: "Show everyone" }));
    expect(await screen.findByText("Amy")).toBeTruthy();
  });

  it("re-queries when the sort changes", async () => {
    const spy = vi.spyOn(api, "roster").mockResolvedValue(page([row("Amy")]));
    render();
    await screen.findByText("Amy");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sort students" }), "progress");
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith("c1", { q: "", sort: "progress" }));
  });

  it("loads more, keeping rows when the next page fails and recovering on retry", async () => {
    const spy = vi.spyOn(api, "roster")
      .mockResolvedValueOnce(page([row("Amy")], { total: 2, enrolled: 2, hasMore: true }))
      .mockRejectedValueOnce(new Error("Boom"))
      .mockResolvedValueOnce(page([row("Bob")], { page: 2, total: 2, enrolled: 2 }));
    render();
    await screen.findByText("Amy");
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Boom");
    expect(screen.getByText("Amy")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Bob")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(spy).toHaveBeenLastCalledWith("c1", { q: "", sort: "name", page: 2 });
  });

  it("shows the error with Retry and recovers", async () => {
    vi.spyOn(api, "roster").mockRejectedValueOnce(new Error("Nope")).mockResolvedValue(page([row("Amy")]));
    render();
    expect((await screen.findByRole("alert")).textContent).toContain("Nope");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Amy")).toBeTruthy();
  });

  it("exports every page of the current search as CSV, with formula-safe names", async () => {
    const spy = vi.spyOn(api, "roster").mockImplementation(async (_id, o = {}) =>
      o.limit === 50
        ? o.page === 2 ? page([row("Bob")], { page: 2, hasMore: false }) : page([row("=HYPERLINK(1)")], { hasMore: true })
        : page([row("Amy")], { total: 2, hasMore: true }));
    const dl = vi.spyOn(exporter, "downloadText").mockImplementation(() => {});
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    await vi.waitFor(() => expect(dl).toHaveBeenCalled());
    expect(spy).toHaveBeenCalledWith("c1", expect.objectContaining({ page: 2, limit: 50 }));
    const [name, text, type] = dl.mock.calls[0];
    expect([name, type]).toEqual(["students.csv", "text/csv"]);
    expect(text).toContain(`"'=HYPERLINK(1)","2026-12-01","","1","2","50",""`);
    expect(text).toContain('"Bob"');
  });

  it("shows an alert when the export fails", async () => {
    vi.spyOn(api, "roster").mockImplementation(async (_id, o = {}) => {
      if (o.limit === 50) throw new Error("boom");
      return page([row("Amy")]);
    });
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't export: boom");
  });
});
