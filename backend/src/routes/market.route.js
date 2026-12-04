import { Router } from "express";
import { adminCheck, requireAuth } from "../middleware/auth";
import { createMarket, getMarkets, splitContracts } from "../controller/market.controller";

export const marketRouter = Router();

marketRouter.get('/', getMarkets);
marketRouter.post('/', requireAuth, adminCheck, createMarket);
marketRouter.post('/split', requireAuth, splitContracts);