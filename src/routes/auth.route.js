import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { signIn, signUp } from "../controller/auth.controller.js";

export const authRouter = Router();

authRouter.post('/signup', signUp);
authRouter.post('/signin', signIn);