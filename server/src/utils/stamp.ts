import { Types } from "mongoose";
import { User } from "../models/User";

/** Sets the per-course timestamp `field` on a user to now: update in place, else push a new entry. */
export async function stampCourse(userId: string, field: "activity" | "announcementsSeen" | "questionsSeen", course: Types.ObjectId) {
  const now = new Date();
  const r = await User.updateOne({ _id: userId, [`${field}.course`]: course }, { $set: { [`${field}.$.at`]: now } });
  if (!r.matchedCount) await User.updateOne({ _id: userId }, { $push: { [field]: { course, at: now } } });
  return now;
}
