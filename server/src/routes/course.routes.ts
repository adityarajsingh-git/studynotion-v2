import { Router } from "express";
import {
  listCourses, getMyCourses, getCourse, createCourse, updateCourse, deleteCourse,
  duplicateCourse, bulkSetStatus, getOverview, addLesson, updateLesson, deleteLesson, reorderLessons, enroll, unenroll,
  getProgress, setLessonCompletion, getMyProgress, getLesson,
  getAnalytics, getRoster, getWishlist, saveToWishlist, removeFromWishlist,
} from "../controllers/course.controller";
import { reviewInbox, listReviews, upsertReview, deleteReview, replyToReview, deleteReply } from "../controllers/review.controller";
import { listAnnouncements, createAnnouncement, deleteAnnouncement, markAnnouncementsSeen, unreadAnnouncements, announcementFeed } from "../controllers/announcement.controller";
import { questionInbox, openQuestionCounts, answeredQuestionCounts, markQuestionsSeen, listQuestions, askQuestion, deleteQuestion, answerQuestion, deleteAnswer } from "../controllers/question.controller";
import { getNote, saveNote, deleteNote, listNotes } from "../controllers/note.controller";
import { requireAuth, requireRole, optionalAuth } from "../middleware/auth";
import { asyncHandler } from "../utils/asyncHandler";

const r = Router();
r.get("/", asyncHandler(listCourses));
// MUST be registered before "/:id" — Express matches routes in order, so a
// later "/mine" would be swallowed by the id param and 404 as a bad ObjectId.
r.get("/mine", requireAuth, requireRole("instructor"), asyncHandler(getMyCourses));
// Two path segments, so "/:id" can't swallow it, but keep it with the other fixed paths.
r.get("/progress/mine", requireAuth, asyncHandler(getMyProgress));
r.get("/wishlist/mine", requireAuth, asyncHandler(getWishlist));
r.get("/announcements/feed", requireAuth, asyncHandler(announcementFeed));
r.get("/announcements/unread", requireAuth, asyncHandler(unreadAnnouncements));
r.get("/overview/mine", requireAuth, requireRole("instructor"), asyncHandler(getOverview));
r.get("/reviews/inbox", requireAuth, requireRole("instructor"), asyncHandler(reviewInbox));
r.get("/questions/open", requireAuth, requireRole("instructor"), asyncHandler(openQuestionCounts));
r.get("/questions/answered", requireAuth, asyncHandler(answeredQuestionCounts));
r.get("/questions/inbox", requireAuth, requireRole("instructor"), asyncHandler(questionInbox));
r.get("/:id", optionalAuth, asyncHandler(getCourse));
r.post("/", requireAuth, requireRole("instructor"), asyncHandler(createCourse));
// Role gate first (any instructor), then the controller's ownership check
// narrows it to THIS course's instructor — role alone is not authorization.
// Two segments, so "/:id" cannot capture it; kept with the other fixed paths.
r.patch("/bulk/status", requireAuth, requireRole("instructor"), asyncHandler(bulkSetStatus));
r.patch("/:id", requireAuth, requireRole("instructor"), asyncHandler(updateCourse));
r.delete("/:id", requireAuth, requireRole("instructor"), asyncHandler(deleteCourse));
r.post("/:id/duplicate", requireAuth, requireRole("instructor"), asyncHandler(duplicateCourse));
r.post("/:id/enroll", requireAuth, asyncHandler(enroll));
r.delete("/:id/enroll", requireAuth, asyncHandler(unenroll));

// ——— Lessons (embedded subdocuments) ———
// All four run the instructor role gate here plus the per-course ownership
// check (ownershipDenial) inside the controller.
r.post("/:id/lessons", requireAuth, requireRole("instructor"), asyncHandler(addLesson));
// MUST be registered before "/:id/lessons/:lessonId" — Express matches routes
// in order, so a later "reorder" would be captured as a lessonId and 404 as a
// nonexistent lesson (same trap as "/mine" vs "/:id" above).
r.patch("/:id/lessons/reorder", requireAuth, requireRole("instructor"), asyncHandler(reorderLessons));
r.patch("/:id/lessons/:lessonId", requireAuth, requireRole("instructor"), asyncHandler(updateLesson));
r.delete("/:id/lessons/:lessonId", requireAuth, requireRole("instructor"), asyncHandler(deleteLesson));

// ——— Learner progress (enrolled students only; enforced in the controller) ———
r.get("/:id/lessons/:lessonId", requireAuth, asyncHandler(getLesson));
r.get("/:id/progress", requireAuth, asyncHandler(getProgress));
r.put("/:id/lessons/:lessonId/complete", requireAuth, asyncHandler(setLessonCompletion(true)));
r.delete("/:id/lessons/:lessonId/complete", requireAuth, asyncHandler(setLessonCompletion(false)));

// ——— Private lesson notes (enrolled learners only; enforced in the controller) ———
r.get("/:id/notes", requireAuth, asyncHandler(listNotes));
r.get("/:id/lessons/:lessonId/note", requireAuth, asyncHandler(getNote));
r.put("/:id/lessons/:lessonId/note", requireAuth, asyncHandler(saveNote));
r.delete("/:id/lessons/:lessonId/note", requireAuth, asyncHandler(deleteNote));

r.get("/:id/roster", requireAuth, requireRole("instructor"), asyncHandler(getRoster));
r.get("/:id/analytics", requireAuth, requireRole("instructor"), asyncHandler(getAnalytics));

// ——— Wishlist (any signed-in user; rules live in the controller) ———
r.put("/:id/wishlist", requireAuth, asyncHandler(saveToWishlist));
r.delete("/:id/wishlist", requireAuth, asyncHandler(removeFromWishlist));

// ——— Reviews (public read; write needs enrollment, checked in the controller) ———
r.get("/:id/reviews", optionalAuth, asyncHandler(listReviews));
r.put("/:id/reviews", requireAuth, asyncHandler(upsertReview));
r.delete("/:id/reviews", requireAuth, asyncHandler(deleteReview));
r.put("/:id/reviews/:reviewId/reply", requireAuth, asyncHandler(replyToReview));
r.delete("/:id/reviews/:reviewId/reply", requireAuth, asyncHandler(deleteReply));

// ——— Announcements (owner posts; owner + enrolled learners read; enforced in the controller) ———
r.get("/:id/announcements", requireAuth, asyncHandler(listAnnouncements));
r.put("/:id/announcements/seen", requireAuth, asyncHandler(markAnnouncementsSeen));
r.post("/:id/announcements", requireAuth, requireRole("instructor"), asyncHandler(createAnnouncement));
r.delete("/:id/announcements/:announcementId", requireAuth, requireRole("instructor"), asyncHandler(deleteAnnouncement));

// ——— Q&A (learners ask, owner answers; membership enforced in the controller) ———
r.get("/:id/questions", requireAuth, asyncHandler(listQuestions));
r.put("/:id/questions/seen", requireAuth, asyncHandler(markQuestionsSeen));
r.post("/:id/questions", requireAuth, asyncHandler(askQuestion));
r.delete("/:id/questions/:questionId", requireAuth, asyncHandler(deleteQuestion));
r.put("/:id/questions/:questionId/answer", requireAuth, requireRole("instructor"), asyncHandler(answerQuestion));
r.delete("/:id/questions/:questionId/answer", requireAuth, requireRole("instructor"), asyncHandler(deleteAnswer));
export default r;
