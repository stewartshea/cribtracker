// src/inactivity-retirement.test.ts
//
// The inactivity-retirement ladder: when activity is stamped, when a family is
// warned, and the guarantee that a family is never deleted without first
// receiving both notices with a real week between them.
import { describe, it, expect, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import app from './server';
import { getRegistryClient } from './namespaces';
import { recordFamilyActivity, recordUserLogin } from './activity-stamp';
import { effectiveInactivityRetirement } from './mail';
import { runInactivityRetirementSweep } from './inactivity-retirement';

const DAY_MS = 86_400_000;
// Anchored to the real clock so families created during a test (created_at =
// now) are not accidentally idle relative to this reference point.
const NOW0 = Date.now();

interface Family {
	token: string;
	familyId: string;
	userId: string;
	email: string;
	password: string;
}

interface Sent {
	to: string;
	subject: string;
	text: string;
}

async function call(token: string, method: string, path: string, body?: unknown) {
	const res = await app.fetch(new Request(`http://localhost${path}`, {
		method,
		headers: {
			'Content-Type': 'application/json',
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		...(body !== undefined ? { body: JSON.stringify(body) } : {}),
	}));
	return { status: res.status, body: (await res.json()) as Record<string, any> };
}

async function register(email: string, password = 'StrongP4ss!'): Promise<Family> {
	const { status, body } = await call('', 'POST', '/api/v1/auth/register', {
		email, password, firstName: 'Idle', lastName: 'Tester',
	});
	expect(status).toBe(200);
	const decoded = jwt.decode(body.token) as any;
	return { token: body.token, familyId: String(decoded.familyId), userId: String(decoded.userId), email, password };
}

/** Return the registry to a clean slate: nothing idle, retirement off, SMTP off. */
async function resetRegistry(): Promise<void> {
	const registry = await getRegistryClient();
	const ts = new Date(NOW0).toISOString();
	await registry.execute({ sql: 'UPDATE families SET created_at = ?, last_record_at = NULL', args: [ts] });
	await registry.execute({
		sql: `UPDATE user_routing
		      SET created_at = ?, last_login_at = ?, is_platform_admin = 0,
		          inactivity_warn_14d_sent_at = NULL, inactivity_warn_7d_sent_at = NULL`,
		args: [ts, ts],
	});
	await registry.execute({
		sql: `UPDATE app_settings
		      SET inactivity_retirement_enabled = 0, inactivity_retirement_days = 60,
		          signup_enabled = 1, email_verification = 0,
		          smtp_host = NULL, smtp_port = 587, smtp_user = NULL, smtp_pass = NULL, smtp_from = NULL
		      WHERE id = 1`,
		args: [],
	});
}

async function enableRetirement(days = 60): Promise<void> {
	const registry = await getRegistryClient();
	await registry.execute({
		sql: 'UPDATE app_settings SET inactivity_retirement_enabled = 1, inactivity_retirement_days = ? WHERE id = 1',
		args: [days],
	});
}

/** Make one family look idle by `idleDays` as measured from `nowMs`. */
async function makeIdle(familyId: string, idleDays: number, nowMs = NOW0): Promise<void> {
	const registry = await getRegistryClient();
	const ts = new Date(nowMs - idleDays * DAY_MS).toISOString();
	await registry.execute({
		sql: 'UPDATE families SET created_at = ?, last_record_at = NULL WHERE family_id = ?',
		args: [ts, familyId],
	});
	await registry.execute({
		sql: `UPDATE user_routing
		      SET created_at = ?, last_login_at = ?,
		          inactivity_warn_14d_sent_at = NULL, inactivity_warn_7d_sent_at = NULL
		      WHERE family_id = ?`,
		args: [ts, ts, familyId],
	});
}

async function familyExists(familyId: string): Promise<boolean> {
	const registry = await getRegistryClient();
	const rows = (await registry.execute({ sql: 'SELECT family_id FROM families WHERE family_id = ?', args: [familyId] })).rows;
	return rows.length > 0;
}

async function stamps(familyId: string) {
	const registry = await getRegistryClient();
	return (await registry.execute({
		sql: `SELECT last_login_at, inactivity_warn_14d_sent_at, inactivity_warn_7d_sent_at,
		             (SELECT last_record_at FROM families f WHERE f.family_id = user_routing.family_id) AS last_record_at
		      FROM user_routing WHERE family_id = ?`,
		args: [familyId],
	})).rows[0] as any;
}

function collector(): { sent: Sent[]; sendMailFn: (s: never, to: string, message: any) => Promise<void> } {
	const sent: Sent[] = [];
	return {
		sent,
		sendMailFn: async (_s: never, to: string, message: any) => {
			sent.push({ to, subject: message.subject, text: message.text });
		},
	};
}

beforeEach(async () => {
	delete process.env.INACTIVITY_RETIREMENT_ENABLED;
	await resetRegistry();
});

describe('effectiveInactivityRetirement', () => {
	it('defaults off with a 60-day window', () => {
		expect(effectiveInactivityRetirement({})).toEqual({ enabled: false, envLocked: false, days: 60 });
		expect(effectiveInactivityRetirement({ inactivity_retirement_enabled: 0, inactivity_retirement_days: 60 }))
			.toEqual({ enabled: false, envLocked: false, days: 60 });
	});

	it('honours the DB toggle and window', () => {
		expect(effectiveInactivityRetirement({ inactivity_retirement_enabled: 1, inactivity_retirement_days: 120 }))
			.toEqual({ enabled: true, envLocked: false, days: 120 });
	});

	it('clamps a window below the 15-day floor back to the default', () => {
		expect(effectiveInactivityRetirement({ inactivity_retirement_days: 5 }).days).toBe(60);
		expect(effectiveInactivityRetirement({ inactivity_retirement_days: Number.NaN }).days).toBe(60);
		expect(effectiveInactivityRetirement({ inactivity_retirement_days: 15 }).days).toBe(15);
	});

	it('lets the env var lock the feature on and off', () => {
		process.env.INACTIVITY_RETIREMENT_ENABLED = 'true';
		expect(effectiveInactivityRetirement({ inactivity_retirement_enabled: 0 })).toEqual({ enabled: true, envLocked: true, days: 60 });

		process.env.INACTIVITY_RETIREMENT_ENABLED = 'false';
		expect(effectiveInactivityRetirement({ inactivity_retirement_enabled: 1 })).toEqual({ enabled: false, envLocked: true, days: 60 });
	});
});

describe('activity stamps', () => {
	it('stamps last_login_at when an account registers', async () => {
		const family = await register('stamp-register@example.com');
		const row = await stamps(family.familyId);
		expect(typeof row.last_login_at).toBe('string');
	});

	it('stamps last_login_at on login and clears any warning stamps', async () => {
		const family = await register('stamp-login@example.com');
		const registry = await getRegistryClient();
		await registry.execute({
			sql: `UPDATE user_routing SET inactivity_warn_14d_sent_at = ?, inactivity_warn_7d_sent_at = ? WHERE family_id = ?`,
			args: [new Date(NOW0 - DAY_MS).toISOString(), new Date(NOW0 - DAY_MS).toISOString(), family.familyId],
		});

		const login = await call('', 'POST', '/api/v1/auth/login', { email: family.email, password: family.password });
		expect(login.status).toBe(200);

		const row = await stamps(family.familyId);
		expect(typeof row.last_login_at).toBe('string');
		expect(row.inactivity_warn_14d_sent_at).toBeNull();
		expect(row.inactivity_warn_7d_sent_at).toBeNull();
	});

	it('stamps last_record_at when a record is logged, and clears warning stamps', async () => {
		const family = await register('stamp-record@example.com');
		const member = await call(family.token, 'POST', `/api/v1/families/${family.familyId}/members`, {
			name: 'Kid', birthDate: '2025-01-01T00:00:00.000Z', gender: 'female',
		});
		expect([200, 201]).toContain(member.status);
		const memberId = member.body.member.id;

		// Wipe what member creation stamped, set warnings as if sent, then log a
		// feed and confirm the mutation both stamped activity and reset the ladder.
		const registry = await getRegistryClient();
		await registry.execute({ sql: 'UPDATE families SET last_record_at = NULL WHERE family_id = ?', args: [family.familyId] });
		await registry.execute({
			sql: `UPDATE user_routing SET inactivity_warn_14d_sent_at = ?, inactivity_warn_7d_sent_at = ? WHERE family_id = ?`,
			args: [new Date(NOW0 - DAY_MS).toISOString(), new Date(NOW0 - DAY_MS).toISOString(), family.familyId],
		});

		const feed = await call(family.token, 'POST', '/api/v1/feedings', {
			memberId, startTime: new Date().toISOString(), type: 'bottle',
		});
		expect([200, 201]).toContain(feed.status);

		const row = await stamps(family.familyId);
		expect(typeof row.last_record_at).toBe('string');
		expect(row.inactivity_warn_14d_sent_at).toBeNull();
		expect(row.inactivity_warn_7d_sent_at).toBeNull();
	});

	it('recordFamilyActivity stamps the family and clears every member warning', async () => {
		const family = await register('stamp-direct@example.com');
		const registry = await getRegistryClient();
		await registry.execute({
			sql: `UPDATE user_routing SET inactivity_warn_14d_sent_at = ?, inactivity_warn_7d_sent_at = ? WHERE family_id = ?`,
			args: [new Date(NOW0 - DAY_MS).toISOString(), new Date(NOW0 - DAY_MS).toISOString(), family.familyId],
		});

		await recordFamilyActivity(family.familyId, new Date(NOW0).toISOString());

		const row = await stamps(family.familyId);
		expect(row.last_record_at).toBe(new Date(NOW0).toISOString());
		expect(row.inactivity_warn_14d_sent_at).toBeNull();
		expect(row.inactivity_warn_7d_sent_at).toBeNull();

		// recordUserLogin is best-effort and never throws on an unknown id.
		await expect(recordUserLogin('nobody', new Date(NOW0).toISOString())).resolves.toBeUndefined();
	});
});

describe('runInactivityRetirementSweep', () => {
	it('does nothing when disabled', async () => {
		const family = await register('sweep-disabled@example.com');
		await makeIdle(family.familyId, 120);
		const { sent, sendMailFn } = collector();

		const result = await runInactivityRetirementSweep({ nowMs: NOW0, sendMailFn });

		expect(result.skipped).toBe('disabled');
		expect(sent).toHaveLength(0);
		expect(await familyExists(family.familyId)).toBe(true);
	});

	it('skips without deleting anything when SMTP is not configured and no mail seam is given', async () => {
		await enableRetirement();
		const family = await register('sweep-smtp@example.com');
		await makeIdle(family.familyId, 120);

		const result = await runInactivityRetirementSweep({ nowMs: NOW0 });

		expect(result.skipped).toBe('smtp-unconfigured');
		expect(result.retired).toBe(0);
		expect(await familyExists(family.familyId)).toBe(true);
	});

	it('never warns or retires a family that contains a platform admin', async () => {
		await enableRetirement();
		const family = await register('sweep-admin@example.com');
		const registry = await getRegistryClient();
		await registry.execute({ sql: 'UPDATE user_routing SET is_platform_admin = 1 WHERE family_id = ?', args: [family.familyId] });
		await makeIdle(family.familyId, 90);
		const { sent, sendMailFn } = collector();

		const result = await runInactivityRetirementSweep({ nowMs: NOW0, sendMailFn });

		expect(result.warned14).toBe(0);
		expect(result.warned7).toBe(0);
		expect(result.retired).toBe(0);
		expect(sent).toHaveLength(0);
		expect(await familyExists(family.familyId)).toBe(true);
	});

	it('walks 46d → 14-day warning, 53d → 7-day warning, 60d → retirement', async () => {
		await enableRetirement();
		const family = await register('sweep-lifecycle@example.com');
		await makeIdle(family.familyId, 46);
		const { sent, sendMailFn } = collector();

		const first = await runInactivityRetirementSweep({ nowMs: NOW0, sendMailFn });
		expect(first.warned14).toBe(1);
		expect(first.warned7).toBe(0);
		expect(first.retired).toBe(0);
		expect(await familyExists(family.familyId)).toBe(true);
		expect(sent).toHaveLength(1);
		expect(sent[0].subject).toContain('14 days');

		const second = await runInactivityRetirementSweep({ nowMs: NOW0 + 7 * DAY_MS, sendMailFn });
		expect(second.warned14).toBe(0);
		expect(second.warned7).toBe(1);
		expect(second.retired).toBe(0);
		expect(await familyExists(family.familyId)).toBe(true);
		expect(sent).toHaveLength(2);
		expect(sent[1].subject).toContain('7 days');

		const third = await runInactivityRetirementSweep({ nowMs: NOW0 + 14 * DAY_MS, sendMailFn });
		expect(third.retired).toBe(1);
		expect(await familyExists(family.familyId)).toBe(false);
		expect(sent).toHaveLength(3);
		expect(sent[2].subject).toContain('retired');
	});

	it('gives a pre-existing 90-day-idle family both notices with a week between them, not instant deletion', async () => {
		await enableRetirement();
		const family = await register('sweep-preexisting@example.com');
		await makeIdle(family.familyId, 90);
		const { sent, sendMailFn } = collector();

		const first = await runInactivityRetirementSweep({ nowMs: NOW0, sendMailFn });
		expect(first.retired).toBe(0);
		expect(first.warned14).toBe(1);
		expect(await familyExists(family.familyId)).toBe(true);
		expect(sent[0].subject).toContain('14 days');

		const second = await runInactivityRetirementSweep({ nowMs: NOW0 + 7 * DAY_MS, sendMailFn });
		expect(second.retired).toBe(0);
		expect(second.warned7).toBe(1);
		expect(await familyExists(family.familyId)).toBe(true);
		expect(sent[1].subject).toContain('7 days');

		const third = await runInactivityRetirementSweep({ nowMs: NOW0 + 14 * DAY_MS, sendMailFn });
		expect(third.retired).toBe(1);
		expect(await familyExists(family.familyId)).toBe(false);
		expect(sent[2].subject).toContain('retired');
	});

	it('cancels retirement when a user signs in after the 14-day warning', async () => {
		await enableRetirement();
		const family = await register('sweep-cancel@example.com');
		await makeIdle(family.familyId, 46);
		const { sent, sendMailFn } = collector();

		const first = await runInactivityRetirementSweep({ nowMs: NOW0, sendMailFn });
		expect(first.warned14).toBe(1);
		expect(sent).toHaveLength(1);

		const login = await call('', 'POST', '/api/v1/auth/login', { email: family.email, password: family.password });
		expect(login.status).toBe(200);
		const cleared = await stamps(family.familyId);
		expect(cleared.inactivity_warn_14d_sent_at).toBeNull();
		expect(cleared.inactivity_warn_7d_sent_at).toBeNull();

		// A month later the sign-in has reset the clock, so nothing further happens.
		const later = await runInactivityRetirementSweep({ nowMs: NOW0 + 30 * DAY_MS, sendMailFn });
		expect(later.warned14).toBe(0);
		expect(later.warned7).toBe(0);
		expect(later.retired).toBe(0);
		expect(await familyExists(family.familyId)).toBe(true);
		expect(sent).toHaveLength(1);
	});

	it('treats a recently logged record as activity even when logins are old', async () => {
		await enableRetirement();
		const family = await register('sweep-record-activity@example.com');
		await makeIdle(family.familyId, 90);
		const registry = await getRegistryClient();
		await registry.execute({
			sql: 'UPDATE families SET last_record_at = ? WHERE family_id = ?',
			args: [new Date(NOW0 - DAY_MS).toISOString(), family.familyId],
		});
		const { sent, sendMailFn } = collector();

		const result = await runInactivityRetirementSweep({ nowMs: NOW0, sendMailFn });

		expect(result.warned14).toBe(0);
		expect(result.retired).toBe(0);
		expect(sent).toHaveLength(0);
		expect(await familyExists(family.familyId)).toBe(true);
	});
});
