import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { cancelOrder, createOrder, getMyOrders } from "../controller/order.controller.js";

export const orderRouter = Router();

orderRouter.get('/', requireAuth, getMyOrders);
orderRouter.post('/', requireAuth, createOrder);
orderRouter.post('/:id/cancel', requireAuth, cancelOrder);
