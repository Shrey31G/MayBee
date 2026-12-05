import z from "zod";

// Every category a market can carry (the same list as the CHECK in migration
// 003), with the label people see. "Trending" is not one: it's a sort.
export const MARKET_CATEGORIES = {
    'elections': 'Elections',
    'politics': 'Politics',
    'sports': 'Sports',
    'culture': 'Culture',
    'crypto': 'Crypto',
    'commodities': 'Commodities',
    'weather': 'Weather',
    'economics': 'Economics',
    'mentions': 'Mentions',
    'finance': 'Finance',
    'companies': 'Companies',
    'tech-science': 'Tech & Science',
};
const CATEGORY_SLUGS = Object.keys(MARKET_CATEGORIES);

export const createMarketSchema = z.object({
    title: z.string().trim().min(8, 'Title must be atleast 8 character').max(100, 'Title cannot exceed more than 100 characters'),
    expiry: z.coerce.date().refine((d) => d > new Date(), 'Expiry must be in future'),
    // one to three, each listed once
    categories: z.array(z.enum(CATEGORY_SLUGS, { error: 'Pick categories from the list' }), { error: 'Pick one to three categories' })
        .transform((list) => [...new Set(list)])
        .pipe(z.array(z.string()).min(1, 'Pick at least one category').max(3, 'Pick at most three categories'))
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

// sort=trending orders by contracts traded in the last 7 days
export const listMarketsSchema = z.object({
    status: z.enum(['open', 'expired', 'resolved']).optional(),
    category: z.enum(CATEGORY_SLUGS).optional(),
    sort: z.enum(['newest', 'trending']).default('newest')
})

export const tradesQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(500).default(100)
})
