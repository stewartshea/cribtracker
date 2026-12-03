<script lang="ts">
	// No `$app/stores` (see +layout.svelte): the active path is tracked with
	// `afterNavigate` instead. It settles on hydration, so the server-rendered
	// bar shows no active item until the client takes over — the bar is
	// mobile-only and the highlight is decoration, not content.
	import { afterNavigate } from '$app/navigation';
	import { BOTTOM_NAV, isNavItemActive } from '$lib/nav';
	import { notificationCount } from '$lib/stores/notificationCount';

	const navItems = BOTTOM_NAV;

	let pathname = '';
	afterNavigate(({ to }) => {
		pathname = to?.url.pathname ?? '';
	});
</script>

<nav class="fixed bottom-3 left-3 right-3 z-40 rounded-2xl bg-surface/95 backdrop-blur-md border border-line-soft shadow-soft md:hidden pb-safe">
	<div class="grid grid-cols-5 h-[4.5rem] px-1.5">
		{#each navItems as item}
			{@const isActive = isNavItemActive(item, pathname)}
			<a
				href={item.href}
				class="flex flex-col items-center justify-center gap-1 h-full min-h-[48px] text-ink"
				aria-current={isActive ? 'page' : undefined}
			>
				<span class="relative flex items-center justify-center w-11 h-8 rounded-full transition-colors {isActive ? 'bg-primary text-on-primary shadow-sm' : 'text-ink-soft'}">
					<svelte:component this={item.icon} size={20} strokeWidth={isActive ? 2.3 : 1.9} />
					{#if item.id === 'notifications' && $notificationCount > 0}
						<span class="absolute -top-1 -right-1 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-danger text-danger-text text-[10px] font-bold flex items-center justify-center border border-surface" aria-label="{$notificationCount} need attention">{$notificationCount > 9 ? '9+' : $notificationCount}</span>
					{/if}
				</span>
				<span class="text-[11px] font-semibold leading-none {isActive ? 'text-ink' : 'text-ink-soft'}">{item.label}</span>
			</a>
		{/each}
	</div>
</nav>

<style>
	.pb-safe {
		padding-bottom: env(safe-area-inset-bottom);
	}
</style>