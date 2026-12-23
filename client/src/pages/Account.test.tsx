import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, afterEach } from "vitest";
import Account from "./Account";
import { api } from "../lib/api";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const setup = () => renderWithProviders(<Account />, { store: makeStore({ user: aUser({ name: "Ada" }) }) });

describe("Account page", () => {
  it("saves a new name and updates the session user", async () => {
    const spy = vi.spyOn(api, "updateProfile").mockResolvedValue({ user: aUser({ name: "Ada L" }) });
    const { store } = setup();
    const save = screen.getByRole("button", { name: "Save profile" });
    expect((save as HTMLButtonElement).disabled).toBe(true); // unchanged name
    await userEvent.type(screen.getByLabelText("Full name"), " L");
    await userEvent.click(save);
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Profile saved.");
    expect(spy).toHaveBeenCalledWith({ name: "Ada L" });
    expect(store.getState().auth.user?.name).toBe("Ada L");
  });

  it("shows the server error when saving the profile fails", async () => {
    vi.spyOn(api, "updateProfile").mockRejectedValue(new Error("Name is required"));
    setup();
    await userEvent.type(screen.getByLabelText("Full name"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Name is required");
  });

  it("blocks mismatched new passwords without calling the API", async () => {
    const spy = vi.spyOn(api, "changePassword");
    setup();
    await userEvent.type(screen.getByLabelText("Current password"), "oldsecret");
    await userEvent.type(screen.getByLabelText("New password"), "newsecret");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "different");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect((await screen.findByRole("alert")).textContent).toContain("don't match");
    expect(spy).not.toHaveBeenCalled();
  });

  it("changes the password and clears the fields", async () => {
    const spy = vi.spyOn(api, "changePassword").mockResolvedValue({ message: "Password updated" });
    setup();
    await userEvent.type(screen.getByLabelText("Current password"), "oldsecret");
    await userEvent.type(screen.getByLabelText("New password"), "newsecret");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "newsecret");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect((await screen.findByRole("status")).textContent).toBe("Password updated.");
    expect(spy).toHaveBeenCalledWith({ currentPassword: "oldsecret", newPassword: "newsecret" });
    await waitFor(() => expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe(""));
  });

  it("shows a wrong-current-password error", async () => {
    vi.spyOn(api, "changePassword").mockRejectedValue(new Error("Current password is incorrect"));
    setup();
    await userEvent.type(screen.getByLabelText("Current password"), "bad");
    await userEvent.type(screen.getByLabelText("New password"), "newsecret");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "newsecret");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect((await screen.findByRole("alert")).textContent).toContain("incorrect");
  });

  it("deletes the account after password confirmation and signs out", async () => {
    const spy = vi.spyOn(api, "deleteAccount").mockResolvedValue({ message: "Account deleted" });
    const { store } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await userEvent.type(screen.getByLabelText("Confirm with your password"), "secret123");
    await userEvent.click(screen.getByRole("button", { name: "Permanently delete" }));
    await waitFor(() => expect(store.getState().auth.user).toBeNull());
    expect(spy).toHaveBeenCalledWith({ password: "secret123" });
  });

  it("shows the server error and stays signed in when deletion is refused", async () => {
    vi.spyOn(api, "deleteAccount").mockRejectedValue(new Error("You have courses with enrolled students"));
    const { store } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await userEvent.type(screen.getByLabelText("Confirm with your password"), "pw");
    await userEvent.click(screen.getByRole("button", { name: "Permanently delete" }));
    expect((await screen.findByRole("alert")).textContent).toContain("enrolled students");
    expect(store.getState().auth.user).not.toBeNull();
  });

  it("cancel closes the confirmation without calling the API", async () => {
    const spy = vi.spyOn(api, "deleteAccount");
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Confirm with your password")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});
