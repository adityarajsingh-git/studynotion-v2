import { Router } from "express";
import { listCategories, createCategory, myCategories, updateCategory, deleteCategory } from "../controllers/category.controller";
import { requireAuth, requireRole } from "../middleware/auth";
import { asyncHandler } from "../utils/asyncHandler";

const r = Router();
r.get("/", asyncHandler(listCategories));
r.get("/mine", requireAuth, requireRole("instructor"), asyncHandler(myCategories));
r.post("/", requireAuth, requireRole("instructor"), asyncHandler(createCategory));
r.patch("/:id", requireAuth, requireRole("instructor"), asyncHandler(updateCategory));
r.delete("/:id", requireAuth, requireRole("instructor"), asyncHandler(deleteCategory));
export default r;
