import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { api } from "../lib/api";
import { RootState } from "../store/store";
import { useDocumentTitle } from "../lib/useDocumentTitle";

type Row = { _id: string; title: string; thumbnailColor: string; completed: number; total: number; percent: number };

/** Learner's enrolled courses split into In progress / Completed (with certificate links). */
export default function MyLearning() {
  useDocumentTitle("My learning");
  const enrolled = useSelector((s: RootState) => s.auth.user?.enrolledCourses) ?? [];
  const [progress, setProgress] = useState<Record<string, { completed: number; total: number; percent: number }> | null>(null);
  const [err, setErr] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const count = enrolled.length;

  useEffect(() => {
    if (count === 0) return;
    let stale = false;
    setErr(false);
    api.myProgress()
      .then((d) => { if (!stale) setProgress(d.progress); })
      .catch(() => { if (!stale) setErr(true); });
    return () => { stale = true; };
  }, [count, attempt]);

  const rows: Row[] = enrolled.map((c) => ({
    ...c, ...(progress?.[c._id] ?? { completed: 0, total: 0, percent: 0 }),
  }));
  // A course with no lessons has total 0 / percent 0 — it stays "in progress", never earns a certificate.
  const done = rows.filter((r) => r.percent >= 100);
  const open = rows.filter((r) => r.percent < 100);

  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="text-3xl font-bold text-cream">My learning</h1>
      {count === 0 ? (
        <p className="mt-4">Nothing yet — <Link to="/courses" className="text-amber hover:underline">browse the catalog</Link> and enroll.</p>
      ) : err ? (
        <p role="alert" className="mt-4 text-red-400">
          Couldn't load your progress.{" "}
          <button onClick={() => setAttempt((n) => n + 1)} className="text-amber hover:underline">Retry</button>
        </p>
      ) : !progress ? (
        <p className="mt-4">Loading…</p>
      ) : (
        <>
          <Group id="inprogress-h" title="In progress" rows={open} empty="Everything you're enrolled in is finished — nice work.">
            {(r) => (
              <Link to={`/courses/${r._id}/learn`} aria-label={`Continue ${r.title}`} className="font-semibold text-amber hover:underline">
                {r.completed > 0 ? "Continue →" : "Start →"}
              </Link>
            )}
          </Group>
          <Group id="completed-h" title="Completed" rows={done} empty="Finish a course to earn a certificate.">
            {(r) => (
              <Link to={`/courses/${r._id}/certificate`} aria-label={`Certificate for ${r.title}`} className="font-semibold text-amber hover:underline">
                Certificate →
              </Link>
            )}
          </Group>
        </>
      )}
    </main>
  );
}

function Group({ id, title, rows, empty, children }: {
  id: string; title: string; rows: Row[]; empty: string; children: (r: Row) => React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-xl font-bold text-cream">{title} ({rows.length})</h2>
      {rows.length === 0 ? <p className="mt-3 text-sm">{empty}</p> : (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r) => (
            <li key={r._id} className="flex flex-col gap-3 rounded-2xl border border-edge bg-panel p-5">
              <div className="h-2 rounded-full" style={{ background: r.thumbnailColor }} />
              <Link to={`/courses/${r._id}`} className="font-semibold text-cream hover:text-amber">{r.title}</Link>
              <div role="progressbar" aria-label={`${r.title} progress`} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={r.percent} className="h-2 overflow-hidden rounded-full bg-ink">
                <div className="h-full bg-amber" style={{ width: `${r.percent}%` }} />
              </div>
              <div className="flex items-center justify-between text-sm">
                <span>{r.completed}/{r.total} lessons · {r.percent}%</span>
                {children(r)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
