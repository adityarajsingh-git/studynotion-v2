import { Schema, model, Document, Types } from "mongoose";

export interface ICategory extends Document {
  name: string;
  description: string;
  /** Absent on seeded categories — those are read-only through the API. */
  createdBy?: Types.ObjectId;
}

const categorySchema = new Schema<ICategory>({
  name: { type: String, required: true, unique: true, trim: true },
  description: { type: String, default: "" },
  createdBy: { type: Schema.Types.ObjectId, ref: "User" },
});

export const Category = model<ICategory>("Category", categorySchema);
