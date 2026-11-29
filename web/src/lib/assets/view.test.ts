import { describe, it, expect } from 'vitest';
import {
	assetKpis,
	emptyDueSummary,
	filterAndSortAssets,
	manualHost,
	ownershipAge,
	summarizeDueByAsset,
} from './view';
import type {
	Asset,
	AssetCare,
	AssetCategoryId,
	ConditionState,
	DueItem,
	MaintenanceEntry,
	Meter,
	Schedule,
} from '$lib/api/types';

// ---------------------------------------------------------------------------
// Fixtures — the smallest objects each helper actually reads.
// ---------------------------------------------------------------------------

function asset(id: number, overrides: Partial<Asset> = {}): Asset {
	return {
		id,
		name: `Asset ${id}`,
		category: 'vehicle',
		homeId: null,
		identity: { manufacturer: null, model: null, modelYear: null, serial: null },
		acquiredAt: null,
		purchasePrice: null,
		manualUrl: null,
		notes: null,
		picture: null,
		archivedAt: null,
		createdAt: null,
		updatedAt: null,
		...overrides,
	};
}

function due(assetId: number, state: ConditionState, task = 'Oil change', scheduleId = assetId * 10): DueItem {
	return {
		scheduleId,
		assetId,
		assetName: `Asset ${assetId}`,
		homeId: null,
		task,
		state,
		dueAt: null,
		remainingDays: null,
		detail: `${task} is ${state}`,
		season: null,
	};
}

function condition(state: ConditionState, detail: string) {
	return { kind: 'interval' as const, label: 'Every 6 months', state, dueAt: null, remaining: null, remainingUnit: 'days', detail };
}

function schedule(id: number, state: ConditionState, overrides: Partial<Schedule> = {}): Schedule {
	return {
		id,
		assetId: 1,
		task: `Schedule ${id}`,
		conditions: [{ kind: 'interval', every: 6, unit: 'months' }],
		match: 'any',
		leadDays: 14,
		archivedAt: null,
		createdAt: null,
		status: { state, dueAt: null, remainingDays: null, conditions: [condition(state, `${state} detail`)], season: null },
		...overrides,
	};
}

function meter(id: number, overrides: Partial<Meter> = {}): Meter {
	return {
		id,
		assetId: 1,
		kind: 'distance',
		unit: 'km',
		label: null,
		readings: [],
		lastReading: null,
		estimate: null,
		createdAt: null,
		updatedAt: null,
		...overrides,
	};
}

function entry(id: number, task: string, performedAt: string): MaintenanceEntry {
	return {
		id,
		assetId: 1,
		scheduleId: null,
		task,
		performedAt,
		cost: null,
		providerId: null,
		notes: null,
		consumedItems: [],
		createdAt: null,
		updatedAt: null,
	};
}

function care(overrides: Partial<AssetCare> = {}): AssetCare {
	return {
		today: '2026-06-01',
		asset: asset(1, { acquiredAt: '2019-06-15' }),
		meters: [],
		schedules: [],
		entries: [],
		rollup: { total: null, count: 0, byYear: [] },
		attachments: [],
		...overrides,
	};
}

// ---------------------------------------------------------------------------
// summarizeDueByAsset
// ---------------------------------------------------------------------------

describe('summarizeDueByAsset', () => {
	it('returns an empty map for no items', () => {
		expect(summarizeDueByAsset([]).size).toBe(0);
	});

	it('groups items by asset and counts overdue and due separately', () => {
		const map = summarizeDueByAsset([
			due(1, 'overdue'),
			due(1, 'due'),
			due(1, 'due'),
			due(2, 'due'),
		]);
		const one = map.get(1)!;
		expect(one.overdueCount).toBe(1);
		expect(one.dueCount).toBe(2);
		expect(one.totalCount).toBe(3);
		const two = map.get(2)!;
		expect(two.overdueCount).toBe(0);
		expect(two.dueCount).toBe(1);
	});

	it('prefers an overdue item for topItem even when a due item comes first', () => {
		const map = summarizeDueByAsset([due(1, 'due', 'Tire rotation'), due(1, 'overdue', 'Oil change')]);
		expect(map.get(1)!.topItem?.task).toBe('Oil change');
		expect(map.get(1)!.topItem?.state).toBe('overdue');
	});

	it('keeps the first overdue when several are overdue', () => {
		const map = summarizeDueByAsset([
			due(1, 'overdue', 'First', 11),
			due(1, 'overdue', 'Second', 12),
		]);
		expect(map.get(1)!.topItem?.task).toBe('First');
	});

	it('falls back to a due item for topItem when nothing is overdue', () => {
		const map = summarizeDueByAsset([due(1, 'due', 'Filter'), due(1, 'due', 'Battery')]);
		expect(map.get(1)!.topItem?.task).toBe('Filter');
	});

	it('counts ok items in the total but never names them as the top item', () => {
		const map = summarizeDueByAsset([due(1, 'ok', 'Inspection')]);
		const summary = map.get(1)!;
		expect(summary.totalCount).toBe(1);
		expect(summary.overdueCount).toBe(0);
		expect(summary.dueCount).toBe(0);
		expect(summary.topItem).toBeNull();
	});

	it('emptyDueSummary is a zeroed summary', () => {
		expect(emptyDueSummary()).toEqual({ overdueCount: 0, dueCount: 0, totalCount: 0, topItem: null });
	});
});

// ---------------------------------------------------------------------------
// filterAndSortAssets
// ---------------------------------------------------------------------------

describe('filterAndSortAssets', () => {
	const assets: Asset[] = [
		asset(1, { name: 'Mazda', category: 'vehicle', homeId: 1, acquiredAt: '2019-06-15', purchasePrice: 2_740_000 }),
		asset(2, { name: 'Furnace', category: 'hvac', homeId: 1, acquiredAt: '2021-03-10', purchasePrice: 620_000 }),
		asset(3, { name: 'Cabin Canoe', category: 'outdoor', homeId: null, acquiredAt: null, purchasePrice: null }),
	];

	it('keeps every active asset by default (nothing outstanding sorts A–Z)', () => {
		expect(filterAndSortAssets(assets).map((a) => a.id)).toEqual([3, 2, 1]);
	});

	it('drops archived assets unless includeArchived is set', () => {
		const withArchived = [...assets, asset(4, { name: 'Old Truck', archivedAt: '2025-01-01' })];
		expect(filterAndSortAssets(withArchived).map((a) => a.id)).not.toContain(4);
		expect(filterAndSortAssets(withArchived, { includeArchived: true }).map((a) => a.id)).toContain(4);
	});

	it('sorts archived assets after every active asset, whichever sort is used', () => {
		const withArchived = [
			asset(1, { name: 'A Active' }),
			asset(2, { name: 'Z Archived', archivedAt: '2025-01-01' }),
			asset(3, { name: 'B Active' }),
		];
		const byName = filterAndSortAssets(withArchived, { includeArchived: true, sort: 'name' }).map((a) => a.name);
		expect(byName).toEqual(['A Active', 'B Active', 'Z Archived']);
	});

	it("filters to a single residence by numeric homeId", () => {
		expect(filterAndSortAssets(assets, { homeId: 1 }).map((a) => a.id)).toEqual([2, 1]);
	});

	it("filters to family-wide assets with homeId 'family'", () => {
		expect(filterAndSortAssets(assets, { homeId: 'family' }).map((a) => a.id)).toEqual([3]);
	});

	it("'all' keeps assets from every residence", () => {
		expect(filterAndSortAssets(assets, { homeId: 'all' }).map((a) => a.id)).toEqual([3, 2, 1]);
	});

	it('filters by category, and an empty category means every category', () => {
		expect(filterAndSortAssets(assets, { category: 'hvac' }).map((a) => a.id)).toEqual([2]);
		expect(filterAndSortAssets(assets, { category: '' }).length).toBe(3);
	});

	it('filters to needing attention, and to up to date', () => {
		const dueByAsset = summarizeDueByAsset([due(1, 'overdue'), due(2, 'due')]);
		const attention = filterAndSortAssets(assets, { status: 'attention', dueByAsset }).map((a) => a.id);
		expect(attention.sort()).toEqual([1, 2]);
		const ok = filterAndSortAssets(assets, { status: 'ok', dueByAsset }).map((a) => a.id);
		expect(ok).toEqual([3]);
	});

	it('with attention sort, puts overdue first, then due, then the rest', () => {
		const dueByAsset = summarizeDueByAsset([due(2, 'due'), due(3, 'overdue')]);
		expect(filterAndSortAssets(assets, { sort: 'attention', dueByAsset }).map((a) => a.id)).toEqual([3, 2, 1]);
	});

	it('sorts by name A–Z', () => {
		expect(filterAndSortAssets(assets, { sort: 'name' }).map((a) => a.name)).toEqual(['Cabin Canoe', 'Furnace', 'Mazda']);
	});

	it('sorts by acquired date, newest first, with unset dates last', () => {
		expect(filterAndSortAssets(assets, { sort: 'acquired' }).map((a) => a.id)).toEqual([2, 1, 3]);
	});

	it('sorts by value, highest first, with unset values last', () => {
		expect(filterAndSortAssets(assets, { sort: 'value' }).map((a) => a.id)).toEqual([1, 2, 3]);
	});

	it('combines home, category and status filters', () => {
		const dueByAsset = summarizeDueByAsset([due(1, 'overdue')]);
		const result = filterAndSortAssets(assets, {
			homeId: 1,
			category: 'vehicle',
			status: 'attention',
			dueByAsset,
		});
		expect(result.map((a) => a.id)).toEqual([1]);
	});

	it('accepts a Record of due summaries as well as a Map', () => {
		const record: Record<number, ReturnType<typeof emptyDueSummary>> = {
			1: { overdueCount: 1, dueCount: 0, totalCount: 1, topItem: due(1, 'overdue') },
		};
		expect(filterAndSortAssets(assets, { status: 'attention', dueByAsset: record }).map((a) => a.id)).toEqual([1]);
	});

	it('does not mutate the input array', () => {
		const original = [asset(2, { name: 'B' }), asset(1, { name: 'A' })];
		const snapshot = original.map((a) => a.id);
		filterAndSortAssets(original, { sort: 'name' });
		expect(original.map((a) => a.id)).toEqual(snapshot);
	});
});

// ---------------------------------------------------------------------------
// assetKpis
// ---------------------------------------------------------------------------

describe('assetKpis', () => {
	it('reports zeroed facts for a bare asset', () => {
		const kpis = assetKpis(care({ asset: asset(1) }));
		expect(kpis.overdueCount).toBe(0);
		expect(kpis.dueCount).toBe(0);
		expect(kpis.nextScheduleDetail).toBeNull();
		expect(kpis.primaryMeter).toBeNull();
		expect(kpis.lastServiced).toBeNull();
		expect(kpis.ownershipAge).toBeNull();
		expect(kpis.manualHost).toBeNull();
	});

	it('counts overdue and due active schedules, ignoring archived ones', () => {
		const kpis = assetKpis(care({
			schedules: [
				schedule(1, 'overdue'),
				schedule(2, 'due'),
				schedule(3, 'ok'),
				schedule(4, 'overdue', { archivedAt: '2025-01-01' }),
			],
		}));
		expect(kpis.overdueCount).toBe(1);
		expect(kpis.dueCount).toBe(1);
	});

	it('names the overdue detail as next, falling back to a due detail', () => {
		const overdue = schedule(1, 'overdue');
		const kpis = assetKpis(care({ schedules: [schedule(2, 'due'), overdue] }));
		expect(kpis.nextScheduleDetail).toBe('overdue detail');

		const dueOnly = assetKpis(care({ schedules: [schedule(2, 'due')] }));
		expect(dueOnly.nextScheduleDetail).toBe('due detail');
	});

	it('takes the first meter, preferring its confirmed reading', () => {
		const kpis = assetKpis(care({
			meters: [
				meter(1, {
					unit: 'km',
					lastReading: { id: 9, value: 80_000, recordedAt: '2026-05-01', source: 'manual', maintenanceEntryId: null },
					estimate: { value: 82_400, estimated: true, asOf: '2026-06-01', ratePerDay: 40 },
				}),
				meter(2, { kind: 'time', unit: 'h' }),
			],
		}));
		expect(kpis.primaryMeter).toEqual({
			id: 1,
			label: 'Odometer',
			unit: 'km',
			lastValue: 80_000,
			lastRecordedAt: '2026-05-01',
			estimateValue: 82_400,
			estimated: true,
		});
	});

	it('falls back to the estimate when a meter has no reading yet', () => {
		const kpis = assetKpis(care({
			meters: [meter(1, { estimate: { value: 1200, estimated: true, asOf: '2026-06-01', ratePerDay: 2 } })],
		}));
		expect(kpis.primaryMeter?.lastValue).toBeNull();
		expect(kpis.primaryMeter?.estimateValue).toBe(1200);
		expect(kpis.primaryMeter?.estimated).toBe(true);
	});

	it('uses a meter label when one is set, and a kind default otherwise', () => {
		expect(assetKpis(care({ meters: [meter(1, { label: 'Engine hours', kind: 'time', unit: 'h' })] })).primaryMeter?.label).toBe('Engine hours');
		expect(assetKpis(care({ meters: [meter(1, { kind: 'time', unit: 'h' })] })).primaryMeter?.label).toBe('Run hours');
		expect(assetKpis(care({ meters: [meter(1, { kind: 'count', unit: 'loads' })] })).primaryMeter?.label).toBe('Counter');
	});

	it('reads the newest entry (entries are newest-first) as last serviced', () => {
		const kpis = assetKpis(care({
			entries: [entry(2, 'Brake pads', '2026-08-01'), entry(1, 'Oil change', '2026-04-12')],
		}));
		expect(kpis.lastServiced).toEqual({ task: 'Brake pads', performedAt: '2026-08-01' });
	});

	it('derives ownership age and manual host from the asset', () => {
		const kpis = assetKpis(care({
			today: '2026-06-01',
			asset: asset(1, { acquiredAt: '2020-06-01', manualUrl: 'https://www.mazda.ca/owners' }),
		}));
		expect(kpis.ownershipAge).toBe('6 yrs');
		expect(kpis.manualHost).toBe('mazda.ca');
	});
});

// ---------------------------------------------------------------------------
// ownershipAge
// ---------------------------------------------------------------------------

describe('ownershipAge', () => {
	it('says nothing without a usable date', () => {
		expect(ownershipAge(null, '2026-06-01')).toBeNull();
		expect(ownershipAge(undefined, '2026-06-01')).toBeNull();
		expect(ownershipAge('not a date', '2026-06-01')).toBeNull();
		expect(ownershipAge('2020-01-01', 'not a date')).toBeNull();
	});

	it('says nothing about an acquisition in the future', () => {
		expect(ownershipAge('2027-01-01', '2026-06-01')).toBeNull();
	});

	it('reads anything under a month as "< 1 mo"', () => {
		expect(ownershipAge('2026-06-01', '2026-06-01')).toBe('< 1 mo');
		expect(ownershipAge('2026-05-15', '2026-06-01')).toBe('< 1 mo');
	});

	it('counts whole months, singular and plural', () => {
		expect(ownershipAge('2026-04-01', '2026-06-01')).toBe('2 mos');
		expect(ownershipAge('2026-05-01', '2026-06-01')).toBe('1 mo');
		expect(ownershipAge('2025-10-01', '2026-06-01')).toBe('8 mos');
	});

	it('switches to years at a full year', () => {
		expect(ownershipAge('2025-06-01', '2026-06-01')).toBe('1 yr');
		expect(ownershipAge('2024-06-01', '2026-06-01')).toBe('2 yrs');
		expect(ownershipAge('2019-06-15', '2026-06-01')).toBe('6 yrs');
	});

	it('does not count a month that has not completed yet', () => {
		// One day short of twelve full months.
		expect(ownershipAge('2025-06-02', '2026-06-01')).toBe('11 mos');
	});

	it('accepts Date objects', () => {
		expect(ownershipAge(new Date(Date.UTC(2020, 0, 1)), new Date(Date.UTC(2026, 0, 1)))).toBe('6 yrs');
	});
});

// ---------------------------------------------------------------------------
// manualHost
// ---------------------------------------------------------------------------

describe('manualHost', () => {
	it('says nothing for an empty or missing link', () => {
		expect(manualHost(null)).toBeNull();
		expect(manualHost(undefined)).toBeNull();
		expect(manualHost('')).toBeNull();
		expect(manualHost('   ')).toBeNull();
	});

	it('returns the hostname without a leading www', () => {
		expect(manualHost('https://www.mazda.ca/owners/manual')).toBe('mazda.ca');
		expect(manualHost('http://carrier.com/products')).toBe('carrier.com');
	});

	it('handles a bare host with a path', () => {
		expect(manualHost('mazda.ca/manual')).toBe('mazda.ca');
	});

	it('handles a protocol-relative link', () => {
		expect(manualHost('//example.com/x')).toBe('example.com');
	});

	it('never throws on a malformed URL, falling back to the raw string', () => {
		expect(() => manualHost(':::: not a url')).not.toThrow();
		expect(manualHost(':::: not a url')).toBe(':::: not a url');
		expect(manualHost('just some text')).toBe('just some text');
	});
});
