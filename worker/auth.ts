// Two cookies, both out of reach of scripts. The admin's holds an expiry time and
// an HMAC of it, so nothing is stored about sessions. A visitor's is a random id,
// given with their first review, by which they can change or delete it later.
import type { Env } from './env.ts';

const SESSION = 'gate_session';
const SESSION_MS = 30 * 24 * 3_600_000;
const VISITOR = 'gate_visitor';
/** As long as browsers keep a cookie. */
const VISITOR_S = 400 * 24 * 3600;
const text = new TextEncoder();

const b64url = (bytes: Uint8Array): string =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function fromB64url(s: string): Uint8Array<ArrayBuffer> | null {
    try {
        return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    } catch {
        return null;
    }
}

const cookieIn = (request: Request, name: string): string | undefined =>
    (request.headers.get('cookie') ?? '')
        .split(/;\s*/)
        .find(c => c.startsWith(`${name}=`))
        ?.slice(name.length + 1);
const attributes = (url: URL): string => `Path=/; HttpOnly; SameSite=Strict${url.protocol === 'https:' ? '; Secure' : ''}`;

// ── the admin ────────────────────────────────────────────────────────────

/** Made of the secret and the password, so that changing either signs everyone out. */
function key(env: Env): Promise<CryptoKey> {
    const secret = `session:${env.SESSION_SECRET ?? ''}:${env.ADMIN_PASSWORD ?? ''}`;
    return crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function checkPassword(given: string, env: Env): Promise<boolean> {
    if (!env.ADMIN_PASSWORD) return false;
    // Hash both, so the comparison is between equal lengths and takes the same time whatever was typed.
    const [a, b] = await Promise.all([
        crypto.subtle.digest('SHA-256', text.encode(given)),
        crypto.subtle.digest('SHA-256', text.encode(env.ADMIN_PASSWORD)),
    ]);
    return crypto.subtle.timingSafeEqual(a, b);
}

export async function sessionCookie(env: Env, url: URL): Promise<string> {
    const expires = String(Date.now() + SESSION_MS);
    const sig = b64url(new Uint8Array(await crypto.subtle.sign('HMAC', await key(env), text.encode(expires))));
    return `${SESSION}=${expires}.${sig}; Max-Age=${SESSION_MS / 1000}; ${attributes(url)}`;
}
export const clearCookie = (url: URL): string => `${SESSION}=; Max-Age=0; ${attributes(url)}`;

export async function isSignedIn(request: Request, env: Env): Promise<boolean> {
    if (!env.ADMIN_PASSWORD) return false;
    const [expires = '', sig = ''] = (cookieIn(request, SESSION) ?? '').split('.');
    if (!/^\d+$/.test(expires) || Number(expires) < Date.now()) return false;
    const bytes = fromB64url(sig);
    return bytes !== null && crypto.subtle.verify('HMAC', await key(env), bytes, text.encode(expires));
}

// ── visitors ─────────────────────────────────────────────────────────────

/** The id in the visitor's cookie, or null when they have none yet. */
export function visitorOf(request: Request): string | null {
    const id = cookieIn(request, VISITOR);
    return id && /^[\w-]{22}$/.test(id) ? id : null;
}
export const newVisitor = (): string => b64url(crypto.getRandomValues(new Uint8Array(16)));
export const visitorCookie = (id: string, url: URL): string => `${VISITOR}=${id}; Max-Age=${VISITOR_S}; ${attributes(url)}`;

// ── both ─────────────────────────────────────────────────────────────────

/**
 * The cookies are SameSite=Strict, which already keeps other sites from using
 * them. As a second lock, a change must come from a page on this same origin.
 */
export function sameOrigin(request: Request, url: URL): boolean {
    const origin = request.headers.get('origin');
    return origin === null || origin === url.origin;
}
/** Whose tries a limiter counts. */
export const addressOf = (request: Request): string => request.headers.get('cf-connecting-ip') ?? 'unknown';
