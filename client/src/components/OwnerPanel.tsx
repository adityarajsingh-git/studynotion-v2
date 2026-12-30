import { useState } from "react";
import { api, ApiCourse } from "../lib/api";

/** Pre-publish checks. Advisory only: the server lets any course publish, so the owner decides. */
export function readiness(course: ApiCourse): { label: string; ok: boolean }[] {
  const missing = course.lessons.filter((l) => !l.content?.trim()).length;
  return [
    { label: "At least one lesson", ok: course.lessons.length > 0 },
    { label: missing ? `Every lesson has content (${missing} without)` : "Every lesson has content", ok: course.lessons.length > 0 && missing === 0 },
    { label: "Description is at least 50 characters", ok: course.description.trim().length >= 50 },
  ];
}

/**
 * Owner-only strip on the course page: draft → checklist + Publish; published → Copy share link + Unpublish.
 * `onStatus` reports the new status only: the PATCH response is not populated like the page's GET
 * (instructor/category are bare ids, lesson content is dropped), so the page must keep its own copy.
 */
export default function OwnerPanel({ course, onStatus }: { course: ApiCourse; onStatus: (s: ApiCourse["status"]) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const published = course.status === "published";
  const checks = readiness(course);
  const url = `${window.location.origin}/courses/${course._id}`;

  async function setStatus(status: "draft" | "published") {
    setBusy(true); setErr("");
    try { onStatus((await api.updateCourse(course._id, { status })).course.status); }
    catch (e) { setErr(`Couldn't ${status === "published" ? "publish" : "unpublish"} the course: ${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(url); setCopy("done"); }
    catch { setCopy("failed"); }
  }

  return (
    <section aria-label="Owner tools" className="mt-6 rounded-2xl border border-edge bg-panel p-5 text-sm">
      {published ? (
        <>
          <p className="font-semibold text-cream">Published — learners can find and enroll in this course.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button onClick={copyLink} className="rounded-xl border border-edge px-4 py-2 font-semibold text-cream hover:border-amber">
              Copy share link
            </button>
            <button onClick={() => setStatus("draft")} disabled={busy}
              className="rounded-xl border border-edge px-4 py-2 font-semibold text-cream hover:border-amber disabled:opacity-60">
              {busy ? "Unpublishing…" : "Unpublish"}
            </button>
            <span role="status" className="text-muted">
              {copy === "done" && "Link copied."}
              {copy === "failed" && <>Couldn't copy automatically — <code className="select-all text-cream">{url}</code></>}
            </span>
          </div>
        </>
      ) : (
        <>
          <p className="font-semibold text-cream">Draft — ready to publish?</p>
          <ul className="mt-2 space-y-1">
            {checks.map((c) => (
              <li key={c.label} className={c.ok ? "text-cream" : "text-muted"}>
                <span aria-hidden="true">{c.ok ? "✓" : "○"}</span> <span className="sr-only">{c.ok ? "Done: " : "To do: "}</span>{c.label}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button onClick={() => setStatus("published")} disabled={busy}
              className="rounded-xl bg-amber px-4 py-2 font-semibold text-ink hover:bg-amber-dark disabled:opacity-60">
              {busy ? "Publishing…" : "Publish course"}
            </button>
            {!checks.every((c) => c.ok) && <span className="text-muted">Some checks are open — you can still publish.</span>}
          </div>
        </>
      )}
      {err && <p role="alert" className="mt-3 text-red-400">{err}</p>}
    </section>
  );
}
