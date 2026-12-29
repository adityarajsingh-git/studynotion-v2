import { Schema, model, Document, Types } from "mongoose";

export interface IAnnouncement extends Document {
  course: Types.ObjectId;
  title: string;
  body: string;
  createdAt: Date;
}

const announcementSchema = new Schema<IAnnouncement>(
  {
    course: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Listing is always "newest first for one course".
announcementSchema.index({ course: 1, createdAt: -1 });

export const Announcement = model<IAnnouncement>("Announcement", announcementSchema);
