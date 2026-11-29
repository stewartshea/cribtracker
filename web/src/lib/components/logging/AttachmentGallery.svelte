<script lang="ts">
	// Files attached to one record — an asset's photos and manuals, or the
	// receipts and before/after shots on a maintenance entry (HOME #68/#69).
	//
	// The bytes live in the family's encrypted blob store, so a plain <img src>
	// or <a href> cannot load them (no Authorization header → 401). Images are
	// fetched through the authenticated client into blob URLs; anything else
	// downloads the same way.
	//
	// The caller passes the attachments it already loaded (the care aggregate
	// carries them all in one query) and re-loads on `change`.
	import { createEventDispatcher, onDestroy } from 'svelte';
	import { attachmentsAPI } from '$lib/api/attachments';
	import type { AttachmentMeta } from '$lib/api/types';
	import { familySettingsStore } from '$lib/stores/familySettings';
	import { DEFAULT_OCR_LANGUAGE, OCR_LANGUAGES, ocrLanguageLabel } from '$lib/ocrLanguages';

	export let refType: string;
	export let refId: number;
	export let attachments: AttachmentMeta[] = [];
	export let title = 'Photos & files';
	export let accept = 'image/*';
	export let compact = false;

	const dispatch = createEventDispatcher<{ change: void }>();

	let uploading = false;
	let error = '';
	let urls: Record<number, string> = {};
	// Which attachment's extracted text is expanded below the gallery. One at
	// a time keeps the compact view compact. The same panel carries the
	// Retry OCR control.
	let openOcrId: number | null = null;
	// The language chosen for the open file's retry, and the round-trip state.
	let retryLanguage = DEFAULT_OCR_LANGUAGE;
	let retrying = false;
	let retryMessage = '';

	// The family default a retry starts from when the file's own language is
	// unknown (a row read before languages existed, or one never read at all).
	$: familyLanguage = $familySettingsStore?.ocrLanguage ?? DEFAULT_OCR_LANGUAGE;

	// Whether a file's text was read for search at all (PRD §7.2): a scan that
	// could not be read must say so, not sit silently unsearchable.
	function isSearchable(attachment: AttachmentMeta): boolean {
		return attachment.ocrStatus === 'done' && !!attachment.ocrText;
	}

	function langLabel(attachment: AttachmentMeta): string {
		return ocrLanguageLabel(attachment.ocrLanguage) || 'English';
	}

	// Why a file is not searchable, in the words the status actually means
	// (HOME #99): 'empty' is not a failure, and 'unavailable' usually means the
	// reader — or the chosen language's data — is not installed.
	function statusNote(attachment: AttachmentMeta): string {
		const lang = langLabel(attachment);
		switch (attachment.ocrStatus) {
			case 'empty':
				return `Read in ${lang}, but no words were found.`;
			case 'unavailable':
				return `Could not run — the text reader or the ${lang} language data may be missing.`;
			case 'failed':
				return `The reader ran but could not read this file in ${lang}.`;
			default:
				return 'No text has been read from this file yet.';
		}
	}

	function toggleOcr(id: number) {
		if (openOcrId === id) {
			openOcrId = null;
			return;
		}
		openOcrId = id;
		const attachment = attachments.find((a) => a.id === id);
		retryLanguage = attachment?.ocrLanguage ?? familyLanguage;
		retryMessage = '';
	}

	async function retryOcr(attachment: AttachmentMeta) {
		if (retrying) return;
		retrying = true;
		retryMessage = '';
		error = '';
		try {
			const res = await attachmentsAPI.retryOcr(attachment.id, retryLanguage);
			const status = res.data.ocr?.status ?? res.data.attachment?.ocrStatus;
			if (status === 'done') {
				retryMessage = res.data.ocr?.preservedPreviousText
					? 'The new pass found nothing, so the earlier text was kept.'
					: 'Text recovered — it is searchable now.';
			} else {
				retryMessage = status === 'empty'
					? 'Ran, but found no words in this file.'
					: 'Could not read this file in that language. If it was never installed, it shows as unavailable.';
			}
			// Re-load so the new text, badge and language show.
			dispatch('change');
		} catch (e: any) {
			error = e?.response?.data?.error || 'Could not re-run OCR.';
		} finally {
			retrying = false;
		}
	}

	$: openAttachment = attachments.find((a) => a.id === openOcrId) ?? null;

	function isImage(attachment: AttachmentMeta): boolean {
		return attachment.contentType.startsWith('image/');
	}

	async function ensureUrl(attachment: AttachmentMeta) {
		if (!isImage(attachment) || urls[attachment.id]) return;
		try {
			const res = await attachmentsAPI.file(attachment.id);
			urls = { ...urls, [attachment.id]: URL.createObjectURL(res.data) };
		} catch {
			// A file that will not decrypt shows as a chip; the page stays up.
		}
	}

	$: {
		for (const attachment of attachments) ensureUrl(attachment);
	}

	async function onFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const chosen = Array.from(input.files ?? []);
		input.value = '';
		if (!chosen.length) return;
		error = '';
		uploading = true;
		try {
			for (const file of chosen) {
				await attachmentsAPI.upload(refType, refId, file);
			}
			dispatch('change');
		} catch (e: any) {
			error = e?.response?.data?.error || 'Could not upload that file.';
		} finally {
			uploading = false;
		}
	}

	async function remove(attachment: AttachmentMeta) {
		if (!window.confirm(`Remove ${attachment.filename ?? 'this file'}?`)) return;
		try {
			await attachmentsAPI.remove(attachment.id);
			dispatch('change');
		} catch (e: any) {
			error = e?.response?.data?.error || 'Could not remove that file.';
		}
	}

	async function download(attachment: AttachmentMeta) {
		try {
			const res = await attachmentsAPI.file(attachment.id);
			const url = URL.createObjectURL(res.data);
			const link = document.createElement('a');
			link.href = url;
			link.download = attachment.filename ?? 'file';
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch {
			error = 'Could not read that file.';
		}
	}

	onDestroy(() => {
		for (const url of Object.values(urls)) URL.revokeObjectURL(url);
	});
</script>

<div class={compact ? '' : 'bg-surface border border-line-soft rounded-xl p-4'} data-testid={`attachments-${refType}-${refId}`}>
	<div class="flex items-center justify-between gap-3 {compact ? 'mb-1' : 'mb-2'}">
		<p class={compact ? 'text-xs font-semibold text-ink-soft' : 'text-sm font-semibold text-ink'}>
			{title}{attachments.length ? ` (${attachments.length})` : ''}
		</p>
		<label class="text-sm underline text-accent cursor-pointer">
			{uploading ? 'Uploading…' : '+ Add'}
			<input type="file" class="sr-only" {accept} multiple on:change={onFile} disabled={uploading} />
		</label>
	</div>

	{#if error}<p class="text-xs text-danger-text mb-1">{error}</p>{/if}

	{#if attachments.length === 0}
		{#if !compact}
			<p class="text-sm text-ink-soft">Nothing yet. A photo of the model plate or the last receipt is worth more than a note.</p>
		{/if}
	{:else}
		<ul class="flex flex-wrap gap-2">
			{#each attachments as attachment (attachment.id)}
				<li class="relative group" data-testid={`attachment-${attachment.id}`}>
					{#if isImage(attachment) && urls[attachment.id]}
						<button type="button" on:click={() => download(attachment)} title={attachment.filename ?? 'Photo'}>
							<img
								src={urls[attachment.id]}
								alt={attachment.filename ?? 'Attachment'}
								class="{compact ? 'w-14 h-14' : 'w-20 h-20'} rounded-md object-cover border border-line-soft"
							/>
						</button>
					{:else}
						<button type="button" class="text-xs text-ink-soft underline max-w-[10rem] truncate" on:click={() => download(attachment)}>
							{attachment.filename ?? 'File'}
						</button>
					{/if}
					{#if isSearchable(attachment)}
						<button
							type="button"
							class="block w-fit mt-1 text-[11px] px-1.5 py-0.5 rounded border border-line-soft text-accent underline"
							title="Show the text read from this file, or re-run it in another language."
							data-testid={`attachment-ocr-badge-${attachment.id}`}
							on:click={() => toggleOcr(attachment.id)}
						>{openOcrId === attachment.id ? 'Hide text' : `Searchable · ${langLabel(attachment)}`}</button>
					{:else}
						<button
							type="button"
							class="block w-fit mt-1 text-[11px] px-1.5 py-0.5 rounded border border-line text-ink-soft underline"
							title="No text could be read from this file. Choose a language and retry."
							data-testid={`attachment-ocr-badge-${attachment.id}`}
							on:click={() => toggleOcr(attachment.id)}
						>{openOcrId === attachment.id ? 'Hide' : 'Not searchable'}</button>
					{/if}
					<button
						type="button"
						class="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-page border border-line text-ink-soft text-xs leading-none"
						aria-label={`Remove ${attachment.filename ?? 'file'}`}
						on:click={() => remove(attachment)}
					>×</button>
				</li>
			{/each}
		</ul>

		{#if openAttachment}
			<div class="mt-2 bg-surface2 border border-line-soft rounded-md p-2">
				<div class="flex items-center justify-between gap-2">
					<p class="text-xs font-semibold text-ink truncate">{openAttachment.filename ?? 'Scanned file'}</p>
					<button type="button" class="text-xs underline text-accent shrink-0" on:click={() => download(openAttachment)}>Open original</button>
				</div>
				{#if openAttachment.ocrText}
					<pre class="text-xs text-ink-soft whitespace-pre-wrap bg-page border border-line-soft rounded-md p-2 mt-1 max-h-40 overflow-y-auto">{openAttachment.ocrText}</pre>
				{/if}
				<p class="text-[11px] text-ink-soft mt-1">
					{#if isSearchable(openAttachment)}
						Read in {langLabel(openAttachment)}.
					{:else}
						{statusNote(openAttachment)}
					{/if}
				</p>
				<div class="flex flex-wrap items-end gap-2 mt-2">
					<label class="flex flex-col text-[11px] text-ink-soft">
						<span class="mb-1">Retry OCR in</span>
						<select
							class="h-9 px-3 border border-line rounded-md bg-surface text-ink text-sm disabled:opacity-50"
							bind:value={retryLanguage}
							disabled={retrying}
							data-testid={`attachment-ocr-language-${openAttachment.id}`}
						>
							{#each OCR_LANGUAGES as language}
								<option value={language.code}>{language.label}</option>
							{/each}
						</select>
					</label>
					<button
						type="button"
						class="h-9 bg-primary text-on-primary px-3 rounded-md font-semibold text-sm disabled:opacity-50"
						on:click={() => retryOcr(openAttachment)}
						disabled={retrying}
						data-testid={`attachment-ocr-retry-${openAttachment.id}`}
					>{retrying ? 'Running…' : 'Retry OCR'}</button>
				</div>
				{#if retryMessage}<p class="text-[11px] text-ink-soft mt-1">{retryMessage}</p>{/if}
			</div>
		{/if}
	{/if}
</div>
