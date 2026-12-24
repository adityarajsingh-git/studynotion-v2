import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { api } from "../lib/api";
import ContinueLearning from "./ContinueLearning";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

const ec = (id: string, title: string) => ({ _id: id, title, price: 0, thumbnailColor: "#fff" });
const prog = (percent: number) => ({ completed: 0, total: 4, percent });

describe("ContinueLearning", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("renders nothing when signed out, without calling the API", () => {
    const spy = vi.spyOn(api, "myProgress");
    const { container } = renderWithProviders(<ContinueLearning />);
    expect(container).toBeEmptyDOMElement();
    expect(spy).not.toHaveBeenCalled();
  });

  it("lists unfinished courses with progress and skips finished ones", async () => {
    vi.spyOn(api, "myProgress").mockResolvedValue({ progress: { a: prog(50), b: prog(100), c: prog(0) } });
    const user = aUser({ enrolledCourses: [ec("a", "Alpha"), ec("b", "Beta"), ec("c", "Gamma")] });
    renderWithProviders(<ContinueLearning />, { store: makeStore({ user, booted: true }) });
    expect(await screen.findByRole("link", { name: "Continue Alpha" })).toHaveAttribute("href", "/courses/a/learn");
    expect(screen.getByRole("link", { name: "Continue Gamma" })).toBeInTheDocument();
    expect(screen.queryByText("Beta")).toBeNull();
    expect(screen.getByRole("progressbar", { name: "Alpha progress" })).toHaveAttribute("aria-valuenow", "50");
  });

  it("hides itself when every course is finished", async () => {
    const spy = vi.spyOn(api, "myProgress").mockResolvedValue({ progress: { a: prog(100) } });
    const user = aUser({ enrolledCourses: [ec("a", "Alpha")] });
    const { container } = renderWithProviders(<ContinueLearning />, { store: makeStore({ user, booted: true }) });
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("hides itself when the progress fetch fails", async () => {
    const spy = vi.spyOn(api, "myProgress").mockRejectedValue(new Error("down"));
    const user = aUser({ enrolledCourses: [ec("a", "Alpha")] });
    const { container } = renderWithProviders(<ContinueLearning />, { store: makeStore({ user, booted: true }) });
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
