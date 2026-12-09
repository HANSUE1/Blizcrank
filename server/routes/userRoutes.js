import { Router } from "express";
import { requireAdmin } from "../middleware/auth.js";
import { listUsers, getUser, updateUser, deleteUser } from "../controllers/userController.js";

export const userRoutes = Router();

userRoutes.use(requireAdmin); // answers 401 to guests, 403 to non-admins

userRoutes.get("/", listUsers);
userRoutes.get("/:id", getUser);
userRoutes.patch("/:id", updateUser);
userRoutes.delete("/:id", deleteUser);
