import { describe, it, expect } from 'vitest';
import {
	emptyBreastTimer, toggleSide, saveBreastTimer, feedTimerKey, pumpTimerKey, sleepTimerKey,
	type KeyValueStore,
} from './timers';
import {
	tryAutoStopFeed, claimAutoStop, releaseAutoStop,
	markTimerSheetActive, clearTimerSheetActive, feedAutoStopMessage,
} from './autoStop';

function memoryStore(): KeyValueStore & { data: Record<string, string> } {
	const data: Record<string, string> = {};
	return {
		data,
		getItem: (k) => (k in data ? data[k] : null),
		setItem: (k, v) => { data[k] = v; },
		removeItem: (k) => { delete data[k]; },
	};
}

const T0 = Date.parse('2026-09-30T10:00:00.000Z');
const MIN = 60000;

/** Captures the payloads a stripped-down writer would have sent. */
function capture() {
	const calls: any[] = [];
	const save = async (payload: any) => { calls.push(payload); return 'saved' as const; };
	return { calls, save };
}

// Each test uses its own member id so the module-level claim sets — which live
// for the life of the test file — never leak between cases.
describe('tryAutoStopFeed', () => {
	it('logs a running feed past the window and clears the timer', async () => {
		const store = memoryStore();
		const key = feedTimerKey(101);
		saveBreastTimer(store, key, toggleSide(emptyBreastTimer(), 'left', T0));
		const { calls, save } = capture();

		const result = await tryAutoStopFeed(store, 101, T0 + 31 * MIN, 30, save);

		expect(result).toEqual({ minutes: 30 });
		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({ memberId: 101, type: 'breast', side: 'left' });
		expect(calls[0].startTime).toBe(new Date(T0).toISOString());
		expect(store.getItem(key)).toBeNull();
	});

	it('does nothing before the window', async () => {
		const store = memoryStore();
		const key = feedTimerKey(102);
		saveBreastTimer(store, key, toggleSide(emptyBreastTimer(), 'left', T0));
		const { calls, save } = capture();

		expect(await tryAutoStopFeed(store, 102, T0 + 20 * MIN, 30, save)).toBeNull();
		expect(calls).toHaveLength(0);
		expect(store.getItem(key)).not.toBeNull();
	});

	it('never auto-logs a paused timer, however much time it banked', async () => {
		const store = memoryStore();
		const key = feedTimerKey(103);
		let s = toggleSide(emptyBreastTimer(), 'left', T0);
		s = toggleSide(s, 'left', T0 + 90 * MIN);
		saveBreastTimer(store, key, s);
		const { calls, save } = capture();

		expect(await tryAutoStopFeed(store, 103, T0 + 4 * 60 * MIN, 30, save)).toBeNull();
		expect(calls).toHaveLength(0);
		expect(store.getItem(key)).not.toBeNull();
	});

	it('does nothing when the family has turned the auto-stop off', async () => {
		const store = memoryStore();
		const key = feedTimerKey(104);
		saveBreastTimer(store, key, toggleSide(emptyBreastTimer(), 'left', T0));
		const { calls, save } = capture();

		expect(await tryAutoStopFeed(store, 104, T0 + 60 * MIN, 0, save)).toBeNull();
		expect(calls).toHaveLength(0);
		expect(store.getItem(key)).not.toBeNull();
	});

	it('only ever touches the feed timer, never a pump or sleep one', async () => {
		const store = memoryStore();
		saveBreastTimer(store, pumpTimerKey(105), toggleSide(emptyBreastTimer(), 'right', T0));
		store.setItem(sleepTimerKey(105), JSON.stringify({ startedAt: T0 }));
		const { calls, save } = capture();

		expect(await tryAutoStopFeed(store, 105, T0 + 90 * MIN, 30, save)).toBeNull();
		expect(calls).toHaveLength(0);
		expect(store.getItem(pumpTimerKey(105))).not.toBeNull();
		expect(store.getItem(sleepTimerKey(105))).not.toBeNull();
	});

	it('folds both running sides into one feed', async () => {
		const store = memoryStore();
		const key = feedTimerKey(106);
		saveBreastTimer(store, key, toggleSide(toggleSide(emptyBreastTimer(), 'left', T0), 'right', T0 + MIN));
		const { calls, save } = capture();

		await tryAutoStopFeed(store, 106, T0 + 31 * MIN, 30, save);

		expect(calls).toHaveLength(1);
		expect(calls[0].side).toBe('both');
		expect(calls[0].leftDuration).toBe(31 * MIN);
		expect(calls[0].rightDuration).toBe(30 * MIN);
	});

	it('yields to the logger sheet while its timer is open, then takes over', async () => {
		const store = memoryStore();
		const key = feedTimerKey(107);
		saveBreastTimer(store, key, toggleSide(emptyBreastTimer(), 'left', T0));
		const { calls, save } = capture();

		markTimerSheetActive(key);
		expect(await tryAutoStopFeed(store, 107, T0 + 40 * MIN, 30, save)).toBeNull();
		expect(calls).toHaveLength(0);
		expect(store.getItem(key)).not.toBeNull();

		// Once the sheet is gone, the strip owns the timer again.
		clearTimerSheetActive(key);
		expect(await tryAutoStopFeed(store, 107, T0 + 40 * MIN, 30, save)).toEqual({ minutes: 30 });
		expect(calls).toHaveLength(1);
		expect(store.getItem(key)).toBeNull();
	});

	it('stands down while another writer already holds the timer', async () => {
		const store = memoryStore();
		const key = feedTimerKey(108);
		saveBreastTimer(store, key, toggleSide(emptyBreastTimer(), 'left', T0));
		const { calls, save } = capture();

		expect(claimAutoStop(key, 'sheet')).toBe(true);
		expect(await tryAutoStopFeed(store, 108, T0 + 40 * MIN, 30, save)).toBeNull();
		expect(calls).toHaveLength(0);
		releaseAutoStop(key);
	});
});

describe('claimAutoStop', () => {
	it('lets exactly one writer in at a time', () => {
		const key = feedTimerKey(120);
		expect(claimAutoStop(key, 'strip')).toBe(true);
		expect(claimAutoStop(key, 'sheet')).toBe(false);
		releaseAutoStop(key);
		expect(claimAutoStop(key, 'sheet')).toBe(true);
		releaseAutoStop(key);
	});

	it('refuses a strip claim while the sheet is mounted, but not the sheet', () => {
		const key = feedTimerKey(121);
		markTimerSheetActive(key);
		expect(claimAutoStop(key, 'strip')).toBe(false);
		expect(claimAutoStop(key, 'sheet')).toBe(true);
		releaseAutoStop(key);
		clearTimerSheetActive(key);
	});
});

describe('feedAutoStopMessage', () => {
	it('names the window and the correction path', () => {
		const message = feedAutoStopMessage(30);
		expect(message).toContain('after 30 min');
		expect(message).toContain('edit or delete it in the feed history');
	});
});
