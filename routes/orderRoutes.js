import { Router } from "express";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import {
  createOrder, myOrders, lookupOrder, getOrder, listOrders, updateOrder, deleteOrder,
} from "../controllers/orderController.js";

export const orderRoutes = Router();

// Checkout and tracking are open to guests; everything else needs a session.
orderRoutes.post("/", createOrder);
orderRoutes.get("/mine", requireAuth, myOrders);
orderRoutes.get("/lookup", lookupOrder);
orderRoutes.get("/:id", requireAuth, getOrder);

orderRoutes.get("/", requireAdmin, listOrders);
orderRoutes.patch("/:id", requireAdmin, updateOrder);
orderRoutes.delete("/:id", requireAdmin, deleteOrder);
