import { Request, Response } from "express";
import { Category } from "../models/Category";
import { Course } from "../models/Course";

export async function listCategories(_req: Request, res: Response) {
  const categories = await Category.find().sort("name");
  res.json({ success: true, categories });
}

export async function createCategory(req: Request, res: Response) {
  const { name, description } = req.body ?? {};
  if (!name) return res.status(400).json({ success: false, message: "name is required" });
  const category = await Category.create({ name, description, createdBy: req.user!.id });
  res.status(201).json({ success: true, category });
}

/** The caller's own categories, each with how many courses (any status) use it. */
export async function myCategories(req: Request, res: Response) {
  const cats = await Category.find({ createdBy: req.user!.id }).sort("name").lean();
  const counts = await Course.aggregate<{ _id: unknown; n: number }>([
    { $match: { category: { $in: cats.map((c) => c._id) } } },
    { $group: { _id: "$category", n: { $sum: 1 } } },
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({
    success: true,
    categories: cats.map((c) => ({ ...c, courseCount: byId.get(String(c._id)) ?? 0 })),
  });
}

/**
 * Categories are shared by every course and the catalog filter, so only the
 * instructor who created one may rename or delete it. Seeded categories have no
 * owner and stay read-only. The category itself is public, so 403 (not 404)
 * leaks nothing here.
 */
async function findOwnedCategory(req: Request, res: Response) {
  const cat = await Category.findById(req.params.id);
  if (!cat) { res.status(404).json({ success: false, message: "Category not found" }); return null; }
  if (String(cat.createdBy) !== req.user!.id) {
    res.status(403).json({ success: false, message: "You can only change categories you created" });
    return null;
  }
  return cat;
}

export async function updateCategory(req: Request, res: Response) {
  const cat = await findOwnedCategory(req, res);
  if (!cat) return;
  const { name, description } = req.body ?? {};
  // Explicit whitelist, like course PATCH: nothing else (createdBy!) is writable.
  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim())
      return res.status(400).json({ success: false, message: "name cannot be empty" });
    cat.name = name;
  }
  if (description !== undefined) {
    if (typeof description !== "string")
      return res.status(400).json({ success: false, message: "description must be a string" });
    cat.description = description;
  }
  await cat.save(); // duplicate name -> 11000 -> 409 via errorHandler
  res.json({ success: true, category: cat });
}

/** Courses require a category, so a category in use can't be deleted. */
export async function deleteCategory(req: Request, res: Response) {
  const cat = await findOwnedCategory(req, res);
  if (!cat) return;
  const inUse = await Course.countDocuments({ category: cat._id });
  if (inUse > 0)
    return res.status(409).json({
      success: false,
      message: `${inUse} ${inUse === 1 ? "course uses" : "courses use"} this category — move them first`,
    });
  await cat.deleteOne();
  res.json({ success: true, message: "Category deleted" });
}
