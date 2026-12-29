import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, RosterPage, RosterRow, RosterSort } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { toCsv } from "../lib/csv";
import { downloadText } from "../lib/notesExport";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "—");

const STALLED_DAYS = 14;

/** Owner-only list of enrolled learners: progress and dates, no contact details. */
export default function Roster() {
  const { id } = useParams();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<RosterSort>("name");
  const [stalled, setStalled] = useState(false);
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [meta, setMeta] = useState<Pick<RosterPage, "page" | "total" | "enrolled" | "hasMore"> | null>(null);
  const [err, setErr] = useState("");
  const [moreErr, setMoreErr] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState("");
  // Bumped on every fresh query so a slow "Load more" from an older filter is dropped.
  const generation = useRef(0);
  useDocumentTitle("Students");

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!id) return;
    const gen = ++generation.current;
    setMeta(null); setErr(""); setMoreErr(""); setRows([]);
    api.roster(id, { q, sort, inactive: stalled ? STALLED_DAYS : undefined })
      .then((r) => { if (gen === generation.current) { setRows(r.roster); setMeta(r); } })
      .catch((e) => { if (gen === generation.current) setErr(e.message); });
    return () => { generation.current++; };
  }, [id, q, sort, stalled, attempt]);

  async function loadMore() {
    if (!id || !meta) return;
    const gen = generation.current;
    setLoadingMore(true); setMoreErr("");
    try {
      const r = await api.roster(id, { q, sort, inactive: stalled ? STALLED_DAYS : undefined, page: meta.page + 1 });
      if (gen !== generation.current) return;
      setRows((cur) => [...cur, ...r.roster]);
      setMeta(r);
    } catch (e) {
      if (gen === generation.current) setMoreErr((e as Error).message);
    } finally {
      if (gen === generation.current) setLoadingMore(false);
    }
  }

  /** Fetches every page of the current search + sort (not just what is loaded) and downloads it. */
  async function exportCsv() {
    if (!id) return;
    setExporting(true); setExportErr("");
    try {
      const all: RosterRow[] = [];
      for (let page = 1; ; page++) {
        const r = await api.roster(id, { q, sort, inactive: stalled ? STALLED_DAYS : undefined, page, limit: 50 });
        all.push(...r.roster);
        if (!r.hasMore) break;
      }
      const iso = (d: string | null) => (d ? d.slice(0, 10) : "");
      downloadText(
        "students.csv",
        toCsv(
          ["Name", "Enrolled", "Last active", "Lessons completed", "Total lessons", "Progress %", "Completed"],
          all.map((r) => [r.name, iso(r.enrolledAt), iso(r.lastActiveAt), r.completed, r.total, r.percent, iso(r.completedAt)])
        ),
        "text/csv"
      );
    } catch (e) {
      setExportErr(`Couldn't export: ${(e as Error).message}`);
    } finally {
      setExporting(false);
    }
  }

  const back = <Link to="/dashboard" className="text-sm text-cream hover:text-amber">← Back to dashboard</Link>;
  const btn = "rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark";

  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      {back}
      <h1 className="mt-3 text-3xl font-semibold text-cream">Students</h1>
      <p className="mt-1 text-sm text-muted">Currently enrolled learners. Contact details are not shown.</p>

      <div className="mt-6 flex flex-wrap gap-3">
        <input
          type="search" value={search} onChange={(e) => setSearch(e.target.value)}
          aria-label="Search students" placeholder="Search by name…" maxLength={80}
          className="min-w-0 flex-1 rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream placeholder:text-cream/40 focus:border-amber focus:outline-none"
        />
        <select
          value={sort} onChange={(e) => setSort(e.target.value as RosterSort)} aria-label="Sort students"
          className="rounded-xl border border-edge bg-panel px-3 py-2.5 text-cream focus:border-amber focus:outline-none"
        >
          <option value="name">Name</option>
          <option value="progress">Most progress</option>
          <option value="enrolled">Newest enrolment</option>
          <option value="activity">Quietest first</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-cream">
          <input type="checkbox" checked={stalled} onChange={(e) => setStalled(e.target.checked)} className="accent-amber" />
          Stalled ({STALLED_DAYS}+ days quiet)
        </label>
      </div>

      {err ? (
        <div role="alert" className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">{err}</p>
          <div className="mt-4 flex items-center gap-4">
            <button onClick={() => setAttempt((n) => n + 1)} className={btn}>Retry</button>
            {back}
          </div>
        </div>
      ) : !meta ? (
        <p className="mt-6">Loading students…</p>
      ) : meta.enrolled === 0 ? (
        <div className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-cream">No students yet.</p>
          <p className="mt-1 text-sm text-muted">Learners appear here once they enroll in this course.</p>
        </div>
      ) : meta.total === 0 ? (
        <div className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-cream">
            {stalled ? `No stalled students${q ? ` matching "${q}"` : ""}. Everyone has been active in the last ${STALLED_DAYS} days.` : `No students match "${q}".`}
          </p>
          {stalled && <button onClick={() => setStalled(false)} className="mt-3 mr-4 text-sm text-amber hover:underline">Show everyone</button>}
          {q && <button onClick={() => setSearch("")} className="mt-3 text-sm text-amber hover:underline">Clear search</button>}
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-center justify-between gap-3">
            <p role="status" className="text-sm text-muted">
              {meta.total} {meta.total === 1 ? "student" : "students"}{q ? ` matching "${q}"` : ""}
            </p>
            <button onClick={exportCsv} disabled={exporting} className="text-sm text-amber hover:underline disabled:opacity-60">
              {exporting ? "Exporting…" : "Export CSV"}
            </button>
          </div>
          {exportErr && <p role="alert" className="mt-2 text-sm text-amber">{exportErr}</p>}
          <div className="mt-3 overflow-x-auto rounded-xl border border-edge bg-panel">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead className="border-b border-edge text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Name</th>
                  <th scope="col" className="px-4 py-3 font-medium">Enrolled</th>
                  <th scope="col" className="px-4 py-3 font-medium">Last active</th>
                  <th scope="col" className="px-4 py-3 font-medium">Progress</th>
                  <th scope="col" className="px-4 py-3 font-medium">Completed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b border-edge last:border-0">
                    <th scope="row" className="px-4 py-3 font-medium text-cream">{r.name}</th>
                    <td className="px-4 py-3 text-muted">{fmt(r.enrolledAt)}</td>
                    <td className="px-4 py-3 text-muted">{fmt(r.lastActiveAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div role="progressbar" aria-label={`${r.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.percent}
                          className="h-2 w-24 overflow-hidden rounded-full bg-edge">
                          <div className="h-full bg-amber" style={{ width: `${r.percent}%` }} />
                        </div>
                        <span className="text-muted">{r.completed}/{r.total} · {r.percent}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted">{fmt(r.completedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {moreErr && (
            <p role="alert" className="mt-3 text-sm text-amber">{moreErr}</p>
          )}
          {meta.hasMore && (
            <button onClick={loadMore} disabled={loadingMore} className={`mt-4 ${btn} disabled:opacity-60`}>
              {loadingMore ? "Loading…" : moreErr ? "Try again" : "Load more"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
