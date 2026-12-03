<script lang="ts">
	/**
	 * The compact CribTracker mark: a house roof over a pair of shades.
	 *
	 * Drawn in `currentColor` so it follows all 14 built-in themes and custom
	 * palettes cleanly at 16–36px (navbar, header badge, compact chrome).
	 * Larger hero surfaces (login, join, docs) can pair this with `MascotLogo`.
	 */
	export let size = 24;
</script>

<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" class="block shrink-0">
	<!-- house roof chevron -->
	<path
		d="M5 12.5L16 5l11 7.5"
		fill="none"
		stroke="currentColor"
		stroke-width="2.8"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<!-- shades top bar -->
	<path
		d="M4.5 16.5h23"
		fill="none"
		stroke="currentColor"
		stroke-width="2.2"
		stroke-linecap="round"
	/>
	<!-- left lens -->
	<path
		d="M5.5 16.5h9l-1 6.2c-.3 1.5-1.5 2.3-3.5 2.3-2.3 0-4.1-1-4.3-2.8z"
		fill="currentColor"
	/>
	<!-- right lens -->
	<path
		d="M17.5 16.5h9l-.2 5.7c-.2 1.8-2 2.8-4.3 2.8-2 0-3.2-.8-3.5-2.3z"
		fill="currentColor"
	/>
</svg>
