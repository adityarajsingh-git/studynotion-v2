import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, AnnouncementFeed, FeedAnnouncement } from "../lib/api";
import Updates from "./Updates";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = () => renderWithProviders(<Updates />, { store: makeStore({ user: aUser(), booted: true }) });
const item = (id: string, o: Partial<FeedAnnouncement> = {}): FeedAnnouncement => ({
  _id: id, title: `Title ${id}`, body: `Body ${id}`, createdAt: "2026-12-20T00:00:00.000Z",
  course: { _id: "c1", title: "React from Zero" }, unread: false, ...o,
});
const feed = (rows: FeedAnnouncement[], o: Partial<AnnouncementFeed> = {}): AnnouncementFeed =>
  ({ announcements: rows, page: 1, total: rows.length, hasMore: false, ...o });

describe("Updates page", () => {
  it("lists announcements with course links and a New marker on unread ones", async () => {
    vi.spyOn(api, "announcementFeed").mockResolvedValue(feed([item("a", { unread: true }), item("b")]));
    render();
    expect(screen.getByText("Loading updates…")).toBeInTheDocument();
    expect(await screen.findByText("Title a")).toBeInTheDocument();
    expect(screen.getAllByText("New")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "React from Zero" })[0]).toHaveAttribute("href", "/courses/c1");
  });

  it("shows the empty state", async () => {
    vi.spyOn(api, "announcementFeed").mockResolvedValue(feed([]));
    render();
    expect(await screen.findByText("No announcements yet.")).toBeInTheDocument();
  });

  it("shows an error and recovers on Retry", async () => {
    const spy = vi.spyOn(api, "announcementFeed").mockRejectedValueOnce(new Error("down")).mockResolvedValue(feed([item("a")]));
    render();
    expect(await screen.findByRole("alert")).toHaveTextContent("down");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Title a")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("shows older updates, keeping the list when the next page fails", async () => {
    const spy = vi.spyOn(api, "announcementFeed")
      .mockResolvedValueOnce(feed([item("a")], { hasMore: true, total: 2 }))
      .mockRejectedValueOnce(new Error("x"))
      .mockResolvedValueOnce(feed([item("b")], { page: 2, total: 2 }));
    render();
    await screen.findByText("Title a");
    await userEvent.click(screen.getByRole("button", { name: "Show older updates" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load more announcements.");
    expect(screen.getByText("Title a")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show older updates" }));
    expect(await screen.findByText("Title b")).toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith(2);
    expect(screen.queryByRole("button", { name: "Show older updates" })).toBeNull();
  });
});
