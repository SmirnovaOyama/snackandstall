// What wrangler.jsonc says, for the Vite plugin, which reads only this file.
// `wrangler d1 migrations apply` still reads wrangler.jsonc: keep the two alike.
import { bindings, defineConfig } from '@cloudflare/config/public';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig({
    worker: {
        name: 'snackandstall',
        entrypoint,
        compatibilityDate: '2026-11-10',
        assets: { notFoundHandling: 'single-page-application', runWorkerFirst: ['/api/*'] },
        env: {
            ASSETS: bindings.assets(),
            DB: bindings.d1({ name: 'snackandstall', id: '00000000-0000-0000-0000-000000000000' }),
            LOGIN_LIMITER: bindings.rateLimit({ namespace: '4101', simple: { limit: 5, period: 60 } }),
            REVIEW_LIMITER: bindings.rateLimit({ namespace: '4102', simple: { limit: 10, period: 60 } }),
            ADMIN_PASSWORD: bindings.secret(),
            SESSION_SECRET: bindings.secret(),
        },
        observability: { enabled: true },
    },
});
