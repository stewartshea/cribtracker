// src/lib/logging/feedStats.ts — the quick-reports numbers under Family
// Overview. Extracted verbatim from family/+page.svelte, where the same block
// was copy-pasted into dashboard and home (settings' copy went away with its
// dead lists in the god-pages cleanup).

/** Mean of a list; null when the list is empty, so the UI can show a dash. */
export function avg(a: number[]): number | null {
	if (a.length === 0) return null;
	return a.reduce((s, x) => s + x, 0) / a.length;
}

// ML_PER_OZ — the US fluid ounce, the one amountUnit 'oz' means here. Mirrors
// the value in api/src/routes/feedings.ts; the web workspace had no copy until
// issue #100 needed to convert the estimate's oz/ml unit.
export const ML_PER_OZ = 29.5735295625;

export interface FeedReports {
	count1d: number;
	count30d: number;
	avgSize1d: number | null;
	avgSize30d: number | null;
	avgDur1d: number | null;
	avgDur30d: number | null;
	/**
	 * Estimated breast milk (issue #100), present only when the family has set a
	 * default. 1d is the last 24 hours (the "per day" figure); 30d is the whole
	 * last-30-days window, like count30d. `estimatedTotalIntakeOz*` adds the
	 * measured bottle + formula amounts to the estimate; a breast feed with a
	 * logged amount is never estimated, and a pump is never intake.
	 */
	estimatedBreastOz1d?: number;
	estimatedBreastOz30d?: number;
	estimatedTotalIntakeOz1d?: number;
	estimatedTotalIntakeOz30d?: number;
}

/** The family settings that drive the estimate. All optional/nullable. */
export interface BreastEstimateSettings {
	breastFeedDefaultOz?: number | null;
	breastFeedDefaultBasis?: 'feed' | 'side' | null;
	breastFeedDefaultOzLeft?: number | null;
	breastFeedDefaultOzRight?: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
/** A configured amount. Null/undefined/NaN are "not set". */
const isSet = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A row's amount normalized to ounces, or null when no positive amount was logged. */
function rowAmountOz(row: any): number | null {
	const amount = Number(row?.amount);
	if (!Number.isFinite(amount) || amount <= 0) return null;
	return row?.amount_unit === 'ml' ? amount / ML_PER_OZ : amount;
}

/**
 * Estimated ounces one feeding row stands in for, or null for "no estimate".
 * The same rule the API applies (api/src/feed-estimate.ts): only breast feeds
 * with no logged amount, and only when the family set a default.
 */
export function estimateBreastOz(row: any, settings?: BreastEstimateSettings | null): number | null {
	if (!row || row.type !== 'breast') return null;
	if (rowAmountOz(row) !== null) return null;
	if (!settings) return null;
	const basis = settings.breastFeedDefaultBasis === 'side' ? 'side' : 'feed';
	if (basis === 'feed') {
		return isSet(settings.breastFeedDefaultOz) ? round2(settings.breastFeedDefaultOz) : null;
	}
	// Per-breast: a single-sided feed reads its own side; otherwise read both
	// configured sides (or the one that is).
	const parts: unknown[] = row.side === 'left'
		? [settings.breastFeedDefaultOzLeft]
		: row.side === 'right'
			? [settings.breastFeedDefaultOzRight]
			: [settings.breastFeedDefaultOzLeft, settings.breastFeedDefaultOzRight];
	const set = parts.filter(isSet);
	if (set.length === 0) return null;
	return round2(set.reduce((s, n) => s + n, 0));
}

/** Whether the family has a usable default at all — the gate for adding the estimate fields. */
function hasBreastDefault(settings?: BreastEstimateSettings | null): boolean {
	if (!settings) return false;
	if (settings.breastFeedDefaultBasis === 'side') {
		return isSet(settings.breastFeedDefaultOzLeft) || isSet(settings.breastFeedDefaultOzRight);
	}
	return isSet(settings.breastFeedDefaultOz);
}

/**
 * Feed counts and averages over the loaded feedings.
 *
 * Only breast, bottle and formula rows count as feeds — a pumping session is
 * milk logistics, not a feed, and solids are not one either. A row needs a
 * positive duration to average into the length stats (a breast feed is timed,
 * a bottle is not) and an amount to average into the size stats; the two are
 * independent. `count30d` is every feed in the list, not just the month window.
 *
 * When `settings` carries a breast-feed default (issue #100), the estimate
 * fields appear. With no setting the returned object is byte-for-byte the same
 * as before the feature.
 */
export function computeFeedReports(feedings: any[], settings?: BreastEstimateSettings | null): FeedReports {
	const now = Date.now();
	const dayAgo = now - 24 * 3600 * 1000;
	const monthAgo = now - 30 * 24 * 3600 * 1000;
	const f = feedings.filter((x) => x.type === 'breast' || x.type === 'bottle' || x.type === 'formula');
	const in1d = (x: any) => new Date(x.start_time).getTime() >= dayAgo;
	const in30d = (x: any) => new Date(x.start_time).getTime() >= monthAgo;
	const withDuration = f.filter((x) => x.duration && x.duration > 0);
	const sizes1d = f.filter((x) => in1d(x) && x.amount).map((x) => Number(x.amount));
	const sizes30d = f.filter((x) => in30d(x) && x.amount).map((x) => Number(x.amount));
	const dur1d = withDuration.filter(in1d).map((x) => Number(x.duration));
	const dur30d = withDuration.filter(in30d).map((x) => Number(x.duration));
	const reports: FeedReports = {
		count1d: f.filter(in1d).length,
		count30d: f.length,
		avgSize1d: avg(sizes1d),
		avgSize30d: avg(sizes30d),
		avgDur1d: avg(dur1d),
		avgDur30d: avg(dur30d),
	};

	if (hasBreastDefault(settings)) {
		const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));
		const estimates = (inWindow: (x: any) => boolean) =>
			f.filter((x) => x.type === 'breast' && inWindow(x))
				.map((x) => estimateBreastOz(x, settings))
				.filter((n): n is number => n !== null);
		// Measured intake for the total: bottle and formula amounts, in ounces.
		// (A breast feed with a logged amount is not estimated above, matching
		// the API's estTotalIntakeOz = bottleFedOz + estimatedBreastOz.)
		const measured = (inWindow: (x: any) => boolean) =>
			f.filter((x) => (x.type === 'bottle' || x.type === 'formula') && inWindow(x))
				.map(rowAmountOz)
				.filter((n): n is number => n !== null);

		const estBreast1d = sum(estimates(in1d));
		const estBreast30d = sum(estimates(in30d));
		reports.estimatedBreastOz1d = estBreast1d;
		reports.estimatedBreastOz30d = estBreast30d;
		reports.estimatedTotalIntakeOz1d = round2(sum(measured(in1d)) + estBreast1d);
		reports.estimatedTotalIntakeOz30d = round2(sum(measured(in30d)) + estBreast30d);
	}

	return reports;
}

/** "1h 05m 30s" — hours omitted until there is one, minutes/seconds padded. */
export function formatElapsed(ms: number): string {
	const totalSec = Math.floor(ms / 1000);
	const h = Math.floor(totalSec / 3600);
	const m = Math.floor((totalSec % 3600) / 60);
	const s = totalSec % 60;
	return `${h > 0 ? h + 'h ' : ''}${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}
