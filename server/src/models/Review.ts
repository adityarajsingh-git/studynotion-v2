import { Schema, model, Document, Types } from "mongoose";

export interface IReview extends Document {
  course: Types.ObjectId;
  user: Types.ObjectId;
  rating: number; // 1–5
  comment: string;
  reply?: { text: string; at: Date }; // the course owner's single reply
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<IReview>(
  {
    course: { type: Schema.Types.ObjectId, ref: "Course", required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "", trim: true, maxlength: 1000 },
    reply: { type: new Schema({ text: { type: String, required: true, trim: true, maxlength: 1000 }, at: { type: Date, required: true } }, { _id: false }), default: undefined },
  },
  { timestamps: true }
);

// One review per learner per course — also what makes the upsert race-safe.
reviewSchema.index({ course: 1, user: 1 }, { unique: true });

export const Review = model<IReview>("Review", reviewSchema);
