// src/lib/api/attachments.ts — files attached to a record. Bytes live in the
// family's encrypted blob store; these endpoints carry the link and metadata.
import api from './client';
import type { AttachmentMeta } from './types';

export const attachmentsAPI = {
  /**
   * Attach a file to a record. `ocr` carries the text already read off the
   * file by a preview pass, so the API does not have to run tesseract again on
   * the same bytes just to store the row.
   */
  upload: (
    refType: string,
    refId: number,
    file: File,
    ocr?: { ocrStatus?: string | null; ocrText?: string | null; ocrLanguage?: string | null },
  ) => {
    const form = new FormData();
    form.set('refType', refType);
    form.set('refId', String(refId));
    form.set('file', file);
    if (ocr?.ocrLanguage) form.set('ocrLanguage', ocr.ocrLanguage);
    if (ocr?.ocrStatus) {
      form.set('ocrStatus', ocr.ocrStatus);
      if (ocr.ocrText) form.set('ocrText', ocr.ocrText);
    }
    // Content-Type must be unset so the browser adds the multipart boundary;
    // the instance default of application/json makes the API reject the body.
    return api.post<{ attachment: AttachmentMeta }>(
      '/attachments',
      form,
      { headers: { 'Content-Type': undefined }, timeout: 60000 },
    );
  },
  list: (refType: string, refId: number) =>
    api.get<{ attachments: AttachmentMeta[] }>(
      `/attachments?refType=${encodeURIComponent(refType)}&refId=${refId}`,
    ),
  /**
   * Every attachment for a member in one request, so the activity history can
   * show files inline without a request per row. Group the result by
   * `refType:refId` to place each file under its record.
   */
  listForMember: (memberId: number) =>
    api.get<{ attachments: AttachmentMeta[] }>(`/attachments?memberId=${memberId}`),
  remove: (id: number) => api.delete(`/attachments/${id}`),
  /**
   * The decrypted bytes, fetched through the authenticated axios client.
   * A plain <img src> or <a href> cannot load one: the browser sends no
   * Authorization header on those, so the API answers 401 instead of bytes.
   */
  file: (id: number) => api.get(`/attachments/${id}/file`, { responseType: 'blob' }),
  /** Same-origin URL for the decrypted bytes, for callers that hold a token. */
  fileUrl: (id: number) => `/api/v1/attachments/${id}/file`,
  /**
   * Re-run text extraction on the bytes already stored, optionally in another
   * language (HOME #99), without re-uploading. Returns the updated attachment
   * plus what this attempt actually did. Never throws on an extraction failure
   * — a bad page comes back as an honest status on the attachment.
   */
  retryOcr: (id: number, language?: string) =>
    api.post<{
      attachment: AttachmentMeta;
      ocr: { status: string; language: string; preservedPreviousText: boolean };
    }>(`/attachments/${id}/ocr`, language ? { language } : {}, { timeout: 60000 }),
};
