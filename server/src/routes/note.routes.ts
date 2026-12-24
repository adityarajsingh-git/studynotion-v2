import { Router } from "express";
import { searchNotes } from "../controllers/note.controller";
import { requireAuth } from "../middleware/auth";
import { asyncHandler } from "../utils/asyncHandler";

const r = Router();
r.get("/", requireAuth, asyncHandler(searchNotes));
export default r;
