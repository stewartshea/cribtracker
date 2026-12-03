<script lang="ts">
	import { browser } from '$app/environment';
	import { onDestroy, onMount } from 'svelte';
	import { goto, afterNavigate } from '$app/navigation';
	// No `$app/stores` in this app: on Svelte 4 it drags a Svelte-5 runes
	// module into the SSR bundle that throws `$state is not defined` in
	// production builds (see AGENTS.md, Toolchain Pins). The path comes from
	// `afterNavigate`; the deploy check lives in $lib/deployVersion.
	import '../app.css';
	import { restoreThemeEarly } from '$lib/theme';
	import { migrateLegacyStorage } from '$lib/storageMigration';
	import ThemePicker from '$lib/components/ThemePicker.svelte';
	import BottomNav from '$lib/components/BottomNav.svelte';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import { PRIMARY_NAV, isNavItemActive } from '$lib/nav';
	import { startPageStore, setStartPage, isStartPagePath, type StartPagePath } from '$lib/startPage';
	import { authStore, authActions } from '$lib/stores/authStore';
	import { familiesAPI } from '$lib/api/family';
	import { applyTimezone, loadFamilyTimezone } from '$lib/stores/timezoneStore';
	import { notificationCount, refreshNotificationCount, startNotificationCount, stopNotificationCount } from '$lib/stores/notificationCount';
	import { watchForDeploy } from '$lib/deployVersion';

	// Move any legacy `nido.*` keys to `cribtracker.*` as early as possible so
	// the saved theme, start page, timers, and offline outbox carry over.
	migrateLegacyStorage();
	// Apply saved theme early on the client (avoids a flash of the default palette)
	restoreThemeEarly();

	let showAccountMenu = false;
	// Torn down in onDestroy; set inside onMount below.
	let stopDeployWatch: () => void = () => {};

	// The current path, tracked without `$app/stores` (see the import note).
	// Empty until the first client-side navigation settles; nothing renders
	// from it during SSR.
	let currentPath = '';
	afterNavigate(({ to }) => {
		currentPath = to?.url.pathname ?? '';
	});

	// The badge polls while signed in, and refreshes on every navigation so
	// leaving a page where a rule just fired updates the count without a wait.
	$: if (browser) {
		if ($authStore.isAuthenticated) startNotificationCount();
		else stopNotificationCount();
	}
	$: if (browser && $authStore.isAuthenticated && currentPath) void refreshNotificationCount();

	function handleLogout() {
		authActions.logout();
		showAccountMenu = false;
		goto('/login');
	}

	function registerServiceWorker() {
		if (!browser || !('serviceWorker' in navigator)) return;
		navigator.serviceWorker
			.register('/sw.js', { scope: '/' })
			.catch((err) => {
				console.error('Service worker registration failed', err);
			});
	}

	/**
	 * Load the family's clock once, here, rather than in each page.
	 *
	 * Every view renders times through `$lib/logging/format`, and a zone applied
	 * per page is a zone some page forgets — which is exactly how an appointment
	 * ends up on the wrong day in the one view nobody remembered. The layout is
	 * the one component every authenticated route passes through, so the answer
	 * is applied before any page below it formats anything.
	 *
	 * The family id comes from the JWT (see `currentFamilyId`), not from the
	 * `cribtracker.familyId` key the family page happens to write: that key is empty on
	 * a fresh sign-in, which is exactly when this needs to work.
	 */

	// Re-read when the family changes or a sign-in settles, so switching families
	// picks up that family's clock without a reload.
	$: if (browser && $authStore.isAuthenticated && $authStore.user?.id) void loadFamilyTimezone();

	onMount(() => {
		if (browser) {
			migrateLegacyStorage();
			restoreThemeEarly();
			// Auth has settled: reveal the app shell. Until now SSR/hydration renders
			// the loading splash, so the logged-out shell never flashes pre-bootstrap.
			authActions.setLoading(false);
			// A genuinely expired JWT gets cleared by the API client, which then fires
			// `unauthorized`; without a listener the UI stayed on a dead page.
			window.addEventListener('unauthorized', () => {
				authActions.logout();
				goto('/login');
			});
			registerServiceWorker();
			console.log('CribTracker app initialized');

			// A new deploy changes the SvelteKit build version ($lib/deployVersion
			// polls `/_app/version.json` per `version.pollInterval`, plus an
			// immediate check when the tab regains focus/visibility) and reloads so
			// the fresh shell and assets take over. Reloading is safe here:
			// writes are queued to the offline outbox and replayed on mount.
			stopDeployWatch = watchForDeploy(60_000);
		}
	});

	onDestroy(() => {
		stopDeployWatch();
	});
</script>

{#if $authStore.loading}
	<div class="min-h-[80vh] flex items-center justify-center">
		<div class="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin"></div>
	</div>
{:else}
	<header class="sticky top-0 z-50 bg-primary border-b-2 border-accent/40 shadow-sm">
		<div class="mx-auto max-w-6xl px-4 py-2 md:py-3 flex items-center justify-between gap-3">
			<div class="flex items-center gap-2.5 min-w-0">
				<a href={$authStore.isAuthenticated ? $startPageStore : '/'} class="flex items-center gap-2.5 group">
					<span class="w-9 h-9 rounded-xl bg-primary-hover border-2 border-accent/70 text-accent flex items-center justify-center shadow-sm transition-transform group-hover:scale-105" aria-hidden="true"><BrandMark size={22} /></span>
					<span class="text-xl md:text-2xl font-display font-semibold text-on-primary tracking-tight">CribTracker</span>
				</a>
				<span class="hidden lg:inline-flex items-center px-2.5 py-0.5 rounded-full bg-accent/15 border border-accent/35 text-[11px] font-bold uppercase tracking-wider text-accent">Family &amp; Home Care</span>
			</div>
			<div class="flex items-center gap-2.5 md:gap-3">
				{#if $authStore.isAuthenticated}
					<nav aria-label="Main" class="hidden md:flex items-center gap-0.5 bg-on-primary/10 border border-on-primary/15 rounded-xl p-1">
						{#each PRIMARY_NAV as item (item.id)}
							{@const active = isNavItemActive(item, currentPath)}
							{@const isPinned = item.href === $startPageStore}
							<a
								href={item.href}
								aria-current={active ? 'page' : undefined}
								class="{active ? 'bg-accent text-on-accent shadow-sm' : 'text-on-primary/85 hover:text-on-primary hover:bg-on-primary/10'} relative px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors inline-flex items-center gap-1.5"
							>
								{#if isPinned}
									<span class="w-1.5 h-1.5 rounded-full {active ? 'bg-primary' : 'bg-accent'} shrink-0" title="Pinned as start page"></span>
								{/if}
								<span>{item.label}</span>
								{#if item.id === 'notifications' && $notificationCount > 0}
									<span class="min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-danger text-danger-text text-[10px] font-bold flex items-center justify-center" aria-label="{$notificationCount} need attention">{$notificationCount > 9 ? '9+' : $notificationCount}</span>
								{/if}
							</a>
						{/each}
					</nav>
				{/if}
				<ThemePicker />
				{#if $authStore.isAuthenticated}
					<div class="relative">
						<button type="button" on:click={() => (showAccountMenu = !showAccountMenu)} class="w-11 h-11 rounded-full bg-accent text-on-accent border-2 border-on-primary/20 shadow-sm flex items-center justify-center font-display font-semibold text-base">
							{$authStore.user?.firstName?.[0] || 'U'}
						</button>
						{#if showAccountMenu}
							<div class="absolute right-0 mt-2 w-52 bg-surface rounded-lg shadow-card border border-line-soft py-1 z-50">
								{#if isStartPagePath(currentPath)}
									{#if currentPath === $startPageStore}
										<div class="px-4 py-2 text-xs font-semibold text-accent border-b border-line-soft flex items-center gap-1.5">
											<span class="w-1.5 h-1.5 rounded-full bg-accent"></span>
											Pinned as start page
										</div>
									{:else}
										<button
											type="button"
											on:click={() => { setStartPage(currentPath); showAccountMenu = false; }}
											class="w-full text-left px-4 py-2 text-xs text-ink-soft hover:text-ink hover:bg-surface2 border-b border-line-soft font-semibold"
										>
											📌 Pin this page as start
										</button>
									{/if}
								{/if}
								<a href="/settings" on:click={() => (showAccountMenu = false)} class="block w-full text-left px-4 py-2 text-base text-ink hover:bg-surface2">Settings</a>
								<button type="button" on:click={handleLogout} class="w-full text-left px-4 py-2 text-base text-danger-text hover:bg-surface2">Sign Out</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</header>

	<main class="mx-auto max-w-6xl px-4 pt-3 pb-24 md:pt-8 md:pb-8">
		<slot />
	</main>

	{#if $authStore.isAuthenticated}
		<BottomNav />
	{/if}

	<footer class="mt-8 md:mt-16 border-t-2 border-accent/35 bg-primary py-4 md:py-6 text-center text-sm text-on-primary/85 mb-20 md:mb-0">
		<span class="inline-flex items-center gap-1.5 align-middle font-display font-semibold text-on-primary">
			<span class="text-accent" aria-hidden="true"><BrandMark size={16} /></span>
			CribTracker
		</span>
		<span class="mx-2 text-accent/60" aria-hidden="true">·</span>
		<span class="text-accent font-medium">Family &amp; Home Care</span>
		<a href="https://www.cribtracker.ca" target="_blank" rel="noopener noreferrer" class="ml-3 text-on-primary underline decoration-accent/60 underline-offset-4 hover:text-accent">Docs</a>
	</footer>
{/if}
