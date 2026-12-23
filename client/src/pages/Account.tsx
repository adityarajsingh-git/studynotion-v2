import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { api } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { AppDispatch, RootState } from "../store/store";
import { logout, userUpdated } from "../store/authSlice";

const input = "w-full rounded-xl border border-edge bg-panel px-4 py-3 text-cream outline-none focus:border-amber";
const submit = "rounded-xl bg-amber px-6 py-2.5 font-semibold text-ink hover:bg-amber-dark disabled:opacity-60";

type Result = { ok: boolean; text: string } | null;

function Feedback({ result }: { result: Result }) {
  if (!result) return null;
  return result.ok
    ? <p role="status" className="text-sm text-emerald-400">{result.text}</p>
    : <p role="alert" className="text-sm text-red-400">{result.text}</p>;
}

function ProfileForm() {
  const user = useSelector((s: RootState) => s.auth.user)!;
  const dispatch = useDispatch<AppDispatch>();
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setResult(null);
    try {
      const { user: fresh } = await api.updateProfile({ name });
      dispatch(userUpdated(fresh));
      setName(fresh.name);
      setResult({ ok: true, text: "Profile saved." });
    } catch (err) {
      setResult({ ok: false, text: (err as Error).message });
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-edge bg-panel/40 p-6" aria-labelledby="profile-h">
      <h2 id="profile-h" className="text-lg font-semibold text-cream">Profile</h2>
      <label className="block text-sm">
        <span className="mb-1 block">Full name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={input} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block">Email</span>
        <input value={user.email} readOnly aria-describedby="email-help" className={`${input} opacity-60`} />
      </label>
      <p id="email-help" className="-mt-2 text-xs">Email and role ({user.role}) can't be changed.</p>
      <Feedback result={result} />
      <button disabled={busy || !name.trim() || name.trim() === user.name} className={submit}>
        {busy ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}

function PasswordForm() {
  const empty = { currentPassword: "", newPassword: "", confirm: "" };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return setResult({ ok: false, text: "New passwords don't match." });
    setBusy(true); setResult(null);
    try {
      await api.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      setForm(empty);
      setResult({ ok: true, text: "Password updated." });
    } catch (err) {
      setResult({ ok: false, text: (err as Error).message });
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-edge bg-panel/40 p-6" aria-labelledby="pw-h">
      <h2 id="pw-h" className="text-lg font-semibold text-cream">Change password</h2>
      <label className="block text-sm">
        <span className="mb-1 block">Current password</span>
        <input type="password" value={form.currentPassword} onChange={set("currentPassword")} required autoComplete="current-password" className={input} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block">New password</span>
        <input type="password" value={form.newPassword} onChange={set("newPassword")} required minLength={6} autoComplete="new-password" aria-describedby="new-pw-help" className={input} />
      </label>
      <p id="new-pw-help" className="-mt-2 text-xs">Use at least 6 characters.</p>
      <label className="block text-sm">
        <span className="mb-1 block">Confirm new password</span>
        <input type="password" value={form.confirm} onChange={set("confirm")} required autoComplete="new-password" className={input} />
      </label>
      <Feedback result={result} />
      <button disabled={busy} className={submit}>{busy ? "Updating…" : "Update password"}</button>
    </form>
  );
}

function DeleteAccount() {
  const dispatch = useDispatch<AppDispatch>();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setResult(null);
    try {
      await api.deleteAccount({ password });
      nav("/");
      dispatch(logout());
    } catch (err) {
      setResult({ ok: false, text: (err as Error).message });
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-red-400/40 bg-panel/40 p-6" aria-labelledby="del-h">
      <h2 id="del-h" className="text-lg font-semibold text-red-400">Delete account</h2>
      <p className="text-sm">
        This permanently removes your account, your progress and your reviews. It can't be undone.
        Instructors must unpublish courses that still have students first.
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="rounded-xl border border-red-400 px-6 py-2.5 font-semibold text-red-400 hover:bg-red-400/10">
          Delete my account
        </button>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="block text-sm">
            <span className="mb-1 block">Confirm with your password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="current-password" className={input} />
          </label>
          <Feedback result={result} />
          <div className="flex flex-wrap gap-3">
            <button disabled={busy || !password} className="rounded-xl bg-red-500 px-6 py-2.5 font-semibold text-white hover:bg-red-600 disabled:opacity-60">
              {busy ? "Deleting…" : "Permanently delete"}
            </button>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setPassword(""); setResult(null); }} className="rounded-xl border border-edge px-6 py-2.5 text-cream hover:border-amber">
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export default function Account() {
  useDocumentTitle("Account");
  // Signed out (e.g. right after deleting the account): the forms need a user, so render nothing.
  if (!useSelector((s: RootState) => s.auth.user)) return null;
  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-10 sm:px-5 sm:py-14">
      <h1 className="text-3xl font-bold text-cream">Account settings</h1>
      <ProfileForm />
      <PasswordForm />
      <DeleteAccount />
    </main>
  );
}
