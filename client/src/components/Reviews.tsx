import { FormEvent, useEffect, useState } from "react";
import { api, ReviewList } from "../lib/api";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export default function Reviews({ courseId, canReview, signedIn }: { courseId: string; canReview: boolean; signedIn: boolean }) {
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
