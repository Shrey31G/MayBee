import { Router } from "express";
import { adminCheck, requireAuth } from "../middleware/auth.js";
import { reconcile } from "../controller/admin.controller.js";

export const adminRouter = Router();

adminRouter.get('/reconcile', requireAuth, adminCheck, reconcile);
