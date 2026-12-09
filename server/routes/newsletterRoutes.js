import { Router } from "express";
import { subscribe } from "../controllers/newsletterController.js";

export const newsletterRoutes = Router();

newsletterRoutes.post("/", subscribe);
