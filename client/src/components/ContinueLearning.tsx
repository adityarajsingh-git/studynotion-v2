import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { api } from "../lib/api";
import { RootState } from "../store/store";

const MAX = 3;

/**
 * Landing-page strip for signed-in learners: up to three unfinished enrolled
 * courses with progress and a Continue link. Secondary content — hidden while
 * loading, on failure, when signed out, or when nothing is left to continue.
 */
export default function ContinueLearning() {
  const enrolled = useSelector((s: RootState) => s.auth.user?.enrolledCourses);
  const [progress, setProgress] = useState<Record<string, { percent: number }> | null>(null);
  const count = enrolled?.length ?? 0;

  useEffect(() => {
    setProgress(null);
    if (count === 0) return;
    let stale = false;
    api.myProgress().then((d) => { if (!stale) setProgress(d.progress); }).catch(() => {});
    return () => { stale = true; };
  }, [count]);

  if (!enrolled || !progress) return null;
  const open = enrolled.filter((c) => (progress[c._id]?.percent ?? 0) < 100).slice(0, MAX);
  if (open.length === 0) return null;

  return (
    <section aria-labelledby="continue-h" className="mx-auto max-w-6xl px-5 pb-12">
      <h2 id="continue-h" className="text-xl font-bold text-cream">Continue learning</h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-3">
        {open.map((c) => {
          const pct = progress[c._id]?.percent ?? 0;
          return (
            <li key={c._id} className="flex flex-col gap-3 rounded-2xl border border-edge bg-panel p-5">
              <Link to={`/courses/${c._id}`} className="font-semibold text-cream hover:text-amber">{c.title}</Link>
              <div role="progressbar" aria-label={`${c.title} progress`} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={pct} className="h-2 overflow-hidden rounded-full bg-ink">
                <div className="h-full bg-amber" style={{ width: `${pct}%` }} />
              </div>
              <div className="flex items-center justify-between text-sm">
                <span>{pct}% done</span>
                <Link to={`/courses/${c._id}/learn`} aria-label={`Continue ${c.title}`} className="font-semibold text-amber hover:underline">
                  Continue →
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
