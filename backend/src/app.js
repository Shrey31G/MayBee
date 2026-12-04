import express from 'express';
import { authRouter } from './routes/auth.route.js';
import { userRouter } from './routes/user.route.js';
import { marketRouter } from './routes/market.route.js';
import { orderRouter } from './routes/order.route.js';
import { adminRouter } from './routes/admin.route.js';

const app = express();

app.use(express.json());

// request log (off in tests, where it would print hundreds of lines)
if (process.env.NODE_ENV !== 'test') {
    app.use('/', (req, res, next) => {
        console.log(`METHOD: ${req.method}  REQUESTED: ${req.originalUrl} `)
        next();
    })
}

app.get('/health', (req, res) => {
    res.status(200).json({
        message: 'OK'
    })
})

// routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/user', userRouter);
app.use('/api/v1/markets', marketRouter);
app.use('/api/v1/orders', orderRouter);
app.use('/api/v1/admin', adminRouter);

app.use((req, res) => {
    return res.status(404).json({
        error: "Route not found"
    })
})

// Every error leaves the API as JSON shaped { error, details? }.
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({
            error: "Invalid input"
        })
    }
    if (err.type === 'entity.too.large') {
        return res.status(413).json({
            error: "Request body too large"
        })
    }
    console.error(err);

    return res.status(500).json({
        error: "Internal server error"
    })
})

export { app };