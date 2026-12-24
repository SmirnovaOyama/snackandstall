export interface Env {
    DB: D1Database;
    ASSETS: Fetcher;
    /** Count tries at the password, and reviews written, by address (wrangler.jsonc). Absent in setups without them. */
    LOGIN_LIMITER?: RateLimit;
    REVIEW_LIMITER?: RateLimit;
    /** The admin's password. Set with `wrangler secret put ADMIN_PASSWORD`, or in .dev.vars locally. */
    ADMIN_PASSWORD?: string;
    /** Signs session cookies, together with the password. Optional; changing either signs everyone out. */
    SESSION_SECRET?: string;
}
