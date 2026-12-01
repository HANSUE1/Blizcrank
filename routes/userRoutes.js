import { Router } from "express";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { listUsers, getUser, updateUser, deleteUser } from "../controllers/userController.js";

export const userRoutes = Router();

userRoutes.use(requireAuth, requireAdmin);

userRoutes.get("/", listUsers);
userRoutes.get("/:id", getUser);
userRoutes.patch("/:id", updateUser);
userRoutes.delete("/:id", deleteUser);
