import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api, InboxReview, ReviewInbox as Inbox } from "../lib/api";
import ReviewInbox from "./ReviewInbox";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = () => renderWithProviders(
  <Routes><Route path="/instructor/reviews" element={<ReviewInbox />} /></Routes>,
  { store: makeStore({ user: aUser({ role: "instructor" }) }), route: "/instructor/reviews" },
);
const rev = (id: string, name: string, o: Partial<InboxReview> = {}): InboxReview => ({
  _id: id, rating: 4, comment: `from ${name}`, createdAt: "2026-12-01T00:00:00.000Z",
  user: { _id: `u${id}`, name }, course: { _id: "c1", title: "Intro" }, reply: null, ...o,
});
const inbox = (reviews: InboxReview[], o: Partial<Inbox> = {}): Inbox => ({
  reviews, page: 1, total: reviews.length, needsReply: reviews.filter((r) => !r.reply).length, hasMore: false, ...o,
});

describe("ReviewInbox page", () => {
  it("lists reviews with course links and the needs-reply count", async () => {
    vi.spyOn(api, "reviewInbox").mockResolvedValue(inbox([rev("1", "Amy"), rev("2", "Bob", { reply: { text: "Thanks", at: "2026-12-02" } })]));
    render();
    expect(screen.getByText("Loading reviews…")).toBeTruthy();
    expect(await screen.findByText("from Amy")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Intro" })[0].getAttribute("href")).toBe("/courses/c1");
    expect(screen.getByRole("button", { name: "Needs reply (1)" })).toBeTruthy();
    expect(screen.getByText("Thanks")).toBeTruthy();
  });

  it("shows empty states for no reviews and for nothing left to reply to", async () => {
    const spy = vi.spyOn(api, "reviewInbox").mockResolvedValue(inbox([]));
    render();
    expect(await screen.findByText("No reviews yet.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Needs reply/ }));
    expect(await screen.findByText("You're all caught up.")).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith({ needsReply: true });
  });

  it("replies inline and updates the count", async () => {
    vi.spyOn(api, "reviewInbox").mockResolvedValue(inbox([rev("1", "Amy")]));
    const reply = vi.spyOn(api, "replyToReview").mockResolvedValue({ review: rev("1", "Amy", { reply: { text: "Thanks!", at: "2026-12-03" } }) });
    render();
    await userEvent.click(await screen.findByRole("button", { name: /Reply/ }));
    await userEvent.type(screen.getByRole("textbox"), "Thanks!");
    await userEvent.click(screen.getByRole("button", { name: "Save reply" }));
    expect(reply).toHaveBeenCalledWith("c1", "1", "Thanks!");
    expect(await screen.findByText("Your reply")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Needs reply (0)" })).toBeTruthy();
  });

  it("shows an error with Retry, then loads", async () => {
    const spy = vi.spyOn(api, "reviewInbox").mockRejectedValueOnce(new Error("Boom")).mockResolvedValue(inbox([rev("1", "Amy")]));
    render();
    expect(await screen.findByText("Boom")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("from Amy")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("loads more pages", async () => {
    const spy = vi.spyOn(api, "reviewInbox")
      .mockResolvedValueOnce(inbox([rev("1", "Amy")], { hasMore: true, total: 2 }))
      .mockResolvedValueOnce(inbox([rev("2", "Bob")], { page: 2, total: 2 }));
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("from Bob")).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith({ needsReply: false, page: 2 });
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });
});
