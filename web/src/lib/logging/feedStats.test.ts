import { describe, it, expect } from 'vitest';
import { avg, computeFeedReports, formatElapsed, ML_PER_OZ } from './feedStats';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** A row shaped like the loaded feedings these reports are derived from. */
function feed(type: string, start_time: Date, amount?: number, duration?: number) {
	return { type, start_time: start_time.toISOString(), amount, duration };
}

describe('avg', () => {
	it('returns null for an empty window rather than NaN', () => {
		expect(avg([])).toBeNull();
	});

	it('averages a partial window', () => {
		expect(avg([2])).toBe(2);
		expect(avg([1, 2, 3, 4])).toBe(2.5);
	});
});

describe('computeFeedReports', () => {
	it('counts only breast, bottle and formula rows as feeds', () => {
		const now = Date.now();
		const r = computeFeedReports([
			feed('breast', new Date(now - HOUR)),
			feed('bottle', new Date(now - 2 * HOUR)),
			feed('pump', new Date(now - HOUR)),
			feed('solid', new Date(now - HOUR)),
		]);
		expect(r.count1d).toBe(2);
		expect(r.count30d).toBe(2);
	});

	it('splits the 24h window from the rest, and count30d is the whole list', () => {
		const now = Date.now();
		const r = computeFeedReports([
			feed('bottle', new Date(now - HOUR), 4),
			feed('bottle', new Date(now - 2 * DAY), 6),
			feed('breast', new Date(now - 40 * DAY), 8),
		]);
		expect(r.count1d).toBe(1);
		// "Feeds (30d)" counts every loaded feed, not just the month window.
		expect(r.count30d).toBe(3);
		expect(r.avgSize1d).toBe(4);
		expect(r.avgSize30d).toBe(5);
	});

	it('averages a timed length only over rows with a positive duration', () => {
		const now = Date.now();
		const r = computeFeedReports([
			// A bottle with no length, a breast feed timed at ten minutes, and a
			// zero-duration row that must not drag the average down.
			feed('bottle', new Date(now - HOUR), 5, 0),
			feed('breast', new Date(now - HOUR), undefined, 10 * MIN),
			feed('breast', new Date(now - 3 * HOUR), undefined, 20 * MIN),
		]);
		expect(r.count1d).toBe(3);
		expect(r.avgSize1d).toBe(5);
		expect(r.avgDur1d).toBe(15 * MIN);
		expect(r.avgDur30d).toBe(15 * MIN);
	});

	it('reports null sizes and lengths when no row carries them', () => {
		const r = computeFeedReports([feed('breast', new Date(Date.now() - HOUR))]);
		expect(r.count1d).toBe(1);
		expect(r.avgSize1d).toBeNull();
		expect(r.avgDur1d).toBeNull();
		expect(r.avgSize30d).toBeNull();
		expect(r.avgDur30d).toBeNull();
	});

	it('keeps an unparseable start_time out of the windows but in the totals', () => {
		const r = computeFeedReports([
			{ type: 'bottle', start_time: 'not a date', amount: 3 },
			feed('bottle', new Date(Date.now() - HOUR), 3),
		]);
		expect(r.count1d).toBe(1);
		expect(r.count30d).toBe(2);
	});
});

describe('computeFeedReports with a breast-feed estimate (issue #100)', () => {
	it('is byte-for-byte the old result when no default is set', () => {
		const r = computeFeedReports([
			feed('breast', new Date(Date.now() - HOUR), undefined, 10 * MIN),
			feed('bottle', new Date(Date.now() - HOUR), 4),
		]);
		expect(r).toEqual({
			count1d: 2, count30d: 2,
			avgSize1d: 4, avgSize30d: 4,
			avgDur1d: 10 * MIN, avgDur30d: 10 * MIN,
		});
		expect('estimatedBreastOz1d' in r).toBe(false);
	});

	it('adds estimated breast and estimated total intake when a per-feed default is set', () => {
		const r = computeFeedReports([
			feed('breast', new Date(Date.now() - HOUR)),
			feed('breast', new Date(Date.now() - 3 * HOUR)),
			feed('bottle', new Date(Date.now() - HOUR), 4),
		], { breastFeedDefaultBasis: 'feed', breastFeedDefaultOz: 3.5 });
		expect(r.estimatedBreastOz1d).toBe(7);
		expect(r.estimatedBreastOz30d).toBe(7);
		expect(r.estimatedTotalIntakeOz1d).toBe(11);
		expect(r.estimatedTotalIntakeOz30d).toBe(11);
		// The measured averages are untouched by the estimate.
		expect(r.avgSize1d).toBe(4);
	});

	it('a logged amount on a breast feed wins, and a pump is never intake', () => {
		const r = computeFeedReports([
			feed('breast', new Date(Date.now() - HOUR), 3),
			feed('pump', new Date(Date.now() - HOUR), 5),
			feed('breast', new Date(Date.now() - 2 * HOUR)),
		], { breastFeedDefaultBasis: 'feed', breastFeedDefaultOz: 3.5 });
		// Only the amount-less breast feed is estimated; the timed amount and
		// the pump are not.
		expect(r.estimatedBreastOz1d).toBe(3.5);
		expect(r.estimatedTotalIntakeOz1d).toBe(3.5);
	});

	it('per-breast basis reads the feed side', () => {
		const rows = [
			{ type: 'breast', side: 'left', start_time: new Date(Date.now() - HOUR).toISOString() },
			{ type: 'breast', side: 'right', start_time: new Date(Date.now() - 2 * HOUR).toISOString() },
			{ type: 'breast', side: 'both', start_time: new Date(Date.now() - 3 * HOUR).toISOString() },
		];
		const r = computeFeedReports(rows, { breastFeedDefaultBasis: 'side', breastFeedDefaultOzLeft: 4, breastFeedDefaultOzRight: 3.5 });
		expect(r.estimatedBreastOz1d).toBe(4 + 3.5 + 7.5);
	});

	it('converts a millilitre amount to ounces for the measured total', () => {
		const r = computeFeedReports([
			feed('breast', new Date(Date.now() - HOUR)),
			{ type: 'bottle', amount: 100, amount_unit: 'ml', start_time: new Date(Date.now() - HOUR).toISOString() },
		], { breastFeedDefaultBasis: 'feed', breastFeedDefaultOz: 3.5 });
		// 100 ml ≈ 3.38 oz, plus the 3.5 oz estimate.
		expect(r.estimatedTotalIntakeOz1d).toBeCloseTo(3.5 + 100 / ML_PER_OZ, 2);
	});
});

describe('formatElapsed', () => {
	it('pads minutes and seconds', () => {
		expect(formatElapsed(0)).toBe('00m 00s');
		expect(formatElapsed(90_000)).toBe('01m 30s');
	});

	it('omits hours until there is one', () => {
		expect(formatElapsed(59 * MIN + 59_000)).toBe('59m 59s');
		expect(formatElapsed(HOUR)).toBe('1h 00m 00s');
		expect(formatElapsed(HOUR + MIN + 1000)).toBe('1h 01m 01s');
	});
});
