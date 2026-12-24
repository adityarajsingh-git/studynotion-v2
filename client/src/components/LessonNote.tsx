import { useEffect, useState } from "react";
import { api } from "../lib/api";

const MAX = 5000;

/** Private note box under a lesson. Mount with `key={lessonId}` so state resets per lesson. */
export default function LessonNote({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const [saved, setSaved] = useState<string | null>(null); // null = loading
  const [text, setText] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    setSaved(null); setLoadErr("");
    api.note(courseId, lessonId)
      .then((d) => { if (stale) return; setSaved(d.note?.text ?? ""); setText(d.note?.text ?? ""); })
      .catch((e) => { if (!stale) setLoadErr(e.message); });
    return () => { stale = true; };
  }, [courseId, lessonId, attempt]);

  const dirty = saved !== null && text.trim() !== saved;

  // Closing the tab with an unsaved note would silently lose it.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function onSave() {
    setBusy(true); setErr(""); setJustSaved(false);
    try {
      const d = await api.saveNote(courseId, lessonId, text);
      setSaved(d.note.text); setText(d.note.text); setJustSaved(true);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  async function onDelete() {
    if (!window.confirm("Delete this note?")) return;
    setBusy(true); setErr(""); setJustSaved(false);
    try { await api.deleteNote(courseId, lessonId); setSaved(""); setText(""); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="note-h" className="mt-8 rounded-xl border border-edge bg-panel p-4">
      <h2 id="note-h" className="font-semibold text-cream">My note</h2>
      <p className="text-xs">Private — only you can see it.</p>
      {loadErr ? (
        <div role="alert" className="mt-3">
          <p className="text-sm text-amber">{loadErr}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className="mt-2 rounded-xl bg-amber px-4 py-1.5 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
        </div>
      ) : saved === null ? (
        <p className="mt-3 text-sm">Loading note…</p>
      ) : (
        <>
          <label htmlFor="note-text" className="sr-only">Note for this lesson</label>
          <textarea id="note-text" value={text} maxLength={MAX} rows={5}
            onChange={(e) => { setText(e.target.value); setJustSaved(false); }}
            placeholder="Jot down what you want to remember…"
            className="mt-3 w-full rounded-lg border border-edge bg-cream/5 p-3 text-sm text-cream" />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button onClick={onSave} disabled={busy || !dirty || !text.trim()}
              className="rounded-xl bg-amber px-4 py-1.5 text-sm font-semibold text-ink hover:bg-amber-dark disabled:opacity-60">
              {busy ? "Saving…" : "Save note"}
            </button>
            {saved !== "" && (
              <button onClick={onDelete} disabled={busy} className="text-sm text-cream hover:text-amber disabled:opacity-60">Delete</button>
            )}
            <span className="ml-auto text-xs">{text.length}/{MAX}</span>
          </div>
          {justSaved && <p role="status" className="mt-2 text-sm text-amber">Note saved.</p>}
          {err && <p role="alert" className="mt-2 text-sm text-amber">{err}</p>}
        </>
      )}
    </section>
  );
}
