import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, ApiReview, ReviewList } from "../lib/api";
import Reviews from "./Reviews";

const rev = (o: Partial<ApiReview> = {}): ApiReview => ({
  _id: "r1", rating: 4, comment: "Solid course", createdAt: "2026-12-01T00:00:00Z", user: { _id: "u2", name: "Grace" }, ...o,
});
const list = (o: Partial<ReviewList> = {}): ReviewList => ({ average: 0, count: 0, reviews: [], mine: null, ...o });

describe("Reviews", () => {
  it("shows the empty state and a login hint to signed-out visitors", async () => {
    vi.spyOn(api, "reviews").mockResolvedValue(list());
    render(<Reviews courseId="c1" canReview={false} signedIn={false} />);
    expect(await screen.findByText("No reviews yet.")).toBeInTheDocument();
    expect(screen.getByText(/Log in and enroll/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /post review/i })).not.toBeInTheDocument();
  });

  it("shows average, count and each review; signed-in non-enrolled users are told to enroll", async () => {
    vi.spyOn(api, "reviews").mockResolvedValue(list({ average: 4, count: 1, reviews: [rev()] }));
    render(<Reviews courseId="c1" canReview={false} signedIn />);
    expect(await screen.findByText("Solid course")).toBeInTheDocument();
    expect(screen.getByText("4.0")).toBeInTheDocument();
    expect(screen.getByText(/1 review$/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "4 out of 5 stars" })).toBeInTheDocument();
    expect(screen.getByText("Enroll in this course to leave a review.")).toBeInTheDocument();
  });

  it("requires a star rating, then posts and reloads", async () => {
    const get = vi.spyOn(api, "reviews").mockResolvedValue(list());
    const save = vi.spyOn(api, "saveReview").mockResolvedValue({ average: 5, count: 1, review: rev({ rating: 5 }) });
    render(<Reviews courseId="c1" canReview signedIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Post review" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Pick a star rating first.");
    expect(save).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("radio", { name: /5 stars/ }));
    await userEvent.type(screen.getByLabelText(/Comment/), "Loved it");
    await userEvent.click(screen.getByRole("button", { name: "Post review" }));
    expect(save).toHaveBeenCalledWith("c1", { rating: 5, comment: "Loved it" });
    expect(await screen.findByRole("status")).toHaveTextContent("your review is saved");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("prefills an existing review, and can delete it", async () => {
    vi.spyOn(api, "reviews").mockResolvedValue(list({ average: 3, count: 1, reviews: [rev({ rating: 3 })], mine: rev({ rating: 3, comment: "Okay" }) }));
    const del = vi.spyOn(api, "deleteReview").mockResolvedValue({ average: 0, count: 0 });
    render(<Reviews courseId="c1" canReview signedIn />);
    expect(await screen.findByRole("button", { name: "Update review" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /3 stars/ })).toBeChecked();
    expect(screen.getByLabelText(/Comment/)).toHaveValue("Okay");
    await userEvent.click(screen.getByRole("button", { name: "Delete my review" }));
    expect(del).toHaveBeenCalledWith("c1");
    expect(await screen.findByRole("status")).toHaveTextContent("removed");
  });

  it("shows a server error from saving, and Retry after a failed load", async () => {
    const get = vi.spyOn(api, "reviews").mockRejectedValueOnce(new Error("Network down")).mockResolvedValue(list({ count: 0 }));
    vi.spyOn(api, "saveReview").mockRejectedValue(new Error("Enroll in this course to review it"));
    render(<Reviews courseId="c1" canReview signedIn />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await userEvent.click(await screen.findByRole("radio", { name: /2 stars/ }));
    await userEvent.click(screen.getByRole("button", { name: "Post review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enroll in this course to review it");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("appends the next page on Show more and keeps the list when it fails", async () => {
    const get = vi.spyOn(api, "reviews")
      .mockResolvedValueOnce(list({ average: 4, count: 2, hasMore: true, page: 1, reviews: [rev({ _id: "r1", comment: "First one" })] }))
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(list({ average: 4, count: 2, hasMore: false, page: 2, reviews: [rev({ _id: "r2", comment: "Second one" })] }));
    render(<Reviews courseId="c1" canReview={false} signedIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Show more reviews" }));
    expect(await screen.findByText("Couldn't load more reviews.")).toBeInTheDocument();
    expect(screen.getByText("First one")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Second one")).toBeInTheDocument();
    expect(get).toHaveBeenLastCalledWith("c1", 2);
    expect(screen.getByText("First one")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /show more|try again/i })).not.toBeInTheDocument();
  });
});

describe("Reviews — instructor replies", () => {
  it("shows an existing reply to everyone, but reply controls only to the owner", async () => {
    const r = rev({ reply: { text: "Thanks for the kind words", at: "2026-12-02T00:00:00Z" } });
    vi.spyOn(api, "reviews").mockResolvedValue(list({ average: 4, count: 1, reviews: [r] }));
    const { unmount } = render(<Reviews courseId="c1" canReview={false} signedIn />);
    expect(await screen.findByText("Thanks for the kind words")).toBeInTheDocument();
    expect(screen.getByText("Instructor reply")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit reply/i })).not.toBeInTheDocument();
    unmount();
    render(<Reviews courseId="c1" canReview={false} signedIn isOwner />);
    expect(await screen.findByRole("button", { name: /edit reply/i })).toBeInTheDocument();
  });

  it("owner writes a reply, sees it appear, and can remove it", async () => {
    vi.spyOn(api, "reviews").mockResolvedValue(list({ average: 4, count: 1, reviews: [rev()] }));
    const put = vi.spyOn(api, "replyToReview").mockResolvedValue({ review: rev({ reply: { text: "Glad it helped", at: "2026-12-02T00:00:00Z" } }) });
    const del = vi.spyOn(api, "deleteReply").mockResolvedValue({ review: rev({ reply: null }) });
    render(<Reviews courseId="c1" canReview={false} signedIn isOwner />);
    await userEvent.click(await screen.findByRole("button", { name: /^reply/i }));
    await userEvent.click(screen.getByRole("button", { name: "Save reply" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Write a reply first.");
    await userEvent.type(screen.getByLabelText(/Reply to Grace/), "Glad it helped");
    await userEvent.click(screen.getByRole("button", { name: "Save reply" }));
    expect(put).toHaveBeenCalledWith("c1", "r1", "Glad it helped");
    expect(await screen.findByText("Glad it helped")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /remove reply/i }));
    expect(del).toHaveBeenCalledWith("c1", "r1");
    expect(await screen.findByRole("button", { name: /^reply/i })).toBeInTheDocument();
    expect(screen.queryByText("Instructor reply")).not.toBeInTheDocument();
  });

  it("keeps the form open and shows the server error when saving fails", async () => {
    vi.spyOn(api, "reviews").mockResolvedValue(list({ average: 4, count: 1, reviews: [rev()] }));
    vi.spyOn(api, "replyToReview").mockRejectedValue(new Error("Network down"));
    render(<Reviews courseId="c1" canReview={false} signedIn isOwner />);
    await userEvent.click(await screen.findByRole("button", { name: /^reply/i }));
    await userEvent.type(screen.getByLabelText(/Reply to Grace/), "Hi");
    await userEvent.click(screen.getByRole("button", { name: "Save reply" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
    expect(screen.getByLabelText(/Reply to Grace/)).toHaveValue("Hi");
  });
});
