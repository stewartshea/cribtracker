<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { tokenExpired, currentFamilyId } from '$lib/api/client';
	import { userAPI, familiesAPI } from '$lib/api/family';
	import { assetsAPI } from '$lib/api/assets';
	import { authActions } from '$lib/stores/authStore';
	import { notify, fail } from '$lib/stores/feedback';
	import type { Asset, AssetCategoryId, DueItem, HomeAssetSearchResult } from '$lib/api/types';
	import {
		emptyDueSummary,
		filterAndSortAssets,
		summarizeDueByAsset,
		type AssetSort,
		type StatusFilter,
	} from '$lib/assets/view';
	import AssetForm from '$lib/components/logging/AssetForm.svelte';
	import AssetPicture from '$lib/components/AssetPicture.svelte';
	import AttachmentGallery from '$lib/components/logging/AttachmentGallery.svelte';
	import HouseholdNav from '$lib/components/HouseholdNav.svelte';
	import FeedbackToasts from '$lib/components/FeedbackToasts.svelte';
	import { Car, Refrigerator, Flame, Home as HomeIcon, Trees, Box } from 'lucide-svelte';

	// The home asset registry (HOME module 1, issue #65): the car, the
	// furnace, the house itself. Its own surface, like inventory — assets
	// answer "what do we own and what does it need", inventory answers "what
	// do we have and how much is left". Assets may name a home they live at
	// (issue #74) — null is family-wide, the default.
	//
	// The redesign (issue #102) adds a real Search / Filter / Sort toolbar and
	// a two-column card grid, and removes the accidental-mutation category
	// <select> each card used to carry.

	let loaded = false;
	let assets: Asset[] = [];
	let homes: { id: number; name: string }[] = [];
	let showArchived = false;
	let showForm = false;
	let editing: Asset | null = null;

	// The list filters. `homeFilter` is 'all', 'family' (no residence), or a
	// specific homes id; it is seeded from the `?homeId=` deep link the Homes
	// card on /home produces.
	let homeFilter: 'all' | 'family' | number = 'all';
	let filterCategory: '' | AssetCategoryId = '';
	let filterStatus: StatusFilter = 'all';
	let sortBy: AssetSort = 'attention';

	// Due summaries for the whole registry, one cross-asset call.
	let dueItems: DueItem[] = [];

	// Fallback so the pickers render before the fetch lands; the API is the
	// source of truth once it does.
	let categories: { id: AssetCategoryId; label: string }[] = [
		{ id: 'vehicle', label: 'Vehicle' }, { id: 'appliance', label: 'Appliance' },
		{ id: 'hvac', label: 'Heating & cooling' }, { id: 'structure', label: 'Structures & improvements' },
		{ id: 'outdoor', label: 'Yard & outdoor' }, { id: 'other', label: 'Other' },
	];

	// Cross-asset search (HOME #69): one query covers the assets themselves,
	// their maintenance history, schedules, manual links, and the text read
	// off scanned receipts. Debounced so typing never fires a request per key.
	let searchQuery = '';
	let searchResults: HomeAssetSearchResult[] = [];
	let searching = false;
	let searchTimer: ReturnType<typeof setTimeout> | null = null;

	$: dueSummaries = summarizeDueByAsset(dueItems);
	$: visibleAssets = filterAndSortAssets(assets, {
		homeId: homeFilter,
		category: filterCategory,
		status: filterStatus,
		sort: sortBy,
		includeArchived: showArchived,
		dueByAsset: dueSummaries,
	});
	$: filtersActive = homeFilter !== 'all' || filterCategory !== '' || filterStatus !== 'all';
	$: homeName = (id: number | null) => (id === null ? '' : homes.find((h) => h.id === id)?.name ?? '');

	function categoryLabel(id: AssetCategoryId): string {
		return categories.find((c) => c.id === id)?.label ?? id;
	}

	/** A tasteful icon box stands in for the photo when the asset has none. */
	const CATEGORY_ICON: Record<AssetCategoryId, typeof Car> = {
		vehicle: Car,
		appliance: Refrigerator,
		hvac: Flame,
		structure: HomeIcon,
		outdoor: Trees,
		other: Box,
	};

	/** A short human label for where a result matched, from its matchedIn set. */
	function matchedLabel(hit: HomeAssetSearchResult): string {
		if (hit.matchedIn.includes('ocr')) return 'Matched in scanned receipt';
		if (hit.kind === 'maintenance') return 'Matched in maintenance log';
		if (hit.kind === 'schedule') return 'Matched in a schedule';
		if (hit.kind === 'document') return 'Matched in a document';
		if (hit.matchedIn.includes('filename')) return 'Matched in a file name';
		return 'Matched in the asset';
	}

	function activeHomeId(): number | null {
		return typeof homeFilter === 'number' ? homeFilter : null;
	}

	async function runSearch() {
		const q = searchQuery.trim();
		if (!q) {
			searchResults = [];
			searching = false;
			return;
		}
		searching = true;
		try {
			const res = await assetsAPI.search({
				q,
				category: filterCategory || null,
				homeId: activeHomeId(),
				includeArchived: showArchived,
			});
			// Another keystroke may have moved the query on; only the newest wins.
			if (searchQuery.trim() !== q) return;
			searchResults = res.data.results ?? [];
		} catch (e: any) {
			if (e?.response?.status === 401) await goto('/login');
			else fail(e?.response?.data?.error || 'Could not search your assets.');
			searchResults = [];
		} finally {
			if (searchQuery.trim() === q) searching = false;
		}
	}

	function scheduleSearch() {
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => { runSearch(); }, 150);
	}

	/** Enter (or the form) searches now, without waiting out the debounce. */
	function submitSearch() {
		if (searchTimer) clearTimeout(searchTimer);
		runSearch();
	}

	function clearSearch() {
		if (searchTimer) clearTimeout(searchTimer);
		searchQuery = '';
		searchResults = [];
		searching = false;
	}

	onDestroy(() => {
		if (searchTimer) clearTimeout(searchTimer);
	});

	function identityLine(asset: Asset): string {
		const i = asset.identity;
		const parts = [i.manufacturer, i.model].filter(Boolean);
		if (i.modelYear) parts.push(String(i.modelYear));
		if (!parts.length && i.serial) return `Serial ${i.serial}`;
		return parts.join(' ');
	}

	function formatPrice(cents: number | null): string {
		if (cents === null || cents === undefined) return '';
		return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100);
	}

	async function load() {
		try {
			const token = localStorage.getItem('token');
			if (!token || tokenExpired()) {
				await goto('/login');
				return;
			}
			// Always fetch archived too, so the "Show archived" toggle and the
			// "zero assets" state can be decided client-side: an asset whose
			// only sibling rows are archived must not empty the whole toolbar.
			const [res, dueRes] = await Promise.all([
				assetsAPI.list(true),
				assetsAPI.due(),
			]);
			assets = res.data.assets ?? [];
			dueItems = dueRes.data.items ?? [];
		} catch (e: any) {
			if (e?.response?.status === 401) await goto('/login');
			else fail(e?.response?.data?.error || 'Could not load your assets.');
		} finally {
			loaded = true;
		}
	}

	/** Keep the ?homeId= deep link in step with the picker, without a reload. */
	function syncHomeParam() {
		if (typeof window === 'undefined') return;
		const url = new URL(window.location.href);
		if (typeof homeFilter === 'number') url.searchParams.set('homeId', String(homeFilter));
		else url.searchParams.delete('homeId');
		window.history.replaceState({}, '', url.toString());
	}

	function onHomeFilterChange(event: Event) {
		const value = (event.currentTarget as HTMLSelectElement).value;
		homeFilter = value === 'all' ? 'all' : value === 'family' ? 'family' : Number(value);
		syncHomeParam();
	}

	/** Drop the home filter and show the whole registry. */
	function clearHomeFilter() {
		homeFilter = 'all';
		syncHomeParam();
	}

	function onCategoryFilterChange() {
		// The same picker narrows the list and the cross-asset search.
		if (searchQuery.trim()) submitSearch();
	}

	function resetFilters() {
		homeFilter = 'all';
		filterCategory = '';
		filterStatus = 'all';
		syncHomeParam();
	}

	function openCreate() {
		editing = null;
		showForm = true;
	}

	async function archive(asset: Asset) {
		try {
			await assetsAPI.archive(asset.id);
			notify(`${asset.name} archived — its history stays.`);
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not archive.');
		}
	}

	async function unarchive(asset: Asset) {
		try {
			await assetsAPI.unarchive(asset.id);
			notify(`${asset.name} is back.`);
			await load();
		} catch (e: any) {
			fail(e?.response?.data?.error || 'Could not unarchive.');
		}
	}

	function onSaved() {
		const wasEditing = !!editing;
		showForm = false;
		editing = null;
		notify(wasEditing ? 'Asset saved.' : 'Asset added.');
		load();
	}

	// Toggle only flips the flag; the list already carries archived rows.
	function toggleArchived() {
		showArchived = !showArchived;
	}

	onMount(() => {
		// The Homes card deep link (?homeId=) scopes this list to one residence.
		const param = new URLSearchParams(window.location.search).get('homeId');
		if (param === 'family') homeFilter = 'family';
		else if (param && Number.isFinite(Number(param))) homeFilter = Number(param);
		load();
		// The same rehydrate every authenticated page runs: the account menu
		// reads $authStore.user, which a full navigation resets (only the
		// token survives), so the avatar would fall back to 'U' without it.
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
	});
</script>

<svelte:head><title>Home assets · CribTracker</title></svelte:head>

<FeedbackToasts />

<div class="max-w-5xl mx-auto px-4 py-4 md:py-6">
	<HouseholdNav current="assets" />

	{#if loaded && assets.length === 0}
		<!-- Zero assets: the toolbar has nothing to filter, so it stays hidden
		     until the first asset exists. -->
		{#if showForm}
			<AssetForm {editing} {homes} on:save={onSaved} on:cancel={() => { showForm = false; editing = null; }} />
		{/if}
		<div class="bg-surface border border-line-soft rounded-xl p-6 text-center" data-testid="assets-empty">
			<p class="text-ink font-semibold">No assets yet</p>
			<p class="text-sm text-ink-soft mt-1">Start with the car, or the furnace, or the house itself.</p>
			<button type="button" class="h-11 mt-4 px-4 rounded-md bg-primary text-on-primary text-sm font-semibold" on:click={openCreate}>
				+ Add asset
			</button>
		</div>
	{:else if loaded}
		<!-- Search / Filter / Sort / Action toolbar -->
		<div class="bg-surface rounded-xl shadow-sm border border-line-soft p-4 mb-4">
			<form on:submit|preventDefault={submitSearch}>
				<div class="flex flex-col sm:flex-row gap-2">
					<div class="relative flex-1">
						<input
							id="assets-search-input"
							type="search"
							class="w-full h-11 px-3 pr-8 border border-line rounded-md bg-page text-ink"
							placeholder="Search assets, maintenance & scanned receipts (e.g. brake, oil, filter)…"
							bind:value={searchQuery}
							on:input={scheduleSearch}
							data-testid="assets-search-input"
						/>
						{#if searchQuery.trim()}
							<button
								type="button"
								class="absolute right-2 top-1/2 -translate-y-1/2 text-ink-soft hover:text-ink text-lg leading-none"
								aria-label="Clear search"
								on:click={clearSearch}
							>×</button>
						{/if}
					</div>
					<button type="submit" class="h-11 px-4 rounded-md bg-primary text-on-primary text-sm font-semibold">Search</button>
					<button type="button" class="h-11 px-4 rounded-md border border-line text-ink text-sm font-semibold" on:click={openCreate}>+ Add asset</button>
				</div>
			</form>

			<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mt-3">
				<div class="text-sm text-ink-soft">
					<span class="block">Home</span>
					<select
						class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink"
						aria-label="Filter by home"
						data-testid="assets-filter-home"
						value={homeFilter === 'all' ? 'all' : homeFilter === 'family' ? 'family' : String(homeFilter)}
						on:change={onHomeFilterChange}
					>
						<option value="all">All homes</option>
						{#each homes as home (home.id)}
							<option value={home.id}>{home.name}</option>
						{/each}
						<option value="family">Family-wide</option>
					</select>
				</div>

				<div class="text-sm text-ink-soft">
					<span class="block">Category</span>
					<select
						class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink"
						aria-label="Filter by category"
						data-testid="assets-search-category"
						bind:value={filterCategory}
						on:change={onCategoryFilterChange}
					>
						<option value="">All categories</option>
						{#each categories as c (c.id)}
							<option value={c.id}>{c.label}</option>
						{/each}
					</select>
				</div>

				<div class="text-sm text-ink-soft">
					<span class="block">Status</span>
					<select
						class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink"
						aria-label="Filter by status"
						data-testid="assets-filter-status"
						bind:value={filterStatus}
					>
						<option value="all">All status</option>
						<option value="attention">Needs attention</option>
						<option value="ok">Up to date</option>
					</select>
				</div>

				<div class="text-sm text-ink-soft">
					<span class="block">Sort</span>
					<select
						class="w-full h-9 mt-1 px-3 border border-line rounded-md bg-page text-ink"
						aria-label="Sort assets"
						data-testid="assets-sort"
						bind:value={sortBy}
					>
						<option value="attention">Needs attention</option>
						<option value="name">Name (A–Z)</option>
						<option value="acquired">Newest acquired</option>
						<option value="value">Highest value</option>
					</select>
				</div>
			</div>

			<label class="flex items-center gap-2 mt-3 text-sm text-ink-soft cursor-pointer">
				<input type="checkbox" class="accent-primary" checked={showArchived} on:change={toggleArchived} />
				Show archived
			</label>
		</div>

		{#if typeof homeFilter === 'number'}
			<div class="mb-4 text-sm text-ink-soft">
				Showing assets at <span class="font-semibold text-ink">{homeName(homeFilter) || 'one home'}</span>
				<button type="button" class="h-9 ml-2 px-2 rounded-md underline text-accent" on:click={clearHomeFilter}>Show all</button>
			</div>
		{/if}

		{#if showForm}
			<AssetForm {editing} {homes} on:save={onSaved} on:cancel={() => { showForm = false; editing = null; }} />
		{/if}

		{#if searchQuery.trim()}
			<section class="mb-4" data-testid="assets-search-results">
				<h2 class="font-display font-semibold text-lg text-ink mb-2">
					{searching
						? 'Searching…'
						: `${searchResults.length} ${searchResults.length === 1 ? 'match' : 'matches'} for "${searchQuery.trim()}"`}
				</h2>

				{#if searchResults.length === 0 && !searching}
					<p class="text-sm text-ink-soft">No matching assets, maintenance entries, or scanned documents.</p>
				{:else}
					<ul class="grid gap-3">
						{#each searchResults as hit, i (`${hit.kind}-${hit.entry?.id ?? hit.schedule?.id ?? hit.assetId}-${i}`)}
							<li
								class="bg-surface border border-line-soft rounded-xl shadow-sm p-4"
								data-testid={`search-result-${hit.kind}-${hit.entry?.id ?? hit.schedule?.id ?? hit.assetId}`}
							>
								<div class="flex items-start justify-between gap-3">
									<div class="min-w-0">
										<p class="font-semibold text-ink">
											<a href={`/assets/${hit.assetId}`} class="hover:underline">{hit.assetName}</a>
											<span class="ml-2 text-xs font-normal border border-line-soft rounded-full px-2 py-0.5 text-ink-soft">{categoryLabel(hit.assetCategory)}</span>
										</p>
										<p class="text-sm text-ink-soft mt-0.5">
											{#if hit.kind === 'maintenance' && hit.entry}
												{hit.entry.task} · {hit.entry.performedAt}{#if hit.entry.cost !== null} · {formatPrice(hit.entry.cost)}{/if}
											{:else if hit.kind === 'document'}
												Document / Manual
											{:else if hit.kind === 'schedule' && hit.schedule}
												Schedule: {hit.schedule.task}
											{:else}
												Asset
											{/if}
										</p>
									</div>
								</div>

								<p class="text-xs text-ink-soft mt-2 bg-page border border-line-soft rounded px-2.5 py-1.5 whitespace-pre-wrap">{hit.snippet}</p>
								<p class="text-xs text-ink-soft mt-1">{matchedLabel(hit)}</p>

								{#if hit.attachments.length}
									<div class="mt-2">
										<AttachmentGallery
											compact
											refType={hit.kind === 'maintenance' ? 'maintenance' : 'asset'}
											refId={hit.entry ? hit.entry.id : hit.assetId}
											attachments={hit.attachments}
											title="Scanned file"
										/>
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		{#if visibleAssets.length === 0}
			<div class="bg-surface border border-line-soft rounded-xl p-6 text-center">
				{#if filtersActive}
					<p class="text-ink font-semibold">No assets match these filters</p>
					<button type="button" class="h-9 mt-3 px-3 rounded-md border border-line text-ink-soft hover:text-ink text-sm" on:click={resetFilters}>Reset filters</button>
				{:else}
					<p class="text-ink font-semibold">No active assets</p>
					<p class="text-sm text-ink-soft mt-1">Everything here is archived — turn on Show archived to see it.</p>
				{/if}
			</div>
		{:else}
			<ul class="grid gap-3 md:grid-cols-2" data-testid="assets-grid">
				{#each visibleAssets as asset (asset.id)}
					{@const summary = dueSummaries.get(asset.id) ?? emptyDueSummary()}
					{@const hasFacts = !!(asset.identity.serial || asset.purchasePrice !== null || asset.acquiredAt || asset.manualUrl)}
					<li class="bg-surface rounded-xl shadow-sm border border-line-soft p-4 flex flex-col" data-testid={`asset-${asset.id}`}>
						<div class="flex items-start gap-3">
							{#if asset.picture}
								<AssetPicture assetId={asset.id} picture={asset.picture} alt={asset.name} size="w-14 h-14 shrink-0" />
							{:else}
								<div class="w-14 h-14 shrink-0 rounded-md bg-surface2 border border-line-soft flex items-center justify-center text-ink-soft" aria-hidden="true">
									<svelte:component this={CATEGORY_ICON[asset.category]} class="w-6 h-6" />
								</div>
							{/if}
							<div class="min-w-0 flex-1">
								<div class="flex items-start justify-between gap-2">
									<p class="font-semibold text-ink truncate">
										<a href={`/assets/${asset.id}`} class="hover:underline">{asset.name}</a>
									</p>
									<div class="flex items-center gap-1.5 shrink-0">
										{#if summary.overdueCount > 0}
											<span class="text-xs font-semibold border border-danger-line bg-danger text-danger-text rounded-full px-2 py-0.5">Overdue</span>
										{:else if summary.dueCount > 0}
											<span class="text-xs font-semibold border border-accent bg-accent-soft text-ink rounded-full px-2 py-0.5">Due</span>
										{/if}
										{#if asset.archivedAt}<span class="text-xs font-normal text-ink-soft">archived</span>{/if}
									</div>
								</div>
								<p class="text-sm text-ink-soft">{identityLine(asset)}</p>
								<div class="flex flex-wrap items-center gap-2 mt-1">
									<span class="text-xs border border-line-soft rounded-full px-2 py-0.5 text-ink-soft">{categoryLabel(asset.category)}</span>
									<span class="text-xs text-ink-soft">{asset.homeId !== null && homeName(asset.homeId) ? `Lives at ${homeName(asset.homeId)}` : 'Family-wide'}</span>
								</div>
							</div>
						</div>

						{#if summary.topItem}
							<p class="mt-2 text-xs font-semibold {summary.topItem.state === 'overdue' ? 'text-danger-text' : 'text-ink'}">
								{summary.topItem.state === 'overdue' ? 'Overdue' : 'Due'}: {summary.topItem.task}
							</p>
						{/if}

						{#if hasFacts}
							<div class="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-xs text-ink-soft">
								{#if asset.identity.serial}
									<span>Serial: <span class="font-mono text-ink">{asset.identity.serial}</span></span>
								{/if}
								{#if asset.purchasePrice !== null}
									<span>Bought {formatPrice(asset.purchasePrice)}{#if asset.acquiredAt} on {asset.acquiredAt}{/if}</span>
								{:else if asset.acquiredAt}
									<span>Since {asset.acquiredAt}</span>
								{/if}
								{#if asset.manualUrl}
									<span class="border border-line-soft rounded-full px-2 py-0.5">Manual linked</span>
								{/if}
							</div>
						{/if}

						{#if asset.notes}
							<p class="text-xs text-ink-soft mt-2 line-clamp-2 whitespace-pre-wrap">{asset.notes}</p>
						{/if}

						<div class="border-t border-line-soft pt-3 mt-3 flex items-center justify-between gap-2">
							<a href={`/assets/${asset.id}`} class="h-9 px-3 inline-flex items-center rounded-md text-sm text-accent hover:bg-surface2">Care &amp; history</a>
							<div class="flex items-center gap-1">
								<button type="button" class="h-9 px-3 rounded-md text-sm text-ink-soft hover:text-ink hover:bg-surface2" on:click={() => { showForm = true; editing = asset; }}>Edit</button>
								{#if asset.archivedAt}
									<button type="button" class="h-9 px-3 rounded-md text-sm text-ink-soft hover:text-ink hover:bg-surface2" on:click={() => unarchive(asset)}>Unarchive</button>
								{:else}
									<button type="button" class="h-9 px-3 rounded-md text-sm text-ink-soft hover:text-ink hover:bg-surface2" on:click={() => archive(asset)}>Archive</button>
								{/if}
							</div>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</div>
