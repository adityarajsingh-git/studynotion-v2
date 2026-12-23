import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, MyCategory } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";

const input = "w-full rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream outline-none focus:border-amber";
const primary = "rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber/90 disabled:opacity-60";
const link = "text-sm text-amber hover:underline disabled:opacity-60";
const byName = (a: MyCategory, b: MyCategory) => a.name.localeCompare(b.name);

function Row({ cat, onChanged, onDeleted }: {
  cat: MyCategory; onChanged: (c: MyCategory) => void; onDeleted: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState(cat.name);
  const [description, setDescription] = useState(cat.description);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const inUse = (cat.courseCount ?? 0) > 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const { category } = await api.updateCategory(cat._id, { name, description });
      onChanged({ ...category, courseCount: cat.courseCount });
      setEditing(false);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true); setErr("");
    try { await api.deleteCategory(cat._id); onDeleted(cat._id); }
    catch (e) { setErr((e as Error).message); setConfirming(false); setBusy(false); }
  }

  return (
    <li className="rounded-2xl border border-edge bg-panel/40 p-5">
      {editing ? (
        <form onSubmit={save} className="space-y-3">
          <label className="block text-sm"><span className="mb-1 block">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={input} /></label>
          <label className="block text-sm"><span className="mb-1 block">Description</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className={input} /></label>
          <div className="flex items-center gap-4">
            <button disabled={busy || !name.trim()} className={primary}>{busy ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => { setEditing(false); setName(cat.name); setDescription(cat.description); setErr(""); }} className={link}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-cream">{cat.name}</h3>
            {cat.description && <p className="mt-1 text-sm">{cat.description}</p>}
            <p className="mt-1 text-xs text-muted">{cat.courseCount ?? 0} {cat.courseCount === 1 ? "course" : "courses"}</p>
          </div>
          <div className="flex items-center gap-4">
            <button onClick={() => setEditing(true)} className={link} aria-label={`Edit ${cat.name}`}>Edit</button>
            {confirming ? (
              <>
                <button onClick={remove} disabled={busy} className="text-sm text-red-400 hover:underline disabled:opacity-60" aria-label={`Confirm delete ${cat.name}`}>{busy ? "Deleting…" : "Yes, delete"}</button>
                <button onClick={() => setConfirming(false)} className={link}>Cancel</button>
              </>
            ) : (
              <button onClick={() => setConfirming(true)} disabled={inUse} title={inUse ? "Move its courses to another category first" : undefined}
                className="text-sm text-red-400 hover:underline disabled:opacity-40" aria-label={`Delete ${cat.name}`}>Delete</button>
            )}
          </div>
        </div>
      )}
      {err && <p role="alert" className="mt-3 text-sm text-red-400">{err}</p>}
    </li>
  );
}

/** Instructor page: create, rename and delete the categories you created. */
export default function Categories() {
  const [cats, setCats] = useState<MyCategory[] | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [addErr, setAddErr] = useState("");
  useDocumentTitle("Your categories");

  useEffect(() => {
    let stale = false;
    setCats(null); setLoadErr("");
    api.myCategories()
      .then((r) => { if (!stale) setCats(r.categories); })
      .catch((e: Error) => { if (!stale) setLoadErr(e.message); });
    return () => { stale = true; };
  }, [attempt]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setAddErr("");
    try {
      const { category } = await api.createCategory({ name, description });
      setCats((l) => [...(l ?? []), { ...category, courseCount: 0 }].sort(byName));
      setName(""); setDescription("");
    } catch (e) { setAddErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <Link to="/dashboard" className="text-sm text-cream hover:text-amber">← Back to dashboard</Link>
      <h1 className="mt-3 text-3xl font-semibold text-cream">Your categories</h1>
      <p className="mt-1 text-sm">Categories you create appear in the catalog filter and the course form. You can only change your own, and only delete ones no course uses.</p>

      <form onSubmit={add} className="mt-6 space-y-3 rounded-2xl border border-edge bg-panel/40 p-5" aria-label="Add category">
        <label className="block text-sm"><span className="mb-1 block">Category name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block">Description (optional)</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={input} /></label>
        {addErr && <p role="alert" className="text-sm text-red-400">{addErr}</p>}
        <button disabled={busy || !name.trim()} className={primary}>{busy ? "Adding…" : "Add category"}</button>
      </form>

      <div className="mt-8">
        {loadErr ? (
          <div role="alert">
            <p className="text-red-400">Couldn't load your categories: {loadErr}</p>
            <button onClick={() => setAttempt((n) => n + 1)} className={`mt-3 ${primary}`}>Retry</button>
          </div>
        ) : cats === null ? (
          <p>Loading your categories…</p>
        ) : cats.length === 0 ? (
          <p>You haven't created any categories yet — add your first one above.</p>
        ) : (
          <ul className="space-y-3">
            {cats.map((c) => (
              <Row key={c._id} cat={c}
                onChanged={(u) => setCats((l) => l && l.map((x) => (x._id === u._id ? u : x)).sort(byName))}
                onDeleted={(id) => setCats((l) => l && l.filter((x) => x._id !== id))} />
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
