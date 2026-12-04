import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { onrampMoney, userProfile, userTransactions } from "../controller/user.controller";

export const userRouter = Router();

userRouter.post('/onramp', requireAuth, onrampMoney);
userRouter.get('/profile', requireAuth, userProfile);
userRouter.get('/transactions', requireAuth, userTransactions);