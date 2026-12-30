import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../lib/api";
import OwnerPanel, { readiness } from "./OwnerPanel";
import { aCourse } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const long = "d".repeat(60);
const ready = (o = {}) => aCourse({ _id: "c1", status: "draft", description: long, lessons: [{ _id: "l1", title: "A", durationMin: 5, content: "body" }], ...o });
const show = (course: ReturnType<typeof aCourse>, onStatus = vi.fn()) => {
  render(<OwnerPanel course={course} onStatus={onStatus} />);
  return onStatus;
};

describe("OwnerPanel", () => {
  it("readiness flags missing lessons, lesson content and a short description", () => {
    expect(readiness(ready()).every((c) => c.ok)).toBe(true);
    const bad = readiness(ready({ description: "short", lessons: [{ _id: "l1", title: "A", durationMin: 5 }] }));
    expect(bad.map((c) => c.ok)).toEqual([true, false, false]);
    expect(bad[1].label).toMatch(/1 without/);
    expect(readiness(ready({ lessons: [] })).map((c) => c.ok)).toEqual([false, false, true]);
  });

  it("publishes a draft and reports the new status", async () => {
    const patch = vi.spyOn(api, "updateCourse").mockResolvedValue({ course: ready({ status: "published" }) });
    const onStatus = show(ready());
    await userEvent.click(screen.getByRole("button", { name: "Publish course" }));
    expect(patch).toHaveBeenCalledWith("c1", { status: "published" });
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith("published"));
  });

  it("warns about open checks but still allows publishing", () => {
    show(ready({ lessons: [] }));
    expect(screen.getByText(/Some checks are open/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish course" })).toBeEnabled();
  });

  it("shows a publish failure and leaves the status alone", async () => {
    vi.spyOn(api, "updateCourse").mockRejectedValue(new Error("boom"));
    const onStatus = show(ready());
    await userEvent.click(screen.getByRole("button", { name: "Publish course" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't publish the course: boom");
    expect(onStatus).not.toHaveBeenCalled();
  });

  it("copies the share link of a published course, and shows it when copying is blocked", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    show(ready({ status: "published" }));
    await userEvent.click(screen.getByRole("button", { name: "Copy share link" }));
    expect(write).toHaveBeenCalledWith(`${window.location.origin}/courses/c1`);
    expect(await screen.findByText("Link copied.")).toBeInTheDocument();
    write.mockRejectedValue(new Error("denied"));
    await userEvent.click(screen.getByRole("button", { name: "Copy share link" }));
    expect(await screen.findByText(/Couldn't copy automatically/)).toHaveTextContent("/courses/c1");
  });

  it("unpublishes a published course", async () => {
    vi.spyOn(api, "updateCourse").mockResolvedValue({ course: ready() });
    const onStatus = show(ready({ status: "published" }));
    await userEvent.click(screen.getByRole("button", { name: "Unpublish" }));
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith("draft"));
  });
});
