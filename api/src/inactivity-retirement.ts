// inactivity-retirement.ts
//
// Configurable inactivity retirement: warn a family that has drifted away,
// give it a real week to come back between notices, and only then retire it.
//
// This runs alongside the notification digest and obeys the same tenancy
// rule (AGENTS.md): it enumerates families from the *registry* and opens at
// most one family database at a time. It reaches into a family file only at
// the very end — to read first names for a personalized notice, or to remove
// the family — because the decision itself is entirely a registry question.
//
// The ladder is deliberately progressive rather than a single "is it older
// than N days" test. A family that has already been idle for 90 days when the
// operator switches this on is *not* deleted on the next sweep: it gets the
// 14-day notice, waits out the week, gets the 7-day notice, waits out another
// week, and only then is retired. That guarantees every person receives both
// warnings with a genuine gap before anything is destroyed, which is the whole
// point of warning them at all.

import { getRegistryClient, getFamilyClient, removeFamily } from './namespaces';
import {
	getAppSettings,
	effectiveInactivityRetirement,
	smtpConfigured,
	sendMail,
	baseUrl,
	type AppSettings,
	type MailContent,
} from './mail';
import { renderInactivityWarningEmail, renderAccountRetiredEmail } from './mail-templates';
import { log } from './logger';

const DAY_MS = 86_400_000;
const WARN_GAP_MS = 7 * DAY_MS;
const LEAD_14D_MS = 14 * DAY_MS;
const LEAD_7D_MS = 7 * DAY_MS;

export interface RetirementSweepResult {
	skipped?: 'disabled' | 'smtp-unconfigured';
	/** Active families examined. */
	families: number;
	/** Families given their 14-day notice this sweep. */
	warned14: number;
	/** Families given their 7-day final notice this sweep. */
	warned7: number;
	/** Families actually retired (and removed) this sweep. */
	retired: number;
	/** Warning and retirement emails delivered. */
	emailsSent: number;
	/** Families whose processing threw; one failure never stops the sweep. */
	errors: number;
}

interface FamilyRow {
	family_id: string;
	created_at: string | null;
	last_record_at: string | null;
}

interface MemberRow {
	email: string;
	user_id: string;
	role: string;
	is_platform_admin: number;
	last_login_at: string | null;
	created_at: string | null;
	inactivity_warn_14d_sent_at: string | null;
	inactivity_warn_7d_sent_at: string | null;
}

type SendMailFn = (settings: AppSettings, to: string, message: MailContent) => Promise<void>;

/** The newest parseable instant among the candidates, or null if none parse. */
function latestMs(values: Array<string | null | undefined>): number | null {
	let best: number | null = null;
	for (const value of values) {
		if (!value) continue;
		const t = Date.parse(value);
		if (!Number.isFinite(t)) continue;
		if (best === null || t > best) best = t;
	}
	return best;
}

function ageMs(value: string | null | undefined, nowMs: number): number | null {
	if (!value) return null;
	const t = Date.parse(value);
	return Number.isFinite(t) ? nowMs - t : null;
}

/**
 * First names for a set of accounts, read from the family's own database.
 *
 * Best-effort by design: the notice is still worth sending without a personal
 * greeting, and a family that cannot be opened here must not abort the sweep.
 * This is the single family-DB read the feature allows before a retirement.
 */
async function firstNamesFor(familyId: string, userIds: string[]): Promise<Map<string, string>> {
	const names = new Map<string, string>();
	if (userIds.length === 0) return names;
	try {
		const db = getFamilyClient(familyId);
		const placeholders = userIds.map(() => '?').join(',');
		const rows = (await db.execute({
			sql: `SELECT id, first_name FROM users WHERE id IN (${placeholders})`,
			args: userIds,
		})).rows as Array<{ id: unknown; first_name: unknown }>;
		for (const row of rows) {
			const name = row.first_name == null ? '' : String(row.first_name).trim();
			if (name) names.set(String(row.id), name);
		}
	} catch (err) {
		log.warn('could not read first names for an inactivity notice', {
			event: 'inactivity_first_names_failed',
			familyId,
			err,
		});
	}
	return names;
}

/**
 * One pass over every active family, advancing each up the warning ladder by at
 * most one rung. Returns counts for logging and for the digest summary.
 */
export async function runInactivityRetirementSweep(
	opts: { nowMs?: number; logger?: typeof log; sendMailFn?: SendMailFn } = {},
): Promise<RetirementSweepResult> {
	const logger = opts.logger ?? log;
	const nowMs = opts.nowMs ?? Date.now();
	const result: RetirementSweepResult = {
		families: 0,
		warned14: 0,
		warned7: 0,
		retired: 0,
		emailsSent: 0,
		errors: 0,
	};

	const settings = await getAppSettings();
	const policy = effectiveInactivityRetirement(settings);
	if (!policy.enabled) return { ...result, skipped: 'disabled' };

	// Never delete an account that cannot first be warned. A custom mail
	// function is the test seam and counts as "can warn"; no configured SMTP and
	// no seam means warn nobody, retire nobody.
	const mailer: SendMailFn = opts.sendMailFn ?? sendMail;
	if (!opts.sendMailFn && !smtpConfigured(settings)) {
		logger.warn('inactivity retirement is enabled but SMTP is not configured; no family was retired', {
			event: 'inactivity_smtp_unconfigured',
		});
		return { ...result, skipped: 'smtp-unconfigured' };
	}

	const registry = await getRegistryClient();
	const families = (await registry.execute({
		sql: `SELECT family_id, created_at, last_record_at
		      FROM families
		      WHERE status = 'active'
		      ORDER BY family_id`,
		args: [],
	})).rows as unknown as FamilyRow[];
	result.families = families.length;

	const nowIso = new Date(nowMs).toISOString();
	const retireDays = policy.days;

	for (const family of families) {
		try {
			const members = (await registry.execute({
				sql: `SELECT email, user_id, role, is_platform_admin, last_login_at, created_at,
				             inactivity_warn_14d_sent_at, inactivity_warn_7d_sent_at
				      FROM user_routing
				      WHERE family_id = ?
				      ORDER BY created_at, email`,
				args: [family.family_id],
			})).rows as unknown as MemberRow[];

			// Platform-admin protection: an account that administers the instance
			// is the person best placed to notice and turn this off, so a family
			// containing one is never warned and never retired. Any member is
			// enough; the whole family is shielded.
			if (members.some((m) => Number(m.is_platform_admin ?? 0) === 1)) continue;

			// Activity is the newest of: the family's own last record, every
			// member's last sign-in, and creation of the family or an account.
			// The creation fallbacks matter for a family that existed before these
			// stamps did, so nothing becomes instantly "infinitely idle".
			const lastActivityMs = latestMs([
				family.last_record_at,
				...members.map((m) => m.last_login_at),
				family.created_at,
				...members.map((m) => m.created_at),
			]);
			if (lastActivityMs === null) continue;

			const inactiveMs = nowMs - lastActivityMs;
			if (inactiveMs < (retireDays * DAY_MS - LEAD_14D_MS)) continue;

			// Stage 1 — 14-day warning. Sent to every member not yet warned, then
			// the sweep stops for this family: the 7-day notice must not follow in
			// the same pass, or the two would not be a week apart.
			const unwarned14 = members.filter((m) => !m.inactivity_warn_14d_sent_at);
			if (inactiveMs >= retireDays * DAY_MS - LEAD_14D_MS && unwarned14.length > 0) {
				const names = await firstNamesFor(family.family_id, unwarned14.map((m) => m.user_id));
				const sentUserIds: string[] = [];
				for (const member of unwarned14) {
					const message = renderInactivityWarningEmail({
						firstName: names.get(String(member.user_id)) ?? null,
						daysRemaining: 14,
						inactiveDays: retireDays,
						loginUrl: `${baseUrl()}/login`,
					});
					try {
						await mailer(settings, member.email, message);
						result.emailsSent += 1;
						sentUserIds.push(member.user_id);
					} catch (err) {
						result.errors += 1;
						logger.warn('inactivity 14-day notice failed', {
							event: 'inactivity_warn14_failed',
							familyId: family.family_id,
							email: member.email,
							err,
						});
					}
				}
				if (sentUserIds.length > 0) {
					await registry.execute({
						sql: `UPDATE user_routing
						      SET inactivity_warn_14d_sent_at = ?, updated_at = ?
						      WHERE user_id IN (${sentUserIds.map(() => '?').join(',')})`,
						args: [nowIso, nowIso, ...sentUserIds],
					});
					result.warned14 += 1;
				}
				continue;
			}

			// Stage 2 — 7-day final warning. Only after the 14-day notice has had
			// a full week, and only once every member has received that one.
			const every14OldEnough = members.length > 0 && members.every((m) => {
				const age = ageMs(m.inactivity_warn_14d_sent_at, nowMs);
				return age !== null && age >= WARN_GAP_MS;
			});
			const unwarned7 = members.filter((m) => !m.inactivity_warn_7d_sent_at);
			if (
				inactiveMs >= retireDays * DAY_MS - LEAD_7D_MS &&
				every14OldEnough &&
				unwarned7.length > 0
			) {
				const names = await firstNamesFor(family.family_id, unwarned7.map((m) => m.user_id));
				const sentUserIds: string[] = [];
				for (const member of unwarned7) {
					const message = renderInactivityWarningEmail({
						firstName: names.get(String(member.user_id)) ?? null,
						daysRemaining: 7,
						inactiveDays: retireDays,
						loginUrl: `${baseUrl()}/login`,
					});
					try {
						await mailer(settings, member.email, message);
						result.emailsSent += 1;
						sentUserIds.push(member.user_id);
					} catch (err) {
						result.errors += 1;
						logger.warn('inactivity 7-day notice failed', {
							event: 'inactivity_warn7_failed',
							familyId: family.family_id,
							email: member.email,
							err,
						});
					}
				}
				if (sentUserIds.length > 0) {
					await registry.execute({
						sql: `UPDATE user_routing
						      SET inactivity_warn_7d_sent_at = ?, updated_at = ?
						      WHERE user_id IN (${sentUserIds.map(() => '?').join(',')})`,
						args: [nowIso, nowIso, ...sentUserIds],
					});
					result.warned7 += 1;
				}
				continue;
			}

			// Stage 3 — retirement. Only after the 7-day notice has had its own
			// full week, and only once every member has received it.
			const every7OldEnough = members.length > 0 && members.every((m) => {
				const age = ageMs(m.inactivity_warn_7d_sent_at, nowMs);
				return age !== null && age >= WARN_GAP_MS;
			});
			if (inactiveMs >= retireDays * DAY_MS && every7OldEnough) {
				// Read the names before the family is gone — removeFamily deletes
				// the file these live in.
				const names = await firstNamesFor(family.family_id, members.map((m) => m.user_id));
				await removeFamily(family.family_id);
				result.retired += 1;
				for (const member of members) {
					const message = renderAccountRetiredEmail({
						firstName: names.get(String(member.user_id)) ?? null,
						inactiveDays: retireDays,
					});
					try {
						await mailer(settings, member.email, message);
						result.emailsSent += 1;
					} catch (err) {
						result.errors += 1;
						logger.warn('account-retired notice failed', {
							event: 'inactivity_retired_email_failed',
							familyId: family.family_id,
							email: member.email,
							err,
						});
					}
				}
				continue;
			}
		} catch (err) {
			result.errors += 1;
			logger.error('inactivity retirement failed for family', {
				event: 'inactivity_family_failed',
				familyId: family.family_id,
				err,
			});
		}
	}

	logger.info('inactivity retirement sweep complete', {
		event: 'inactivity_sweep',
		families: result.families,
		warned14: result.warned14,
		warned7: result.warned7,
		retired: result.retired,
		emailsSent: result.emailsSent,
		errors: result.errors,
	});
	return result;
}
