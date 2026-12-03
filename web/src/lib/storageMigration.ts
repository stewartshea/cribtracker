// storageMigration.ts
// Idempotent one-time client migration from legacy `nido.*` localStorage keys
// to `cribtracker.*`. Runs early in `+layout.svelte` before theme, start page,
// timers, or the offline outbox are read so existing sessions never lose
// unsynced writes or running timers across the rebrand.

const LEGACY_PREFIX = 'nido.';
const NEXT_PREFIX = 'cribtracker.';
const DONE_KEY = 'cribtracker.migratedFromNido';

let ran = false;

export function migrateLegacyStorage(): void {
	if (ran || typeof window === 'undefined' || typeof localStorage === 'undefined') return;
	ran = true;
	try {
		if (localStorage.getItem(DONE_KEY) === '1') return;
		const legacyKeys: string[] = [];
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (key && key.startsWith(LEGACY_PREFIX)) {
				legacyKeys.push(key);
			}
		}
		for (const oldKey of legacyKeys) {
			const newKey = NEXT_PREFIX + oldKey.slice(LEGACY_PREFIX.length);
			if (localStorage.getItem(newKey) === null) {
				const value = localStorage.getItem(oldKey);
				if (value !== null) {
					localStorage.setItem(newKey, value);
				}
			}
		}
		localStorage.setItem(DONE_KEY, '1');
	} catch {
		// Private browsing or storage quota errors must never block app boot.
	}
}
