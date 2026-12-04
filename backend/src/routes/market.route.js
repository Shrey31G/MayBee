import { Router } from "express";
import { adminCheck, requireAuth } from "../middleware/auth.js";
import {
    createMarket,
    getMarket,
    getMarkets,
    getOrderBook,
    getTrades,
    mergeContracts,
    resolveMarket,
    splitContracts
} from "../controller/market.controller.js";

export const marketRouter = Router();

// public reads
marketRouter.get('/', getMarkets);
marketRouter.get('/:id', getMarket);
marketRouter.get('/:id/orderbook', getOrderBook);
marketRouter.get('/:id/trades', getTrades);

// signed-in users
marketRouter.post('/:id/split', requireAuth, splitContracts);
marketRouter.post('/:id/merge', requireAuth, mergeContracts);

// admin
marketRouter.post('/', requireAuth, adminCheck, createMarket);
marketRouter.post('/:id/resolve', requireAuth, adminCheck, resolveMarket);
