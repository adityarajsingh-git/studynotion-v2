import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api } from "../lib/api";
import Notes from "./Notes";
import { aCourse, aUser, makeStore, renderWithProviders } from "../test/utils";

const render = () =>
  renderWithProviders(
    <Routes><Route path="/courses/:id/notes" element={<Notes />} /></Routes>,
    { store: makeStore({ user: aUser(), booted: true }), route: "/courses/c1/notes" }
  );

describe("Notes page", () => {
  it("lists notes with links back to their lessons", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse({ _id: "c1", title: "React from Zero" }) });
    vi.spyOn(api, "notes").mockResolvedValue({
      notes: [{ lessonId: "l2", lessonTitle: "Hooks", text: "useEffect cleans up", updatedAt: "2026-12-01T00:00:00Z" }],
    });
    render();
    expect(await screen.findByRole("heading", { name: "My notes" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hooks" })).toHaveAttribute("href", "/courses/c1/learn/l2");
    expect(screen.getByText("useEffect cleans up")).toBeInTheDocument();
  });

  it("shows an empty state", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse({ _id: "c1" }) });
    vi.spyOn(api, "notes").mockResolvedValue({ notes: [] });
    render();
    expect(await screen.findByText(/haven't written any notes/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the course player" })).toHaveAttribute("href", "/courses/c1/learn");
  });

  it("shows the error with Retry and recovers", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse({ _id: "c1" }) });
    const spy = vi.spyOn(api, "notes").mockRejectedValueOnce(new Error("Enroll in this course to track progress"));
    render();
    expect(await screen.findByRole("alert")).toHaveTextContent("Enroll in this course");
    spy.mockResolvedValue({ notes: [] });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/haven't written any notes/)).toBeInTheDocument();
  });

  it("downloads the notes as a Markdown file", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse({ _id: "c1", title: "React from Zero" }) });
    vi.spyOn(api, "notes").mockResolvedValue({
      notes: [{ lessonId: "l2", lessonTitle: "Hooks", text: "useEffect cleans up", updatedAt: "2026-12-01T00:00:00Z" }],
    });
    const create = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Download notes (.md)" }));
    expect(click).toHaveBeenCalled();
    const blob = (create.mock.calls[0] as unknown as [Blob])[0];
    expect(await blob.text()).toBe("# React from Zero — my notes\n\n## Hooks\n\nuseEffect cleans up\n");
  });

  it("hides the download button when there are no notes", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse({ _id: "c1" }) });
    vi.spyOn(api, "notes").mockResolvedValue({ notes: [] });
    render();
    await screen.findByText(/haven't written any notes/);
    expect(screen.queryByRole("button", { name: /Download/ })).not.toBeInTheDocument();
  });
});
