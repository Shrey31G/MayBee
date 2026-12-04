// The 400 response for a failed Zod parse, in the same shape every endpoint
// uses: { error: "Validation failed", details: [{ field, error }] }
export const validationFailed = (res, zodError) =>
    res.status(400).json({
        error: "Validation failed",
        details: zodError.issues.map((issue) => ({
            field: issue.path.join(', '),
            error: issue.message
        }))
    });
