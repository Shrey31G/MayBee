import { Router } from "express";
import { adminCheck, requireAuth } from "../middleware/auth.js";
import { createMarket, getMarkets, splitContracts } from "../controller/market.controller.js";

export const marketRouter = Router();

marketRouter.get('/', getMarkets);
marketRouter.post('/', requireAuth, adminCheck, createMarket);
marketRouter.post('/split', requireAuth, splitContracts);