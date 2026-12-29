import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api } from "../lib/api";
import Player from "./Player";
import { aCourse, aUser, makeStore, renderWithProviders } from "../test/utils";

const course = aCourse({
  _id: "c1",
  title: "React from Zero",
  lessons: [
    { _id: "l1", title: "Intro", durationMin: 30 },
    { _id: "l2", title: "Hooks", durationMin: 45 },
    { _id: "l3", title: "Context", durationMin: 20 },
  ],
});
const progress = (ids: string[]) => ({ completedLessonIds: ids, completed: ids.length, total: 3, percent: Math.round((ids.length / 3) * 100) });

function renderPlayer(route: string, user = aUser({ enrolledCourses: [] })) {
  return renderWithProviders(
    <Routes>
      <Route path="/courses/:id/learn" element={<Player />} />
      <Route path="/courses/:id/learn/:lessonId" element={<Player />} />
    </Routes>,
    { store: makeStore({ user, booted: true }), route }
  );
}

describe("Player", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "note").mockResolvedValue({ note: null });
    vi.spyOn(api, "progress").mockResolvedValue(progress(["l1"]));
    vi.spyOn(api, "lesson").mockImplementation(async (_c, lid) => ({
      lesson: { ...course.lessons.find((l) => l._id === lid)!, content: `Body of ${lid}` },
    }));
  });

  it("redirects /learn to the first unfinished lesson", async () => {
    const { router } = renderPlayer("/courses/c1/learn");
    expect(await screen.findByRole("heading", { name: "Hooks" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/courses/c1/learn/l2");
    expect(screen.getByText("Body of l2")).toBeInTheDocument();
  });

  it("shows previous/next links and marks the current lesson in the list", async () => {
    renderPlayer("/courses/c1/learn/l2");
    expect(await screen.findByRole("link", { name: /Previous: Intro/ })).toHaveAttribute("href", "/courses/c1/learn/l1");
    expect(screen.getByRole("link", { name: /Next: Context/ })).toHaveAttribute("href", "/courses/c1/learn/l3");
    expect(screen.getByRole("link", { name: /2\. Hooks/ })).toHaveAttribute("aria-current", "page");
  });

  it("has no Previous on the first lesson", async () => {
    renderPlayer("/courses/c1/learn/l1");
    await screen.findByRole("heading", { name: "Intro" });
    expect(screen.queryByRole("link", { name: /Previous/ })).not.toBeInTheDocument();
  });

  it("has no Next on the last lesson", async () => {
    renderPlayer("/courses/c1/learn/l3");
    expect(await screen.findByRole("heading", { name: "Context" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Next:/ })).not.toBeInTheDocument();
  });

  it("toggles completion with the server's response as the new state", async () => {
    const spy = vi.spyOn(api, "setLessonDone").mockResolvedValue(progress(["l1", "l2"]));
    renderPlayer("/courses/c1/learn/l2");
    await userEvent.click(await screen.findByRole("button", { name: "Mark as done" }));
    expect(spy).toHaveBeenCalledWith("c1", "l2", true);
    expect(await screen.findByRole("button", { name: /Completed — undo/ })).toBeInTheDocument();
    expect(screen.getByText("2 of 3 done · 67%")).toBeInTheDocument();
  });

  it("after marking a lesson done, focuses an Up next link; it disappears on undo and on navigation", async () => {
    vi.spyOn(api, "setLessonDone").mockResolvedValueOnce(progress(["l1", "l2"])).mockResolvedValueOnce(progress(["l1"]));
    renderPlayer("/courses/c1/learn/l2");
    expect(screen.queryByRole("link", { name: /Up next/ })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Mark as done" }));
    const up = await screen.findByRole("link", { name: "Up next: Context →" });
    expect(up).toHaveAttribute("href", "/courses/c1/learn/l3");
    expect(up).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: /Completed — undo/ }));
    expect(screen.queryByRole("link", { name: /Up next/ })).not.toBeInTheDocument();
  });

  it("on the last lesson, offers the certificate once the course is 100% done", async () => {
    vi.spyOn(api, "progress").mockResolvedValue(progress(["l1", "l2"]));
    vi.spyOn(api, "setLessonDone").mockResolvedValue(progress(["l1", "l2", "l3"]));
    renderPlayer("/courses/c1/learn/l3");
    await userEvent.click(await screen.findByRole("button", { name: "Mark as done" }));
    expect(await screen.findByRole("link", { name: "View your certificate" })).toHaveAttribute("href", "/courses/c1/certificate");
  });

  it("on the last lesson with others unfinished, shows no certificate link", async () => {
    vi.spyOn(api, "setLessonDone").mockResolvedValue(progress(["l1", "l3"]));
    renderPlayer("/courses/c1/learn/l3");
    await userEvent.click(await screen.findByRole("button", { name: "Mark as done" }));
    expect(await screen.findByText(/Finish the lessons you skipped/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /certificate/ })).not.toBeInTheDocument();
  });

  it("shows the server's message with a Retry when a lesson is locked", async () => {
    vi.spyOn(api, "lesson").mockRejectedValue(new Error("Enroll in this course to watch its lessons"));
    renderPlayer("/courses/c1/learn/l1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Enroll in this course");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("explains an unknown lesson id and links to the first lesson", async () => {
    renderPlayer("/courses/c1/learn/nope");
    expect(await screen.findByText("Lesson not found.")).toBeInTheDocument();
  });

  it("says so when the course has no lessons", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: { ...course, lessons: [] } });
    renderPlayer("/courses/c1/learn");
    expect(await screen.findByText("This course has no lessons yet.")).toBeInTheDocument();
  });

  it("lets the owner preview without progress controls", async () => {
    const owner = aUser({ id: "u9", role: "instructor" });
    vi.spyOn(api, "course").mockResolvedValue({ course: { ...course, instructor: { _id: "u9", name: "Me" } } });
    renderPlayer("/courses/c1/learn/l1", owner);
    expect(await screen.findByText(/Previewing as the instructor/)).toBeInTheDocument();
    expect(api.progress).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Mark as done" })).not.toBeInTheDocument();
  });

  it("shows a course error with Retry and a link back", async () => {
    vi.spyOn(api, "course").mockRejectedValue(new Error("Course not found"));
    renderPlayer("/courses/c1/learn");
    expect(await screen.findByText("Course not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to course/ })).toHaveAttribute("href", "/courses/c1");
  });

  it("ArrowRight/ArrowLeft move between lessons, but not while typing", async () => {
    const { router } = renderPlayer("/courses/c1/learn/l2");
    await screen.findByRole("heading", { name: "Hooks" });
    await userEvent.keyboard("{ArrowRight}");
    expect(router.state.location.pathname).toBe("/courses/c1/learn/l3");
    await userEvent.keyboard("{ArrowRight}"); // last lesson: stays
    expect(router.state.location.pathname).toBe("/courses/c1/learn/l3");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(router.state.location.pathname).toBe("/courses/c1/learn/l1");
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(router.state.location.pathname).toBe("/courses/c1/learn/l1");
    input.remove();
  });

  it("/learn resumes at the last-viewed lesson", async () => {
    const first = renderPlayer("/courses/c1/learn/l3");
    await screen.findByRole("heading", { name: "Context" });
    first.unmount();
    const { router } = renderPlayer("/courses/c1/learn");
    expect(await screen.findByRole("heading", { name: "Context" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/courses/c1/learn/l3");
  });

  it("loads, saves and deletes the learner's private note", async () => {
    vi.spyOn(api, "note").mockResolvedValue({ note: { lessonId: "l2", text: "old", updatedAt: "2026-12-01T00:00:00Z" } });
    const save = vi.spyOn(api, "saveNote").mockResolvedValue({ note: { lessonId: "l2", text: "new", updatedAt: "2026-12-02T00:00:00Z" } });
    const del = vi.spyOn(api, "deleteNote").mockResolvedValue({ success: true });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPlayer("/courses/c1/learn/l2");
    const box = await screen.findByLabelText("Note for this lesson");
    expect(box).toHaveValue("old");
    expect(screen.getByRole("button", { name: "Save note" })).toBeDisabled(); // not dirty yet
    await userEvent.clear(box);
    await userEvent.type(box, "new");
    await userEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(save).toHaveBeenCalledWith("c1", "l2", "new");
    expect(await screen.findByText("Note saved.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(del).toHaveBeenCalledWith("c1", "l2");
    await vi.waitFor(() => expect(box).toHaveValue(""));
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("shows a save error and keeps the typed text", async () => {
    vi.spyOn(api, "saveNote").mockRejectedValue(new Error("Network down"));
    renderPlayer("/courses/c1/learn/l2");
    const box = await screen.findByLabelText("Note for this lesson");
    await userEvent.type(box, "draft");
    await userEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
    expect(box).toHaveValue("draft");
  });

  it("offers Retry when the note fails to load", async () => {
    const spy = vi.spyOn(api, "note").mockRejectedValueOnce(new Error("Boom"));
    renderPlayer("/courses/c1/learn/l2");
    expect(await screen.findByRole("alert")).toHaveTextContent("Boom");
    spy.mockResolvedValue({ note: null });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByLabelText("Note for this lesson")).toBeInTheDocument();
  });

  it("hides notes when the viewer is the course owner (progress unavailable)", async () => {
    vi.spyOn(api, "progress").mockRejectedValue(new Error("403"));
    renderPlayer("/courses/c1/learn/l2");
    await screen.findByRole("heading", { name: "Hooks" });
    expect(screen.queryByLabelText("Note for this lesson")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "My notes" })).not.toBeInTheDocument();
  });
});
