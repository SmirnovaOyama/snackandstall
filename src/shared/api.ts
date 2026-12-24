// What the page and the Worker say to each other. Money is in fen, scores are in
// halves (2 is 1.0, 10 is 5.0), times are milliseconds since 1970.
import type { KindId } from './kinds.ts';
import type { MapDoc } from './map.ts';
import type { Hours } from './time.ts';

export interface Dish {
    /** Kept when a dish is renamed, so the reviews that named it still do. */
    id: string;
    name: string;
    price: number | null;
}
export interface Vendor extends Hours {
    id: number;
    name: string;
    kind: KindId;
    intro: string;
    dishes: Dish[];
    /** Made up, to show the page before there are real stalls. */
    sample: boolean;
}
/** What the reviews add up to. */
export interface Tally {
    /** The mean, 1 to 5; null while nobody has scored it. */
    score: number | null;
    count: number;
    /** How many gave each score, 1.0 to 5.0 by halves: nine numbers. */
    spread: number[];
    /** The mean of what people spent, in fen. */
    spent: number | null;
    /** How many recommended each dish, by its id. */
    liked: Record<string, number>;
}
export type StreetVendor = Vendor & Tally;
/** GET /api/street: everything the public page opens with. Only vendors who stand somewhere on the published map. */
export interface Street {
    title: string;
    /** Whether any of what's shown is made up. */
    sample: boolean;
    publishedAt: number | null;
    map: MapDoc;
    vendors: StreetVendor[];
}

export interface ReviewInput {
    score: number;
    spent: number | null;
    dishes: string[];
    name: string;
    body: string;
}
export interface Review extends ReviewInput {
    id: number;
    vendorId: number;
    createdAt: number;
    updatedAt: number;
    mine: boolean;
    sample: boolean;
}
/** GET /api/vendors/:id/reviews?before=: newest first, 20 at a time; `mine` comes with the first page only. */
export interface ReviewPage {
    reviews: Review[];
    mine: Review | null;
    /** Pass as `before` for the next page; null at the end. */
    next: number | null;
}
/** What PUT and DELETE /api/vendors/:id/review answer with. */
export interface ReviewResult {
    review: Review | null;
    tally: Tally;
}

// ── the admin ────────────────────────────────────────────────────────────

export interface Session {
    signedIn: boolean;
    /** Whether a password is set at all. */
    configured: boolean;
}
export interface AdminVendor extends Vendor {
    /** Only ever sent to the admin. */
    contact: string;
    note: string;
    updatedAt: number;
    count: number;
    score: number | null;
}
export type VendorInput = Omit<AdminVendor, 'id' | 'sample' | 'updatedAt' | 'count' | 'score'>;
/** GET /api/admin/map. */
export interface AdminMap {
    draft: MapDoc;
    /** Goes up with every save; send it back with the next one. */
    rev: number;
    savedAt: number | null;
    publishedAt: number | null;
    /** Whether the draft differs from what readers see. */
    changed: boolean;
}
export interface AdminReview extends Omit<Review, 'mine'> {
    vendorName: string;
    hidden: boolean;
}
export interface AdminReviewPage {
    reviews: AdminReview[];
    next: number | null;
}
export interface AdminSettings {
    title: string;
    /** How many made-up vendors and reviews there are. */
    sampleVendors: number;
    sampleReviews: number;
}
/** Every refusal: a sentence in Chinese for the reader, and the field it's about. */
export interface ApiError {
    error: string;
    field?: string;
}
