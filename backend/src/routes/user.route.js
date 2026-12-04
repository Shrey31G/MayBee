import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { onrampMoney, userProfile, userTransactions } from "../controller/user.controller.js";

export const userRouter = Router();

userRouter.post('/onramp', requireAuth, onrampMoney);
userRouter.get('/profile', requireAuth, userProfile);
userRouter.get('/transactions', requireAuth, userTransactions);