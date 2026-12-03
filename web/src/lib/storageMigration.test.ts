import { describe, it, expect, beforeEach } from 'vitest';
import { migrateLegacyStorage } from './storageMigration';

function makeStorage(initial: Record<string, string> = {}): Storage {
	const map = new Map<string, string>(Object.entries(initial));
	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.has(key) ? map.get(key)! : null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, String(value));
		},
	};
}

describe('migrateLegacyStorage', () => {
	beforeEach(() => {
		// Reset module-level `ran` guard via dynamic re-import isn't needed when testing fresh module
	});

	it('copies legacy nido.* keys to cribtracker.* without overwriting existing cribtracker.* values', async () => {
		const storage = makeStorage({
			'nido.outbox': '[{"id":1}]',
			'nido.timer.feed.42': '{"startedAt":123}',
			'nido.theme': 'blush-dark',
			'cribtracker.theme': 'forest-light',
			'other.key': 'untouched',
		});

		const origWindow = globalThis.window;
		const origStorage = globalThis.localStorage;
		// @ts-expect-error minimal browser globals for unit test
		globalThis.window = {};
		globalThis.localStorage = storage;

		try {
			migrateLegacyStorage();
			expect(storage.getItem('cribtracker.outbox')).toBe('[{"id":1}]');
			expect(storage.getItem('cribtracker.timer.feed.42')).toBe('{"startedAt":123}');
			// Existing cribtracker.* key must not be clobbered
			expect(storage.getItem('cribtracker.theme')).toBe('forest-light');
			expect(storage.getItem('cribtracker.migratedFromNido')).toBe('1');
			expect(storage.getItem('other.key')).toBe('untouched');
		} finally {
			globalThis.window = origWindow;
			globalThis.localStorage = origStorage;
		}
	});
});
