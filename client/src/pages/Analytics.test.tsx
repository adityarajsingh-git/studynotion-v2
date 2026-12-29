import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api, CourseAnalytics } from "../lib/api";
import Analytics from "./Analytics";
import * as exporter from "../lib/notesExport";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = () => renderWithProviders(
  <Routes><Route path="/instructor/courses/:id/analytics" element={<Analytics />} /></Routes>,
  { store: makeStore({ user: aUser({ role: "instructor" }) }), route: "/instructor/courses/c1/analytics" },
);
const data = (o: Partial<CourseAnalytics> = {}): CourseAnalytics => ({
  enrolled: 4, completed: 1, completionRate: 25,
  lessons: [{ _id: "l1", title: "Intro", completed: 4, percent: 100 }, { _id: "l2", title: "Hooks", completed: 1, percent: 25 }],
  reviews: { average: 4.5, count: 2, histogram: [1, 2, 3, 4, 5].map((r) => ({ rating: r, count: r >= 4 ? 1 : 0 })) },
  days: 30, previousTotal: 2,
  enrolments: [{ date: "2026-12-23", count: 1 }, { date: "2026-12-24", count: 3 }], undated: 1,
  ...o,
});

describe("Analytics page", () => {
  it("exports the shown numbers as CSV without refetching", async () => {
    const spy = vi.spyOn(api, "analytics").mockResolvedValue({ analytics: data() });
    const dl = vi.spyOn(exporter, "downloadText").mockImplementation(() => {});
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    expect(spy).toHaveBeenCalledTimes(1);
    const [name, text] = dl.mock.calls[0];
    expect(name).toBe("analytics.csv");
    expect(text).toContain('"Summary","Finished the course","1","25"');
    expect(text).toContain('"Lesson completion","Hooks","1","25"');
    expect(text).toContain('"Enrolments per day","2026-12-24","3",""');
    expect(text).toContain('"Ratings","5 stars","1",""');
  });

  it("shows tiles, lesson bars and the rating histogram", async () => {
    vi.spyOn(api, "analytics").mockResolvedValue({ analytics: data() });
    render();
    expect(screen.getByText("Loading analytics…")).toBeTruthy();
    expect(await screen.findByText("25%")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Hooks" }).getAttribute("aria-valuenow")).toBe("25");
    expect(screen.getByRole("progressbar", { name: "5 stars" }).getAttribute("aria-valuenow")).toBe("100");
    expect(screen.getByText(/4.5 average from 2 reviews/)).toBeTruthy();
    expect(screen.getByText(/4 in the last 30 days \(peak 3 in a day\) · \+2 vs the previous 30 days/)).toBeTruthy();
    expect(screen.getByLabelText("2026-12-24: 3")).toBeTruthy();
    expect(screen.getByText(/1 earlier enrolment has no date recorded/)).toBeTruthy();
  });

  it("shows empty states for no students and no reviews", async () => {
    vi.spyOn(api, "analytics").mockResolvedValue({
      analytics: data({ enrolled: 0, completed: 0, completionRate: 0, enrolments: [{ date: "2026-12-24", count: 0 }], undated: 0, reviews: { average: 0, count: 0, histogram: [] } }),
    });
    render();
    expect(await screen.findByText(/No students yet/)).toBeTruthy();
    expect(screen.getByText("No reviews yet.")).toBeTruthy();
    expect(screen.getByText("No enrolments in the last 30 days.")).toBeTruthy();
  });

  it("shows the error with Retry and recovers", async () => {
    const spy = vi.spyOn(api, "analytics").mockRejectedValueOnce(new Error("Boom")).mockResolvedValue({ analytics: data() });
    render();
    expect((await screen.findByRole("alert")).textContent).toContain("Boom");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("25%")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("switches the range, refetching with days and keeping the choice in the URL", async () => {
    const spy = vi.spyOn(api, "analytics").mockImplementation(async (_id, days = 30) =>
      ({ analytics: data({ days, previousTotal: 0, enrolments: [{ date: "2026-12-24", count: 3 }] }) }));
    render();
    expect(await screen.findByRole("button", { name: "30 days", pressed: true })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(await screen.findByRole("heading", { name: "New enrolments, last 7 days" })).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith("c1", 7);
    expect(screen.getByRole("button", { name: "7 days", pressed: true })).toBeTruthy();
    expect(screen.getByText(/no enrolments in the previous 7 days/)).toBeTruthy();
    // The rest of the page stays put while switching.
    expect(screen.getByText("25%")).toBeTruthy();
  });
});
