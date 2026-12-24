import type { ApiError } from '../src/shared/api.ts';

/** A refusal: `message` is a sentence for the reader, `field` what it's about. */
export class HttpError extends Error {
    status: number;
    field: string | undefined;
    constructor(status: number, message: string, field?: string) {
        super(message);
        this.status = status;
        this.field = field;
    }
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
    });
export const refusal = (e: HttpError): Response => json({ error: e.message, field: e.field } satisfies ApiError, e.status);

/** The body as an object. Reading stops as soon as it runs past `max` bytes. */
export async function readBody(request: Request, max: number): Promise<Record<string, unknown>> {
    const tooLarge = () => new HttpError(413, '提交的内容太大了。');
    if (Number(request.headers.get('content-length')) > max) throw tooLarge();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of request.body ?? []) {
        size += chunk.byteLength;
        if (size > max) throw tooLarge();
        chunks.push(chunk);
    }
    let body: unknown;
    try {
        body = JSON.parse(await new Blob(chunks).text());
    } catch {
        throw new HttpError(400, '提交的内容无法读取。');
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, '提交的内容无法读取。');
    return body as Record<string, unknown>;
}

// ── fields ───────────────────────────────────────────────────────────────

/** Control characters, and marks that are invisible or turn text around. A joiner between emoji stays. */
const UNSEEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

function text(v: unknown, field: string, what: string, max: number, tidy: (s: string) => string): string {
    if (typeof (v ?? '') !== 'string') throw new HttpError(400, `${what}无法读取。`, field);
    const s = tidy((v ?? '') as string).trim();
    if ([...s].length > max) throw new HttpError(400, `${what}最多 ${max} 个字。`, field);
    return s;
}
/** Text on one line. `what` begins the sentence when it is too long. */
export const line = (v: unknown, field: string, what: string, max: number): string =>
    text(v, field, what, max, s => s.replace(/[\t\r\n]/g, ' ').replace(UNSEEN, '').replace(/\s+/g, ' '));
/** Text that may run over several lines, with one empty line between them at most. */
export const prose = (v: unknown, field: string, what: string, max: number): string =>
    text(v, field, what, max, s => s.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(UNSEEN, '').replace(/ +$/gm, '').replace(/\n{3,}/g, '\n\n'));

export const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
