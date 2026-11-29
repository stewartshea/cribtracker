import { describe, it, expect } from 'vitest';
import {
	paginateList, DEFAULT_ACTIVITY_PAGE_SIZE, ACTIVITY_PAGE_SIZE_OPTIONS,
} from './pagination';

const make = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('paginateList', () => {
	it('defaults the page size and offers 20/50/100', () => {
		expect(DEFAULT_ACTIVITY_PAGE_SIZE).toBe(20);
		expect([...ACTIVITY_PAGE_SIZE_OPTIONS]).toEqual([20, 50, 100]);
	});

	it('empty list is page 1 of 1 with no rows', () => {
		const p = paginateList([], 1, 20);
		expect(p.page).toBe(1);
		expect(p.slice).toEqual([]);
		expect(p.start).toBe(0);
		expect(p.end).toBe(0);
		expect(p.loadedPages).toBe(1);
		expect(p.totalPages).toBe(1);
		expect(p.hasPrev).toBe(false);
		expect(p.hasNextLoaded).toBe(false);
	});

	it('a short list (< 20) is a single page', () => {
		const p = paginateList(make(5), 1, 20);
		expect(p.slice).toEqual([1, 2, 3, 4, 5]);
		expect(p.start).toBe(1);
		expect(p.end).toBe(5);
		expect(p.loadedPages).toBe(1);
		expect(p.hasNextLoaded).toBe(false);
	});

	it('an exact multiple of 20 fills the last page', () => {
		const items = make(40);
		const first = paginateList(items, 1, 20);
		expect(first.loadedPages).toBe(2);
		expect(first.hasNextLoaded).toBe(true);
		expect(first.end).toBe(20);

		const last = paginateList(items, 2, 20);
		expect(last.slice).toEqual(make(40).slice(20));
		expect(last.start).toBe(21);
		expect(last.end).toBe(40);
		expect(last.hasNextLoaded).toBe(false);
	});

	it('a middle page reports the right bounds', () => {
		const p = paginateList(make(60), 2, 20);
		expect(p.slice).toEqual(make(60).slice(20, 40));
		expect(p.start).toBe(21);
		expect(p.end).toBe(40);
		expect(p.hasPrev).toBe(true);
		expect(p.hasNextLoaded).toBe(true);
		expect(p.totalPages).toBe(3);
	});

	it('the last partial page ends on the final item', () => {
		const p = paginateList(make(45), 3, 20);
		expect(p.slice).toEqual(make(45).slice(40));
		expect(p.start).toBe(41);
		expect(p.end).toBe(45);
		expect(p.hasNextLoaded).toBe(false);
	});

	it('clamps a page past the end back onto the last real page (e.g. after a delete)', () => {
		// 20 rows, so one loaded page; asking for page 3 must land on page 1.
		const p = paginateList(make(20), 3, 20);
		expect(p.page).toBe(1);
		expect(p.slice).toEqual(make(20));
		expect(p.hasNextLoaded).toBe(false);

		// Deleting down to 40 rows leaves 2 pages; a view parked on page 3
		// lands cleanly on page 2 rather than an empty page 3.
		const shrunk = paginateList(make(40), 3, 20);
		expect(shrunk.page).toBe(2);
		expect(shrunk.start).toBe(21);
		expect(shrunk.end).toBe(40);
	});

	it('counts server pages the rows have not reached yet via displayTotal', () => {
		const p = paginateList(make(20), 1, 20, 95);
		expect(p.page).toBe(1);
		expect(p.loadedPages).toBe(1);
		expect(p.totalPages).toBe(5); // ceil(95/20)
		expect(p.hasNextLoaded).toBe(false); // nothing further is loaded locally
	});

	it('never reports fewer total pages than are loaded', () => {
		// A stale/lower displayTotal cannot hide rows already in hand.
		const p = paginateList(make(60), 1, 20, 10);
		expect(p.totalPages).toBe(3);
	});

	it('falls back to the default for an invalid or zero page size', () => {
		for (const bad of [0, -5, NaN, 2.5]) {
			const p = paginateList(make(30), 1, bad);
			expect(p.pageSize).toBe(DEFAULT_ACTIVITY_PAGE_SIZE);
			expect(p.loadedPages).toBe(2);
		}
	});

	it('treats an invalid page number as page 1', () => {
		expect(paginateList(make(30), 0, 20).page).toBe(1);
		expect(paginateList(make(30), -3, 20).page).toBe(1);
		expect(paginateList(make(30), NaN, 20).page).toBe(1);
	});
});
