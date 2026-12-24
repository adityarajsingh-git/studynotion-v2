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
});
