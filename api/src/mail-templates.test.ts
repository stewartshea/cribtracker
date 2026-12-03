// src/mail-templates.test.ts
import { describe, it, expect } from 'vitest';
import {
	renderVerifyEmail,
	renderPasswordResetEmail,
	renderFamilyInviteEmail,
	renderSmtpTestEmail,
	renderAccountDeletedEmail,
	renderUpcomingAppointmentsEmail,
	renderInactivityWarningEmail,
	renderAccountRetiredEmail,
} from './mail-templates';

const URL = 'https://cribtracker.test/join?family=abc&token=xyz';

describe('mail templates', () => {
	it('renders every template with subject, text and html parts', () => {
		const all = [
			renderVerifyEmail({ firstName: 'Ada', url: URL }),
			renderPasswordResetEmail({ firstName: 'Ada', url: URL }),
			renderFamilyInviteEmail({ inviterName: 'Ada', familyName: 'Lovelaces', url: URL }),
			renderSmtpTestEmail({ to: 'ada@example.com' }),
			renderAccountDeletedEmail({ firstName: 'Ada', familyDeleted: false }),
			renderAccountDeletedEmail({ firstName: 'Ada', familyDeleted: true }),
		];
		for (const mail of all) {
			expect(mail.subject.length).toBeGreaterThan(0);
			expect(mail.text.length).toBeGreaterThan(0);
			expect(mail.html).toContain('<!doctype html>');
		}
	});

	it('keeps the action link in both the text and html parts', () => {
		for (const mail of [renderVerifyEmail({ url: URL }), renderPasswordResetEmail({ url: URL })]) {
			expect(mail.text).toContain(URL);
			expect(mail.html).toContain('href="https://cribtracker.test/join?family=abc&amp;token=xyz"');
		}
	});

	// A co-parent controls the family name and their own display name, and both
	// are interpolated into HTML that lands in another person's inbox. Unescaped
	// markup here is stored-XSS-adjacent: it would let one family member inject
	// arbitrary HTML into every member's mail client.
	it('escapes untrusted values interpolated into html', () => {
		const mail = renderFamilyInviteEmail({
			inviterName: '<script>alert(1)</script>',
			familyName: '"><img src=x onerror=alert(2)>',
			url: URL,
		});
		expect(mail.html).not.toContain('<script>');
		expect(mail.html).not.toContain('<img');
		expect(mail.html).toContain('&lt;script&gt;');
		expect(mail.html).toContain('&lt;img src=x');
	});

	it('escapes a url containing ampersands instead of breaking the markup', () => {
		const mail = renderVerifyEmail({ url: 'https://cribtracker.test/?verify=a&b=c' });
		expect(mail.html).toContain('https://cribtracker.test/?verify=a&amp;b=c');
	});

	it('names the inviting account and family in the invite subject', () => {
		const mail = renderFamilyInviteEmail({ inviterName: 'Ada', familyName: 'Lovelaces', url: URL });
		expect(mail.subject).toContain('Ada');
		expect(mail.subject).toContain('Lovelaces');
	});

	it('falls back to a neutral greeting when no first name is known', () => {
		expect(renderVerifyEmail({ firstName: null, url: URL }).text).toContain('Hi,');
		expect(renderFamilyInviteEmail({ inviterName: '  ', familyName: 'Rivera', url: URL }).subject)
			.toContain('Someone');
	});

	it('never leaks a raw interpolation into the html without escaping', () => {
		const mail = renderFamilyInviteEmail({ familyName: 'a&b<c>"d"', url: URL });
		expect(mail.html).toContain('a&amp;b&lt;c&gt;&quot;d&quot;');
	});

	it('carries CribTracker branding in the wordmark, footer and subjects', () => {
		expect(renderVerifyEmail({ url: URL }).subject).toContain('CribTracker');
		expect(renderPasswordResetEmail({ url: URL }).subject).toContain('CribTracker');
		expect(renderSmtpTestEmail({ to: 'ada@example.com' }).subject).toContain('CribTracker');
		expect(renderAccountDeletedEmail({}).subject).toContain('CribTracker');

		const html = renderVerifyEmail({ url: URL }).html;
		expect(html).toContain('>CribTracker</p>');
		expect(html).toContain('Sent by CribTracker');
		expect(html).not.toContain('Nido');
	});
});

describe('upcoming email', () => {
	const line = { title: 'Six-week check', when: '2026-06-04T14:30:00.000Z', category: 'checkup', memberName: 'Nest' };

	it('names the count in the subject and lists each entry', () => {
		const one = renderUpcomingAppointmentsEmail({ firstName: 'Ada', appointments: [line], appointmentsUrl: URL });
		expect(one.subject).toContain('1 thing coming up');
		expect(one.text).toContain('Six-week check');
		expect(one.text).toContain('Nest');
		expect(one.html).toContain('<!doctype html>');
		expect(one.html).toContain('View upcoming');

		const two = renderUpcomingAppointmentsEmail({ appointments: [line, { ...line, title: 'Follow-up' }], appointmentsUrl: URL });
		expect(two.subject).toContain('2 things coming up');
	});

	it('keeps the link in both parts', () => {
		const mail = renderUpcomingAppointmentsEmail({ appointments: [line], appointmentsUrl: URL });
		expect(mail.text).toContain(URL);
		expect(mail.html).toContain('href="https://cribtracker.test/join?family=abc&amp;token=xyz"');
	});

	// An appointment title is free text a caregiver typed, and it is interpolated
	// into HTML that lands in another person's inbox.
	it('escapes appointment titles in the html part', () => {
		const mail = renderUpcomingAppointmentsEmail({
			appointments: [{ title: '<img src=x onerror=alert(1)>', when: '2026-06-04T14:30:00.000Z' }],
			appointmentsUrl: URL,
		});
		expect(mail.html).not.toContain('<img');
		expect(mail.html).toContain('&lt;img src=x');
	});

	it('does not crash on an unparseable date, and never prints Invalid Date', () => {
		const mail = renderUpcomingAppointmentsEmail({ appointments: [{ title: 'Odd', when: 'soon' }], appointmentsUrl: URL });
		expect(mail.text).toContain('soon');
		expect(mail.html).not.toContain('Invalid Date');
	});
});

describe('inactivity emails', () => {
	const loginUrl = 'https://cribtracker.test/login';

	it('renders both the 14-day and 7-day warnings with subject, text and html', () => {
		for (const daysRemaining of [14, 7]) {
			const mail = renderInactivityWarningEmail({ firstName: 'Ada', daysRemaining, inactiveDays: 60, loginUrl });
			expect(mail.subject.length).toBeGreaterThan(0);
			expect(mail.subject).toContain(String(daysRemaining));
			expect(mail.subject).toContain('CribTracker');
			expect(mail.text).toContain('Hi Ada,');
			expect(mail.html).toContain('<!doctype html>');
			// The one gesture that cancels the clock, and it is repeated in the
			// text part for clients that strip the button.
			expect(mail.text).toContain(loginUrl);
			expect(mail.html).toContain('href="https://cribtracker.test/login"');
			expect(mail.html).toContain('Sign in to keep my account');
		}
	});

	it('states when the account will be retired and why', () => {
		const mail = renderInactivityWarningEmail({ firstName: 'Ada', daysRemaining: 14, inactiveDays: 60, loginUrl });
		expect(mail.text).toContain('inactive for about 60 days');
		expect(mail.html).toContain('14 days');
	});

	it('renders the account-retired notice', () => {
		const mail = renderAccountRetiredEmail({ firstName: 'Ada', inactiveDays: 60 });
		expect(mail.subject).toContain('retired');
		expect(mail.subject).toContain('CribTracker');
		expect(mail.text).toContain('60 days');
		expect(mail.html).toContain('<!doctype html>');
	});

	it('uses a neutral greeting when no first name is known', () => {
		expect(renderInactivityWarningEmail({ firstName: null, daysRemaining: 14, inactiveDays: 60, loginUrl }).text)
			.toContain('Hi,');
		expect(renderAccountRetiredEmail({ firstName: null, inactiveDays: 60 }).text).toContain('Hi,');
	});

	// A first name is free text a user typed; it is interpolated into mail that
	// lands in an inbox, so it must not be able to inject markup.
	it('escapes an untrusted first name in the html part', () => {
		const warning = renderInactivityWarningEmail({
			firstName: '<img src=x onerror=alert(1)>', daysRemaining: 14, inactiveDays: 60, loginUrl,
		});
		expect(warning.html).not.toContain('<img');
		expect(warning.html).toContain('&lt;img src=x');

		const retired = renderAccountRetiredEmail({ firstName: '<script>alert(1)</script>', inactiveDays: 60 });
		expect(retired.html).not.toContain('<script>');
		expect(retired.html).toContain('&lt;script&gt;');
	});
});
