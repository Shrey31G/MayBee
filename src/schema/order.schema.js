import z from "zod";


// okay so here im assuming user id comes for req.user and should we get the market id like from the url ? likehttps://www.binance.com/en-IN/trade/BTC_USDT or like just have it normally done by the input cuz currently our route is /api/v1/orders other wise it should have been /api/v1/market1/orders on click the request is send from the form , also should we have the price in cents or in dollars? like 0.1 to 0.99 or 1 to 99, also in schema we don't have remaining quantity as default 0 , what should i do like when isnerting the tranx makes sure order is only inserted not filled as soon as insert trxn completes the order fill can do its work 
export const orderSchema = z.object({
    market_id: z.number().positive().int(),
    side: z.enum(['yes', 'no']),
    order_type: z.enum(['buy', 'sell']),
    quantity: z.number().positive().int(),
    price: z.number().min(1).max(99).int()
})

