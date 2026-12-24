import { Schema, model, Document, Types } from "mongoose";

export interface INote extends Document {
  user: Types.ObjectId;
  course: Types.ObjectId;
  lesson: Types.ObjectId; // id of the embedded lesson subdoc
  text: string;
  createdAt: Date;
  updatedAt: Date;
}

const noteSchema = new Schema<INote>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    course: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    lesson: { type: Schema.Types.ObjectId, required: true },
    text: { type: String, required: true, trim: true, maxlength: 5000 },
  },
  { timestamps: true }
);

// One private note per learner per lesson — also what makes the upsert race-safe.
noteSchema.index({ user: 1, lesson: 1 }, { unique: true });
noteSchema.index({ user: 1, course: 1 });

export const Note = model<INote>("Note", noteSchema);
