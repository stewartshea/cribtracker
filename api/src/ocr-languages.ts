// api/src/ocr-languages.ts
//
// The languages CribTracker is willing to hand to Tesseract, and the default when a
// caller does not choose one (issue #99).
//
// Tesseract identifies a language by its traineddata code (`eng`, `fra`, …).
// The allowlist is deliberately small: every code here has a matching
// `tesseract-ocr-data-<code>` package installed in the API image (see
// api/Dockerfile), so a request that passes validation can actually run. A
// free-typed code would either fail at runtime or, worse, silently OCR with a
// language whose data is not present.
//
// This list is mirrored for the UI in `web/src/lib/ocrLanguages.ts`; keep the
// two in step when a language is added.
export interface OcrLanguage {
	/** The Tesseract traineddata code, e.g. `eng`. */
	code: string;
	/** The English name shown in a picker. */
	label: string;
}

/** The languages the image ships, all Latin-script for a first release. */
export const OCR_LANGUAGES: readonly OcrLanguage[] = [
	{ code: 'eng', label: 'English' },
	{ code: 'fra', label: 'French' },
	{ code: 'deu', label: 'German' },
	{ code: 'spa', label: 'Spanish' },
	{ code: 'ita', label: 'Italian' },
	{ code: 'por', label: 'Portuguese' },
	{ code: 'nld', label: 'Dutch' },
];

/** The language every read falls back to: legacy rows, unset families, a typo. */
export const DEFAULT_OCR_LANGUAGE = 'eng';

/** The allowlist as plain codes, in order — what a zod enum and the UI want. */
export const OCR_LANGUAGE_CODES = OCR_LANGUAGES.map((language) => language.code) as [string, ...string[]];

const SUPPORTED = new Set(OCR_LANGUAGES.map((language) => language.code));

/**
 * Is this a language the image can actually run? Used both at the route
 * boundary (reject with a 400) and inside the OCR module (fall back to the
 * default rather than fail the never-fail contract).
 */
export function isSupportedOcrLanguage(code: unknown): code is string {
	return typeof code === 'string' && SUPPORTED.has(code);
}

/** The requested code when it is supported, else the default. Never throws. */
export function resolveOcrLanguage(code: unknown): string {
	return isSupportedOcrLanguage(code) ? code : DEFAULT_OCR_LANGUAGE;
}
