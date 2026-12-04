import z from "zod";

export const createMarketSchema = z.object({
    title: z.string().trim().min(8, 'Title must be atleast 8 character').max(100, 'Title cannot exceed more than 100 characters'),
    expiry: z.coerce.date().refine((d) => d > new Date(), 'Expiry must be in future')
})

export const splitSchema = z.object({
    market_id: z.number().positive().int(),
    quantity: z.number().positive().int(),
})