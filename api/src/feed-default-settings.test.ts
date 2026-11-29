// src/feed-default-settings.test.ts
//
// The family setting behind issue #100: the usual breast-feed amount reports
// use to estimate daily intake. It is nullable on purpose — absent means "no
// estimate", which is every family's behaviour before the feature — and it has
// to survive an unrelated settings write, an export and a restore, because each
// of those paths rebuilds every column and a missed one silently drops it.
import { describe, it, expect, beforeAll } from 'vitest';
import jwt from 'jsonwebtoken';
import app from './server';
import { getFamilyClient } from './namespaces';
import { FAMILY_MIGRATIONS } from './migrations';
import type { RawDatabase } from './db-core';

async function call(method: string, token: string, path: string, body?: unknown) {
	const res = await app.fetch(
		new Request(`http://localhost${path}`, {
			method,
			headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
	);
	return { status: res.status, body: (await res.json()) as Record<string, any> };
}

describe('breast-feed default amount setting', () => {
	let token = '';
	let familyId = '';

	beforeAll(async () => {
		const reg = await call('POST', '', '/api/v1/auth/register', {
			email: 'feed-default@example.com', password: 'StrongP4ss!', firstName: 'Feed', lastName: 'Default',
		});
		token = reg.body.token;
		familyId = (jwt.decode(token) as any).familyId as string;
	});

	it('defaults to no estimate on a fresh family', async () => {
		const res = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(res.status).toBe(200);
		expect(res.body.settings.breastFeedDefaultOz).toBeNull();
		expect(res.body.settings.breastFeedDefaultBasis).toBeNull();
		expect(res.body.settings.breastFeedDefaultOzLeft).toBeNull();
		expect(res.body.settings.breastFeedDefaultOzRight).toBeNull();
	});

	it('saves a per-feed amount and reads it back', async () => {
		const put = await call('PUT', token, `/api/v1/families/${familyId}/settings`, {
			breastFeedDefaultBasis: 'feed', breastFeedDefaultOz: 3.5,
		});
		expect(put.status).toBe(200);
		expect(put.body.settings.breastFeedDefaultBasis).toBe('feed');
		expect(put.body.settings.breastFeedDefaultOz).toBe(3.5);

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastFeedDefaultOz).toBe(3.5);
	});

	it('saves a per-breast amount with both sides and reads it back', async () => {
		const put = await call('PUT', token, `/api/v1/families/${familyId}/settings`, {
			breastFeedDefaultBasis: 'side', breastFeedDefaultOzLeft: 4, breastFeedDefaultOzRight: 3.5,
		});
		expect(put.status).toBe(200);
		expect(put.body.settings.breastFeedDefaultBasis).toBe('side');
		expect(put.body.settings.breastFeedDefaultOzLeft).toBe(4);
		expect(put.body.settings.breastFeedDefaultOzRight).toBe(3.5);

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastFeedDefaultOzLeft).toBe(4);
		expect(get.body.settings.breastFeedDefaultOzRight).toBe(3.5);
	});

	it('clears the estimate back to none with explicit nulls', async () => {
		const put = await call('PUT', token, `/api/v1/families/${familyId}/settings`, {
			breastFeedDefaultBasis: null, breastFeedDefaultOz: null, breastFeedDefaultOzLeft: null, breastFeedDefaultOzRight: null,
		});
		expect(put.status).toBe(200);
		expect(put.body.settings.breastFeedDefaultOz).toBeNull();
		expect(put.body.settings.breastFeedDefaultBasis).toBeNull();

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastFeedDefaultOz).toBeNull();
		expect(get.body.settings.breastFeedDefaultOzLeft).toBeNull();
	});

	it('refuses an out-of-range amount or an unknown basis rather than storing them', async () => {
		expect((await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastFeedDefaultOz: 41 })).status).toBe(400);
		expect((await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastFeedDefaultOz: -1 })).status).toBe(400);
		expect((await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastFeedDefaultBasis: 'bottle' })).status).toBe(400);
	});

	it('keeps the estimate when an unrelated setting is written', async () => {
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastFeedDefaultBasis: 'feed', breastFeedDefaultOz: 3.5 });
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { feedGroupingMinutes: 30 });
		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastFeedDefaultOz).toBe(3.5);
		expect(get.body.settings.feedGroupingMinutes).toBe(30);
	});

	it('carries the estimate through export and restore', async () => {
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, {
			breastFeedDefaultBasis: 'side', breastFeedDefaultOzLeft: 4, breastFeedDefaultOzRight: 3.5,
		});

		const exported = await call('GET', token, `/api/v1/families/${familyId}/export`);
		expect(exported.body.settings.breastFeedDefaultBasis).toBe('side');
		expect(exported.body.settings.breastFeedDefaultOzLeft).toBe(4);
		expect(exported.body.settings.breastFeedDefaultOzRight).toBe(3.5);

		// Change it, then restore the backup and confirm the file's value wins.
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastFeedDefaultBasis: 'feed', breastFeedDefaultOz: 2 });
		const restored = await call('POST', token, `/api/v1/families/${familyId}/restore`, {
			settings: { breastFeedDefaultBasis: 'side', breastFeedDefaultOzLeft: 4, breastFeedDefaultOzRight: 3.5 },
		});
		expect(restored.status).toBe(200);

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastFeedDefaultBasis).toBe('side');
		expect(get.body.settings.breastFeedDefaultOzLeft).toBe(4);
		expect(get.body.settings.breastFeedDefaultOzRight).toBe(3.5);
	});

	it('re-runs the migration harmlessly when the columns are already there', () => {
		// The guard exists for an interrupted upgrade or a rewound user_version;
		// a plain ADD COLUMN there would throw and block the family from opening.
		const db = getFamilyClient(familyId);
		const raw = (db as any).raw as RawDatabase;
		const migration = FAMILY_MIGRATIONS.find((m) => m.version === 52)!;
		expect(migration).toBeTruthy();
		expect(() => migration.run!(raw)).not.toThrow();

		const cols = raw.pragma('table_info(family_settings)') as Array<{ name: string }>;
		for (const name of ['breast_feed_default_oz', 'breast_feed_default_basis', 'breast_feed_default_oz_left', 'breast_feed_default_oz_right']) {
			expect(cols.filter((c) => c.name === name)).toHaveLength(1);
		}
	});
});
