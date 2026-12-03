import nodemailer from 'nodemailer';
import { getRegistryClient } from './namespaces';

export interface AppSettings {
	id: number;
	signup_enabled: number;
	email_verification: number;
	smtp_host: string | null;
	smtp_port: number | null;
	smtp_user: string | null;
	smtp_pass: string | null;
	smtp_from: string | null;
	inactivity_retirement_enabled: number;
	inactivity_retirement_days: number;
}

export async function getAppSettings(): Promise<AppSettings> {
	const registry = await getRegistryClient();
	const res = await registry.execute({ sql: 'SELECT * FROM app_settings WHERE id = 1 LIMIT 1', args: [] });
	const row = res.rows[0] as unknown as AppSettings | undefined;
	if (row) return row;
	await registry.execute({ sql: 'INSERT OR IGNORE INTO app_settings (id) VALUES (1)', args: [] });
	const retry = await registry.execute({ sql: 'SELECT * FROM app_settings WHERE id = 1 LIMIT 1', args: [] });
	return retry.rows[0] as unknown as AppSettings;
}

export function smtpConfigured(s: AppSettings): boolean {
	return !!(s.smtp_host && s.smtp_port);
}

// Effective signup policy. The SIGNUP_ENABLED env var is authoritative when
// set (e.g. SIGNUP_ENABLED=false hard-disables registration and cannot be
// overridden from the Admin panel); otherwise the DB setting applies so the
// toggle keeps working for operators who do not set the env var.
export function effectiveSignup(s: { signup_enabled: number }): { enabled: boolean; envLocked: boolean } {
	const env = process.env.SIGNUP_ENABLED;
	if (env !== undefined && env !== '') {
		return { enabled: String(env).toLowerCase() === 'true' || String(env) === '1', envLocked: true };
	}
	return { enabled: Number(s.signup_enabled ?? 1) === 1, envLocked: false };
}

/**
 * Effective inactivity-retirement policy, shaped exactly like effectiveSignup.
 *
 * INACTIVITY_RETIREMENT_ENABLED is authoritative when set, so a deployed
 * instance can lock the feature on or off regardless of what the Admin panel
 * last wrote; otherwise the DB toggle applies. The window is a property of the
 * policy rather than a lock, so it is read from the DB either way, with the
 * same 15-day floor the API validates against — a stored value below it (or a
 * missing one) is treated as the 60-day default rather than trusted.
 */
export function effectiveInactivityRetirement(
	s: { inactivity_retirement_enabled?: number; inactivity_retirement_days?: number },
): { enabled: boolean; envLocked: boolean; days: number } {
	const rawDays = Number(s?.inactivity_retirement_days);
	const days = rawDays >= 15 ? rawDays : 60;
	const env = process.env.INACTIVITY_RETIREMENT_ENABLED;
	if (env !== undefined && env !== '') {
		return {
			enabled: String(env).toLowerCase() === 'true' || String(env) === '1',
			envLocked: true,
			days,
		};
	}
	return { enabled: Number(s?.inactivity_retirement_enabled ?? 0) === 1, envLocked: false, days };
}

// Nodemailer defaults to a 120s connection timeout; with 587 firewalled in-cluster
// (only 2525 is open) that made every mail-sending request hang for two minutes.
const SMTP_CONNECT_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 20_000;

export interface MailContent {
	subject: string;
	text: string;
	html?: string;
}

export async function sendMail(s: AppSettings, to: string, message: MailContent): Promise<void> {
	if (!smtpConfigured(s)) {
		throw new Error('SMTP is not configured');
	}
	const transporter = nodemailer.createTransport({
		host: s.smtp_host!,
		port: s.smtp_port!,
		secure: (s.smtp_port === 465),
		auth: s.smtp_user && s.smtp_pass
			? { user: s.smtp_user, pass: s.smtp_pass }
			: undefined,
		connectionTimeout: SMTP_CONNECT_TIMEOUT_MS,
		socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
	});
	const from = s.smtp_from || `CribTracker <cribtracker@${s.smtp_host}>`;
	await transporter.sendMail({
		from,
		to,
		subject: message.subject,
		text: message.text,
		...(message.html ? { html: message.html } : {}),
	});
}

export function baseUrl(): string {
	const url = process.env.PUBLIC_URL || process.env.FRONTEND_URL || 'http://localhost:3001';
	return url.replace(/\/$/, '');
}