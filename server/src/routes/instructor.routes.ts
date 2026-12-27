import { Router } from "express";
import { getInstructorProfile } from "../controllers/instructor.controller";
import { asyncHandler } from "../utils/asyncHandler";

const r = Router();
r.get("/:id", asyncHandler(getInstructorProfile));
export default r;
