import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../lib/api";
import MyLearning from "./MyLearning";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

const ec = (id: string, title: string) => ({ _id: id, title, price: 0, thumbnailColor: "#fff" });
const prog = (completed: number, total: number) => ({ completed, total, percent: total ? Math.round((completed / total) * 100) : 0 });
const store = (...c: ReturnType<typeof ec>[]) => makeStore({ user: aUser({ enrolledCourses: c }), booted: true });

describe("MyLearning", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("shows the empty state without calling the API", () => {
    const spy = vi.spyOn(api, "myProgress");
    renderWithProviders(<MyLearning />, { store: store() });
    expect(screen.getByRole("link", { name: "browse the catalog" })).toHaveAttribute("href", "/courses");
    expect(spy).not.toHaveBeenCalled();
  });

  it("groups courses and links certificates only for completed ones", async () => {
    vi.spyOn(api, "myProgress").mockResolvedValue({ progress: { a: prog(1, 4), b: prog(3, 3), c: prog(0, 2) } });
    renderWithProviders(<MyLearning />, { store: store(ec("a", "Alpha"), ec("b", "Beta"), ec("c", "Gamma")) });
    expect(await screen.findByRole("heading", { name: "In progress (2)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Completed (1)" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue Alpha" })).toHaveAttribute("href", "/courses/a/learn");
    expect(screen.getByRole("link", { name: "Continue Gamma" })).toHaveTextContent("Start");
    expect(screen.getByRole("link", { name: "Certificate for Beta" })).toHaveAttribute("href", "/courses/b/certificate");
    expect(screen.queryByRole("link", { name: "Certificate for Alpha" })).toBeNull();
  });

  it("shows friendly text when a group is empty", async () => {
    vi.spyOn(api, "myProgress").mockResolvedValue({ progress: { a: prog(2, 2) } });
    renderWithProviders(<MyLearning />, { store: store(ec("a", "Alpha")) });
    expect(await screen.findByText(/Everything you're enrolled in is finished/)).toBeInTheDocument();
  });

  it("offers Retry when the progress fetch fails", async () => {
    const spy = vi.spyOn(api, "myProgress").mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue({ progress: { a: prog(1, 2) } });
    renderWithProviders(<MyLearning />, { store: store(ec("a", "Alpha")) });
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "Continue Alpha" })).toBeInTheDocument();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });
});
