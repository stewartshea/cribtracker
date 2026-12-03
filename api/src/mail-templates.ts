// All outbound email copy lives here instead of inline at the call sites, so
// branding, tone and layout change in exactly one place. Renderers are pure
// functions of their input (no clock, no env, no network) so they can be
// asserted in tests without a mail server.
//
// Colours mirror web/src/app.css and the CribTracker logo: deep crib teal
// header, warm cream paper, espresso ink, and sun-gold CTA accent.

export interface RenderedEmail {
	subject: string;
	text: string;
	html: string;
}

import { isValidTimezone } from './timezone';

const BRAND = {
	ink: '#241B18',
	teal: '#1F5E56',
	cream: '#FBF7F0',
	gold: '#F4C152',
	coral: '#E76F51',
	muted: '#66544C',
} as const;

// Every interpolated value passes through here. Subject and family names are
// attacker-controllable, and an unescaped "<" would let a co-parent inject
// markup into mail that lands in someone else's inbox.
function esc(value: unknown): string {
	return String(value ?? '').replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
	);
}

// Table-based rather than flex/grid: Outlook's Word engine ignores modern
// layout, and a call-to-action that collapses to an unstyled block is worse
// than no button at all.
function layout(opts: {
	preheader: string;
	heading: string;
	intro: string;
	/** Pre-escaped bullet lines, for a digest rather than a single call to action. */
	list?: string[];
	cta?: { label: string; url: string };
	footnote?: string;
	closing: string;
}): string {
	const button = opts.cta
		? `<tr><td style="padding:8px 32px 24px 32px;">
				<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
					<td bgcolor="${BRAND.gold}" style="border-radius:10px;">
						<a href="${esc(opts.cta.url)}" style="display:inline-block;padding:14px 28px;
							font:600 15px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;
							color:${BRAND.ink};text-decoration:none;border-radius:10px;">${esc(opts.cta.label)}</a>
					</td>
				</tr></table>
			</td></tr>`
		: '';

	// The fallback URL is shown as selectable text so the email is still usable
	// in clients that strip the button or block remote images.
	const fallback = opts.cta
		? `<p style="margin:0 0 24px 0;font:400 13px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND.muted};word-break:break-all;">
				Or paste this link into your browser:<br>
				<a href="${esc(opts.cta.url)}" style="color:${BRAND.ink};">${esc(opts.cta.url)}</a>
			</p>`
		: '';

	const list = opts.list?.length
		? `<ul style="margin:20px 0 0 0;padding:0;list-style:none;">
			${opts.list.map((li) => `<li style="margin:0 0 10px 0;padding:12px 14px;background:${BRAND.cream};border-radius:10px;
				font:400 14px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND.ink};">${li}</li>`).join('')}
		</ul>`
		: '';

	const footnote = opts.footnote
		? `<p style="margin:0 0 16px 0;font:400 13px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND.muted};">${esc(opts.footnote)}</p>`
		: '';

	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
	<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(opts.preheader)}</span>
	<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.cream};padding:32px 12px;">
		<tr><td align="center">
			<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
				style="max-width:520px;background:#FFFDF9;border-radius:16px;overflow:hidden;
				border:1px solid rgba(36,27,24,0.12);">
				<tr><td style="padding:18px 32px;background:${BRAND.teal};border-bottom:3px solid ${BRAND.gold};">
					<p style="margin:0 0 4px 0;font:700 18px/1.1 'Avenir Next',-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;
					letter-spacing:0.02em;color:#FFF9F0;">CribTracker</p>
					<p style="margin:0;font:700 11px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;
					letter-spacing:0.14em;text-transform:uppercase;color:${BRAND.gold};">Family &amp; Home Care</p>
				</td></tr>
				<tr><td style="padding:28px 32px 0 32px;">
					<h1 style="margin:0 0 12px 0;font:700 24px/1.25 'Avenir Next',-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND.ink};">${esc(opts.heading)}</h1>
					<p style="margin:0;font:400 15px/1.65 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND.ink};">${esc(opts.intro)}</p>
					${list}
				</td></tr>
				${button}
				<tr><td style="padding:0 32px 32px 32px;">
					${fallback}
					${footnote}
					<p style="margin:0;font:400 15px/1.65 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND.ink};">${esc(opts.closing)}</p>
				</td></tr>
			</table>
			<p style="margin:16px 0 0 0;font:400 12px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND.muted};">
				Sent by CribTracker &middot; if this wasn't you, no action is needed.
			</p>
		</td></tr>
	</table>
</body></html>`;
}

function greeting(name?: string | null): string {
	const trimmed = String(name ?? '').trim();
	return trimmed ? `Hi ${trimmed},` : 'Hi,';
}

export function renderVerifyEmail(opts: { firstName?: string | null; url: string }): RenderedEmail {
	return {
		subject: 'Verify your CribTracker email',
		text: [
			greeting(opts.firstName),
			'',
			'Confirm your CribTracker account by opening the link below (valid 24 hours):',
			opts.url,
			'',
			'If you did not create this account, you can ignore this email.',
		].join('\n'),
		html: layout({
			preheader: 'Confirm your email address to finish setting up CribTracker.',
			heading: 'Confirm your email',
			intro: `${greeting(opts.firstName)} confirm your email address to finish setting up your CribTracker account. This link is valid for 24 hours.`,
			cta: { label: 'Verify my email', url: opts.url },
			footnote: 'If you did not create this account, you can ignore this email.',
			closing: 'Talk soon,',
		}),
	};
}

export function renderPasswordResetEmail(opts: { firstName?: string | null; url: string }): RenderedEmail {
	return {
		subject: 'Reset your CribTracker password',
		text: [
			greeting(opts.firstName),
			'',
			'Reset your CribTracker password by opening the link below:',
			opts.url,
			'',
			'If you did not request a password reset, you can ignore this email — your password stays as it is.',
		].join('\n'),
		html: layout({
			preheader: 'A password reset was requested for your CribTracker account.',
			heading: 'Reset your password',
			intro: `${greeting(opts.firstName)} someone requested a password reset for your CribTracker account. Use the button below to choose a new one.`,
			cta: { label: 'Reset my password', url: opts.url },
			footnote: 'If you did not request this, ignore this email — your password stays as it is.',
			closing: 'Talk soon,',
		}),
	};
}

export function renderFamilyInviteEmail(opts: {
	inviterName?: string | null;
	familyName: string;
	url: string;
}): RenderedEmail {
	const from = String(opts.inviterName ?? '').trim() || 'Someone';
	return {
		subject: `${from} invited you to join ${opts.familyName} on CribTracker`,
		text: [
			greeting(null),
			'',
			`${from} invited you to join "${opts.familyName}" on CribTracker, so you can help track feeding, sleep, and everything else that matters.`,
			'',
			'Accept the invitation by opening the link below:',
			opts.url,
			'',
			"You'll need to be signed in to CribTracker with the email address this invitation was sent to.",
			'',
			'If you were not expecting this, you can ignore this email.',
		].join('\n'),
		html: layout({
			preheader: `${from} invited you to join ${opts.familyName} on CribTracker.`,
			heading: `Join ${opts.familyName}`,
			intro: `${from} invited you to join “${opts.familyName}” on CribTracker, so you can help track feeding, sleep, and everything else that matters.`,
			cta: { label: 'Accept invitation', url: opts.url },
			footnote: `You'll need to be signed in to CribTracker with the email address this invitation was sent to. If you were not expecting this, you can ignore this email.`,
			closing: 'Talk soon,',
		}),
	};
}

export function renderSmtpTestEmail(opts: { to: string }): RenderedEmail {
	return {
		subject: 'CribTracker — SMTP test',
		text: [
			'This is a test email from CribTracker.',
			'',
			`SMTP is configured correctly. Delivered to ${opts.to}.`,
		].join('\n'),
		html: layout({
			preheader: 'Your CribTracker outbound email settings are working.',
			heading: 'Email is working',
			intro: 'This is a test message from CribTracker, sent to confirm your outbound email settings are configured correctly.',
			footnote: `Delivered to ${opts.to}. You can close this message — nothing else to do.`,
			closing: 'Talk soon,',
		}),
	};
}

export function renderAccountDeletedEmail(opts: { firstName?: string | null; familyDeleted?: boolean }): RenderedEmail {
	const whatHappened = opts.familyDeleted
		? 'this account was the owner of its family, so the family and all records that belonged to it were deleted as well'
		: 'this account was removed from its family; the family keeps its member profiles and tracked records';
	return {
		subject: 'Your CribTracker account has been deleted',
		text: [
			greeting(opts.firstName),
			'',
			`Your CribTracker account has been deleted. Because ${whatHappened}.`,
			'',
			'This cannot be undone. If you did not do this, contact whoever runs this CribTracker instance immediately.',
		].join('\n'),
		html: layout({
			preheader: 'Your CribTracker account has been deleted.',
			heading: 'Account deleted',
			intro: `Your CribTracker account has been deleted. Because ${whatHappened}.`,
			footnote: 'This cannot be undone. If you did not do this, contact whoever runs this CribTracker instance immediately.',
			closing: 'Take care,',
		}),
	};
}

/**
 * The heads-up that an account is about to be retired for inactivity.
 *
 * Deliberately calm and actionable rather than alarming: the whole point is to
 * give someone who has drifted away a clear way back, and the CTA is the one
 * gesture that cancels the clock. The same renderer serves both the 14-day and
 * the 7-day notice — only `daysRemaining` changes — so the two reads stay in
 * step.
 */
export function renderInactivityWarningEmail(opts: {
	firstName?: string | null;
	daysRemaining: number;
	inactiveDays: number;
	loginUrl: string;
}): RenderedEmail {
	const days = opts.daysRemaining;
	const plural = days === 1 ? 'day' : 'days';
	return {
		subject: `Your CribTracker account will be retired in ${days} ${plural}`,
		text: [
			greeting(opts.firstName),
			'',
			`Your CribTracker account has been inactive for about ${opts.inactiveDays} days, and accounts inactive that long are retired automatically.`,
			'',
			`Sign in within the next ${days} ${plural} to keep it. Signing in, or logging any family record, resets the inactivity clock.`,
			opts.loginUrl,
			'',
			'If you no longer need the account, no action is needed — it will be retired automatically.',
		].join('\n'),
		html: layout({
			preheader: `Sign in within ${days} ${plural} to keep your CribTracker account.`,
			heading: `Your account will be retired in ${days} ${plural}`,
			intro: `${greeting(opts.firstName)} your CribTracker account has been inactive for about ${opts.inactiveDays} days. Accounts inactive that long are retired automatically, so this is a heads-up before that happens.`,
			cta: { label: 'Sign in to keep my account', url: opts.loginUrl },
			footnote: `Sign in within ${days} ${plural} to keep your account. Signing in, or logging any family record, resets the inactivity clock.`,
			closing: 'Talk soon,',
		}),
	};
}

/**
 * Sent after a family has actually been retired. It can only ever be read, so
 * it is written to be clear about what happened and honest about the one path
 * back (an operator restoring a backup), not to invite a reply that nobody is
 * watching.
 */
export function renderAccountRetiredEmail(opts: {
	firstName?: string | null;
	inactiveDays: number;
}): RenderedEmail {
	return {
		subject: 'Your CribTracker account has been retired',
		text: [
			greeting(opts.firstName),
			'',
			`Your CribTracker account was retired because it had been inactive for ${opts.inactiveDays} days.`,
			'The account and its family records have been removed from this CribTracker instance.',
			'',
			'If this was a mistake, contact whoever runs this CribTracker instance — a recent backup may be able to restore it.',
		].join('\n'),
		html: layout({
			preheader: 'Your CribTracker account has been retired after a long period of inactivity.',
			heading: 'Account retired',
			intro: `${greeting(opts.firstName)} your CribTracker account was retired because it had been inactive for ${opts.inactiveDays} days. The account and its family records have been removed from this instance.`,
			footnote: 'If this was a mistake, contact whoever runs this CribTracker instance — a recent backup may be able to restore it.',
			closing: 'Take care,',
		}),
	};
}

export interface InventoryAlertLine {
	itemName: string;
	signalLabel: string;
	value: number;
	threshold: number;
	comparator: string;
	unit: string;
}

/**
 * One digest of every inventory rule currently matching. Grouped by item so an
 * item needing two things says so once, and written as a prompt to look rather
 * than an alarm, because most of these are early warnings rather than failures.
 */
export function renderInventoryAlertsEmail(opts: {
	firstName?: string | null;
	alerts: InventoryAlertLine[];
	inventoryUrl: string;
}): RenderedEmail {
	const atOrUnder = (c: string) => c === 'lte' || c === 'lt';
	const unit = (u: string) => (u === 'days' ? ' days' : ` ${u}`);
	const byItem = new Map<string, InventoryAlertLine[]>();
	for (const a of opts.alerts) {
		const list = byItem.get(a.itemName) ?? [];
		list.push(a);
		byItem.set(a.itemName, list);
	}

	const lines = [...byItem.entries()].map(([name, list]) => {
		const detail = list
			.map((a) => `${a.signalLabel} is ${Math.round(a.value * 10) / 10}${unit(a.unit)}, ${atOrUnder(a.comparator) ? 'at or under' : 'at or over'} ${a.threshold}`)
			.join('; ');
		return `- ${name}: ${detail}`;
	});

	const n = opts.alerts.length;
	return {
		subject: `CribTracker — ${n} inventory ${n === 1 ? 'item needs' : 'items need'} a look`,
		text: [
			`Hi${opts.firstName ? ' ' + opts.firstName : ''},`,
			'',
			`${n} inventory ${n === 1 ? 'item matches' : 'items match'} a rule you set:`,
			'',
			...lines,
			'',
			`Review them here: ${opts.inventoryUrl}`,
			'',
			'Nothing needs doing if the count is right. If a count has drifted, correcting it keeps the forecasts honest.',
			'',
			'You get this when a rule first matches. It will not nag while the same thing stays true.',
		].join('\n'),
		html: layout({
			preheader: 'Items matching your inventory rules.',
			heading: n === 1 ? 'One item needs a look' : `${n} items need a look`,
			intro: 'These match rules you set for your inventory. They are early warnings, not failures.',
			list: lines.map((l) => esc(l)),
			cta: { label: 'Review inventory', url: opts.inventoryUrl },
			footnote: 'You only get this when a rule first matches, so an unchanged item will not keep emailing you.',
			closing: 'Talk soon,',
		}),
	};
}

export interface AppointmentEmailLine {
	title: string;
	/** ISO 8601 timestamp of the appointment. */
	when: string;
	category?: string | null;
	memberName?: string | null;
}

/**
 * Date and time for a person, not a machine.
 *
 * `toLocaleString` is deliberate: an appointment is a wall-clock event
 * ("Thursday at 9:30"), so the day it falls on matters more than the absolute
 * instant. The `timeZone` is passed explicitly because the alternative is the
 * *server's* zone, which is wrong for every family that is not sitting next to
 * the API — and silently wrong, a plausible-looking hour on the wrong day.
 * Anything unparseable is passed through rather than shown as "Invalid Date".
 */
function appointmentWhen(iso: string, timeZone?: string): string {
	const t = Date.parse(iso);
	if (!Number.isFinite(t)) return iso;
	const options: Intl.DateTimeFormatOptions = {
		weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
	};
	// An unmappable name must not blank the whole line; falling back to the
	// default leaves a readable time rather than an exception in a mail sweep.
	if (timeZone && isValidTimezone(timeZone)) options.timeZone = timeZone;
	return new Date(t).toLocaleString('en-US', options);
}

/**
 * The weekly nudge listing what is booked in the weeks ahead.
 *
 * Written to be scanned on a phone between other things: one line per
 * appointment, who it is for and when, soonest first. It says nothing when
 * there is nothing booked — the caller sends nothing at all rather than an
 * empty list — so the email always means "there is something coming up".
 */
export function renderUpcomingAppointmentsEmail(opts: {
	firstName?: string | null;
	appointments: AppointmentEmailLine[];
	appointmentsUrl: string;
	/** The family's wall clock; the times in the mail are read on it. */
	timeZone?: string;
}): RenderedEmail {
	const describe = (a: AppointmentEmailLine) => {
		const who = a.memberName ? `${a.memberName}: ` : '';
		const category = a.category ? ` (${a.category})` : '';
		return `${who}${a.title}${category} — ${appointmentWhen(a.when, opts.timeZone)}`;
	};

	const lines = opts.appointments.map((a) => `- ${describe(a)}`);
	const n = opts.appointments.length;
	const soonest = opts.appointments[0];

	return {
		subject: `CribTracker — ${n} thing${n === 1 ? '' : 's'} coming up`,
		text: [
			`Hi${opts.firstName ? ' ' + opts.firstName : ''},`,
			'',
			`Here ${n === 1 ? 'is what' : 'are the things that'} is coming up for your family:`,
			'',
			...lines,
			'',
			`See them any time: ${opts.appointmentsUrl}`,
			'',
			'You asked to be reminded about what is coming up once a week. Turn it off in Settings whenever you like.',
		].join('\n'),
		html: layout({
			preheader: soonest ? `Next up: ${describe(soonest)}` : 'What is coming up.',
			heading: n === 1 ? 'One thing coming up' : `${n} things coming up`,
			intro: 'Here is what is on the calendar for your family.',
			list: lines.map((l) => esc(l)),
			cta: { label: 'View upcoming', url: opts.appointmentsUrl },
			footnote: 'You asked to be reminded about what is coming up once a week. Turn it off in Settings whenever you like.',
			closing: 'Talk soon,',
		}),
	};
}
