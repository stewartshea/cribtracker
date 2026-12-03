<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { tokenExpired, currentFamilyId } from '$lib/api/client';
	import { userAPI, familiesAPI } from '$lib/api/family';
	import { assetsAPI } from '$lib/api/assets';
	import { inventoryAPI } from '$lib/api/inventory';
	import { authActions } from '$lib/stores/authStore';
	import { notify, fail } from '$lib/stores/feedback';
	import type {
		AssetCare, AssetCategoryId, AttachmentMeta, ConditionState, InventoryItem, MaintenanceEntry, Meter, MeterKind, Schedule,
	} from '$lib/api/types';
	import { assetKpis } from '$lib/assets/view';
	import ScheduleForm from '$lib/components/logging/ScheduleForm.svelte';
	import MaintenanceForm from '$lib/components/logging/MaintenanceForm.svelte';
	import AttachmentGallery from '$lib/components/logging/AttachmentGallery.svelte';
	import AssetForm from '$lib/components/logging/AssetForm.svelte';
	import AssetPicture from '$lib/components/AssetPicture.svelte';
	import FeedbackToasts from '$lib/components/FeedbackToasts.svelte';
	import { Copy, ExternalLink } from 'lucide-svelte';

	// The asset page — where the care loop actually lives (HOME modules 2–4,
	// issues #66–#68).
	//
	// Meters answer "how far / how many hours", schedules answer "what's due",
	// and the maintenance log is the record that satisfies a schedule and
	// rolls up what the asset has cost. Nothing on this page is a checkbox
	// that can disagree with the log: "done" is always an entry.

	let assetId = 0;
	let care: AssetCare | null = null;
	let homes: { id: number; name: string }[] = [];
	let inventory: InventoryItem[] = [];
	let loaded = false;
	let error = '';

	// The category vocabulary, served by the API; the fallback keeps badges
	// legible before the fetch lands.
	let categories: { id: AssetCategoryId; label: string }[] = [
		{ id: 'vehicle', label: 'Vehicle' }, { id: 'appliance', label: 'Appliance' },
		{ id: 'hvac', label: 'Heating & cooling' }, { id: 'structure', label: 'Structures & improvements' },
		{ id: 'outdoor', label: 'Yard & outdoor' }, { id: 'other', label: 'Other' },
	];

	// Forms
	let showAssetForm = false;
	let showScheduleForm = false;
	let editingSchedule: Schedule | null = null;
	let showEntryForm = false;
	let entrySchedule: Schedule | null = null;
	let editingEntry: MaintenanceEntry | null = null;
	// The entry form lives in History, so an action elsewhere (the hero button,
	// "Needs attention", a schedule) has to bring it into view when it opens.
	let entryFormEl: HTMLDivElement | null = null;
	// The receipt uploader lives in the hero action row; the button that opens
	// it lives beside it. Kept out of data-testid="asset-detail" so the only
	// file input inside that region is the cover photo.
	let receiptInputEl: HTMLInputElement | null = null;
	let uploadingReceipt = false;
	let showMeterForm = false;
	let editingMeterId: number | null = null;
	let readingMeterId: number | null = null;
	let readingValue = '';
	let readingDate = '';
	let meterKind: MeterKind = 'distance';
	let meterUnit = 'km';
	let meterLabel = '';
	let skipReasons: Record<number, string> = {};
	let showArchivedSchedules = false;
	// History search (HOME #69): filters the log and pulls a receipt's
	// extracted text up next to its scan, so a bad OCR read is visible.
	let historyQuery = '';
	// Progressive disclosure: ten entries by default, all of them once asked
	// for — or while a search is active.
	let showAllEntries = false;

	$: homeName = (id: number | null) => (id === null ? '' : homes.find((h) => h.id === id)?.name ?? '');
	$: activeSchedules = care?.schedules.filter((s) => s.archivedAt === null) ?? [];
	$: archivedSchedules = care?.schedules.filter((s) => s.archivedAt !== null) ?? [];
	$: dueSchedules = activeSchedules.filter((s) => s.status.state !== 'ok');
	// The seasonal pair is computed once, in the script, so the template never
	// has to assert away a null it just filtered out.
	$: seasonal = activeSchedules
		.filter((s) => s.status.season !== null)
		.map((s) => ({ schedule: s, season: s.status.season! }));

	$: historyTokens = historyQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
	$: historyActive = historyTokens.length > 0;
	// Every token must appear somewhere on the entry — task, notes, date, or
	// any file name or extracted receipt text.
	$: filteredEntries = historyActive
		? (care?.entries ?? []).filter((entry) => {
			const hay = [
				entry.task,
				entry.notes ?? '',
				entry.performedAt,
				...entryAttachments(entry).flatMap((a) => [a.filename ?? '', a.ocrText ?? '']),
			].join(' ').toLowerCase();
			return historyTokens.every((t) => hay.includes(t));
		})
		: (care?.entries ?? []);
	$: visibleEntries = historyActive || showAllEntries ? filteredEntries : filteredEntries.slice(0, 10);

	function categoryLabel(id: AssetCategoryId): string {
		return categories.find((c) => c.id === id)?.label ?? id;
	}

	function formatMoney(cents: number | null): string {
		if (cents === null || cents === undefined) return '—';
		return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100);
	}

	function formatNumber(value: number): string {
		return new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 }).format(value);
	}

	function badgeClass(state: ConditionState): string {
		if (state === 'overdue') return 'bg-danger text-danger-text border-danger-line';
		if (state === 'due') return 'bg-accent-soft text-ink border-accent';
		return 'bg-ok text-ok-text border-ok-line';
	}

	function stateLabel(state: ConditionState): string {
		return state === 'overdue' ? 'Overdue' : state === 'due' ? 'Due' : 'OK';
	}

	function conditionLine(schedule: Schedule): string {
		return schedule.conditions.map((condition) => {
			if (condition.kind === 'interval') {
				return condition.unit === 'months'
					? `every ${condition.every} month${condition.every === 1 ? '' : 's'}`
					: `every ${condition.every} day${condition.every === 1 ? '' : 's'}`;
			}
			if (condition.kind === 'meter') {
				const meter = care?.meters.find((m) => m.id === condition.meterId);
				return `every ${formatNumber(condition.every)} ${meter?.unit ?? ''}`.trim();
			}
			return `${condition.start} – ${condition.end}`;
		}).join(schedule.match === 'all' ? ' and ' : ' or ');
	}

	/**
	 * The files on one maintenance entry: the care aggregate carries them all,
	 * but an entry may also carry its own copy, so merge by id.
	 */
	function entryAttachments(entry: MaintenanceEntry): AttachmentMeta[] {
		const byId = new Map<number, AttachmentMeta>();
		for (const a of care?.attachments.filter((x) => x.refType === 'maintenance' && x.refId === entry.id) ?? []) {
			byId.set(a.id, a);
		}
		for (const a of entry.attachments ?? []) byId.set(a.id, a);
		return [...byId.values()];
	}

	function excerptAround(text: string, token: string): string {
		const idx = text.toLowerCase().indexOf(token);
		if (idx < 0) return text.slice(0, 160).trim();
		const start = Math.max(0, idx - 60);
		const end = Math.min(text.length, idx + token.length + 100);
		return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
	}

	/** The matching slice of a receipt's text, or null when none matched. */
	function ocrExcerpt(entry: MaintenanceEntry): string | null {
		if (!historyActive) return null;
		for (const a of entryAttachments(entry)) {
			const text = a.ocrText;
			if (!text) continue;
			const lower = text.toLowerCase();
			const hit = historyTokens.find((t) => lower.includes(t));
			if (hit) return excerptAround(text, hit);
		}
		return null;
	}

	async function load() {
		try {
			const res = await assetsAPI.care(assetId);
			care = res.data;
			error = '';
			readingDate = res.data.today;
		} catch (e: any) {
			if (e?.response?.status === 401) {
				await goto('/login');
			} else if (care) {
				// A refresh after a mutation: keep the page up and toast.
				fail(e?.response?.data?.error || 'Could not refresh this asset.');
			} else {
				error = e?.response?.status === 404 ? 'That asset is not here.' : (e?.response?.data?.error || 'Could not load this asset.');
			}
		} finally {
			loaded = true;
		}
	}

	function onAssetSaved() {
		showAssetForm = false;
		notify('Asset saved.');
		load();
	}

	async function archiveAsset(asset: AssetCare['asset']) {
		try {
			await assetsAPI.archive(asset.id);
			notify(`${asset.name} archived — its history stays.`);
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not archive this asset.');
		}
	}

	async function unarchiveAsset(asset: AssetCare['asset']) {
		try {
			await assetsAPI.unarchive(asset.id);
			notify(`${asset.name} is back.`);
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not unarchive this asset.');
		}
	}

	async function copySerial(serial: string) {
		try {
			await navigator.clipboard.writeText(serial);
			notify('Serial copied.');
		} catch {
			fail('Could not copy the serial.');
		}
	}

	function onScheduleSaved() {
		showScheduleForm = false;
		editingSchedule = null;
		notify('Schedule saved.');
		load();
	}

	function onEntrySaved() {
		const wasEditing = !!editingEntry;
		showEntryForm = false;
		entrySchedule = null;
		editingEntry = null;
		notify(wasEditing ? 'Entry saved.' : 'Logged.');
		load();
	}

	/** Bring the (History-mounted) entry form into view once it has rendered. */
	async function revealEntryForm() {
		await tick();
		entryFormEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	/** The hero "+ Log maintenance": a blank entry, opened in place in History. */
	function openEntryForm() {
		entrySchedule = null;
		editingEntry = null;
		showEntryForm = true;
		revealEntryForm();
	}

	function logIt(schedule: Schedule) {
		entrySchedule = schedule;
		editingEntry = null;
		showEntryForm = true;
		showScheduleForm = false;
		revealEntryForm();
	}

	/** Edit one history row in place, with its existing receipt already shown. */
	function editEntry(entry: MaintenanceEntry) {
		editingEntry = entry;
		entrySchedule = null;
		showEntryForm = true;
		revealEntryForm();
	}

	async function archiveSchedule(schedule: Schedule) {
		try {
			await assetsAPI.archiveSchedule(schedule.id);
			notify(`${schedule.task} archived — its history stays.`);
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not archive the schedule.');
		}
	}

	async function unarchiveSchedule(schedule: Schedule) {
		try {
			await assetsAPI.unarchiveSchedule(schedule.id);
			notify('Schedule restored.');
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not unarchive the schedule.');
		}
	}

	/** "Not this season" — a recorded excuse, not a pretend completion. */
	async function skipSeason(schedule: Schedule) {
		const window = schedule.status.season?.window;
		if (!window) return;
		try {
			await assetsAPI.skipSeason(schedule.id, window.start, skipReasons[schedule.id]?.trim() || null);
			skipReasons[schedule.id] = '';
			notify('Marked as not this season.');
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not skip this season.');
		}
	}

	/** The asset's cover photo: upload replaces the previous one. */
	async function onPictureChosen(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		try {
			await assetsAPI.uploadPicture(assetId, file);
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not upload that photo.');
		}
	}

	/**
	 * One-step receipt capture: upload 1+ receipt pages, let the API OCR them
	 * and create the entry, then reopen the form with that entry so the user
	 * can review and correct what was read.
	 */
	async function onReceiptQuickUpload(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const rawFiles = Array.from(input.files ?? []);
		input.value = '';
		if (!rawFiles.length) return;
		// Clone into memory before uploading: WebKit/Safari invalidates the
		// picked File blobs once the input is reset, so reading the raw list
		// later would upload an empty receipt that attaches to nothing.
		const files: File[] = [];
		for (const raw of rawFiles) {
			const buf = await raw.arrayBuffer();
			files.push(new File([buf], raw.name || 'receipt.jpg', { type: raw.type || 'image/jpeg' }));
		}
		uploadingReceipt = true;
		try {
			const res = await assetsAPI.logMaintenanceFromReceipt(assetId, files);
			await load();
			editingEntry = res.data.entry;
			entrySchedule = null;
			showEntryForm = true;
			notify(`Logged "${res.data.entry.task}" from ${files.length} receipt ${files.length === 1 ? 'file' : 'pages'}. Review or edit details below.`);
			revealEntryForm();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not read that receipt.');
		} finally {
			uploadingReceipt = false;
		}
	}

	/** Open the meter form in "add" mode, with the defaults reset. */
	function startAddMeter() {
		editingMeterId = null;
		meterKind = 'distance';
		meterUnit = 'km';
		meterLabel = '';
		showMeterForm = true;
	}

	/** Open the meter form in "edit" mode, pre-filled from the meter (#113). */
	function startEditMeter(meter: Meter) {
		editingMeterId = meter.id;
		meterKind = meter.kind;
		meterUnit = meter.unit;
		meterLabel = meter.label ?? '';
		showMeterForm = true;
	}

	function cancelMeterForm() {
		showMeterForm = false;
		editingMeterId = null;
		meterLabel = '';
	}

	/**
	 * Save the meter form: create a new meter, or update the one being edited.
	 * A meter's kind is fixed at creation, so only label and unit are sent on
	 * edit — the readings and any schedule pointing at the meter id survive.
	 */
	async function saveMeter() {
		try {
			if (editingMeterId !== null) {
				await assetsAPI.updateMeter(editingMeterId, { unit: meterUnit.trim(), label: meterLabel.trim() || null });
				notify('Meter updated.');
			} else {
				await assetsAPI.addMeter(assetId, { kind: meterKind, unit: meterUnit.trim(), label: meterLabel.trim() || null });
				notify('Meter added.');
			}
			showMeterForm = false;
			editingMeterId = null;
			meterLabel = '';
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || (editingMeterId !== null ? 'Could not update the meter.' : 'Could not add the meter.'));
		}
	}

	async function addReading(meter: Meter) {
		const value = Number(readingValue);
		if (!Number.isFinite(value) || value < 0) {
			fail('A reading must be a number.');
			return;
		}
		try {
			await assetsAPI.addReading(meter.id, { value, recordedAt: readingDate || undefined });
			readingMeterId = null;
			readingValue = '';
			notify('Reading saved.');
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not save the reading.');
		}
	}

	async function deleteEntry(entry: MaintenanceEntry) {
		if (!window.confirm(`Delete "${entry.task}"? Stock it used goes back.`)) return;
		try {
			await assetsAPI.deleteEntry(entry.id);
			notify('Entry deleted.');
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not delete the entry.');
		}
	}

	onMount(() => {
		const match = /^\/assets\/(\d+)/.exec(window.location.pathname);
		assetId = match ? Number(match[1]) : 0;
		if (!assetId) {
			error = 'That asset is not here.';
			loaded = true;
			return;
		}
		const token = localStorage.getItem('token');
		if (!token || tokenExpired()) {
			goto('/login');
			return;
		}
		load();
		userAPI.getMe().then((res) => {
			const u = (res.data as any).user;
			if (u) {
				authActions.setUser({
					id: Number(u.id),
					email: u.email,
					firstName: u.first_name ?? u.firstName ?? '',
					lastName: u.last_name ?? u.lastName ?? '',
					createdAt: u.created_at ?? u.createdAt ?? '',
				});
			}
		}).catch(() => {});
		assetsAPI.categories().then((r) => { categories = r.data.categories; }).catch(() => {});
		const familyId = currentFamilyId();
		if (familyId) {
			familiesAPI.homes(familyId).then((r) => { homes = r.data.homes ?? []; }).catch(() => {});
		}
		inventoryAPI.list().then((r) => { inventory = r.data.items ?? []; }).catch(() => {});
	});
</script>

<svelte:head><title>Asset · CribTracker</title></svelte:head>

<FeedbackToasts />

<div class="max-w-5xl mx-auto px-4 py-4 md:py-6">
	<button type="button" on:click={() => goto('/assets')} class="mb-3 h-9 inline-flex items-center text-ink-soft hover:text-ink text-sm font-semibold">&larr; All assets</button>

	{#if loaded && error && !care}
		<div class="bg-surface border border-line-soft rounded-xl p-6 text-center" data-testid="asset-error">
			<p class="text-ink font-semibold">{error}</p>
			<button type="button" class="h-9 mt-3 px-3 rounded-md border border-line text-ink-soft hover:text-ink text-sm" on:click={() => goto('/assets')}>Back to assets</button>
		</div>
	{:else if loaded && care}
		{@const asset = care.asset}
		{@const kpis = assetKpis(care)}
		{@const hasSpecs = !!(asset.identity.manufacturer || asset.identity.model || asset.identity.modelYear || asset.identity.serial || asset.acquiredAt || asset.purchasePrice !== null || asset.notes)}

		<!-- Hero header card -->
		<div class="bg-surface rounded-xl shadow-sm border border-line-soft p-4 md:p-5 mb-4">
			<div class="flex flex-col sm:flex-row sm:items-start gap-4" data-testid="asset-detail">
				<div class="shrink-0">
					{#if asset.picture}
						<AssetPicture assetId={asset.id} picture={asset.picture} alt={asset.name} size="w-20 h-20 sm:w-24 sm:h-24" />
					{:else}
						<div class="w-20 h-20 sm:w-24 sm:h-24 rounded-md border border-dashed border-line flex items-center justify-center text-xs text-ink-soft">No photo</div>
					{/if}
					<label class="mt-2 inline-flex h-9 items-center text-sm underline text-accent cursor-pointer">
						{asset.picture ? 'Change photo' : 'Add a photo'}
						<input type="file" accept="image/*" class="sr-only" on:change={onPictureChosen} />
					</label>
				</div>
				<div class="min-w-0 flex-1">
					<h1 class="font-display text-2xl font-semibold text-ink">{asset.name}</h1>
					<p class="text-sm text-ink-soft mt-1">
						{[asset.identity.manufacturer, asset.identity.model, asset.identity.modelYear].filter(Boolean).join(' ') || 'No identity yet'}
					</p>
					<div class="flex flex-wrap items-center gap-2 mt-2">
						<span class="text-xs border border-line-soft rounded-full px-2 py-0.5 text-ink-soft">{categoryLabel(asset.category)}</span>
						<span class="text-xs border border-line-soft rounded-full px-2 py-0.5 text-ink-soft">
							{asset.homeId !== null && homeName(asset.homeId) ? `Lives at ${homeName(asset.homeId)}` : 'Family-wide'}
						</span>
						{#if asset.archivedAt}
							<span class="text-xs border border-line rounded-full px-2 py-0.5 bg-surface2 text-ink-soft">Archived on {asset.archivedAt.slice(0, 10)}</span>
						{/if}
					</div>
				</div>
			</div>

			<!-- Hero action row. Deliberately OUTSIDE data-testid="asset-detail":
			     the receipt uploader below is a file input, and the detail e2e
			     expects exactly one file input (the cover photo) inside that
			     region. -->
			<div class="flex flex-wrap items-center gap-2 mt-4">
				<button type="button" class="h-11 px-4 rounded-md bg-primary text-on-primary text-sm font-semibold inline-flex items-center" on:click={openEntryForm}>+ Log maintenance</button>
				<label class="h-11 px-4 rounded-md border border-line text-ink text-sm font-semibold inline-flex items-center cursor-pointer" data-testid="log-from-receipt-label">
					{uploadingReceipt ? 'Reading receipt…' : '+ Log from receipt'}
					<input
						type="file"
						accept="image/*,application/pdf"
						multiple
						class="sr-only"
						data-testid="log-from-receipt-input"
						disabled={uploadingReceipt}
						on:change={onReceiptQuickUpload}
					/>
				</label>
				<button type="button" class="h-9 px-3 rounded-md border border-line text-ink-soft hover:text-ink text-sm inline-flex items-center" on:click={() => (showAssetForm = !showAssetForm)}>{showAssetForm ? 'Close' : 'Edit'}</button>
				{#if asset.archivedAt}
					<button type="button" class="h-9 px-3 rounded-md border border-line text-ink-soft hover:text-ink text-sm inline-flex items-center" on:click={() => unarchiveAsset(asset)}>Unarchive</button>
				{:else}
					<button type="button" class="h-9 px-3 rounded-md border border-line text-ink-soft hover:text-ink text-sm inline-flex items-center" on:click={() => archiveAsset(asset)}>Archive</button>
				{/if}
			</div>
		</div>

		{#if showAssetForm}
			<AssetForm editing={asset} {homes} on:save={onAssetSaved} on:cancel={() => (showAssetForm = false)} />
		{/if}

		<!-- Needs attention: immediately below the hero, only when there is
		     something to act on. -->
		{#if dueSchedules.length}
			{@const anyOverdue = dueSchedules.some((s) => s.status.state === 'overdue')}
			<div class="rounded-xl shadow-sm border p-4 mb-6 {anyOverdue ? 'bg-danger border-danger-line' : 'bg-accent-soft border-accent'}" data-testid="asset-due">
				<h2 class="font-display font-semibold text-lg {anyOverdue ? 'text-danger-text' : 'text-ink'} mb-3">Needs attention</h2>
				<ul class="grid gap-2">
					{#each dueSchedules as schedule (schedule.id)}
						<li class="flex items-start justify-between gap-3">
							<div class="min-w-0">
								<p class="text-sm font-semibold text-ink">{schedule.task}</p>
								<p class="text-xs text-ink-soft">{schedule.status.conditions.find((c) => c.state === schedule.status.state)?.detail ?? ''}</p>
							</div>
							<button type="button" class="h-9 px-3 rounded-md border border-line bg-surface text-sm text-accent shrink-0" on:click={() => logIt(schedule)}>Log it</button>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		<!-- At-a-glance KPI strip -->
		<section class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6" data-testid="asset-summary">
			<div class="bg-surface rounded-xl shadow-sm border border-line-soft p-4">
				<p class="text-xs font-semibold text-ink-soft uppercase tracking-wide">Status</p>
				<p class="font-display text-xl font-semibold text-ink mt-1">
					{kpis.overdueCount > 0 ? `${kpis.overdueCount} overdue` : kpis.dueCount > 0 ? `${kpis.dueCount} due` : 'Up to date'}
				</p>
				<p class="text-xs text-ink-soft mt-1">{kpis.nextScheduleDetail ?? 'Nothing needs attention'}</p>
			</div>
			<div class="bg-surface rounded-xl shadow-sm border border-line-soft p-4">
				<p class="text-xs font-semibold text-ink-soft uppercase tracking-wide">{kpis.primaryMeter ? kpis.primaryMeter.label : 'Ownership'}</p>
				<p class="font-display text-xl font-semibold text-ink mt-1">
					{#if kpis.primaryMeter}
						{kpis.primaryMeter.estimated ? '≈ ' : ''}{formatNumber(kpis.primaryMeter.estimateValue ?? kpis.primaryMeter.lastValue ?? 0)} {kpis.primaryMeter.unit}
					{:else}
						{kpis.ownershipAge ?? '—'}
					{/if}
				</p>
				<p class="text-xs text-ink-soft mt-1">
					{#if kpis.primaryMeter}
						{kpis.primaryMeter.estimated ? 'Estimated today' : kpis.primaryMeter.lastRecordedAt ? `Read ${kpis.primaryMeter.lastRecordedAt}` : 'No readings yet'}
					{:else}
						{asset.acquiredAt ? `Since ${asset.acquiredAt}` : 'No purchase date'}
					{/if}
				</p>
			</div>
			<div class="bg-surface rounded-xl shadow-sm border border-line-soft p-4">
				<p class="text-xs font-semibold text-ink-soft uppercase tracking-wide">Last serviced</p>
				<p class="font-display text-xl font-semibold text-ink mt-1">{kpis.lastServiced ? kpis.lastServiced.performedAt : '—'}</p>
				<p class="text-xs text-ink-soft mt-1">{kpis.lastServiced ? kpis.lastServiced.task : 'Never logged'}</p>
			</div>
			<div class="bg-surface rounded-xl shadow-sm border border-line-soft p-4">
				<p class="text-xs font-semibold text-ink-soft uppercase tracking-wide">Maintenance spend</p>
				<p class="font-display text-xl font-semibold text-ink mt-1">{care.rollup.total !== null ? formatMoney(care.rollup.total) : '—'}</p>
				<p class="text-xs text-ink-soft mt-1">{care.rollup.count} {care.rollup.count === 1 ? 'entry' : 'entries'}</p>
			</div>
		</section>

		<!-- Desktop two-column / mobile stacked -->
		<div class="grid gap-6 lg:grid-cols-12 items-start">
			<!-- RIGHT / secondary column: reference data -->
			<div class="lg:col-span-5 lg:order-2 space-y-6">
				<!-- Details & specs -->
				<section class="bg-surface rounded-xl shadow-sm border border-line-soft p-4" data-testid="asset-specs">
					<h2 class="font-display font-semibold text-lg text-ink mb-3">Details &amp; specs</h2>
					<dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
						<div>
							<dt class="text-xs text-ink-soft">Category</dt>
							<dd class="text-ink">{categoryLabel(asset.category)}</dd>
						</div>
						<div>
							<dt class="text-xs text-ink-soft">Lives at</dt>
							<dd class="text-ink">{asset.homeId !== null && homeName(asset.homeId) ? homeName(asset.homeId) : 'Family-wide'}</dd>
						</div>
						{#if asset.identity.manufacturer}
							<div><dt class="text-xs text-ink-soft">Manufacturer</dt><dd class="text-ink">{asset.identity.manufacturer}</dd></div>
						{/if}
						{#if asset.identity.model}
							<div><dt class="text-xs text-ink-soft">Model</dt><dd class="text-ink">{asset.identity.model}</dd></div>
						{/if}
						{#if asset.identity.modelYear}
							<div><dt class="text-xs text-ink-soft">Year</dt><dd class="text-ink">{asset.identity.modelYear}</dd></div>
						{/if}
						{#if asset.identity.serial}
							<div class="sm:col-span-2">
								<dt class="text-xs text-ink-soft">Serial / VIN</dt>
								<dd class="flex items-center gap-2">
									<span class="font-mono text-ink break-all">{asset.identity.serial}</span>
									<button
										type="button"
										class="h-9 px-2 rounded-md border border-line text-xs text-ink-soft hover:text-ink inline-flex items-center gap-1 shrink-0"
										aria-label="Copy serial or VIN"
										on:click={() => copySerial(asset.identity.serial ?? '')}
									>
										<Copy class="w-3.5 h-3.5" /> Copy
									</button>
								</dd>
							</div>
						{/if}
						{#if asset.acquiredAt}
							<div>
								<dt class="text-xs text-ink-soft">Acquired</dt>
								<dd class="text-ink">{asset.acquiredAt}{#if kpis.ownershipAge} · {kpis.ownershipAge}{/if}</dd>
							</div>
						{/if}
						{#if asset.purchasePrice !== null}
							<div><dt class="text-xs text-ink-soft">Purchase price</dt><dd class="text-ink">{formatMoney(asset.purchasePrice)}</dd></div>
						{/if}
					</dl>
					{#if asset.notes}
						<div class="mt-3">
							<p class="text-xs text-ink-soft">Notes</p>
							<p class="text-sm text-ink whitespace-pre-wrap mt-0.5">{asset.notes}</p>
						</div>
					{/if}
					{#if !hasSpecs}
						<button type="button" class="h-9 mt-3 px-3 rounded-md border border-line text-sm text-ink-soft hover:text-ink" on:click={() => (showAssetForm = true)}>Add specs, serial or purchase details</button>
					{/if}
				</section>

				<!-- Meters -->
				<section class="bg-surface rounded-xl shadow-sm border border-line-soft p-4" data-testid="asset-meters">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h2 class="font-display font-semibold text-lg text-ink">Meters</h2>
						<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-ink-soft hover:text-ink" on:click={() => (showMeterForm ? cancelMeterForm() : startAddMeter())}>
							{showMeterForm ? 'Cancel' : '+ Add a meter'}
						</button>
					</div>

					{#if showMeterForm}
						<div class="bg-surface2 border border-line-soft rounded-lg p-3 mb-3 grid gap-2 sm:grid-cols-3" data-testid="meter-form">
							<label class="text-sm text-ink-soft">
								Kind
								<select
									class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink disabled:opacity-60"
									bind:value={meterKind}
									disabled={editingMeterId !== null}
									on:change={() => (meterUnit = meterKind === 'distance' ? 'km' : meterKind === 'time' ? 'h' : 'cycles')}
								>
									<option value="distance">Distance (odometer)</option>
									<option value="time">Hours (run time)</option>
									<option value="count">Count (cycles, loads)</option>
								</select>
								{#if editingMeterId !== null}
									<span class="block text-xs text-ink-soft mt-1">Kind is fixed once a meter exists.</span>
								{/if}
							</label>
							<label class="text-sm text-ink-soft">
								Unit
								{#if meterKind === 'distance'}
									<select class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink" bind:value={meterUnit}>
										<option value="km">km</option>
										<option value="mi">mi</option>
									</select>
								{:else if meterKind === 'time'}
									<input class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink" value="h" disabled />
								{:else}
									<input class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink" bind:value={meterUnit} placeholder="cycles" />
								{/if}
							</label>
							<label class="text-sm text-ink-soft">
								Label (optional)
								<input class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink" bind:value={meterLabel} placeholder="Odometer" />
							</label>
							<div class="sm:col-span-3 flex justify-end">
								<button type="button" class="h-9 px-4 rounded-md bg-primary text-on-primary text-sm font-semibold" on:click={saveMeter}>{editingMeterId !== null ? 'Save changes' : 'Add meter'}</button>
							</div>
						</div>
					{/if}

					{#if care.meters.length === 0}
						<p class="text-sm text-ink-soft">No meter yet. A car wants an odometer; a generator wants run hours.</p>
					{:else}
						<ul class="grid gap-3">
							{#each care.meters as meter (meter.id)}
								<li class="bg-surface2 border border-line-soft rounded-lg p-3" data-testid={`meter-${meter.id}`}>
									<div class="flex items-start justify-between gap-3">
										<div class="min-w-0">
											<p class="font-semibold text-ink">{meter.label || (meter.kind === 'distance' ? 'Odometer' : meter.kind === 'time' ? 'Run hours' : 'Counter')}</p>
											<p class="text-sm text-ink-soft mt-1">
												{#if meter.lastReading}
													Last read <span class="text-ink font-semibold">{formatNumber(meter.lastReading.value)} {meter.unit}</span> on {meter.lastReading.recordedAt}
												{:else}
													No readings yet
												{/if}
											</p>
											{#if meter.estimate?.estimated}
												<p class="text-xs text-ink-soft mt-1">≈ {formatNumber(meter.estimate.value)} {meter.unit} today (estimated)</p>
											{/if}
										</div>
										<div class="flex items-center gap-2 shrink-0">
											<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-accent" data-testid="meter-edit" on:click={() => startEditMeter(meter)}>Edit</button>
											<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-accent" on:click={() => { readingMeterId = readingMeterId === meter.id ? null : meter.id; readingValue = ''; }}>
												{readingMeterId === meter.id ? 'Cancel' : 'Add reading'}
											</button>
										</div>
									</div>
									{#if readingMeterId === meter.id}
										<div class="flex flex-wrap gap-2 mt-3 items-end">
											<label class="text-sm text-ink-soft flex-1 min-w-[8rem]">
												Reading ({meter.unit})
												<input class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink" bind:value={readingValue} inputmode="decimal" />
											</label>
											<label class="text-sm text-ink-soft">
												Date
												<input type="date" class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink" bind:value={readingDate} />
											</label>
											<button type="button" class="h-9 px-4 rounded-md bg-primary text-on-primary text-sm font-semibold" on:click={() => addReading(meter)}>Save</button>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				<!-- Manuals & files (PRD §7.4: one section on the asset page) -->
				<section class="space-y-3" data-testid="asset-manuals">
					<h2 class="font-display font-semibold text-lg text-ink">Manuals &amp; files</h2>
					{#if asset.manualUrl}
						<a
							href={asset.manualUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="bg-surface rounded-xl shadow-sm border border-line-soft p-4 flex items-center justify-between gap-3 hover:border-accent"
						>
							<span class="min-w-0">
								<span class="block font-semibold text-ink">Manufacturer manual</span>
								<span class="block text-sm text-ink-soft truncate">{kpis.manualHost ?? asset.manualUrl}</span>
							</span>
							<span class="inline-flex items-center gap-1 text-accent shrink-0 text-sm font-semibold">Open <ExternalLink class="w-4 h-4" aria-hidden="true" /></span>
						</a>
					{/if}
					<AttachmentGallery
						refType="asset"
						refId={asset.id}
						attachments={care.attachments.filter((a) => a.refType === 'asset' && a.id !== asset.picture)}
						title="Files"
						accept="image/*,application/pdf"
						on:change={load}
					/>
				</section>
			</div>

			<!-- LEFT / primary column: the active care loop -->
			<div class="lg:col-span-7 lg:order-1 space-y-6">
				<!-- This season (derived, never stored) -->
				{#if seasonal.length}
					<section class="bg-surface rounded-xl shadow-sm border border-line-soft p-4" data-testid="asset-season">
						<h2 class="font-display font-semibold text-lg text-ink mb-3">This season</h2>
						<ul class="grid gap-3">
							{#each seasonal as { schedule, season } (schedule.id)}
								<li class="bg-surface2 border border-line-soft rounded-lg p-3">
									<div class="flex items-start justify-between gap-3">
										<div>
											<p class="font-semibold text-ink">{schedule.task}</p>
											<p class="text-sm text-ink-soft">{season.window.start} – {season.window.end}</p>
										</div>
										<span class="text-xs font-semibold border rounded-full px-2 py-0.5 shrink-0 {season.satisfied ? 'border-line text-ink-soft' : 'border-accent text-accent'}">
											{season.satisfied ? (season.skipped ? 'Skipped' : 'Done') : season.state === 'open' ? 'Open' : season.state === 'closed' ? 'Missed' : 'Upcoming'}
										</span>
									</div>
									{#if season.satisfied && season.entryAt}
										<p class="text-xs text-ink-soft mt-2">Done {season.entryAt}</p>
									{:else if season.satisfied && season.skipped}
										<p class="text-xs text-ink-soft mt-2">Skipped{season.skipReason ? `: ${season.skipReason}` : ''}</p>
									{:else if season.state !== 'upcoming'}
										<div class="flex flex-wrap gap-2 mt-3 items-end">
											<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-accent" on:click={() => logIt(schedule)}>Mark done</button>
											<input class="h-9 px-3 border border-line rounded-md bg-page text-ink text-sm" bind:value={skipReasons[schedule.id]} placeholder="Why not this season? (optional)" />
											<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-ink-soft hover:text-ink" on:click={() => skipSeason(schedule)}>Not this season</button>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				<!-- Schedules -->
				<section class="bg-surface rounded-xl shadow-sm border border-line-soft p-4" data-testid="asset-schedules">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h2 class="font-display font-semibold text-lg text-ink">Schedules</h2>
						<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-ink-soft hover:text-ink" on:click={() => { editingSchedule = null; showScheduleForm = !showScheduleForm; }}>
							{showScheduleForm ? 'Cancel' : '+ Add schedule'}
						</button>
					</div>

					{#if showScheduleForm}
						<div class="mb-3">
							<ScheduleForm
								{assetId}
								meters={care.meters}
								editing={editingSchedule}
								on:save={onScheduleSaved}
								on:cancel={() => { showScheduleForm = false; editingSchedule = null; }}
							/>
						</div>
					{/if}

					{#if activeSchedules.length === 0}
						<p class="text-sm text-ink-soft">Nothing scheduled yet. Start with what the manual says: oil changes, filters, a seasonal swap.</p>
					{:else}
						<ul class="grid gap-3">
							{#each activeSchedules as schedule (schedule.id)}
								<li class="bg-surface2 border border-line-soft rounded-lg p-3" data-testid={`schedule-${schedule.id}`}>
									<div class="flex items-start justify-between gap-3">
										<div class="min-w-0">
											<p class="font-semibold text-ink">{schedule.task}</p>
											<p class="text-sm text-ink-soft">{conditionLine(schedule)}</p>
											<p class="text-xs text-ink-soft mt-1">
												{schedule.status.conditions.find((c) => c.state === schedule.status.state)?.detail ?? ''}
											</p>
										</div>
										<span class="text-xs font-semibold border rounded-full px-2 py-0.5 shrink-0 {badgeClass(schedule.status.state)}">
											{stateLabel(schedule.status.state)}
										</span>
									</div>
									<div class="flex flex-wrap gap-2 mt-3">
										<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-accent" on:click={() => logIt(schedule)}>Log it</button>
										<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-ink-soft hover:text-ink" on:click={() => { editingSchedule = schedule; showScheduleForm = true; }}>Edit</button>
										<button type="button" class="h-9 px-3 rounded-md border border-line text-sm text-ink-soft hover:text-ink" on:click={() => archiveSchedule(schedule)}>Archive</button>
									</div>
								</li>
							{/each}
						</ul>
					{/if}

					{#if archivedSchedules.length}
						<button type="button" class="h-9 mt-3 px-3 rounded-md text-sm text-ink-soft hover:text-ink underline" on:click={() => (showArchivedSchedules = !showArchivedSchedules)}>
							{showArchivedSchedules ? 'Hide' : 'Show'} {archivedSchedules.length} archived
						</button>
						{#if showArchivedSchedules}
							<ul class="grid gap-2 mt-2">
								{#each archivedSchedules as schedule (schedule.id)}
									<li class="flex items-center justify-between gap-3 text-sm text-ink-soft">
										<span>{schedule.task} <span class="text-xs">(archived)</span></span>
										<button type="button" class="h-9 px-3 rounded-md text-ink-soft hover:text-ink underline" on:click={() => unarchiveSchedule(schedule)}>Unarchive</button>
									</li>
								{/each}
							</ul>
						{/if}
					{/if}
				</section>

				<!-- History & spend -->
				<section class="bg-surface rounded-xl shadow-sm border border-line-soft p-4" data-testid="asset-history">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h2 class="font-display font-semibold text-lg text-ink">History &amp; spend</h2>
					</div>

					<!-- The log form lives here, at the top of History: a receipt
					     logged from a photo (or an entry opened for edit) shows up
					     right where the user is looking, photo and all. `{#key}`
					     rebuilds it when a different entry or schedule is opened. -->
					{#if showEntryForm}
						<div bind:this={entryFormEl} class="mb-3">
							{#key editingEntry?.id ?? (entrySchedule?.id ? `sched-${entrySchedule.id}` : 'new')}
								<MaintenanceForm
									assetId={assetId}
									meters={care.meters}
									inventory={inventory}
									schedule={entrySchedule}
									editing={editingEntry}
									today={care.today}
									on:save={onEntrySaved}
									on:cancel={() => { showEntryForm = false; entrySchedule = null; editingEntry = null; }}
								/>
							{/key}
						</div>
					{/if}

					{#if care.rollup.total !== null}
						<div class="mb-3">
							<p class="text-sm text-ink-soft">
								Spent <span class="font-semibold text-ink">{formatMoney(care.rollup.total)}</span>
								across {care.rollup.count} {care.rollup.count === 1 ? 'entry' : 'entries'}
							</p>
							{#if care.rollup.byYear.length}
								<div class="flex flex-wrap gap-2 mt-2">
									{#each care.rollup.byYear as year (year.year)}
										<span class="text-xs border border-line-soft rounded-full px-2 py-0.5 text-ink-soft">{year.year} · {formatMoney(year.total)}</span>
									{/each}
								</div>
							{/if}
						</div>
					{/if}

					{#if care.entries.length > 0}
						<input
							type="search"
							class="w-full h-9 px-3 mb-3 border border-line rounded-md bg-page text-ink text-sm"
							placeholder="Filter history & receipt OCR (e.g. brake)…"
							bind:value={historyQuery}
							data-testid="asset-history-search"
						/>
					{/if}

					{#if care.entries.length === 0}
						<p class="text-sm text-ink-soft">No maintenance logged yet. Every entry keeps the history — and checks off a schedule.</p>
					{:else if historyActive && filteredEntries.length === 0}
						<p class="text-sm text-ink-soft">No history or receipt text matches "{historyQuery.trim()}".</p>
					{:else}
						<ul class="grid gap-2">
							{#each visibleEntries as entry (entry.id)}
								<li class="bg-surface2 border border-line-soft rounded-lg p-3" data-testid={`entry-${entry.id}`}>
									<div class="flex items-start justify-between gap-3">
										<div class="min-w-0">
											<p class="text-sm font-semibold text-ink">{entry.task}</p>
											<p class="text-xs text-ink-soft">
												{entry.performedAt}
												{#if entry.cost !== null} · {formatMoney(entry.cost)}{/if}
												{#if entry.scheduleId} · scheduled{/if}
											</p>
											{#if entry.notes}<p class="text-xs text-ink-soft mt-1 whitespace-pre-wrap">{entry.notes}</p>{/if}
											{#if entry.consumedItems.length}
												<p class="text-xs text-ink-soft mt-1">
													Used {entry.consumedItems.map((item) => `${item.quantity} ${item.unit ?? ''} ${item.name ?? 'item'}`.trim()).join(', ')}
												</p>
											{/if}
											{#if historyActive}
												{@const excerpt = ocrExcerpt(entry)}
												{#if excerpt}
													<p class="text-xs text-ink-soft mt-2 bg-page border border-line-soft rounded px-2 py-1.5 whitespace-pre-wrap">Matched in receipt OCR: "{excerpt}"</p>
												{/if}
											{/if}
											<div class="mt-2">
												<AttachmentGallery
													refType="maintenance"
													refId={entry.id}
													attachments={entry.attachments?.length ? entry.attachments : care.attachments.filter((a) => a.refType === 'maintenance' && a.refId === entry.id)}
													title="Receipts & photos"
													accept="image/*,application/pdf"
													compact
													on:change={load}
												/>
											</div>
										</div>
										<div class="flex items-center gap-1 shrink-0">
											<button type="button" class="h-9 px-3 rounded-md text-xs text-ink-soft hover:text-ink" data-testid={`edit-entry-${entry.id}`} on:click={() => editEntry(entry)}>Edit</button>
											<button type="button" class="h-9 px-3 rounded-md text-xs text-ink-soft hover:text-danger-text" on:click={() => deleteEntry(entry)}>Delete</button>
										</div>
									</div>
								</li>
							{/each}
						</ul>
						{#if !historyActive && filteredEntries.length > 10 && !showAllEntries}
							<button type="button" class="h-9 mt-3 px-3 rounded-md border border-line text-sm text-ink-soft hover:text-ink" on:click={() => (showAllEntries = true)}>
								Show all {filteredEntries.length} entries
							</button>
						{/if}
					{/if}
				</section>
			</div>
		</div>
	{/if}
</div>
