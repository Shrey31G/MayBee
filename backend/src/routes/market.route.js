import { Router } from "express";
import { adminCheck, requireAuth } from "../middleware/auth.js";
import {
    createMarket,
    getCategories,
    getMarket,
    getMarkets,
    getOrderBook,
    getTrades,
    mergeContracts,
    resolveMarket,
    splitContracts
} from "../controller/market.controller.js";
import { retryOnConflict } from "../utils/retry.js";

export const marketRouter = Router();

// public reads
marketRouter.get('/', getMarkets);
marketRouter.get('/categories', getCategories); // before /:id, which would read "categories" as an id
marketRouter.get('/:id', getMarket);
marketRouter.get('/:id/orderbook', getOrderBook);
marketRouter.get('/:id/trades', getTrades);

// signed-in users (writes that lock a market are retried on deadlock)
marketRouter.post('/:id/split', requireAuth, retryOnConflict(splitContracts));
marketRouter.post('/:id/merge', requireAuth, retryOnConflict(mergeContracts));

// admin
marketRouter.post('/', requireAuth, adminCheck, createMarket);
marketRouter.post('/:id/resolve', requireAuth, adminCheck, retryOnConflict(resolveMarket));
