// feed-estimate.test.ts
//
// The estimate behind issue #100: a breast feed with no logged amount may be
// replaced by the family's usual amount so reports can show a daily intake.
// The rule is pure and small, and the ways it can lie are specific — an estimate
// standing in over a measurement, a pump counted as a feed, a side charged
// twice — so each is pinned here.
import { describe, it, expect } from 'vitest';
import { estimateBreastOz, type BreastFeedDefault } from './feed-estimate';

const feed = (extra: Record<string, unknown> = {}) => ({ type: 'breast', ...extra });

describe('estimateBreastOz', () => {
	it('returns null with no configured default, so reports stay unchanged', () => {
		expect(estimateBreastOz(feed(), null)).toBeNull();
		expect(estimateBreastOz(feed(), {})).toBeNull();
		expect(estimateBreastOz(feed(), { basis: 'feed', oz: null })).toBeNull();
	});

	it('never estimates a row that is not a breast feed (a pump is not intake)', () => {
		const defaults: BreastFeedDefault = { basis: 'feed', oz: 4 };
		expect(estimateBreastOz({ type: 'pump' }, defaults)).toBeNull();
		expect(estimateBreastOz({ type: 'bottle' }, defaults)).toBeNull();
		expect(estimateBreastOz({ type: 'formula' }, defaults)).toBeNull();
		expect(estimateBreastOz({ type: 'solid' }, defaults)).toBeNull();
		expect(estimateBreastOz(null, defaults)).toBeNull();
	});

	it('a real logged amount always wins over the default', () => {
		const defaults: BreastFeedDefault = { basis: 'feed', oz: 4 };
		// oz and ml both count as "logged"; neither is estimated.
		expect(estimateBreastOz(feed({ amount: 3, amount_unit: 'oz' }), defaults)).toBeNull();
		expect(estimateBreastOz(feed({ amount: 90, amount_unit: 'ml' }), defaults)).toBeNull();
	});

	it('per-feed basis: every eligible breast feed gets the one amount', () => {
		const defaults: BreastFeedDefault = { basis: 'feed', oz: 3.5 };
		expect(estimateBreastOz(feed(), defaults)).toBe(3.5);
		expect(estimateBreastOz(feed({ side: 'left' }), defaults)).toBe(3.5);
		expect(estimateBreastOz(feed({ side: 'both' }), defaults)).toBe(3.5);
	});

	it('treats a null/unknown basis as per-feed', () => {
		expect(estimateBreastOz(feed(), { oz: 2.25 })).toBe(2.25);
		expect(estimateBreastOz(feed(), { basis: null, oz: 2.25 })).toBe(2.25);
	});

	it('per-breast basis: a single-sided feed reads only its own side', () => {
		const defaults: BreastFeedDefault = { basis: 'side', ozLeft: 4, ozRight: 3.5 };
		expect(estimateBreastOz(feed({ side: 'left' }), defaults)).toBe(4);
		expect(estimateBreastOz(feed({ side: 'right' }), defaults)).toBe(3.5);
	});

	it('per-breast basis: both sides sum and round to two decimals', () => {
		const defaults: BreastFeedDefault = { basis: 'side', ozLeft: 3.33, ozRight: 3.34 };
		expect(estimateBreastOz(feed({ side: 'both' }), defaults)).toBe(6.67);
		// Unknown/absent side reads like "both": both configured sides.
		expect(estimateBreastOz(feed(), defaults)).toBe(6.67);
		expect(estimateBreastOz(feed({ side: null }), defaults)).toBe(6.67);
	});

	it('per-breast basis: an unknown side falls back to the one configured side', () => {
		expect(estimateBreastOz(feed(), { basis: 'side', ozLeft: 4, ozRight: null })).toBe(4);
		expect(estimateBreastOz(feed(), { basis: 'side', ozLeft: null, ozRight: 3.5 })).toBe(3.5);
		// A single-sided feed whose own side is unset has nothing to stand in.
		expect(estimateBreastOz(feed({ side: 'left' }), { basis: 'side', ozLeft: null, ozRight: 3.5 })).toBeNull();
		expect(estimateBreastOz(feed({ side: 'right' }), { basis: 'side', ozLeft: 4, ozRight: null })).toBeNull();
	});

	it('per-breast basis with neither side set estimates nothing', () => {
		expect(estimateBreastOz(feed(), { basis: 'side', ozLeft: null, ozRight: null })).toBeNull();
	});

	it('rounds the per-feed amount to two decimals', () => {
		expect(estimateBreastOz(feed(), { basis: 'feed', oz: 3.333333 })).toBe(3.33);
	});
});
