import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api, CourseAnalytics } from "../lib/api";
import Analytics from "./Analytics";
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
  ...o,
});

describe("Analytics page", () => {
  it("shows tiles, lesson bars and the rating histogram", async () => {
    vi.spyOn(api, "analytics").mockResolvedValue({ analytics: data() });
    render();
    expect(screen.getByText("Loading analytics…")).toBeTruthy();
    expect(await screen.findByText("25%")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Hooks" }).getAttribute("aria-valuenow")).toBe("25");
    expect(screen.getByRole("progressbar", { name: "5 stars" }).getAttribute("aria-valuenow")).toBe("100");
    expect(screen.getByText(/4.5 average from 2 reviews/)).toBeTruthy();
  });

  it("shows empty states for no students and no reviews", async () => {
    vi.spyOn(api, "analytics").mockResolvedValue({
      analytics: data({ enrolled: 0, completed: 0, completionRate: 0, reviews: { average: 0, count: 0, histogram: [] } }),
    });
    render();
    expect(await screen.findByText(/No students yet/)).toBeTruthy();
    expect(screen.getByText("No reviews yet.")).toBeTruthy();
  });

  it("shows the error with Retry and recovers", async () => {
    const spy = vi.spyOn(api, "analytics").mockRejectedValueOnce(new Error("Boom")).mockResolvedValue({ analytics: data() });
    render();
    expect((await screen.findByRole("alert")).textContent).toContain("Boom");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("25%")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
