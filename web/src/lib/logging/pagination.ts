// src/lib/logging/pagination.ts — pure client-side paging for the activities
// feed. The feed merges nine record types into one chronological list, so the
// page you look at is a slice of *loaded rows*; the server's own limit/offset
// still decides what has been loaded (see stores/trackingLists.ts).
//
// Kept pure and free of any Svelte import so the clamping rules — the fiddly
// part — can be unit-tested without a component: paging backward when a record
// is deleted, telling "next page is already loaded" from "the server has more",
// and keeping the count honest when a filtered slice has no exact server total.

/** The page size a fresh activities list opens on (issue #106). */
export const DEFAULT_ACTIVITY_PAGE_SIZE = 20;

/** The page sizes the "Per page" picker offers. */
export const ACTIVITY_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

export interface Pagination<T> {
	/** 1-based page, clamped to `[1, loadedPages]`. */
	page: number;
	/** The page size actually used (validated positive integer). */
	pageSize: number;
	/** The rows for this page. */
	slice: T[];
	/** 1-based index of the first row on this page (0 when there are no rows). */
	start: number;
	/** 1-based index of the last row on this page (0 when there are no rows). */
	end: number;
	/** Pages that exist in the loaded rows. */
	loadedPages: number;
	/** Pages the server total implies, never fewer than `loadedPages`. */
	totalPages: number;
	hasPrev: boolean;
	hasNextLoaded: boolean;
}

function normalisePageSize(pageSize: number): number {
	return Number.isInteger(pageSize) && pageSize > 0 ? pageSize : DEFAULT_ACTIVITY_PAGE_SIZE;
}

/**
 * Slice `items` into a page, clamped so a shrink (e.g. deleting the last row on
 * page 2) lands on a real page rather than an empty one.
 *
 * `displayTotal` is the honest total the list claims to have ("Showing X of Y").
 * It can exceed `items.length` when the server holds rows not yet fetched, which
 * is what makes `totalPages` report pages `Next` can still reach over the wire.
 */
export function paginateList<T>(
	items: T[],
	page: number,
	pageSize: number,
	displayTotal?: number,
): Pagination<T> {
	const size = normalisePageSize(pageSize);
	const loadedPages = Math.max(1, Math.ceil(items.length / size));
	const totalPages = Math.max(loadedPages, Math.ceil((displayTotal ?? items.length) / size));

	const rawPage = Number.isFinite(page) ? Math.floor(page) : 1;
	const clampedPage = Math.min(Math.max(1, rawPage), loadedPages);

	const offset = (clampedPage - 1) * size;
	const slice = items.slice(offset, offset + size);
	const start = items.length === 0 ? 0 : offset + 1;
	const end = items.length === 0 ? 0 : Math.min(offset + size, items.length);

	return {
		page: clampedPage,
		pageSize: size,
		slice,
		start,
		end,
		loadedPages,
		totalPages,
		hasPrev: clampedPage > 1,
		hasNextLoaded: clampedPage < loadedPages,
	};
}
