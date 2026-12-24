// Fills a running copy with the made-up street:
//
//   node scripts/sample.ts            puts it in, onto an empty map
//   node scripts/sample.ts --again    takes the made-up things out first
//   node scripts/sample.ts --clear    only takes them out
//
// Signs in with the password in .dev.vars, on http://127.0.0.1:$PORT (4180 by default).
import { readFileSync } from 'node:fs';
import type { AdminSettings } from '../src/shared/api.ts';

const base = `http://127.0.0.1:${process.env.PORT || 4180}`;
const how = process.argv[2];

const password = /^ADMIN_PASSWORD\s*=\s*(.*)$/m
    .exec(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8'))?.[1]
    ?.trim()
    .replace(/^(["'])(.*)\1$/, '$2');

async function call(method: string, path: string, body?: unknown, cookie = ''): Promise<Response> {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `${method} ${path}: ${res.status}`);
    return res;
}

try {
    if (!password) throw new Error('.dev.vars has no ADMIN_PASSWORD.');
    const cookie = (await call('POST', '/api/admin/session', { password })).headers.getSetCookie()[0]!.split(';')[0]!;
    if (how === '--again' || how === '--clear') await call('DELETE', '/api/admin/sample', undefined, cookie);
    const res = await call(how === '--clear' ? 'GET' : 'POST', how === '--clear' ? '/api/admin/settings' : '/api/admin/sample', undefined, cookie);
    const { sampleVendors, sampleReviews } = (await res.json()) as AdminSettings;
    console.log(`${base}: ${sampleVendors} made-up vendors, ${sampleReviews} reviews.`);
} catch (e) {
    const why = e instanceof Error && e.cause ? 'nothing answers there. Start it with `npm run dev`.' : e instanceof Error ? e.message : String(e);
    console.error(`${base}: ${why}`);
    process.exitCode = 1;
}
