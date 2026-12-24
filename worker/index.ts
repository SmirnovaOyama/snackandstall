// The Worker behind the page. The built page itself is served as it is, and
// wrangler.jsonc sends only /api/* here:
//
//   /api/street, /api/vendors/:id/…   what readers see, and their reviews
//   /api/admin/…                      the back office, behind one password
//
// Every address answers what src/lib/api.ts says it does.
import type { Session } from '../src/shared/api.ts';
import { addressOf, checkPassword, clearCookie, isSignedIn, newVisitor, sameOrigin, sessionCookie, visitorCookie, visitorOf } from './auth.ts';
import type { Env } from './env.ts';
import { HttpError, json, readBody, refusal, whole } from './http.ts';
import { publishMap, readMap, revertMap, saveMap } from './map.ts';
import { allReviews, deleteReview, hideReview, readReview, reviewPage, saveReview } from './reviews.ts';
import { addSample, clearSample } from './sample.ts';
import { readSettings, readStreet, saveSettings } from './street.ts';
import { addVendors, deleteVendor, listVendors, readVendor, readVendors, saveVendor } from './vendors.ts';

/** The most a request may hold, in bytes. A row of the database holds two million, and the map keeps three copies in one. */
const MAX = { small: 2_000, review: 10_000, vendor: 40_000, vendors: 1_000_000, map: 600_000 };

/** The number in the path where the pattern says :id, or null when the path isn't like it. */
const idIn = (path: string, pattern: string): number | null => {
    const [before, after] = pattern.split(':id') as [string, string];
    const id = path.startsWith(before) && path.endsWith(after) ? path.slice(before.length, path.length - after.length) : '';
    return /^[1-9]\d{0,14}$/.test(id) ? Number(id) : null;
};
const beforeIn = (url: URL): number | null => {
    const v = url.searchParams.get('before');
    return v !== null && /^[1-9]\d{0,14}$/.test(v) ? Number(v) : null;
};
const revOf = (b: Record<string, unknown>): number => {
    if (!whole(b.rev, 0, Number.MAX_SAFE_INTEGER)) throw new HttpError(400, '缺少地图的版本号，请重新载入页面。', 'rev');
    return b.rev;
};

async function open(request: Request, env: Env, url: URL, path: string): Promise<Response | null> {
    const method = request.method;
    if (path === '/api/street' && method === 'GET') return json(await readStreet(env.DB));

    let id = idIn(path, '/api/vendors/:id/reviews');
    if (id && method === 'GET') return json(await reviewPage(env.DB, id, beforeIn(url), visitorOf(request)));

    id = idIn(path, '/api/vendors/:id/review');
    if (id && method === 'PUT') {
        const review = readReview(await readBody(request, MAX.review));
        if (env.REVIEW_LIMITER && !(await env.REVIEW_LIMITER.limit({ key: addressOf(request) })).success)
            throw new HttpError(429, '提交得太频繁了，请过一分钟再试。');
        const known = visitorOf(request);
        const visitor = known ?? newVisitor();
        return json(await saveReview(env.DB, id, visitor, review, Date.now()), 200, known ? {} : { 'set-cookie': visitorCookie(visitor, url) });
    }
    if (id && method === 'DELETE') return json(await deleteReview(env.DB, id, visitorOf(request)));
    return null;
}

async function session(request: Request, env: Env, url: URL): Promise<Response | null> {
    const configured = Boolean(env.ADMIN_PASSWORD);
    const answer = (signedIn: boolean, cookie?: string) => json({ signedIn, configured } satisfies Session, 200, cookie ? { 'set-cookie': cookie } : {});
    if (request.method === 'GET') return answer(await isSignedIn(request, env));
    if (request.method === 'DELETE') return answer(false, clearCookie(url));
    if (request.method !== 'POST') return null;

    const { password } = await readBody(request, MAX.small);
    if (!configured) throw new HttpError(503, '还没有设置管理密码。');
    // A handful of tries a minute from one address, however many are sent at once.
    if (env.LOGIN_LIMITER && !(await env.LOGIN_LIMITER.limit({ key: addressOf(request) })).success)
        throw new HttpError(429, '尝试的次数太多了，请过一分钟再试。', 'password');
    if (typeof password !== 'string' || !(await checkPassword(password, env))) {
        // A pause makes guessing slow.
        await new Promise(r => setTimeout(r, 800));
        throw new HttpError(401, '密码不对。', 'password');
    }
    return answer(true, await sessionCookie(env, url));
}

async function admin(request: Request, env: Env, url: URL, path: string): Promise<Response | null> {
    const db = env.DB;
    const now = Date.now();
    const at = `${request.method} ${path}`;
    switch (at) {
        case 'GET /api/admin/map':
            return json(await readMap(db));
        case 'PUT /api/admin/map': {
            const b = await readBody(request, MAX.map);
            return json(await saveMap(db, b.draft, revOf(b), now));
        }
        case 'POST /api/admin/map/publish':
            return json(await publishMap(db, revOf(await readBody(request, MAX.small)), now));
        case 'POST /api/admin/map/revert':
            return json(await revertMap(db, revOf(await readBody(request, MAX.small)), now));

        case 'GET /api/admin/vendors':
            return json(await listVendors(db));
        case 'POST /api/admin/vendors':
            return json(await addVendors(db, readVendors((await readBody(request, MAX.vendors)).vendors), now), 201);

        case 'GET /api/admin/reviews':
            return json(await allReviews(db, beforeIn(url)));

        case 'GET /api/admin/settings':
            return json(await readSettings(db));
        case 'PUT /api/admin/settings':
            return json(await saveSettings(db, await readBody(request, MAX.small)));
        case 'POST /api/admin/sample':
            await addSample(db, now);
            return json(await readSettings(db), 201);
        case 'DELETE /api/admin/sample':
            await clearSample(db);
            return json(await readSettings(db));
    }
    let id = idIn(path, '/api/admin/vendors/:id');
    if (id && request.method === 'PUT') return json(await saveVendor(db, id, readVendor(await readBody(request, MAX.vendor)), now));
    if (id && request.method === 'DELETE') {
        await deleteVendor(db, id);
        return json({ deleted: id });
    }
    id = idIn(path, '/api/admin/reviews/:id');
    if (id && request.method === 'PUT') return json(await hideReview(db, id, (await readBody(request, MAX.small)).hidden));
    return null;
}

async function api(request: Request, env: Env, url: URL): Promise<Response> {
    const path = url.pathname.replace(/\/+$/, '');
    if (request.method !== 'GET' && !sameOrigin(request, url)) throw new HttpError(403, '只能在本站的页面上修改。');
    let answer: Response | null;
    if (path === '/api/admin/session') answer = await session(request, env, url);
    else if (path.startsWith('/api/admin/')) {
        if (!(await isSignedIn(request, env))) throw new HttpError(401, '请先登录。');
        answer = await admin(request, env, url, path);
    } else answer = await open(request, env, url, path);
    if (!answer) throw new HttpError(404, '这个地址上没有内容。');
    return answer;
}

export default {
    async fetch(request, env): Promise<Response> {
        const url = new URL(request.url);
        if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
        try {
            return await api(request, env, url);
        } catch (e) {
            if (e instanceof HttpError) return refusal(e);
            console.error(e);
            return refusal(new HttpError(500, '服务器出错了，请稍后再试。'));
        }
    },
} satisfies ExportedHandler<Env>;
