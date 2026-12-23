import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { User, IUser } from "../models/User";
import { signToken } from "../utils/jwt";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Fields to hydrate on enrolledCourses — enough for the dashboard cards, nothing more. */
export const ENROLLED_FIELDS = "title price thumbnailColor";

/**
 * The single user shape every auth endpoint returns. Keeping signup/login/me
 * identical is what lets the client trust `user.enrolledCourses` after any of them.
 */
function serializeUser(user: IUser) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    enrolledCourses: user.enrolledCourses ?? [],
  };
}

export async function signup(req: Request, res: Response) {
  const { name, email, password, role } = req.body ?? {};
  if (!name || !email || !password)
    return res.status(400).json({ success: false, message: "name, email and password are required" });
  if (!EMAIL_RE.test(email))
    return res.status(400).json({ success: false, message: "Invalid email" });
  if (String(password).length < 6)
    return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });

  const exists = await User.findOne({ email });
  if (exists) return res.status(409).json({ success: false, message: "Email already registered" });

  const hash = await bcrypt.hash(password, 10);
  const user = await User.create({
    name,
    email,
    password: hash,
    role: role === "instructor" ? "instructor" : "student",
  });

  const token = signToken({ id: String(user._id), role: user.role });
  return res.status(201).json({ success: true, token, user: serializeUser(user) });
}

export async function login(req: Request, res: Response) {
  const { email, password } = req.body ?? {};
  if (!email || !password)
    return res.status(400).json({ success: false, message: "email and password are required" });

  const user = await User.findOne({ email })
    .select("+password")
    .populate("enrolledCourses", ENROLLED_FIELDS);
  if (!user) return res.status(401).json({ success: false, message: "Invalid credentials" });

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(401).json({ success: false, message: "Invalid credentials" });

  const token = signToken({ id: String(user._id), role: user.role });
  return res.json({ success: true, token, user: serializeUser(user) });
}

export async function me(req: Request, res: Response) {
  const user = await User.findById(req.user!.id).populate("enrolledCourses", ENROLLED_FIELDS);
  if (!user) return res.status(404).json({ success: false, message: "User not found" });
  return res.json({ success: true, user: serializeUser(user) });
}

/** Display name is the only profile field a user may edit; email and role are identity. */
export async function updateMe(req: Request, res: Response) {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name) return res.status(400).json({ success: false, message: "Name is required" });
  if (name.length > 80) return res.status(400).json({ success: false, message: "Name must be at most 80 characters" });

  const user = await User.findByIdAndUpdate(req.user!.id, { name }, { new: true }).populate(
    "enrolledCourses",
    ENROLLED_FIELDS
  );
  if (!user) return res.status(404).json({ success: false, message: "User not found" });
  return res.json({ success: true, user: serializeUser(user) });
}

/**
 * A wrong current password answers 400, never 401: the client treats any 401 on
 * a token-bearing call as "session expired" and logs the user out.
 */
export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !currentPassword || !newPassword)
    return res.status(400).json({ success: false, message: "currentPassword and newPassword are required" });
  if (newPassword.length < 6)
    return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });

  const user = await User.findById(req.user!.id).select("+password");
  if (!user) return res.status(404).json({ success: false, message: "User not found" });
  if (!(await bcrypt.compare(currentPassword, user.password)))
    return res.status(400).json({ success: false, message: "Current password is incorrect" });
  if (currentPassword === newPassword)
    return res.status(400).json({ success: false, message: "New password must differ from the current one" });

  user.password = await bcrypt.hash(newPassword, 10);
  await user.save();
  return res.json({ success: true, message: "Password updated" });
}
