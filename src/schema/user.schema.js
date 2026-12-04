import z from "zod";

export const onrampSchema = z.object({
    amount: z.number().positive().max(10_00_000).int()
})