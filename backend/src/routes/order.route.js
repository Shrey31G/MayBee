import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { cancelOrder, createOrder, getMyOrders } from "../controller/order.controller.js";
import { retryOnConflict } from "../utils/retry.js";

export const orderRouter = Router();

orderRouter.get('/', requireAuth, getMyOrders);
orderRouter.post('/', requireAuth, retryOnConflict(createOrder));
orderRouter.post('/:id/cancel', requireAuth, retryOnConflict(cancelOrder));
