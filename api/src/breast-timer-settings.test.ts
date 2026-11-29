// src/breast-timer-settings.test.ts
//
// The family setting behind issue #101: the breast timer auto-stops and logs
// the feed after this many minutes. Three things have to hold — the default is
// 30 on a fresh family, 0 is a real "off" choice (not "unset"), and the value
// survives an unrelated settings write, an export and a restore, because each
// of those paths rebuilds every column and a missed one silently drops the
// preference.
import { describe, it, expect, beforeAll } from 'vitest';
import jwt from 'jsonwebtoken';
import app from './server';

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

describe('breast timer auto-stop setting', () => {
	let token = '';
	let familyId = '';

	beforeAll(async () => {
		const reg = await call('POST', '', '/api/v1/auth/register', {
			email: 'auto-stop@example.com', password: 'StrongP4ss!', firstName: 'Auto', lastName: 'Stop',
		});
		token = reg.body.token;
		familyId = (jwt.decode(token) as any).familyId as string;
	});

	it('defaults to 30 minutes on a family that has never set it', async () => {
		const res = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(res.status).toBe(200);
		expect(res.body.settings.breastTimerAutoStopMinutes).toBe(30);
	});

	it('saves a window and reads it back', async () => {
		const put = await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastTimerAutoStopMinutes: 45 });
		expect(put.status).toBe(200);
		expect(put.body.settings.breastTimerAutoStopMinutes).toBe(45);

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastTimerAutoStopMinutes).toBe(45);
	});

	it('treats 0 as an explicit "off", not a missing value', async () => {
		const put = await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastTimerAutoStopMinutes: 0 });
		expect(put.status).toBe(200);
		expect(put.body.settings.breastTimerAutoStopMinutes).toBe(0);

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastTimerAutoStopMinutes).toBe(0);
	});

	it('refuses an out-of-range window rather than storing it', async () => {
		expect((await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastTimerAutoStopMinutes: 999 })).status).toBe(400);
		expect((await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastTimerAutoStopMinutes: -1 })).status).toBe(400);

		// And the bad writes did not overwrite the good value on the way out.
		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastTimerAutoStopMinutes).toBe(0);
	});

	it('keeps the window when an unrelated setting is written', async () => {
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastTimerAutoStopMinutes: 45 });
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { feedGroupingMinutes: 30 });
		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastTimerAutoStopMinutes).toBe(45);
		expect(get.body.settings.feedGroupingMinutes).toBe(30);
	});

	it('carries the window through export and restore', async () => {
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastTimerAutoStopMinutes: 45 });

		const exported = await call('GET', token, `/api/v1/families/${familyId}/export`);
		expect(exported.body.settings.breastTimerAutoStopMinutes).toBe(45);

		// Change it, then restore the backup and confirm the file's value wins.
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { breastTimerAutoStopMinutes: 20 });
		const restored = await call('POST', token, `/api/v1/families/${familyId}/restore`, { settings: { breastTimerAutoStopMinutes: 45 } });
		expect(restored.status).toBe(200);

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.breastTimerAutoStopMinutes).toBe(45);
	});
});
