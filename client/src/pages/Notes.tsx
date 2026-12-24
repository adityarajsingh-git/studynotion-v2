import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiNote } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { notesToMarkdown, downloadText } from "../lib/notesExport";

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "course";

type Item = ApiNote & { lessonTitle: string };

/** Every note the learner wrote in one course, in lesson order, each linking back to its lesson. */
export default function Notes() {
  const { id } = useParams();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  useDocumentTitle("My notes");

  useEffect(() => {
    if (!id) return;
    let stale = false;
    setNotes(null); setErr("");
    Promise.all([api.course(id), api.notes(id)])
      .then(([c, n]) => { if (stale) return; setTitle(c.course.title); setNotes(n.notes); })
      .catch((e) => { if (!stale) setErr(e.message); });
    return () => { stale = true; };
  }, [id, attempt]);

  const back = <Link to={`/courses/${id}`} className="text-sm text-cream hover:text-amber">← Back to course</Link>;

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      {err ? (
        <div role="alert" className="rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">{err}</p>
          <div className="mt-4 flex items-center gap-4">
            <button onClick={() => setAttempt((n) => n + 1)} className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
            {back}
          </div>
        </div>
      ) : !notes ? (
        <p>Loading notes…</p>
      ) : (
        <>
          {back}
          <h1 className="mt-3 text-2xl font-bold text-cream">My notes</h1>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">{title}</p>
            {notes.length > 0 && (
              <button onClick={() => downloadText(`${slug(title)}-notes.md`, notesToMarkdown(title, notes))}
                className="rounded-xl border border-edge px-4 py-2 text-sm font-semibold text-cream hover:border-amber">
                Download notes (.md)
              </button>
            )}
          </div>
          {notes.length === 0 ? (
            <div className="mt-6 rounded-xl border border-edge bg-panel p-6">
              <p className="text-cream">You haven't written any notes in this course yet.</p>
              <Link to={`/courses/${id}/learn`} className="mt-3 inline-block text-sm text-amber hover:underline">Open the course player</Link>
            </div>
          ) : (
            <ul className="mt-6 space-y-4">
              {notes.map((n) => (
                <li key={n.lessonId} className="rounded-xl border border-edge bg-panel p-4">
                  <Link to={`/courses/${id}/learn/${n.lessonId}`} className="font-semibold text-cream hover:text-amber">{n.lessonTitle}</Link>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{n.text}</p>
                  <p className="mt-2 text-xs">Updated {new Date(n.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
