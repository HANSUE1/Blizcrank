import { Router } from "express";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import {
  createOrder, myOrders, getOrder, listOrders, updateOrder, deleteOrder,
} from "../controllers/orderController.js";

export const orderRoutes = Router();

// Checkout is for signed-in customers only.
orderRoutes.post("/", requireAuth, createOrder);
orderRoutes.get("/mine", requireAuth, myOrders);
orderRoutes.get("/:id", requireAuth, getOrder);

orderRoutes.get("/", requireAdmin, listOrders);
orderRoutes.patch("/:id", requireAdmin, updateOrder);
orderRoutes.delete("/:id", requireAdmin, deleteOrder);
