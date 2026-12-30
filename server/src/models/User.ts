import { Schema, model, Document, Types } from "mongoose";

export type UserRole = "student" | "instructor";

export interface IUser extends Document {
  name: string;
  email: string;
  password: string; // bcrypt hash
  role: UserRole;
  enrolledCourses: Types.ObjectId[];
  completedLessons: Types.ObjectId[]; // ids of embedded lesson subdocs
  wishlist: Types.ObjectId[]; // saved course ids
  /** When each enrolment happened. Enrolments from before this field have no entry. */
  enrollments: { course: Types.ObjectId; at: Date }[];
  /** When a learner first reached 100% in a course; removed again if they un-tick a lesson. */
  completions: { course: Types.ObjectId; at: Date }[];
  /** Last time the learner ticked or unticked a lesson, per course. Progress from before this field has no entry. */
  activity: { course: Types.ObjectId; at: Date }[];
  /** When the learner last opened a course's announcements; the unread badge counts newer ones. */
  announcementsSeen: { course: Types.ObjectId; at: Date }[];
  /** When the learner last opened a course's Q&A; the "answered" badge counts answers newer than this. */
  questionsSeen: { course: Types.ObjectId; at: Date }[];
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ["student", "instructor"], default: "student" },
    enrolledCourses: [{ type: Schema.Types.ObjectId, ref: "Course" }],
    completedLessons: [{ type: Schema.Types.ObjectId }],
    wishlist: [{ type: Schema.Types.ObjectId, ref: "Course" }],
    enrollments: [{ _id: false, course: { type: Schema.Types.ObjectId, ref: "Course" }, at: { type: Date, default: Date.now } }],
    completions: [{ _id: false, course: { type: Schema.Types.ObjectId, ref: "Course" }, at: { type: Date, default: Date.now } }],
    activity: [{ _id: false, course: { type: Schema.Types.ObjectId, ref: "Course" }, at: { type: Date, default: Date.now } }],
    announcementsSeen: [{ _id: false, course: { type: Schema.Types.ObjectId, ref: "Course" }, at: { type: Date, default: Date.now } }],
    questionsSeen: [{ _id: false, course: { type: Schema.Types.ObjectId, ref: "Course" }, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true }
);

export const User = model<IUser>("User", userSchema);
