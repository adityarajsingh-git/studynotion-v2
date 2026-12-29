import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, CourseAnalytics } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { toCsv } from "../lib/csv";
import { downloadText } from "../lib/notesExport";

function Bar({ label, percent, right }: { label: string; percent: number; right: string }) {
  return (
    <li className="flex items-center gap-3 text-sm">
      <span className="w-40 shrink-0 truncate text-cream sm:w-56" title={label}>{label}</span>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
        className="h-2 flex-1 overflow-hidden rounded-full bg-edge">
        <div className="h-full bg-amber" style={{ width: `${percent}%` }} />
      </div>
      <span className="w-20 shrink-0 text-right text-muted">{right}</span>
    </li>
  );
}

const Tile = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-2xl border border-edge bg-panel p-5">
    <div className="text-2xl font-semibold text-cream">{value}</div>
    <div className="mt-1 text-sm text-muted">{label}</div>
  </div>
);

const RANGES = [7, 30, 90];

/** "+2 vs the previous 7 days" — the previous window is the same length, right before the series. */
function trend(now: number, prev: number, days: number) {
  if (prev === 0) return now === 0 ? "" : `no enrolments in the previous ${days} days`;
  if (now === prev) return `same as the previous ${days} days`;
  return `${now > prev ? "+" : "−"}${Math.abs(now - prev)} vs the previous ${days} days`;
}

/** Owner-only stats page: enrolment/completion tiles, per-lesson completion, rating histogram. */
export default function Analytics() {
  const { id } = useParams();
  const [data, setData] = useState<CourseAnalytics | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get("days"));
  const days = RANGES.includes(asked) ? asked : 30;
  useDocumentTitle("Course analytics");

  // Full reset only for a new course / Retry; changing the range keeps the page and swaps the chart.
  useEffect(() => { setData(null); setErr(""); }, [id, attempt]);
  useEffect(() => {
    if (!id) return;
    let stale = false;
    api.analytics(id, days)
      .then((d) => { if (!stale) setData(d.analytics); })
      .catch((e) => { if (!stale) setErr(e.message); });
    return () => { stale = true; };
  }, [id, attempt, days]);

  /** One sheet, three labelled sections, built from what is already on screen — no refetch. */
  function exportCsv() {
    if (!data) return;
    downloadText(
      "analytics.csv",
      toCsv(
        ["Section", "Item", "Value", "Percent"],
        [
          ["Summary", "Enrolled", data.enrolled, null],
          ["Summary", "Finished the course", data.completed, data.completionRate],
          ...data.lessons.map((l): (string | number | null)[] => ["Lesson completion", l.title, l.completed, l.percent]),
          ...data.enrolments.map((d): (string | number | null)[] => ["Enrolments per day", d.date, d.count, null]),
          ...data.reviews.histogram.map((h): (string | number | null)[] => ["Ratings", `${h.rating} stars`, h.count, null]),
        ]
      ),
      "text/csv"
    );
  }

  const back = <Link to="/dashboard" className="text-sm text-cream hover:text-amber">← Back to dashboard</Link>;

  if (err)
    return (
      <main className="mx-auto max-w-4xl px-5 py-16">
        <div role="alert" className="rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">{err}</p>
          <div className="mt-4 flex items-center gap-4">
            <button onClick={() => setAttempt((n) => n + 1)} className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
            {back}
          </div>
        </div>
      </main>
    );
  if (!data) return <main className="mx-auto max-w-4xl px-5 py-16">Loading analytics…</main>;

  const peak = Math.max(1, ...data.enrolments.map((d) => d.count));
  const enrolTotal = data.enrolments.reduce((n, d) => n + d.count, 0);
  const maxRating = Math.max(1, ...data.reviews.histogram.map((h) => h.count));
  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      {back}
      <h1 className="mt-3 text-3xl font-semibold text-cream">Course analytics</h1>
      <p className="mt-1 text-sm text-muted">Counts cover currently enrolled learners.</p>
      <button onClick={exportCsv} className="mt-2 text-sm text-amber hover:underline">Export CSV</button>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <Tile label="Enrolled" value={String(data.enrolled)} />
        <Tile label="Finished the course" value={String(data.completed)} />
        <Tile label="Completion rate" value={`${data.completionRate}%`} />
      </div>

      <section className="mt-10" aria-labelledby="enrol-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="enrol-heading" className="text-xl font-semibold text-cream">New enrolments, last {data.days} days</h2>
          <div role="group" aria-label="Date range" className="flex gap-1">
            {RANGES.map((r) => (
              <button key={r} type="button" aria-pressed={r === days}
                onClick={() => setParams(r === 30 ? {} : { days: String(r) }, { replace: true })}
                className={`rounded-lg border px-3 py-1 text-sm ${r === days ? "border-amber bg-amber text-ink" : "border-edge text-cream hover:border-amber"}`}>
                {r} days
              </button>
            ))}
          </div>
        </div>
        {data.days !== days && <p role="status" className="mt-2 text-sm text-muted">Loading {days} days…</p>}
        {data.enrolments.every((d) => d.count === 0) ? (
          <p className="mt-3 text-muted">No enrolments in the last {data.days} days.</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted">
              {enrolTotal} in the last {data.days} days (peak {peak} in a day){trend(enrolTotal, data.previousTotal, data.days) && ` · ${trend(enrolTotal, data.previousTotal, data.days)}`}.
            </p>
            <ol aria-label="Enrolments per day" className="mt-4 flex h-32 items-end gap-0.5">
              {data.enrolments.map((d) => (
                <li key={d.date} title={`${d.date}: ${d.count}`} aria-label={`${d.date}: ${d.count}`}
                  className="flex h-full flex-1 items-end">
                  <div className="w-full bg-amber" style={{ height: d.count ? `${Math.max(4, (d.count / peak) * 100)}%` : "2px", opacity: d.count ? 1 : 0.25 }} />
                </li>
              ))}
            </ol>
          </>
        )}
        {data.undated > 0 && (
          <p className="mt-2 text-xs text-muted">{data.undated} earlier {data.undated === 1 ? "enrolment has" : "enrolments have"} no date recorded.</p>
        )}
      </section>

      <section className="mt-10" aria-labelledby="lesson-heading">
        <h2 id="lesson-heading" className="text-xl font-semibold text-cream">Lesson completion</h2>
        {data.lessons.length === 0 ? (
          <p className="mt-3 text-muted">This course has no lessons yet.</p>
        ) : data.enrolled === 0 ? (
          <p className="mt-3 text-muted">No students yet — completion appears once someone enrolls.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {data.lessons.map((l) => <Bar key={l._id} label={l.title} percent={l.percent} right={`${l.completed} · ${l.percent}%`} />)}
          </ul>
        )}
      </section>

      <section className="mt-10" aria-labelledby="rating-heading">
        <h2 id="rating-heading" className="text-xl font-semibold text-cream">Ratings</h2>
        {data.reviews.count === 0 ? (
          <p className="mt-3 text-muted">No reviews yet.</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted">{data.reviews.average} average from {data.reviews.count} {data.reviews.count === 1 ? "review" : "reviews"}</p>
            <ul className="mt-4 space-y-3">
              {[...data.reviews.histogram].reverse().map((h) => (
                <Bar key={h.rating} label={`${h.rating} ${h.rating === 1 ? "star" : "stars"}`} percent={Math.round((h.count / maxRating) * 100)} right={String(h.count)} />
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}
