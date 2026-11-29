// routes/attachments.ts
//
// Files attached to a record.
//
// The bytes go through the encrypted blob store, so an attachment is inside the
// same tenancy boundary as everything else: its key is derived from the family
// and its address is authenticated, which is what the older plaintext `photos`
// directory does not do.
//
// `ref_type` names the table the file hangs off, not the tracking category.
// A vitamin dose, a vet appointment and a GP visit are all events rows, so
// they are all ref_type='event' — which is why adding attachments here
// covers all of them without new entities. A booked-but-not-yet-happened
// plan is 'plan'.
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { NAMESPACE_HOUSEHOLD_ID, type SqliteFacade } from '../db-core';
import { type AuthEnv } from '../auth';
import { EncryptedBlobStore } from '../blob-store';
import { resolveTrackableMember } from '../member-scope';
import { extractAttachmentText, sniffContentType, type OcrResult, type OcrStatus } from '../ocr';
import {
	DEFAULT_OCR_LANGUAGE, OCR_LANGUAGE_CODES, isSupportedOcrLanguage,
} from '../ocr-languages';

const attachmentRoutes = new Hono<AuthEnv>();

/** ref_type -> the table it points at. */
const REF_TABLES: Record<string, string> = {
	feeding: 'feedings',
	diaper: 'diapers',
	sleep: 'sleep',
	growth: 'growth',
	// The events/plans split (§3.6): a record is an 'event', a booking a
	// 'plan'. 'milestone' stays for one release because rows written before
	// the migration are gone from the picker but not from history.
	milestone: 'events',
	event: 'events',
	plan: 'plans',
	vaccination: 'vaccinations',
	mood: 'moods',
	journal: 'journal_entries',
	subject: 'subjects',
	// HOME modules: a photo or manual for the thing itself, and the receipt or
	// before/after photo for the work done on it. Neither table carries a
	// subject_id — an asset belongs to the family, not to a person — so these
	// are resolved by existence alone (see SUBJECTLESS).
	asset: 'home_assets',
	maintenance: 'maintenance_entries',
};

/** Ref types whose table has no subject_id: family-scoped, not member-scoped. */
const SUBJECTLESS = new Set(['asset', 'maintenance']);

const MAX_BYTES = 25 * 1024 * 1024;

// A member's whole attachment set is fetched in one request so the activity
// history can put files on their rows without one request per record. The
// history renders at most a few hundred rows, so this cap is far above what a
// page can display; anything older simply waits for a filtered view.
const LIST_LIMIT = 1000;

/** The REST shape of one attachment row. */
export function shapeAttachment(r: any) {
	return {
		id: Number(r.id),
		subjectId: r.subject_id === null || r.subject_id === undefined ? null : Number(r.subject_id),
		refType: String(r.ref_type),
		refId: Number(r.ref_id),
		filename: r.filename ?? null,
		contentType: String(r.content_type),
		size: Number(r.size),
		ocrStatus: (r.ocr_status ?? null) as 'done' | 'empty' | 'unavailable' | 'failed' | null,
		ocrText: r.ocr_text ?? null,
		// The language the text was read in (issue #99). Null on a legacy row
		// and on an upload that never ran OCR; read as English.
		ocrLanguage: r.ocr_language ?? null,
		createdAt: r.created_at,
		createdBy: r.created_by ?? null,
		url: `/api/v1/attachments/${Number(r.id)}/file`,
	};
}

let store: EncryptedBlobStore | null = null;
function blobStore(): EncryptedBlobStore {
	if (!store) store = EncryptedBlobStore.fromEnv();
	return store;
}

/**
 * The family's default OCR language, or English when unset.
 *
 * Read from the family DB this request already authenticated against — never a
 * value from the body — so the default is the family's own preference and
 * cannot be steered across families.
 */
async function familyOcrLanguage(db: SqliteFacade): Promise<string> {
	const row = (await db.execute({
		sql: 'SELECT ocr_language FROM family_settings WHERE family_id = ? LIMIT 1',
		args: [NAMESPACE_HOUSEHOLD_ID],
	})).rows[0] as { ocr_language?: string | null } | undefined;
	return isSupportedOcrLanguage(row?.ocr_language) ? String(row?.ocr_language) : DEFAULT_OCR_LANGUAGE;
}

/**
 * Does this record exist in this family, and which subject is it for?
 *
 * A profile attachment is addressed by the member id, because that is the id
 * every caller and every screen already has. It is resolved to the subjects row
 * here rather than pushed onto the caller: family_members.id and subjects.id are
 * different numbers that only sometimes coincide, and making the UI know that
 * would be the exact confusion the subject rename existed to remove.
 */
async function resolveRef(db: SqliteFacade, refType: string, refId: number): Promise<{ subjectId: number | null } | null> {
	if (refType === 'subject') {
		const member = (await db.execute({
			sql: 'SELECT legacy_subject_id FROM family_members WHERE id = ? LIMIT 1',
			args: [refId],
		})).rows[0] as { legacy_subject_id?: number } | undefined;
		if (!member || member.legacy_subject_id === null || member.legacy_subject_id === undefined) return null;
		return { subjectId: Number(member.legacy_subject_id) };
	}
	const table = REF_TABLES[refType];
	if (!table) return null;
	const subjectless = SUBJECTLESS.has(refType);
	const row = (await db.execute({
		sql: subjectless
			? `SELECT id FROM ${table} WHERE id = ? LIMIT 1`
			: `SELECT subject_id FROM ${table} WHERE id = ? LIMIT 1`,
		args: [refId],
	})).rows[0] as { id?: number; subject_id?: number } | undefined;
	if (!row) return null;
	if (subjectless) return { subjectId: null };
	return { subjectId: row.subject_id === undefined || row.subject_id === null ? null : Number(row.subject_id) };
}

// POST / — multipart: refType, refId, file
attachmentRoutes.post('/', async (c) => {
	const db = c.get('db');
	const familyId = c.get('familyId');
	const userId = c.get('userId');

	const form = await c.req.formData();
	const refType = String(form.get('refType') ?? '');
	const refId = Number(form.get('refId') ?? 0);
	const file = form.get('file');
	const note = form.get('note');

	if (!REF_TABLES[refType]) {
		return c.json({ error: `refType must be one of ${Object.keys(REF_TABLES).join('|')}` }, 400);
	}
	if (!Number.isInteger(refId) || refId <= 0) return c.json({ error: 'refId is required' }, 400);
	if (!file || typeof file === 'string') return c.json({ error: 'Missing file' }, 400);
	if (file.size > MAX_BYTES) return c.json({ error: `File exceeds the ${MAX_BYTES} byte limit` }, 413);

	const ref = await resolveRef(db, refType, refId);
	if (!ref) return c.json({ error: 'Record not found' }, 404);

	// The chosen language, validated at the boundary: an unknown code is a 400
	// rather than a silent English fallback, so a caller notices its typo.
	// Absent means "use the family's default".
	const rawLanguage = form.get('ocrLanguage');
	if (rawLanguage !== null && rawLanguage !== undefined && rawLanguage !== '' && !isSupportedOcrLanguage(String(rawLanguage))) {
		return c.json({ error: `ocrLanguage must be one of ${OCR_LANGUAGE_CODES.join('|')}` }, 400);
	}
	const language = isSupportedOcrLanguage(rawLanguage) ? String(rawLanguage) : await familyOcrLanguage(db);

	try {
		const bytes = Buffer.from(await file.arrayBuffer());
		// Sniff the real type: a mobile capture often arrives as
		// `application/octet-stream`, which would both mangle the stored type
		// and stop OCR from ever running.
		const contentType = sniffContentType(bytes, file.type, file.name);
		const put = await blobStore().put(familyId, Readable.from(bytes), { maxBytes: MAX_BYTES });
		// Best-effort text extraction: the upload must never fail because a
		// receipt could not be read. The status rides back on the row so the UI
		// can show "Not searchable" instead of pretending it worked.
		//
		// When the client already ran `/ocr-preview`, it sends the status and
		// text back with the upload: reuse that instead of paying tesseract a
		// second time on the same bytes.
		const suppliedStatus = form.get('ocrStatus');
		const ocr: OcrResult =
			suppliedStatus && ['done', 'empty', 'unavailable', 'failed'].includes(String(suppliedStatus))
				? {
					status: String(suppliedStatus) as OcrStatus,
					text: form.get('ocrText') ? String(form.get('ocrText')) : null,
				}
				: await extractAttachmentText({
					buffer: bytes,
					contentType,
					filename: file.name || null,
					language,
				});
		const ins = await db.execute({
			sql: `INSERT INTO attachments (subject_id, ref_type, ref_id, blob_id, storage_key, filename, content_type, size, ocr_text, ocr_status, ocr_language, created_at, created_by)
			      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			args: [
				ref.subjectId,
				refType,
				refId,
				put.blobId,
				put.storageKey,
				file.name || null,
				contentType,
				put.size,
				ocr.text,
				ocr.status,
				language,
				new Date().toISOString(),
				userId,
			],
		});
		return c.json(
			{
				attachment: {
					id: Number(ins.lastInsertRowid),
					refType,
					refId,
					filename: file.name || null,
					contentType,
					size: put.size,
					sha256: put.sha256,
					ocrStatus: ocr.status,
					ocrText: ocr.text,
					ocrLanguage: language,
					note: note ? String(note) : null,
					url: `/api/v1/attachments/${Number(ins.lastInsertRowid)}/file`,
				},
			},
			201,
		);
	} catch (err) {
		c.get('log').error('attachment upload failed', { err });
		return c.json({ error: 'Could not store that file' }, 500);
	}
});

// GET /?memberId= — every attachment for one member, so the activity history
// can render files on the rows it shows without a request per record.
// GET /?refType=&refId= — list a record's attachments
attachmentRoutes.get('/', async (c) => {
	const db = c.get('db');

	const memberId = Number(c.req.query('memberId') ?? 0);
	if (memberId) {
		// Same scope rule as the tracking routes: the member has to be in the
		// caller's family, which is also what maps the member row to the subjects
		// row the files are actually stored against.
		const scope = await resolveTrackableMember(db, c.get('userId'), memberId);
		if (!scope) return c.json({ error: 'Member not found or access denied' }, 404);

		const rows = (await db.execute({
			sql: `SELECT id, subject_id, ref_type, ref_id, filename, content_type, size, ocr_text, ocr_status, ocr_language, created_at, created_by
			      FROM attachments WHERE subject_id = ? ORDER BY created_at DESC LIMIT ?`,
			args: [scope.subjectId, LIST_LIMIT],
		})).rows;

		return c.json({ attachments: rows.map(shapeAttachment) });
	}

	const refType = c.req.query('refType') ?? '';
	const refId = Number(c.req.query('refId') ?? 0);
	if (!REF_TABLES[refType] || !refId) return c.json({ error: 'refType and refId are required' }, 400);

	const rows = (await db.execute({
		sql: `SELECT id, subject_id, ref_type, ref_id, filename, content_type, size, ocr_text, ocr_status, ocr_language, created_at, created_by
		      FROM attachments WHERE ref_type = ? AND ref_id = ? ORDER BY created_at DESC`,
		args: [refType, refId],
	})).rows;

	return c.json({ attachments: rows.map(shapeAttachment) });
});

// GET /:id/file — the decrypted bytes
attachmentRoutes.get('/:id{[0-9]+}/file', async (c) => {
	const db = c.get('db');
	const familyId = c.get('familyId');
	const id = Number(c.req.param('id'));

	const row = (await db.execute({
		sql: 'SELECT blob_id, storage_key, filename, content_type, created_at FROM attachments WHERE id = ? LIMIT 1',
		args: [id],
	})).rows[0] as any;
	if (!row) return c.json({ error: 'Attachment not found' }, 404);

	try {
		const stream = await blobStore().open(familyId, String(row.blob_id), new Date(String(row.created_at)));
		return new Response(Readable.toWeb(stream) as any, {
			status: 200,
			headers: {
				'Content-Type': String(row.content_type),
				'Cache-Control': 'private, max-age=31536000',
				...(row.filename ? { 'Content-Disposition': `inline; filename="${String(row.filename).replace(/"/g, '')}"` } : {}),
			},
		});
	} catch (err) {
		c.get('log').error('attachment read failed', { err });
		return c.json({ error: 'Could not read that file' }, 500);
	}
});

/** Read a whole Node stream into a Buffer (a stored blob is bounded already). */
async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
	const chunks: Buffer[] = [];
	for await (const chunk of stream) {
		chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
	}
	return Buffer.concat(chunks);
}

// POST /:id/ocr — re-run text extraction on the bytes already stored (issue #99)
//
// A scan that came back unsearchable, or one written in a language the first
// pass did not know, can be retried here without re-uploading: the row and the
// bytes are already in this family's namespace. The body may name a language
// from the image's allowlist; absent, the family default applies.
//
// Two rules make this safe to call twice or on a good file:
//   - Idempotent: it rewrites ocr_text/ocr_status/ocr_language in place, so a
//     second run with the same language reaches the same rows.
//   - Non-destructive: a file that already has good text is never left worse.
//     If the retry does not come back 'done', the previous text and status are
//     kept and the attempt is reported, rather than overwriting with null.
//
// Extraction never fails the request — a missing binary or a bad page is an
// honest status, not a 5xx (the #69 contract).
const retryOcrSchema = z.object({
	language: z.enum(OCR_LANGUAGE_CODES).optional(),
});

attachmentRoutes.post('/:id{[0-9]+}/ocr', zValidator('json', retryOcrSchema), async (c) => {
	const db = c.get('db');
	const familyId = c.get('familyId');
	const id = Number(c.req.param('id'));

	// The row has to be this family's: the DB file is the tenancy boundary, so
	// another family's attachment is simply not found here.
	const row = (await db.execute({
		sql: 'SELECT blob_id, storage_key, filename, content_type, created_at, ocr_text, ocr_status, ocr_language FROM attachments WHERE id = ? LIMIT 1',
		args: [id],
	})).rows[0] as any;
	if (!row) return c.json({ error: 'Attachment not found' }, 404);

	const body = c.req.valid('json');
	const language = body.language ?? (await familyOcrLanguage(db));

	let bytes: Buffer;
	try {
		// The bytes come from this family's blob store, keyed by the familyId the
		// request authenticated with — the same path GET /:id/file uses.
		const stream = await blobStore().open(familyId, String(row.blob_id), new Date(String(row.created_at)));
		bytes = await streamToBuffer(stream);
	} catch (err) {
		c.get('log').error('attachment re-ocr read failed', { err });
		return c.json({ error: 'Could not read that file' }, 500);
	}

	const previousStatus = (row.ocr_status ?? null) as OcrStatus | null;
	const previousText = (row.ocr_text ?? null) as string | null;
	const previousLanguage = (row.ocr_language ?? null) as string | null;
	const previousGood = previousStatus === 'done' && !!previousText;

	const result = await extractAttachmentText({
		buffer: bytes,
		contentType: String(row.content_type),
		filename: row.filename ?? null,
		language,
	});

	// A retry that did not succeed must not throw away text that was already
	// good; keep it and report what the attempt actually did. The language is
	// kept with the text: it describes how the stored text was produced, so
	// labelling an English read as French would be a lie.
	const preserved = previousGood && result.status !== 'done';
	const nextStatus = preserved ? previousStatus : result.status;
	const nextText = preserved ? previousText : result.text;
	const nextLanguage = preserved ? previousLanguage : language;

	await db.execute({
		sql: 'UPDATE attachments SET ocr_text = ?, ocr_status = ?, ocr_language = ? WHERE id = ?',
		args: [nextText, nextStatus, nextLanguage, id],
	});

	const updated = (await db.execute({
		sql: 'SELECT id, subject_id, ref_type, ref_id, filename, content_type, size, ocr_text, ocr_status, ocr_language, created_at, created_by FROM attachments WHERE id = ? LIMIT 1',
		args: [id],
	})).rows[0];

	return c.json({
		attachment: shapeAttachment(updated),
		/** What this attempt did, separate from the row's resulting state. */
		ocr: {
			status: result.status,
			language,
			preservedPreviousText: preserved,
		},
	});
});

// DELETE /:id — remove the row and its bytes
attachmentRoutes.delete('/:id{[0-9]+}', async (c) => {
	const db = c.get('db');
	const familyId = c.get('familyId');
	const id = Number(c.req.param('id'));

	const row = (await db.execute({
		sql: 'SELECT blob_id, created_at FROM attachments WHERE id = ? LIMIT 1',
		args: [id],
	})).rows[0] as any;
	if (!row) return c.json({ error: 'Attachment not found' }, 404);

	await blobStore().remove(familyId, String(row.blob_id), new Date(String(row.created_at)));
	await db.execute({ sql: 'DELETE FROM attachments WHERE id = ?', args: [id] });
	// A cover photo is referenced twice — once by this row, once by the
	// marker column. Clearing the marker here keeps the pointer from outliving
	// the bytes, so the page falls back to its placeholder instead of 404ing.
	await db.execute({ sql: 'UPDATE home_assets SET picture = NULL WHERE picture = ?', args: [String(id)] });
	return c.json({ message: 'Attachment removed' });
});

export { attachmentRoutes };
