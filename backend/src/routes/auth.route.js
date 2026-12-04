import { Router } from "express";
import { signIn, signUp } from "../controller/auth.controller.js";
import { rateLimit } from "../middleware/rateLimit.js";

export const authRouter = Router();

// per IP: slows down scripted signups and password guessing from one machine
const authLimiter = rateLimit({ windowMs: 60 * 1000, max: 20 });

// per account: stops slow guessing against one email from many IPs
const signinEmailLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    key: (req) => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : undefined,
    message: "Too many sign-in attempts for this account, please try again later"
});

authRouter.post('/signup', authLimiter, signUp);
authRouter.post('/signin', authLimiter, signinEmailLimiter, signIn);
