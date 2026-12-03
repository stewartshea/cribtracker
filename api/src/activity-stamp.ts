// activity-stamp.ts
//
// Best-effort activity stamps for the inactivity-retirement feature.
//
// These are the only writes that say "this account or family was alive just
// now". They live in the registry (not a family database) because the sweep
// must judge every family from the control plane alone, and they are
// deliberately fire-and-forget: a request that successfully created a record
// must never fail because the bookkeeping stamp could not be written.
//
// Both helpers are also the reset path for the warning ladder: signing in or
// logging a record clears any warning already sent, so a family that comes
// back is never retired on the strength of a notice it has just answered by
// returning.

import { getRegistryClient } from './namespaces';
import { log } from './logger';

/**
 * Record that this account just signed in. Clears the 14-day and 7-day
 * warning timestamps: those tell the sweep "a notice went out and has not
 * been answered", and a login is the answer.
 */
export async function recordUserLogin(userId: string, nowIso?: string): Promise<void> {
	const now = nowIso ?? new Date().toISOString();
	try {
		const registry = await getRegistryClient();
		await registry.execute({
			sql: `UPDATE user_routing
			      SET last_login_at = ?,
			          inactivity_warn_14d_sent_at = NULL,
			          inactivity_warn_7d_sent_at = NULL,
			          updated_at = ?
			      WHERE user_id = ?`,
			args: [now, now, userId],
		});
	} catch (err) {
		log.warn('could not stamp user login', { event: 'activity_stamp_login_failed', userId, err });
	}
}

/**
 * Record that a family just logged something. Stamps the family's activity and
 * clears every member's warning timestamps, so a family that keeps recording
 * is never nudged and never retired — one active caregiver protects the whole
 * family, which is the same rule the sweep applies to platform admins.
 *
 * Best-effort: a stamp failure must not turn a successful record write into an
 * error response.
 */
export async function recordFamilyActivity(familyId: string, nowIso?: string): Promise<void> {
	const now = nowIso ?? new Date().toISOString();
	try {
		const registry = await getRegistryClient();
		await registry.execute({
			sql: 'UPDATE families SET last_record_at = ?, updated_at = ? WHERE family_id = ?',
			args: [now, now, familyId],
		});
		await registry.execute({
			sql: `UPDATE user_routing
			      SET inactivity_warn_14d_sent_at = NULL,
			          inactivity_warn_7d_sent_at = NULL
			      WHERE family_id = ?`,
			args: [familyId],
		});
	} catch (err) {
		log.warn('could not stamp family activity', { event: 'activity_stamp_family_failed', familyId, err });
	}
}
