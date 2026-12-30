import { Schema, model, Document, Types } from "mongoose";

export interface IQuestion extends Document {
  course: Types.ObjectId;
  /** Optional lesson the question is about; kept as a bare id so deleting a lesson never needs a cascade. */
  lesson?: Types.ObjectId;
  author: Types.ObjectId;
  body: string;
  answer?: { text: string; at: Date };
  createdAt: Date;
}

const questionSchema = new Schema<IQuestion>(
  {
    course: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    lesson: { type: Schema.Types.ObjectId },
    author: { type: Schema.Types.ObjectId, ref: "User", required: true },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    answer: { type: new Schema({ text: { type: String, required: true, maxlength: 2000 }, at: { type: Date, required: true } }, { _id: false }) },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Listing is always "newest first for one course".
questionSchema.index({ course: 1, createdAt: -1 });

export const Question = model<IQuestion>("Question", questionSchema);
