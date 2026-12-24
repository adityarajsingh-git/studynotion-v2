import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api } from "../lib/api";
import AllNotes from "./AllNotes";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

const note = { lessonId: "l2", lessonTitle: "Hooks", courseId: "c1", courseTitle: "React", text: "useEffect cleans up", updatedAt: "2026-12-01T00:00:00Z" };
const courses = [{ _id: "c1", title: "React" }, { _id: "c2", title: "Node" }];
const render = () =>
  renderWithProviders(<Routes><Route path="/notes" element={<AllNotes />} /></Routes>,
    { store: makeStore({ user: aUser(), booted: true }), route: "/notes" });

describe("AllNotes page", () => {
  it("lists notes with course, lesson link and count", async () => {
    vi.spyOn(api, "searchNotes").mockResolvedValue({ notes: [note], capped: false, courses });
    render();
    expect(await screen.findByRole("link", { name: "Hooks" })).toHaveAttribute("href", "/courses/c1/learn/l2");
    expect(screen.getByText("React", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 note");
  });

  it("searches after a pause and highlights the match", async () => {
    const spy = vi.spyOn(api, "searchNotes").mockResolvedValue({ notes: [note], capped: false, courses });
    render();
    await screen.findByText("useEffect cleans up");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search notes" }), "EFFECT");
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith("EFFECT", "", "newest"));
    expect((await screen.findByText("Effect", { selector: "mark" }))).toBeInTheDocument();
  });

  it("shows the no-match state and clears the search", async () => {
    const spy = vi.spyOn(api, "searchNotes").mockResolvedValue({ notes: [], capped: false, courses });
    render();
    await screen.findByText(/haven't written any notes/);
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(await screen.findByText(/No notes match "zzz"/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith("", "", "newest"));
  });

  it("shows the error with Retry and flags a capped list", async () => {
    const spy = vi.spyOn(api, "searchNotes").mockRejectedValueOnce(new Error("boom"));
    render();
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    spy.mockResolvedValue({ notes: [note], capped: true, courses });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("status")).toHaveTextContent("1+ note");
  });

  it("filters by course and re-sorts through the API", async () => {
    const spy = vi.spyOn(api, "searchNotes").mockResolvedValue({ notes: [note], capped: false, courses });
    render();
    await screen.findByText("useEffect cleans up");
    await userEvent.selectOptions(screen.getByLabelText("Course"), "c2");
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith("", "c2", "newest"));
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "course");
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith("", "c2", "course"));
    // the course list survives refetches
    expect(await screen.findByRole("option", { name: "Node" })).toBeInTheDocument();
  });

  it("explains an empty course filter and clears it", async () => {
    const spy = vi.spyOn(api, "searchNotes").mockResolvedValue({ notes: [note], capped: false, courses });
    render();
    await screen.findByText("useEffect cleans up");
    spy.mockResolvedValue({ notes: [], capped: false, courses });
    await userEvent.selectOptions(screen.getByLabelText("Course"), "c2");
    expect(await screen.findByText("You have no notes in this course.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith("", "", "newest"));
  });
});
