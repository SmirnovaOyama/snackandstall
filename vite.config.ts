import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// STATE_DIR and PORT let a second copy run beside the first, with a database, a cache and a lock of its own.
const state = process.env.STATE_DIR;
// Where `wrangler d1 migrations apply --local` makes the tables: the plugin would look elsewhere by itself.
const data = { path: state ?? '.wrangler/state' };
const port = Number(process.env.PORT) || 4180;

export default defineConfig({
    ...(state ? { cacheDir: `${state}/vite` } : {}),
    plugins: [react(), tailwindcss(), cloudflare({ types: { generate: false }, persistState: data })],
    server: { port, strictPort: true, host: '127.0.0.1' },
    preview: { port, strictPort: true, host: '127.0.0.1' },
});
