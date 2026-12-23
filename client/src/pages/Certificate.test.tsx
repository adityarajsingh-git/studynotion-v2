import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api } from "../lib/api";
import Certificate from "./Certificate";
import { aCourse, aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = () => renderWithProviders(
  <Routes><Route path="/courses/:id/certificate" element={<Certificate />} /></Routes>,
  { store: makeStore({ user: aUser() }), route: "/courses/c1/certificate" },
);
const prog = (completed: number, total = 2) => ({
  completedLessonIds: [], completed, total, percent: Math.round((completed / total) * 100),
});

describe("Certificate page", () => {
  it("shows the certificate and prints on demand at 100%", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse() });
    vi.spyOn(api, "progress").mockResolvedValue(prog(2));
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render();
    expect(screen.getByText("Loading certificate…")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Certificate of Completion" })).toBeTruthy();
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("React from Zero")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Print certificate" }));
    expect(print).toHaveBeenCalled();
  });

  it("issues the certificate on the stored completion date", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse() });
    vi.spyOn(api, "progress").mockResolvedValue({ ...prog(2), completedAt: "2026-03-05T10:00:00.000Z" });
    render();
    expect(await screen.findByText("Issued on 5 March 2026")).toBeTruthy();
  });

  it("explains what is missing when the course is not finished", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse() });
    vi.spyOn(api, "progress").mockResolvedValue(prog(1));
    render();
    expect(await screen.findByText(/Finish every lesson/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Certificate of Completion" })).toBeNull();
    expect(screen.getByRole("link", { name: "Continue learning" })).toBeTruthy();
  });

  it("shows the error (e.g. not enrolled) with Retry and recovers", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse() });
    const spy = vi.spyOn(api, "progress").mockRejectedValueOnce(new Error("Not enrolled")).mockResolvedValue(prog(2));
    render();
    expect((await screen.findByRole("alert")).textContent).toContain("Not enrolled");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Certificate of Completion" })).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
