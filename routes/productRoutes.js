import { Router } from "express";
import { listProducts, getProduct, createProduct, updateProduct, deleteProduct } from "../controllers/productController.js";
import { requireAdmin } from "../middleware/auth.js";

// Reading is open (the catalog is public data); changing the catalog is admin-only.
export const productRoutes = Router();

productRoutes.get("/", listProducts);
productRoutes.get("/:id", getProduct);
productRoutes.post("/", requireAdmin, createProduct);
productRoutes.put("/:id", requireAdmin, updateProduct);
productRoutes.delete("/:id", requireAdmin, deleteProduct);
