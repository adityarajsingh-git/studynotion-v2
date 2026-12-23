import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { api, ApiCourse, Progress } from "../lib/api";
import { RootState } from "../store/store";
import { useDocumentTitle } from "../lib/useDocumentTitle";

/**
 * Printable completion certificate. Only shown at 100% progress. The date is the server's
 * completion timestamp; courses finished before it was tracked fall back to today.
 */
export default function Certificate() {
  const { id } = useParams();
  const user = useSelector((s: RootState) => s.auth.user);
  const [data, setData] = useState<{ course: ApiCourse; progress: Progress } | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  useDocumentTitle("Certificate");

  useEffect(() => {
    if (!id) return;
    let stale = false;
    setData(null); setErr("");
    Promise.all([api.course(id), api.progress(id)])
      .then(([c, progress]) => { if (!stale) setData({ course: c.course, progress }); })
      .catch((e) => { if (!stale) setErr(e.message); });
    return () => { stale = true; };
  }, [id, attempt]);

  const back = <Link to={id ? `/courses/${id}` : "/courses"} className="text-sm text-cream hover:text-amber">← Back to course</Link>;
  const shell = (children: React.ReactNode) => <main className="mx-auto max-w-4xl px-5 py-10">{children}</main>;

  if (err)
    return shell(
      <div role="alert" className="rounded-xl border border-edge bg-panel p-6">
        <p className="text-amber">{err}</p>
        <div className="mt-4 flex items-center gap-4">
          <button onClick={() => setAttempt((n) => n + 1)} className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
          {back}
        </div>
      </div>,
    );
  if (!data) return shell(<p>Loading certificate…</p>);

  const { course, progress } = data;
  if (progress.total === 0 || progress.percent < 100)
    return shell(
      <div className="rounded-xl border border-edge bg-panel p-6">
        <p className="text-cream">Finish every lesson in “{course.title}” to earn your certificate.</p>
        <p className="mt-1 text-sm text-muted">{progress.completed} of {progress.total} lessons done.</p>
        <div className="mt-4 flex items-center gap-4">
          <Link to={`/courses/${course._id}/learn`} className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Continue learning</Link>
          {back}
        </div>
      </div>,
    );

  const date = new Date(progress.completedAt ?? Date.now()).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  return shell(
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        {back}
        <button onClick={() => window.print()} className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Print certificate</button>
      </div>
      <section aria-label="Certificate of completion" className="rounded-2xl border-8 border-double border-amber bg-white px-6 py-14 text-center text-black sm:px-12">
        <p className="text-sm uppercase tracking-[0.3em] text-neutral-500">StudyNotion v2</p>
        <h1 className="mt-4 text-4xl font-semibold">Certificate of Completion</h1>
        <p className="mt-8 text-neutral-600">This certifies that</p>
        <p className="mt-2 text-3xl font-semibold">{user?.name}</p>
        <p className="mt-6 text-neutral-600">has successfully completed all {progress.total} {progress.total === 1 ? "lesson" : "lessons"} of</p>
        <p className="mt-2 text-2xl font-semibold">{course.title}</p>
        {course.instructor?.name && <p className="mt-2 text-neutral-600">taught by {course.instructor.name}</p>}
        <p className="mt-10 text-sm text-neutral-500">Issued on {date}</p>
      </section>
    </>,
  );
}
