import z from "zod";

export const orderSchema = z.object({
    market_id: z.number().positive().int(),
    side: z.enum(['yes', 'no']),
    order_type: z.enum(['buy', 'sell']),
    quantity: z.number().positive().int(),
    price: z.number().min(1).max(99).int()
})

// optional header on POST /orders; header names arrive lowercased
export const idempotencyHeaderSchema = z.object({
    'idempotency-key': z.string().trim().min(1).max(255).optional()
})

export const orderIdParamsSchema = z.object({
    id: z.coerce.number().int().positive()
})

const ORDER_STATUSES = ['open', 'partially_filled', 'filled', 'cancelled'];

// Query strings arrive as text, so numbers are coerced. status takes one
// value or a comma-separated list, e.g. ?status=open,partially_filled
export const listOrdersSchema = z.object({
    market_id: z.coerce.number().int().positive().optional(),
    status: z.string()
        .transform((value) => value.split(','))
        .pipe(z.array(z.enum(ORDER_STATUSES)).min(1))
        .optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100)
})
