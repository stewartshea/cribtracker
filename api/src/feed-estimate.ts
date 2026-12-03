// feed-estimate.ts
//
// The one rule behind "about how much is my baby eating?": a breast feed is not
// weighed, so when the family has told CribTracker its usual amount we can stand that
// number in for a feed that was logged without one. This is deliberately a pure
// function over a single row, separate from any route, because the rule is
// easy to get subtly wrong and worth pinning by unit tests.
//
// Two invariants it exists to protect:
//
//   * A real logged amount always wins. A breast row with an `amount` is never
//     estimated — the measurement beats the guess.
//   * A pump is milk logistics, not a feed. Only `type = 'breast'` rows are
//     estimated, so pumped ounces can never leak into a baby's intake.
//
// An absent or partial setting means "no estimate" (null), which keeps every
// existing family's reports byte-for-byte unchanged.

import { amountOz } from './routes/feedings';

/** How the default is read: one amount per feed, or one amount per breast. */
export type BreastDefaultBasis = 'feed' | 'side';

/**
 * The family settings that feed the estimate. Every field is optional and
 * nullable so an unset value and a cleared value behave the same way.
 */
export interface BreastFeedDefault {
	/** Per-feed amount in ounces, used when basis is 'feed'. */
	oz?: number | null;
	/** 'feed' or 'side'; null/unknown is treated as 'feed'. */
	basis?: BreastDefaultBasis | null;
	/** Per-breast amount in ounces, used when basis is 'side'. */
	ozLeft?: number | null;
	ozRight?: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A configured amount. Null/undefined/NaN are "not set". */
const isSet = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Estimated ounces this feeding row contributed, or null for "no estimate".
 *
 * Returns null unless the row is a breast feed with no logged amount AND the
 * family has a usable default for the side(s) the feed used. Never estimates a
 * pump, bottle, formula or solid row.
 */
export function estimateBreastOz(
	feed: Record<string, unknown> | null | undefined,
	defaults: BreastFeedDefault | null | undefined,
): number | null {
	if (!feed || feed.type !== 'breast') return null;
	// A logged amount (in either unit) is a measurement; it always wins.
	if (amountOz({ amount: feed.amount, amountUnit: feed.amount_unit }) !== null) return null;
	if (!defaults) return null;

	const basis: BreastDefaultBasis = defaults.basis === 'side' ? 'side' : 'feed';

	if (basis === 'feed') {
		return isSet(defaults.oz) ? round2(defaults.oz) : null;
	}

	// Per-breast. A single-sided feed reads its own side; 'both' and any
	// unknown/absent side read whatever the feed used — both configured sides
	// when both are set, otherwise the one that is.
	const parts: unknown[] = feed.side === 'left'
		? [defaults.ozLeft]
		: feed.side === 'right'
			? [defaults.ozRight]
			: [defaults.ozLeft, defaults.ozRight];

	const set = parts.filter(isSet);
	if (set.length === 0) return null;
	return round2(set.reduce((sum, n) => sum + n, 0));
}
