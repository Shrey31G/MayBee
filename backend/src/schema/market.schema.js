import z from "zod";

export const createMarketSchema = z.object({
    title: z.string().trim().min(8, 'Title must be atleast 8 character').max(100, 'Title cannot exceed more than 100 characters'),
    expiry: z.coerce.date().refine((d) => d > new Date(), 'Expiry must be in future')
})

// :id in the URL arrives as text
export const marketIdParamsSchema = z.object({
    id: z.coerce.number().int().positive()
})

// split and merge: the market comes from the URL, the quantity from the body
export const quantitySchema = z.object({
    quantity: z.number().positive().int(),
})

export const resolveSchema = z.object({
    outcome: z.enum(['yes', 'no'])
})

export const listMarketsSchema = z.object({
    status: z.enum(['open', 'expired', 'resolved']).optional()
})

export const tradesQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(500).default(100)
})
