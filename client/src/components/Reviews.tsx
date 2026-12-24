import { FormEvent, useEffect, useState } from "react";
import { api, ApiReview, ReviewList } from "../lib/api";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

/** Owner-only controls under one review: write / edit / remove the single instructor reply. */
export function ReplyBox({ courseId, review, onChange }: { courseId: string; review: ApiReview; onChange: (r: ApiReview) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(review.reply?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(job: () => Promise<{ review: ApiReview }>, close = true) {
    setBusy(true); setErr("");
    try {
      const { review: next } = await job();
      onChange(next);
      setText(next.reply?.text ?? "");
      if (close) setOpen(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <div className="mt-2 flex gap-4">
        <button onClick={() => setOpen(true)} className="text-xs text-amber hover:underline">
          {review.reply ? "Edit reply" : "Reply"}<span className="sr-only"> to {review.user.name}</span>
        </button>
        {review.reply && (
          <button onClick={() => run(() => api.deleteReply(courseId, review._id))} disabled={busy} className="text-xs hover:text-amber disabled:opacity-60">
            Remove reply<span className="sr-only"> to {review.user.name}</span>
          </button>
        )}
        {err && <span role="alert" className="text-xs text-amber">{err}</span>}
      </div>
    );
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return setErr("Write a reply first."); run(() => api.replyToReview(courseId, review._id, text)); }}
      className="mt-2 space-y-2"
    >
      <label className="block text-xs">
        <span className="text-cream">Reply to {review.user.name}</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={2}
          className="mt-1 w-full rounded-xl border border-edge bg-cream/5 px-3 py-2 text-sm text-cream" />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy} className="rounded-xl bg-amber px-4 py-1.5 text-xs font-semibold text-ink hover:bg-amber-dark disabled:opacity-60">
          {busy ? "Saving…" : "Save reply"}
        </button>
        <button type="button" onClick={() => { setOpen(false); setErr(""); setText(review.reply?.text ?? ""); }} className="text-xs hover:text-amber">Cancel</button>
      </div>
      {err && <p role="alert" className="text-xs text-amber">{err}</p>}
    </form>
  );
}

export default function Reviews({ courseId, canReview, signedIn, isOwner = false }: { courseId: string; canReview: boolean; signedIn: boolean; isOwner?: boolean }) {
  const [data, setData] = useState<ReviewList | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  // "Show more": later pages are appended to data.reviews; a failure keeps what's already shown.
  const [morePage, setMorePage] = useState(1);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [formMsg, setFormMsg] = useState("");
  const [formErr, setFormErr] = useState("");

  useEffect(() => {
    // Reload when the session changes too, so `mine` appears after login.
    let stale = false;
    setData(null);
    setLoadErr("");
    setMorePage(1);
    setMore("idle");
    api.reviews(courseId)
      .then((d) => {
        if (stale) return;
        setData(d);
        setRating(d.mine?.rating ?? 0);
        setComment(d.mine?.comment ?? "");
      })
      .catch((e) => { if (!stale) setLoadErr(e.message); });
    return () => { stale = true; };
  }, [courseId, attempt, signedIn]);

  // Re-fetch after a write so the list, average and `mine` all agree with the server.
  const reload = () => setAttempt((n) => n + 1);

  async function showMore() {
    setMore("loading");
    try {
      const d = await api.reviews(courseId, morePage + 1);
      // De-dupe by id: a review posted meanwhile shifts later pages by one.
      setData((prev) => prev && {
        ...prev, hasMore: d.hasMore, average: d.average, count: d.count,
        reviews: [...prev.reviews, ...d.reviews.filter((r) => !prev.reviews.some((p) => p._id === r._id))],
      });
      setMorePage(morePage + 1);
      setMore("idle");
    } catch {
      setMore("error");
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormMsg(""); setFormErr("");
    if (!rating) return setFormErr("Pick a star rating first.");
    setSaving(true);
    try {
      await api.saveReview(courseId, { rating, comment });
      setFormMsg("Thanks — your review is saved.");
      reload();
    } catch (err) {
      setFormErr((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    setFormMsg(""); setFormErr("");
    setSaving(true);
    try {
      await api.deleteReview(courseId);
      setFormMsg("Your review was removed.");
      reload();
    } catch (err) {
      setFormErr((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="reviews-h" className="mt-12">
      <h2 id="reviews-h" className="text-xl font-bold text-cream">Reviews</h2>

      {loadErr && (
        <div role="alert" className="mt-4 rounded-xl border border-edge bg-panel p-4 text-sm">
          <p className="text-amber">Couldn't load reviews. {loadErr}</p>
          <button onClick={reload} className="mt-3 rounded-xl bg-amber px-4 py-1.5 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
        </div>
      )}
      {!data && !loadErr && <p className="mt-4 text-sm">Loading reviews…</p>}

      {data && (
        <>
          <p className="mt-2 text-sm">
            {data.count
              ? <><span className="text-amber" aria-hidden="true">★</span> <strong className="text-cream">{data.average.toFixed(1)}</strong> out of 5 · {data.count} {data.count === 1 ? "review" : "reviews"}</>
              : "No reviews yet."}
          </p>

          {canReview ? (
            <form onSubmit={onSubmit} className="mt-4 space-y-3 rounded-xl border border-edge bg-panel p-4">
              <fieldset>
                <legend className="text-sm font-semibold text-cream">{data.mine ? "Your review" : "Rate this course"}</legend>
                <div className="mt-2 flex gap-4">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} className="flex cursor-pointer items-center gap-1 text-sm">
                      <input type="radio" name="rating" value={n} aria-label={`${n} ${n === 1 ? "star" : "stars"}`} checked={rating === n} onChange={() => setRating(n)} className="accent-amber" />
                      <span aria-hidden="true">{n}<span className="text-amber">★</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm">
                <span className="text-cream">Comment (optional)</span>
                <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3}
                  className="mt-1 w-full rounded-xl border border-edge bg-cream/5 px-3 py-2 text-cream" />
              </label>
              <div className="flex items-center gap-4">
                <button type="submit" disabled={saving}
                  className="rounded-xl bg-amber px-5 py-2 text-sm font-semibold text-ink hover:bg-amber-dark disabled:opacity-60">
                  {saving ? "Saving…" : data.mine ? "Update review" : "Post review"}
                </button>
                {data.mine && (
                  <button type="button" onClick={onDelete} disabled={saving} className="text-sm hover:text-amber disabled:opacity-60">Delete my review</button>
                )}
              </div>
              {formErr && <p role="alert" className="text-sm text-amber">{formErr}</p>}
              {formMsg && <p role="status" className="text-sm text-amber">{formMsg}</p>}
            </form>
          ) : (
            <p className="mt-3 text-sm">{signedIn ? "Enroll in this course to leave a review." : "Log in and enroll to leave a review."}</p>
          )}

          <ul className="mt-4 space-y-3">
            {data.reviews.map((r) => (
              <li key={r._id} className="rounded-xl border border-edge bg-panel px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-cream">{r.user.name}</span>
                  <span className="text-amber" role="img" aria-label={`${r.rating} out of 5 stars`}>{stars(r.rating)}</span>
                </div>
                {r.comment && <p className="mt-2 whitespace-pre-line">{r.comment}</p>}
                {r.reply && (
                  <div className="mt-3 border-l-2 border-amber pl-3">
                    <p className="text-xs font-semibold text-cream">Instructor reply</p>
                    <p className="mt-1 whitespace-pre-line">{r.reply.text}</p>
                  </div>
                )}
                {isOwner && (
                  <ReplyBox courseId={courseId} review={r}
                    onChange={(next) => setData((d) => d && { ...d, reviews: d.reviews.map((x) => (x._id === next._id ? next : x)) })} />
                )}
              </li>
            ))}
          </ul>
          {more === "error" && <p role="alert" className="mt-3 text-sm text-amber">Couldn't load more reviews.</p>}
          {data.hasMore && (
            <button onClick={showMore} disabled={more === "loading"}
              className="mt-4 rounded-xl border border-edge px-5 py-2 text-sm font-semibold text-cream hover:border-amber disabled:opacity-60">
              {more === "loading" ? "Loading…" : more === "error" ? "Try again" : "Show more reviews"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
