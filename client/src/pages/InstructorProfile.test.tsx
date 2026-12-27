import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api, InstructorProfile as Profile } from "../lib/api";
import InstructorProfile from "./InstructorProfile";
import { aCourse, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = () => renderWithProviders(
  <Routes><Route path="/instructors/:id" element={<InstructorProfile />} /></Routes>,
  { route: "/instructors/i1" },
);
const profile = (o: Partial<Profile> = {}): Profile => ({
  _id: "i1", name: "Ada Teacher", joinedAt: "2026-03-10T00:00:00.000Z",
  courses: 2, students: 14, reviews: 3, averageRating: 4.5, ...o,
});

describe("InstructorProfile page", () => {
  it("shows the profile, stats and courses", async () => {
    vi.spyOn(api, "instructor").mockResolvedValue({ instructor: profile() });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [aCourse({ title: "React from Zero" })], hasMore: false });
    render();
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Ada Teacher" })).toBeTruthy();
    expect(screen.getByText("Instructor · Member since March 2026")).toBeTruthy();
    expect(screen.getByText("14")).toBeTruthy();
    expect(screen.getByText("★ 4.5 (3)")).toBeTruthy();
    expect(await screen.findByText("React from Zero")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("shows an empty state and a dash when there are no courses or reviews", async () => {
    vi.spyOn(api, "instructor").mockResolvedValue({ instructor: profile({ courses: 0, students: 0, reviews: 0, averageRating: null }) });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [], hasMore: false });
    render();
    expect(await screen.findByText("No published courses yet.")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
  });

  it("says so when the instructor does not exist", async () => {
    vi.spyOn(api, "instructor").mockRejectedValue(new Error("Instructor not found"));
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [], hasMore: false });
    render();
    expect(await screen.findByRole("heading", { name: "Instructor not found" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "← Back to catalog" })).toBeTruthy();
  });

  it("shows an error with Retry that recovers", async () => {
    vi.spyOn(api, "instructor").mockRejectedValueOnce(new Error("Boom")).mockResolvedValue({ instructor: profile() });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [], hasMore: false });
    render();
    expect((await screen.findByRole("alert")).textContent).toBe("Boom");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Ada Teacher" })).toBeTruthy();
  });

  it("loads more courses, keeping rows when the next page fails", async () => {
    vi.spyOn(api, "instructor").mockResolvedValue({ instructor: profile() });
    const spy = vi.spyOn(api, "courses")
      .mockResolvedValueOnce({ courses: [aCourse({ _id: "a", title: "First" })], hasMore: true })
      .mockRejectedValueOnce(new Error("Nope"))
      .mockResolvedValueOnce({ courses: [aCourse({ _id: "b", title: "Second" })], hasMore: false });
    render();
    await screen.findByText("First");
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Nope");
    expect(screen.getByText("First")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Second")).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith("?instructor=i1&limit=9&page=2");
  });
});
