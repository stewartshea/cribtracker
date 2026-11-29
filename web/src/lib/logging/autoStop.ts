// src/lib/logging/autoStop.ts — who owns the auto-stop of a forgotten feed
// timer, and the one save path both owners share (issue #101).
//
// A running feed timer past the family's window is stopped and logged from
// whichever surface is watching it: the feed logger sheet (BreastTimer ->
// FeedLogger) when it is open, or the "In progress" strip on the page when it
// is not. Two writers over one localStorage key would log the feed twice, so
// both claim the key here first. The sheet also registers itself while its
// logger is mounted, which makes a strip tick yield to an open sheet — the
// sheet carries the notes/combo context the strip cannot see.
import { feedingAPI } from '$lib/api/records';
import { enqueueRecord } from './outbox';
import {
	breastTimerAutoStopDue, clearBreastTimer, feedTimerKey, notifyTimersChanged,
	readBreastTimer, type KeyValueStore,
} from './timers';
import { buildTimerFeed } from '$lib/breast';

/** Timer keys whose logger sheet is mounted; the strip yields to these. */
const sheetActive = new Set<string>();
/** Timer keys with an auto-stop write in flight, by either owner. */
const inFlight = new Set<string>();

export function markTimerSheetActive(key: string): void { sheetActive.add(key); }
export function clearTimerSheetActive(key: string): void { sheetActive.delete(key); }

/**
 * Claim the auto-stop for one timer key. A `strip` claim is refused while the
 * sheet for that key is mounted (the sheet will do it, with more context); any
 * claim is refused while another write is in flight. So exactly one of the two
 * surfaces ever writes the feed, and the loser sees `false` and stands down.
 */
export function claimAutoStop(key: string, source: 'sheet' | 'strip'): boolean {
	if (inFlight.has(key)) return false;
	if (source === 'strip' && sheetActive.has(key)) return false;
	inFlight.add(key);
	return true;
}

export function releaseAutoStop(key: string): void { inFlight.delete(key); }

/**
 * The one feed write both the sheet and the strip use, so an auto-logged feed
 * is exactly the record a manual Stop writes (issue #101). A network failure or
 * 5xx is queued in the outbox; a 4xx means the data is wrong and is re-thrown.
 */
export async function saveFeedRecord(payload: Parameters<typeof feedingAPI.create>[0]): Promise<'saved' | 'queued'> {
	try {
		await feedingAPI.create(payload);
		return 'saved';
	} catch (err: any) {
		if (err?.response && err.response.status < 500) throw err;
		enqueueRecord('feeding', payload);
		return 'queued';
	}
}

/** The one notice both surfaces show after an auto-log, so the wording matches. */
export function feedAutoStopMessage(minutes: number): string {
	return `Feed logged automatically after ${minutes} min — edit or delete it in the feed history if that isn't right.`;
}

export interface FeedAutoStopResult {
	/** The window (minutes) that triggered it, for the notice. */
	minutes: number;
}

/** The feed writer `tryAutoStopFeed` uses; injectable so tests can capture it. */
export type FeedSaver = (payload: Parameters<typeof feedingAPI.create>[0]) => Promise<'saved' | 'queued'>;

/**
 * Stop and log a stored FEED timer that has passed `minutes`, for the surface
 * watching it (the strip). Reads the key itself, refuses a paused timer
 * (`breastTimerAutoStopDue` requires a running side), claims the key, writes the
 * feed through the shared save path, then clears the timer and tells the page
 * to re-read.
 *
 * Returns null when there was nothing to do — not due, a paused timer, or
 * another writer already owns it. Only the feed key is ever read, so a pump or
 * sleep timer can never be auto-logged here.
 */
export async function tryAutoStopFeed(
	store: KeyValueStore,
	memberId: number,
	now: number,
	minutes: number,
	save: FeedSaver = saveFeedRecord,
): Promise<FeedAutoStopResult | null> {
	const key = feedTimerKey(memberId);
	const state = readBreastTimer(store, key);
	if (!breastTimerAutoStopDue(state, now, minutes)) return null;
	if (!claimAutoStop(key, 'strip')) return null;
	try {
		const feed = buildTimerFeed({ nowMs: now, ...state });
		if (!feed) return null;
		await save({ memberId, type: 'breast', ...feed });
		clearBreastTimer(store, key);
		notifyTimersChanged();
		return { minutes };
	} finally {
		releaseAutoStop(key);
	}
}
