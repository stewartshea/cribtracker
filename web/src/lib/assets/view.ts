// src/lib/assets/view.ts — pure view logic for the Household Assets surfaces
// (UX redesign, issue #102, Phase 1).
//
// Nothing here touches the API, the DOM, or a store: the registry list and the
// asset detail page both derive what they show from the data they already
// loaded, so every rule (what counts as "needs attention", how archived rows
// sort, how old the asset is) is testable on its own and cannot drift between
// the two pages.

import type { Asset, AssetCare, AssetCategoryId, ConditionState, DueItem, Meter } from '$lib/api/types';

// ---------------------------------------------------------------------------
// Due summary (registry cards)
// ---------------------------------------------------------------------------

export interface DueSummary {
	/** Schedules on this asset whose state is 'overdue'. */
	overdueCount: number;
	/** Schedules on this asset whose state is 'due' (but not overdue). */
	dueCount: number;
	/** Every item that contributed, including any 'ok' rows. */
	totalCount: number;
	/** The item to name on the card; an overdue one always wins over a due one. */
	topItem: DueItem | null;
}

/**
 * Group `assetsAPI.due()` rows by asset. The API returns overdue first, then
 * due, but the top item is chosen by state here rather than by that ordering
 * so a later re-sort of the API response cannot silently change the card.
 */
export function summarizeDueByAsset(items: DueItem[]): Map<number, DueSummary> {
	const byAsset = new Map<number, DueSummary>();
	for (const item of items) {
		let summary = byAsset.get(item.assetId);
		if (!summary) {
			summary = { overdueCount: 0, dueCount: 0, totalCount: 0, topItem: null };
			byAsset.set(item.assetId, summary);
		}
		summary.totalCount += 1;
		if (item.state === 'overdue') {
			summary.overdueCount += 1;
			// An overdue item beats whatever is there; a later overdue keeps the first.
			if (!summary.topItem || summary.topItem.state !== 'overdue') summary.topItem = item;
		} else if (item.state === 'due') {
			summary.dueCount += 1;
			if (!summary.topItem) summary.topItem = item;
		}
	}
	return byAsset;
}

/** A due summary for one asset, or an empty one when nothing is recorded. */
export function emptyDueSummary(): DueSummary {
	return { overdueCount: 0, dueCount: 0, totalCount: 0, topItem: null };
}

// ---------------------------------------------------------------------------
// Registry filtering & sorting
// ---------------------------------------------------------------------------

/** 'all' keeps every home; 'family' keeps only assets with no residence. */
export type HomeFilter = 'all' | 'family' | number;

/** 'attention' is anything with a due or overdue schedule. */
export type StatusFilter = 'all' | 'attention' | 'ok';

export type AssetSort = 'attention' | 'name' | 'acquired' | 'value';

export interface FilterAndSortOptions {
	homeId?: HomeFilter;
	category?: '' | AssetCategoryId;
	status?: StatusFilter;
	sort?: AssetSort;
	/** When false (the default), archived assets are dropped entirely. */
	includeArchived?: boolean;
	/** The per-asset due summaries, from `summarizeDueByAsset`. */
	dueByAsset?: Map<number, DueSummary> | Record<number, DueSummary>;
}

type DueSource = Map<number, DueSummary> | Record<number, DueSummary> | undefined;

function summaryFor(source: DueSource, assetId: number): DueSummary | undefined {
	if (!source) return undefined;
	if (source instanceof Map) return source.get(assetId);
	return source[assetId];
}

function isArchived(asset: Asset): boolean {
	return asset.archivedAt !== null;
}

/** 0 = overdue, 1 = due, 2 = nothing outstanding. */
function attentionRank(asset: Asset, dueByAsset: DueSource): number {
	const summary = summaryFor(dueByAsset, asset.id);
	if (summary && summary.overdueCount > 0) return 0;
	if (summary && summary.dueCount > 0) return 1;
	return 2;
}

/** Newest date first; a missing date sorts after every real one. */
function compareDatesDesc(a: string | null, b: string | null): number {
	if (a && b) return a < b ? 1 : a > b ? -1 : 0;
	if (a) return -1;
	if (b) return 1;
	return 0;
}

/** Largest number first; a missing value sorts after every real one. */
function compareNumbersDesc(a: number | null, b: number | null): number {
	if (a !== null && b !== null) return b - a;
	if (a !== null) return -1;
	if (b !== null) return 1;
	return 0;
}

function compareAssets(a: Asset, b: Asset, sort: AssetSort, dueByAsset: DueSource): number {
	// Archived rows always trail the active ones, whichever column is chosen.
	const archived = Number(isArchived(a)) - Number(isArchived(b));
	if (archived !== 0) return archived;

	let cmp = 0;
	switch (sort) {
		case 'name':
			cmp = a.name.localeCompare(b.name);
			break;
		case 'acquired':
			cmp = compareDatesDesc(a.acquiredAt, b.acquiredAt);
			break;
		case 'value':
			cmp = compareNumbersDesc(a.purchasePrice, b.purchasePrice);
			break;
		case 'attention':
		default:
			cmp = attentionRank(a, dueByAsset) - attentionRank(b, dueByAsset);
			break;
	}
	if (cmp !== 0) return cmp;

	// Deterministic tiebreak so the order never flickers between renders.
	const byName = a.name.localeCompare(b.name);
	return byName !== 0 ? byName : a.id - b.id;
}

/**
 * The registry list, filtered by home / category / status and sorted. Archived
 * rows are included only when `includeArchived` is set, and always sort after
 * the active ones.
 */
export function filterAndSortAssets(assets: Asset[], options: FilterAndSortOptions = {}): Asset[] {
	const {
		homeId = 'all',
		category = '',
		status = 'all',
		sort = 'attention',
		includeArchived = false,
		dueByAsset,
	} = options;

	const filtered = assets.filter((asset) => {
		if (!includeArchived && isArchived(asset)) return false;
		if (homeId === 'family') {
			if (asset.homeId !== null) return false;
		} else if (typeof homeId === 'number') {
			if (asset.homeId !== homeId) return false;
		}
		if (category && asset.category !== category) return false;
		if (status !== 'all') {
			const summary = summaryFor(dueByAsset, asset.id);
			const needsAttention = !!summary && (summary.overdueCount > 0 || summary.dueCount > 0);
			if (status === 'attention' && !needsAttention) return false;
			if (status === 'ok' && needsAttention) return false;
		}
		return true;
	});

	return [...filtered].sort((a, b) => compareAssets(a, b, sort, dueByAsset));
}

// ---------------------------------------------------------------------------
// Detail-page KPI derivation
// ---------------------------------------------------------------------------

export interface PrimaryMeter {
	id: number;
	/** The meter's own label, or a kind-based default. */
	label: string;
	unit: string;
	/** The newest confirmed reading's value, or null when there is none. */
	lastValue: number | null;
	lastRecordedAt: string | null;
	/** The value today, interpolated when `estimated`; or null. */
	estimateValue: number | null;
	estimated: boolean;
}

export interface LastServiced {
	task: string;
	performedAt: string;
}

export interface AssetKpis {
	overdueCount: number;
	dueCount: number;
	/** The detail of the most urgent outstanding schedule, or null when none. */
	nextScheduleDetail: string | null;
	/** The first meter with what it reads, or null when the asset has none. */
	primaryMeter: PrimaryMeter | null;
	/** The newest log entry (entries arrive newest-first), or null. */
	lastServiced: LastServiced | null;
	/** e.g. "6 yrs", "8 mos", "< 1 mo"; null when there is no usable date. */
	ownershipAge: string | null;
	/** e.g. "mazda.ca"; null when there is no manual link. */
	manualHost: string | null;
}

function meterDefaultLabel(meter: Meter): string {
	if (meter.label) return meter.label;
	if (meter.kind === 'distance') return 'Odometer';
	if (meter.kind === 'time') return 'Run hours';
	return 'Counter';
}

/** The detail line for the condition that put a schedule in its current state. */
function stateDetail(care: AssetCare, state: ConditionState): string | null {
	const schedule = care.schedules.find((s) => s.archivedAt === null && s.status.state === state);
	if (!schedule) return null;
	const condition = schedule.status.conditions.find((c) => c.state === state);
	return condition?.detail ?? null;
}

/**
 * The at-a-glance facts for one asset's page, all derived from the care
 * aggregate the page already loaded — no second request.
 */
export function assetKpis(care: AssetCare): AssetKpis {
	const activeSchedules = care.schedules.filter((s) => s.archivedAt === null);
	const overdueCount = activeSchedules.filter((s) => s.status.state === 'overdue').length;
	const dueCount = activeSchedules.filter((s) => s.status.state === 'due').length;

	// Overdue wins the "what is next" slot; a due item is the fallback.
	const nextScheduleDetail = stateDetail(care, 'overdue') ?? stateDetail(care, 'due');

	const meter = care.meters[0] ?? null;
	const primaryMeter: PrimaryMeter | null = meter
		? {
			id: meter.id,
			label: meterDefaultLabel(meter),
			unit: meter.unit,
			lastValue: meter.lastReading?.value ?? null,
			lastRecordedAt: meter.lastReading?.recordedAt ?? null,
			estimateValue: meter.estimate?.value ?? null,
			estimated: meter.estimate?.estimated ?? false,
		}
		: null;

	const newest = care.entries[0] ?? null;
	const lastServiced: LastServiced | null = newest
		? { task: newest.task, performedAt: newest.performedAt }
		: null;

	return {
		overdueCount,
		dueCount,
		nextScheduleDetail,
		primaryMeter,
		lastServiced,
		ownershipAge: ownershipAge(care.asset.acquiredAt, care.today),
		manualHost: manualHost(care.asset.manualUrl),
	};
}

// ---------------------------------------------------------------------------
// Ownership age & safe URL host
// ---------------------------------------------------------------------------

/** Parse a YYYY-MM-DD (or a Date) to a UTC date, or null when unusable. */
function toUtcDate(value: string | Date | null | undefined): Date | null {
	if (!value) return null;
	if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
	if (!match) {
		const parsed = new Date(value);
		return Number.isFinite(parsed.getTime()) ? parsed : null;
	}
	const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
	return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * How long the family has owned the asset, in the coarsest useful unit:
 * "< 1 mo", "8 mos", "6 yrs". Null when the date is missing, unparseable, or
 * in the future. Whole months only — a partial month is not yet a month.
 */
export function ownershipAge(
	acquiredAt: string | Date | null | undefined,
	today: string | Date | null | undefined,
): string | null {
	const start = toUtcDate(acquiredAt);
	const end = toUtcDate(today);
	if (!start || !end) return null;

	let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
	if (end.getUTCDate() < start.getUTCDate()) months -= 1;
	if (months < 0) return null;
	if (months < 1) return '< 1 mo';
	if (months < 12) return `${months} mo${months === 1 ? '' : 's'}`;
	const years = Math.floor(months / 12);
	return `${years} yr${years === 1 ? '' : 's'}`;
}

/**
 * The clean hostname for a manual link ("mazda.ca", not "www.mazda.ca"), or a
 * best-effort fallback for a string that is not a full URL. Never throws.
 */
export function manualHost(url: string | null | undefined): string | null {
	if (!url) return null;
	const trimmed = url.trim();
	if (!trimmed) return null;
	try {
		const host = new URL(trimmed).hostname.replace(/^www\./i, '');
		return host || null;
	} catch {
		// Not a parseable URL: strip a scheme, a protocol-relative "//" and any
		// path/query by hand, so "mazda.ca/manual" still reads as "mazda.ca".
		const stripped = trimmed
			.replace(/^[a-z][a-z0-9+.-]*:/i, '')
			.replace(/^\/\//, '')
			.split(/[/?#]/)[0]
			.replace(/^www\./i, '');
		return stripped || trimmed;
	}
}
