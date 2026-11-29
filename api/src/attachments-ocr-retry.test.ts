// src/attachments-ocr-retry.test.ts
//
// Re-running text extraction on a file that is already stored (issue #99).
//
// The point of the endpoint is that a scan does not have to be deleted and
// re-uploaded to be read again in another language, and that a retry can never
// make a good file worse. These cover the language round trip, the two ways a
// retry does not succeed (failed, empty) leaving earlier text intact, the
// validation boundary, and the tenancy boundary.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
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

async function upload(
	token: string,
	refType: string,
	refId: number,
	name: string,
	content: string,
	type = 'application/pdf',
	ocrLanguage?: string,
) {
	const form = new FormData();
	form.set('refType', refType);
	form.set('refId', String(refId));
	if (ocrLanguage) form.set('ocrLanguage', ocrLanguage);
	form.set('file', new File([content], name, { type }));
	const res = await app.fetch(new Request('http://localhost/api/v1/attachments', {
		method: 'POST',
		headers: { Authorization: `Bearer ${token}` },
		body: form,
	}));
	return { status: res.status, body: (await res.json()) as Record<string, any> };
}

afterEach(() => setOcrExtractor(null));

describe('attachments: re-running OCR from stored bytes', () => {
	let token = '';
	let assetId = 0;

	beforeAll(async () => {
		const reg = await call('POST', '', '/api/v1/auth/register', {
			email: 'ocr-retry@example.com', password: 'StrongP4ss!', firstName: 'Ocr', lastName: 'Retry',
		});
		token = reg.body.token;
		const asset = await call('POST', token, '/api/v1/home-assets', { name: 'The Wagon', category: 'vehicle' });
		assetId = asset.body.asset.id;
	});

	it('runs again in a chosen language and stores the new text, status and language', async () => {
		setOcrExtractor(async () => ({ status: 'empty', text: null }));
		const up = await upload(token, 'asset', assetId, 'facture.pdf', 'FRENCH-BYTES');
		expect(up.status).toBe(201);
		const id = up.body.attachment.id;
		expect(up.body.attachment.ocrStatus).toBe('empty');

		// The retry is handed the chosen language and returns its own result.
		let seen: string | null | undefined;
		setOcrExtractor(async (input) => {
			seen = input.language;
			return { status: 'done', text: 'Garage Dupont — vidange' };
		});
		const retry = await call('POST', token, `/api/v1/attachments/${id}/ocr`, { language: 'fra' });
		expect(retry.status).toBe(200);
		expect(seen).toBe('fra');
		expect(retry.body.attachment.ocrStatus).toBe('done');
		expect(retry.body.attachment.ocrText).toBe('Garage Dupont — vidange');
		expect(retry.body.attachment.ocrLanguage).toBe('fra');
		expect(retry.body.ocr).toMatchObject({ status: 'done', language: 'fra', preservedPreviousText: false });

		// And it is persisted, not just echoed.
		const list = await call('GET', token, `/api/v1/attachments?refType=asset&refId=${assetId}`);
		const found = list.body.attachments.find((a: any) => a.id === id);
		expect(found.ocrStatus).toBe('done');
		expect(found.ocrText).toBe('Garage Dupont — vidange');
		expect(found.ocrLanguage).toBe('fra');
	});

	it('is idempotent: a second run with the same language reaches the same rows', async () => {
		setOcrExtractor(async () => ({ status: 'done', text: 'Same text' }));
		const up = await upload(token, 'asset', assetId, 'again.pdf', 'BYTES');
		const id = up.body.attachment.id;

		const first = await call('POST', token, `/api/v1/attachments/${id}/ocr`, { language: 'spa' });
		const second = await call('POST', token, `/api/v1/attachments/${id}/ocr`, { language: 'spa' });
		expect(second.status).toBe(200);
		expect(second.body.attachment.ocrText).toBe('Same text');
		expect(second.body.attachment.ocrLanguage).toBe('spa');
		expect(first.body.attachment).toEqual(second.body.attachment);
	});

	it('keeps earlier good text when a retry fails, and reports the attempt', async () => {
		setOcrExtractor(async () => ({ status: 'done', text: 'Brake pads replaced' }));
		const up = await upload(token, 'asset', assetId, 'good.pdf', 'BYTES');
		const id = up.body.attachment.id;
		expect(up.body.attachment.ocrStatus).toBe('done');

		setOcrExtractor(async () => ({ status: 'failed', text: null }));
		const retry = await call('POST', token, `/api/v1/attachments/${id}/ocr`, { language: 'deu' });
		expect(retry.status).toBe(200);
		// The good text and its status survive...
		expect(retry.body.attachment.ocrStatus).toBe('done');
		expect(retry.body.attachment.ocrText).toBe('Brake pads replaced');
		// ...and so does the language it was actually read in (English), not the
		// language of the failed attempt.
		expect(retry.body.attachment.ocrLanguage).toBe('eng');
		// The attempt itself is reported honestly.
		expect(retry.body.ocr).toMatchObject({ status: 'failed', language: 'deu', preservedPreviousText: true });
	});

	it('keeps earlier good text when a retry comes back empty', async () => {
		setOcrExtractor(async () => ({ status: 'done', text: 'Cabin air filter' }));
		const up = await upload(token, 'asset', assetId, 'good2.pdf', 'BYTES');
		const id = up.body.attachment.id;

		setOcrExtractor(async () => ({ status: 'empty', text: null }));
		const retry = await call('POST', token, `/api/v1/attachments/${id}/ocr`, { language: 'ita' });
		expect(retry.body.attachment.ocrStatus).toBe('done');
		expect(retry.body.attachment.ocrText).toBe('Cabin air filter');
		expect(retry.body.ocr).toMatchObject({ status: 'empty', language: 'ita', preservedPreviousText: true });
	});

	it('accepts an empty body and uses the family default language', async () => {
		setOcrExtractor(async () => ({ status: 'empty', text: null }));
		const up = await upload(token, 'asset', assetId, 'nolang.pdf', 'BYTES');
		const id = up.body.attachment.id;

		let seen: string | null | undefined;
		setOcrExtractor(async (input) => {
			seen = input.language;
			return { status: 'done', text: 'Read' };
		});
		const retry = await call('POST', token, `/api/v1/attachments/${id}/ocr`, {});
		expect(retry.status).toBe(200);
		expect(seen).toBe('eng');
		expect(retry.body.attachment.ocrLanguage).toBe('eng');
	});

	it('rejects a language that is not in the allowlist with 400', async () => {
		setOcrExtractor(async () => ({ status: 'done', text: 'x' }));
		const up = await upload(token, 'asset', assetId, 'bad-lang.pdf', 'BYTES');
		const id = up.body.attachment.id;

		const res = await call('POST', token, `/api/v1/attachments/${id}/ocr`, { language: 'klingon' });
		expect(res.status).toBe(400);
	});

	it('cannot re-run another family\'s attachment', async () => {
		setOcrExtractor(async () => ({ status: 'done', text: 'Mine' }));
		const up = await upload(token, 'asset', assetId, 'mine.pdf', 'BYTES');
		const id = up.body.attachment.id;

		const other = await call('POST', '', '/api/v1/auth/register', {
			email: 'ocr-retry-other@example.com', password: 'StrongP4ss!', firstName: 'Other', lastName: 'Family',
		});
		const res = await call('POST', other.body.token, `/api/v1/attachments/${id}/ocr`, { language: 'eng' });
		// The other family's namespace simply does not contain the row.
		expect(res.status).toBe(404);
	});
});

describe('attachments: the upload records the language', () => {
	let token = '';
	let assetId = 0;

	beforeAll(async () => {
		const reg = await call('POST', '', '/api/v1/auth/register', {
			email: 'ocr-upload-lang@example.com', password: 'StrongP4ss!', firstName: 'Ocr', lastName: 'Upload',
		});
		token = reg.body.token;
		const asset = await call('POST', token, '/api/v1/home-assets', { name: 'The Van', category: 'vehicle' });
		assetId = asset.body.asset.id;
	});

	it('passes the chosen language to the extractor and stores it', async () => {
		let seen: string | null | undefined;
		setOcrExtractor(async (input) => {
			seen = input.language;
			return { status: 'done', text: 'Angebot' };
		});
		const up = await upload(token, 'asset', assetId, 'angebot.pdf', 'BYTES', 'application/pdf', 'deu');
		expect(up.status).toBe(201);
		expect(seen).toBe('deu');
		expect(up.body.attachment.ocrLanguage).toBe('deu');
	});

	it('refuses an unknown upload language with 400', async () => {
		setOcrExtractor(async () => ({ status: 'done', text: 'x' }));
		const up = await upload(token, 'asset', assetId, 'bad.pdf', 'BYTES', 'application/pdf', 'xx');
		expect(up.status).toBe(400);
	});
});
