import { checkInvariants } from "../db/invariants.js";

// GET /api/v1/admin/reconcile (admin): runs every invariant check and reports
// pass or fail for each, with the rows that break it. Always 200: a failing
// check is a finding in the report, not a failed request.
export const reconcile = async (req, res) => {
    try {
        const checks = await checkInvariants();
        return res.status(200).json({
            ok: checks.every((check) => check.ok),
            checked_at: new Date().toISOString(),
            checks
        })
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
}
