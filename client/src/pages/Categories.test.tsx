import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, afterEach } from "vitest";
import Categories from "./Categories";
import { api, MyCategory } from "../lib/api";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const cat = (o: Partial<MyCategory> = {}): MyCategory => ({ _id: "k1", name: "DevOps", description: "Ship it", courseCount: 0, ...o });
const setup = () => renderWithProviders(<Categories />, { store: makeStore({ user: aUser({ role: "instructor" }) }) });

describe("Categories page", () => {
  it("shows the empty state", async () => {
    vi.spyOn(api, "myCategories").mockResolvedValue({ categories: [] });
    setup();
    expect(await screen.findByText(/haven't created any categories/i)).toBeTruthy();
  });

  it("shows an error with Retry that reloads", async () => {
    const spy = vi.spyOn(api, "myCategories").mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ categories: [cat()] });
    setup();
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("DevOps")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("adds a category and clears the form; shows server errors", async () => {
    vi.spyOn(api, "myCategories").mockResolvedValue({ categories: [] });
    const create = vi.spyOn(api, "createCategory").mockRejectedValueOnce(new Error("That name is already taken"))
      .mockResolvedValue({ category: cat({ name: "Cloud" }) });
    setup();
    await userEvent.type(await screen.findByLabelText("Category name"), "Cloud");
    await userEvent.click(screen.getByRole("button", { name: "Add category" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already taken");
    await userEvent.click(screen.getByRole("button", { name: "Add category" }));
    expect(await screen.findByText("Cloud")).toBeTruthy();
    expect(create).toHaveBeenLastCalledWith({ name: "Cloud", description: "" });
    expect((screen.getByLabelText("Category name") as HTMLInputElement).value).toBe("");
  });

  it("renames inline", async () => {
    vi.spyOn(api, "myCategories").mockResolvedValue({ categories: [cat()] });
    const upd = vi.spyOn(api, "updateCategory").mockResolvedValue({ category: cat({ name: "Platform" }) });
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Edit DevOps" }));
    const field = screen.getByLabelText("Name");
    await userEvent.clear(field);
    await userEvent.type(field, "Platform");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Platform")).toBeTruthy();
    expect(upd).toHaveBeenCalledWith("k1", { name: "Platform", description: "Ship it" });
  });

  it("deletes only after confirmation", async () => {
    vi.spyOn(api, "myCategories").mockResolvedValue({ categories: [cat()] });
    const del = vi.spyOn(api, "deleteCategory").mockResolvedValue({ message: "ok" });
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Delete DevOps" }));
    expect(del).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Confirm delete DevOps" }));
    await vi.waitFor(() => expect(screen.queryByText("DevOps")).toBeNull());
    expect(del).toHaveBeenCalledWith("k1");
  });

  it("disables delete while courses use the category", async () => {
    vi.spyOn(api, "myCategories").mockResolvedValue({ categories: [cat({ courseCount: 2 })] });
    setup();
    expect((await screen.findByRole("button", { name: "Delete DevOps" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("2 courses")).toBeTruthy();
  });
});
