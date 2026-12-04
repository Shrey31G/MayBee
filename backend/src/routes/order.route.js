import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { createOrder, getOrder } from "../controller/order.controller";

export const orderRouter = Router();

orderRouter.get('/', getOrder);
orderRouter.post('/', requireAuth, createOrder);