import { Router } from "express";
import {
  register, login, logout, me, updateProfile, changePassword,
  addAddress, updateAddress, deleteAddress,
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/auth.js";

export const authRoutes = Router();

authRoutes.post("/register", register);
authRoutes.post("/login", login);
authRoutes.post("/logout", logout);
authRoutes.get("/me", me);

authRoutes.patch("/me", requireAuth, updateProfile);
authRoutes.put("/me/password", requireAuth, changePassword);

authRoutes.post("/me/addresses", requireAuth, addAddress);
authRoutes.patch("/me/addresses/:id", requireAuth, updateAddress);
authRoutes.delete("/me/addresses/:id", requireAuth, deleteAddress);
