import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, AnnouncementList, ApiAnnouncement } from "../lib/api";
import Announcements from "./Announcements";

const ann = (o: Partial<ApiAnnouncement> = {}): ApiAnnouncement => ({ _id: "a1", title: "Welcome", body: "Hello all", createdAt: "2026-12-01T00:00:00Z", ...o });
const list = (o: Partial<AnnouncementList> = {}): AnnouncementList => ({ announcements: [], page: 1, total: 0, hasMore: false, ...o });

describe("Announcements", () => {
  it("shows the empty state to a learner, without the post form", async () => {
    vi.spyOn(api, "announcements").mockResolvedValue(list());
    render(<Announcements courseId="c1" isOwner={false} />);
    expect(await screen.findByText("No announcements yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post announcement" })).not.toBeInTheDocument();
  });

  it("marks announcements seen for learners once loaded, but not for the owner", async () => {
    vi.spyOn(api, "announcements").mockResolvedValue(list({ announcements: [ann()], total: 1 }));
    const seen = vi.spyOn(api, "markAnnouncementsSeen").mockResolvedValue({ success: true });
    const { unmount } = render(<Announcements courseId="c1" isOwner={false} />);
    await screen.findByText("Hello all");
    expect(seen).toHaveBeenCalledWith("c1");
    unmount();
    seen.mockClear();
    render(<Announcements courseId="c1" isOwner />);
    await screen.findByText("Hello all");
    expect(seen).not.toHaveBeenCalled();
  });

  it("lists announcements and has no delete for learners", async () => {
    vi.spyOn(api, "announcements").mockResolvedValue(list({ announcements: [ann()], total: 1 }));
    render(<Announcements courseId="c1" isOwner={false} />);
    expect(await screen.findByText("Hello all")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  });

  it("shows an error with Retry that reloads", async () => {
    const get = vi.spyOn(api, "announcements").mockRejectedValueOnce(new Error("Network down")).mockResolvedValue(list({ announcements: [ann()], total: 1 }));
    render(<Announcements courseId="c1" isOwner={false} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Hello all")).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("owner validates, posts to the top of the list, then deletes", async () => {
    vi.spyOn(api, "announcements").mockResolvedValue(list({ announcements: [ann()], total: 1 }));
    const post = vi.spyOn(api, "postAnnouncement").mockResolvedValue({ announcement: ann({ _id: "a2", title: "Week 2", body: "New lessons" }) });
    const del = vi.spyOn(api, "deleteAnnouncement").mockResolvedValue({ success: true });
    render(<Announcements courseId="c1" isOwner />);
    await userEvent.click(await screen.findByRole("button", { name: "Post announcement" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Add a title and a message.");
    expect(post).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Title"), "Week 2");
    await userEvent.type(screen.getByLabelText(/Message/), "New lessons");
    await userEvent.click(screen.getByRole("button", { name: "Post announcement" }));
    expect(post).toHaveBeenCalledWith("c1", { title: "Week 2", body: "New lessons" });
    const items = await screen.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Week 2");
    expect(screen.getByLabelText("Title")).toHaveValue("");

    await userEvent.click(screen.getByRole("button", { name: /Delete announcement "Week 2"/ }));
    expect(del).toHaveBeenCalledWith("c1", "a2");
    expect(screen.queryByText("New lessons")).not.toBeInTheDocument();
  });

  it("keeps the form text and shows the server error when posting fails", async () => {
    vi.spyOn(api, "announcements").mockResolvedValue(list());
    vi.spyOn(api, "postAnnouncement").mockRejectedValue(new Error("Title is required"));
    render(<Announcements courseId="c1" isOwner />);
    await userEvent.type(await screen.findByLabelText("Title"), "x");
    await userEvent.type(screen.getByLabelText(/Message/), "y");
    await userEvent.click(screen.getByRole("button", { name: "Post announcement" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Title is required");
    expect(screen.getByLabelText("Title")).toHaveValue("x");
  });

  it("loads older announcements with Show older", async () => {
    const get = vi.spyOn(api, "announcements")
      .mockResolvedValueOnce(list({ announcements: [ann()], total: 2, hasMore: true }))
      .mockResolvedValueOnce(list({ announcements: [ann({ _id: "a0", title: "Older", body: "Earlier news" })], page: 2, total: 2 }));
    render(<Announcements courseId="c1" isOwner={false} />);
    await userEvent.click(await screen.findByRole("button", { name: "Show older announcements" }));
    expect(await screen.findByText("Earlier news")).toBeInTheDocument();
    expect(get).toHaveBeenLastCalledWith("c1", 2);
    expect(screen.queryByRole("button", { name: "Show older announcements" })).not.toBeInTheDocument();
  });
});
