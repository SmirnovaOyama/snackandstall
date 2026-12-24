// Every call the page makes to the Worker, typed (shared/api.ts).
import type {
    AdminMap,
    AdminReviewPage,
    AdminSettings,
    AdminVendor,
    ApiError,
    ReviewInput,
    ReviewPage,
    ReviewResult,
    Session,
    Street,
    VendorInput,
} from '../shared/api.ts';
import type { MapDoc } from '../shared/map.ts';

/** A refusal: `message` is a sentence for the reader, `field` what it's about. */
export class Refused extends Error {
    status: number;
    field: string | undefined;
    constructor(status: number, message: string, field?: string) {
        super(message);
        this.status = status;
        this.field = field;
    }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
        res = await fetch(path, {
            method,
            credentials: 'same-origin',
            headers: body === undefined ? {} : { 'content-type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        throw new Refused(0, '连接不上服务器，请检查网络后再试一次。');
    }
    const data = (await res.json().catch(() => null)) as (T & Partial<ApiError>) | null;
    if (!res.ok || data === null) throw new Refused(res.status, data?.error ?? '服务器没有正常回答，请稍后再试。', data?.field);
    return data;
}

export const api = {
    street: () => call<Street>('GET', '/api/street'),
    reviews: (vendor: number, before?: number) => call<ReviewPage>('GET', `/api/vendors/${vendor}/reviews${before ? `?before=${before}` : ''}`),
    /** Writes this visitor's review of a vendor, or changes the one they wrote. */
    saveReview: (vendor: number, review: ReviewInput) => call<ReviewResult>('PUT', `/api/vendors/${vendor}/review`, review),
    deleteReview: (vendor: number) => call<ReviewResult>('DELETE', `/api/vendors/${vendor}/review`),

    session: () => call<Session>('GET', '/api/admin/session'),
    signIn: (password: string) => call<Session>('POST', '/api/admin/session', { password }),
    signOut: () => call<Session>('DELETE', '/api/admin/session'),

    map: () => call<AdminMap>('GET', '/api/admin/map'),
    /** 409 when someone saved in between: `rev` is the one last read. */
    saveMap: (draft: MapDoc, rev: number) => call<AdminMap>('PUT', '/api/admin/map', { draft, rev }),
    publishMap: (rev: number) => call<AdminMap>('POST', '/api/admin/map/publish', { rev }),
    /** Puts the draft back to what readers see. */
    revertMap: (rev: number) => call<AdminMap>('POST', '/api/admin/map/revert', { rev }),

    vendors: () => call<AdminVendor[]>('GET', '/api/admin/vendors'),
    addVendors: (vendors: VendorInput[]) => call<AdminVendor[]>('POST', '/api/admin/vendors', { vendors }),
    saveVendor: (id: number, vendor: VendorInput) => call<AdminVendor>('PUT', `/api/admin/vendors/${id}`, vendor),
    deleteVendor: (id: number) => call<{ deleted: number }>('DELETE', `/api/admin/vendors/${id}`),

    allReviews: (before?: number) => call<AdminReviewPage>('GET', `/api/admin/reviews${before ? `?before=${before}` : ''}`),
    hideReview: (id: number, hidden: boolean) => call<{ id: number; hidden: boolean }>('PUT', `/api/admin/reviews/${id}`, { hidden }),

    settings: () => call<AdminSettings>('GET', '/api/admin/settings'),
    saveSettings: (s: { title: string }) => call<AdminSettings>('PUT', '/api/admin/settings', s),
    /** Puts the made-up street in (only onto an empty map), and takes every made-up thing out again. */
    addSample: () => call<AdminSettings>('POST', '/api/admin/sample'),
    clearSample: () => call<AdminSettings>('DELETE', '/api/admin/sample'),
};
