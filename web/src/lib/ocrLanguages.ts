// src/lib/ocrLanguages.ts — the OCR languages the API will accept.
//
// Mirrors the allowlist in `api/src/ocr-languages.ts`; keep the two in step.
// The codes are passed straight to the API (Tesseract traineddata codes), and
// the labels are what a picker shows.

export interface OcrLanguage {
	code: string;
	label: string;
}

export const OCR_LANGUAGES: readonly OcrLanguage[] = [
	{ code: 'eng', label: 'English' },
	{ code: 'fra', label: 'French' },
	{ code: 'deu', label: 'German' },
	{ code: 'spa', label: 'Spanish' },
	{ code: 'ita', label: 'Italian' },
	{ code: 'por', label: 'Portuguese' },
	{ code: 'nld', label: 'Dutch' },
];

export const DEFAULT_OCR_LANGUAGE = 'eng';

/** The human name for a stored code, falling back to the code itself. */
export function ocrLanguageLabel(code: string | null | undefined): string {
	if (!code) return '';
	return OCR_LANGUAGES.find((language) => language.code === code)?.label ?? code;
}
