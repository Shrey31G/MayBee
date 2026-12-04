import z from "zod";

export const onrampSchema = z.object({
    amount: z.number().positive().max(10_00_000).int()
})

export const listFillsSchema = z.object({
    market_id: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100)
})
