// src/ocr-language-settings.test.ts
//
// The family-wide default OCR language (issue #99). Like the other family
// preferences, it has to default sensibly, survive an unrelated settings write
// (the update path rebuilds every column), and travel through export/restore.
// A new upload with no language named reads in this default.
import { describe, it, expect, beforeAll } from 'vitest';
import jwt from 'jsonwebtoken';
import app from './server';
import { setOcrExtractor } from './ocr';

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

describe('family default OCR language', () => {
	let token = '';
	let familyId = '';

	beforeAll(async () => {
		const reg = await call('POST', '', '/api/v1/auth/register', {
			email: 'ocr-language@example.com', password: 'StrongP4ss!', firstName: 'Ocr', lastName: 'Language',
		});
		token = reg.body.token;
		familyId = (jwt.decode(token) as any).familyId as string;
	});

	it('defaults to English on a family that has never chosen', async () => {
		const res = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(res.status).toBe(200);
		expect(res.body.settings.ocrLanguage).toBe('eng');
	});

	it('saves a language and reads it back', async () => {
		const put = await call('PUT', token, `/api/v1/families/${familyId}/settings`, { ocrLanguage: 'fra' });
		expect(put.status).toBe(200);
		expect(put.body.settings.ocrLanguage).toBe('fra');

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.ocrLanguage).toBe('fra');
	});

	it('refuses a language that is not in the allowlist', async () => {
		const put = await call('PUT', token, `/api/v1/families/${familyId}/settings`, { ocrLanguage: 'xx' });
		expect(put.status).toBe(400);

		// And it did not overwrite the good value on the way out.
		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.ocrLanguage).toBe('fra');
	});

	it('keeps the language when an unrelated setting is written', async () => {
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { ocrLanguage: 'deu' });
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { feedGroupingMinutes: 30 });
		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.ocrLanguage).toBe('deu');
		expect(get.body.settings.feedGroupingMinutes).toBe(30);
	});

	it('carries the language through export and restore', async () => {
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { ocrLanguage: 'spa' });

		const exported = await call('GET', token, `/api/v1/families/${familyId}/export`);
		expect(exported.body.settings.ocrLanguage).toBe('spa');

		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { ocrLanguage: 'eng' });
		const restored = await call('POST', token, `/api/v1/families/${familyId}/restore`, { settings: { ocrLanguage: 'spa' } });
		expect(restored.status).toBe(200);

		const get = await call('GET', token, `/api/v1/families/${familyId}/settings`);
		expect(get.body.settings.ocrLanguage).toBe('spa');
	});

	it('reads a new upload in the family default when no language is named', async () => {
		await call('PUT', token, `/api/v1/families/${familyId}/settings`, { ocrLanguage: 'nld' });
		const asset = await call('POST', token, '/api/v1/home-assets', { name: 'Het Huis', category: 'vehicle' });

		let seen: string | null | undefined;
		setOcrExtractor(async (input) => {
			seen = input.language;
			return { status: 'done', text: 'Handleiding' };
		});
		const form = new FormData();
		form.set('refType', 'asset');
		form.set('refId', String(asset.body.asset.id));
		form.set('file', new File(['BYTES'], 'handleiding.pdf', { type: 'application/pdf' }));
		const res = await app.fetch(new Request('http://localhost/api/v1/attachments', {
			method: 'POST',
			headers: { Authorization: `Bearer ${token}` },
			body: form,
		}));
		const body = await res.json() as Record<string, any>;
		expect(res.status).toBe(201);
		expect(seen).toBe('nld');
		expect(body.attachment.ocrLanguage).toBe('nld');
		setOcrExtractor(null);
	});
});
