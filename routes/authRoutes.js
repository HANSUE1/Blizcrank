import { Router } from "express";
import {
  register, login, logout, me, updateProfile, changePassword,
  addAddress, updateAddress, deleteAddress,
} from "../controllers/authController.js";
import { getSaved, putCart, putWishlist } from "../controllers/savedController.js";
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

// Each account's own cart and wishlist.
authRoutes.get("/me/saved", requireAuth, getSaved);
authRoutes.put("/me/cart", requireAuth, putCart);
authRoutes.put("/me/wishlist", requireAuth, putWishlist);
