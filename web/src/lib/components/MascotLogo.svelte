<script lang="ts">
	/**
	 * The full CribTracker mascot emblem: two cool babies in shades with arms
	 * crossed inside a house-shaped crest. Used on spacious hero surfaces
	 * (sign-in, family invite) where the illustration has room to breathe.
	 */
	export let size = 148;
</script>

<svg
	width={size}
	height={Math.round((size * 240) / 360)}
	viewBox="46 14 348 222"
	role="img"
	aria-label="CribTracker mascot"
	class="block shrink-0"
>
	<defs>
		<clipPath id="ct-mascot-badge-clip">
			<path d="M 220 26 L 368 106 Q 378 112 374 124 L 358 202 Q 354 220 334 220 L 106 220 Q 86 220 82 202 L 66 124 Q 62 112 72 106 Z" />
		</clipPath>
	</defs>
	<path
		d="M 220 22 L 372 104 Q 382 110 378 123 L 361 204 Q 357 224 335 224 L 105 224 Q 83 224 79 204 L 62 123 Q 58 110 68 104 Z"
		fill="#FFF6E5"
		stroke="#241B18"
		stroke-width="5.5"
		stroke-linejoin="round"
	/>
	<g clip-path="url(#ct-mascot-badge-clip)">
		<circle cx="220" cy="224" r="138" fill="#FDE6BD" opacity="0.75" />
		<circle cx="220" cy="224" r="96" fill="#FAD79B" opacity="0.55" />
		<path d="M 220 26 L 372 108 L 364 122 L 220 44 L 76 122 L 68 108 Z" fill="#E76F51" opacity="0.92" />
	</g>
	<path
		d="M 220 22 L 372 104 Q 382 110 378 123 L 361 204 Q 357 224 335 224 L 105 224 Q 83 224 79 204 L 62 123 Q 58 110 68 104 Z"
		fill="none"
		stroke="#241B18"
		stroke-width="5.5"
		stroke-linejoin="round"
	/>
	<path d="M 94 76 L 98 65 L 102 76 L 113 80 L 102 84 L 98 95 L 94 84 L 83 80 Z" fill="#F4C152" stroke="#241B18" stroke-width="2.5" stroke-linejoin="round" />
	<path d="M 338 74 L 341 65 L 344 74 L 353 77 L 344 80 L 341 89 L 338 80 L 329 77 Z" fill="#F4C152" stroke="#241B18" stroke-width="2.5" stroke-linejoin="round" />
	<circle cx="352" cy="100" r="3.5" fill="#E76F51" />
	<circle cx="88" cy="104" r="3.5" fill="#2F8F83" />
	<!-- Left baby -->
	<g>
		<path d="M 122 162 Q 124 148 164 148 Q 204 148 206 162 L 208 221 L 120 221 Z" fill="#2F8F83" stroke="#241B18" stroke-width="4.5" stroke-linejoin="round" />
		<path d="M 145 149 Q 164 162 183 149" fill="none" stroke="#FFF6E5" stroke-width="4" stroke-linecap="round" />
		<path d="M 144 149 Q 164 163 184 149" fill="none" stroke="#241B18" stroke-width="2.5" stroke-linecap="round" />
		<circle cx="164" cy="204" r="5" fill="#F4C152" opacity="0.85" />
		<path d="M 126 156 Q 108 162 108 179 L 128 182 Z" fill="#2F8F83" stroke="#241B18" stroke-width="4.5" stroke-linejoin="round" />
		<path d="M 202 156 Q 218 162 216 179 L 198 182 Z" fill="#2F8F83" stroke="#241B18" stroke-width="4.5" stroke-linejoin="round" />
		<path d="M 204 174 Q 212 192 192 196 L 146 196 Q 134 196 134 186 Q 134 176 146 176 L 188 176" fill="#FAD6B8" stroke="#241B18" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
		<path d="M 134 181 C 127 180 127 192 135 193" fill="#FAD6B8" stroke="#241B18" stroke-width="4" stroke-linecap="round" />
		<path d="M 122 174 Q 112 194 134 198 L 184 194 Q 198 193 198 182 Q 198 172 184 174 L 138 178" fill="#FAD6B8" stroke="#241B18" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
		<ellipse cx="192" cy="183" rx="10" ry="8.5" fill="#FAD6B8" stroke="#241B18" stroke-width="4" />
		<path d="M 190 179 L 196 179 M 191 184 L 197 184" stroke="#241B18" stroke-width="2.5" stroke-linecap="round" />
		<circle cx="122" cy="116" r="10" fill="#FAD6B8" stroke="#241B18" stroke-width="4.5" />
		<circle cx="206" cy="116" r="10" fill="#FAD6B8" stroke="#241B18" stroke-width="4.5" />
		<ellipse cx="164" cy="112" rx="42" ry="39" fill="#FAD6B8" stroke="#241B18" stroke-width="4.5" />
		<path d="M 155 75 C 149 56 175 50 180 65 C 183 73 172 78 168 72 C 165 68 171 64 173 67" fill="#6B4226" stroke="#241B18" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" />
		<path d="M 148 77 C 143 66 154 62 158 72" fill="#6B4226" stroke="#241B18" stroke-width="3.8" stroke-linecap="round" />
		<ellipse cx="136" cy="126" rx="7.5" ry="4.5" fill="#F28482" opacity="0.55" />
		<ellipse cx="192" cy="126" rx="7.5" ry="4.5" fill="#F28482" opacity="0.55" />
		<path d="M 161 121 Q 164 124 167 121" fill="none" stroke="#C88B68" stroke-width="3" stroke-linecap="round" />
		<path d="M 153 132 Q 165 140 176 129" fill="none" stroke="#241B18" stroke-width="4" stroke-linecap="round" />
		<g transform="rotate(-4 164 109)">
			<path d="M 122 100 L 206 100" stroke="#241B18" stroke-width="6" stroke-linecap="round" />
			<path d="M 126 99 L 158 99 L 155 117 Q 154 124 142 124 Q 129 124 127 115 Z" fill="#1D1A22" stroke="#241B18" stroke-width="4" stroke-linejoin="round" />
			<path d="M 170 99 L 202 99 L 201 115 Q 199 124 186 124 Q 174 124 173 117 Z" fill="#1D1A22" stroke="#241B18" stroke-width="4" stroke-linejoin="round" />
			<path d="M 157 104 Q 164 101 171 104" fill="none" stroke="#241B18" stroke-width="5" stroke-linecap="round" />
			<path d="M 134 118 L 144 104 M 142 119 L 150 108" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" opacity="0.88" />
			<path d="M 178 118 L 188 104 M 186 119 L 194 108" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" opacity="0.88" />
			<circle cx="129" cy="104" r="2" fill="#F4C152" />
			<circle cx="199" cy="104" r="2" fill="#F4C152" />
		</g>
	</g>
	<!-- Right baby -->
	<g>
		<path d="M 234 162 Q 236 148 276 148 Q 316 148 318 162 L 320 221 L 232 221 Z" fill="#F4C152" stroke="#241B18" stroke-width="4.5" stroke-linejoin="round" />
		<path d="M 257 149 Q 276 162 295 149" fill="none" stroke="#FFF6E5" stroke-width="4" stroke-linecap="round" />
		<path d="M 256 149 Q 276 163 296 149" fill="none" stroke="#241B18" stroke-width="2.5" stroke-linecap="round" />
		<circle cx="276" cy="204" r="5" fill="#E76F51" opacity="0.9" />
		<path d="M 238 156 Q 222 162 224 179 L 242 182 Z" fill="#F4C152" stroke="#241B18" stroke-width="4.5" stroke-linejoin="round" />
		<path d="M 314 156 Q 332 162 332 179 L 312 182 Z" fill="#F4C152" stroke="#241B18" stroke-width="4.5" stroke-linejoin="round" />
		<path d="M 236 174 Q 228 192 248 196 L 294 196 Q 306 196 306 186 Q 306 176 294 176 L 252 176" fill="#C27D52" stroke="#241B18" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
		<path d="M 306 181 C 313 180 313 192 305 193" fill="#C27D52" stroke="#241B18" stroke-width="4" stroke-linecap="round" />
		<path d="M 318 174 Q 328 194 306 198 L 256 194 Q 242 193 242 182 Q 242 172 256 174 L 302 178" fill="#C27D52" stroke="#241B18" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
		<ellipse cx="248" cy="183" rx="10" ry="8.5" fill="#C27D52" stroke="#241B18" stroke-width="4" />
		<path d="M 244 179 L 250 179 M 243 184 L 249 184" stroke="#241B18" stroke-width="2.5" stroke-linecap="round" />
		<circle cx="246" cy="76" r="15" fill="#241B18" />
		<circle cx="306" cy="76" r="15" fill="#241B18" />
		<circle cx="252" cy="70" r="8" fill="#241B18" />
		<circle cx="300" cy="70" r="8" fill="#241B18" />
		<circle cx="234" cy="116" r="10" fill="#C27D52" stroke="#241B18" stroke-width="4.5" />
		<circle cx="318" cy="116" r="10" fill="#C27D52" stroke="#241B18" stroke-width="4.5" />
		<ellipse cx="276" cy="112" rx="42" ry="39" fill="#C27D52" stroke="#241B18" stroke-width="4.5" />
		<ellipse cx="248" cy="126" rx="7.5" ry="4.5" fill="#E76F51" opacity="0.45" />
		<ellipse cx="304" cy="126" rx="7.5" ry="4.5" fill="#E76F51" opacity="0.45" />
		<path d="M 273 121 Q 276 124 279 121" fill="none" stroke="#9A5B36" stroke-width="3" stroke-linecap="round" />
		<rect x="262" y="127" width="28" height="17" rx="8.5" fill="#E76F51" stroke="#241B18" stroke-width="3.5" />
		<circle cx="276" cy="135.5" r="5" fill="#2F8F83" stroke="#241B18" stroke-width="3" />
		<path d="M 269 138 C 266 151 286 151 283 138" fill="none" stroke="#241B18" stroke-width="6.5" stroke-linecap="round" />
		<path d="M 269 138 C 266 151 286 151 283 138" fill="none" stroke="#FFF6E5" stroke-width="3" stroke-linecap="round" />
		<g transform="rotate(4 276 109)">
			<path d="M 234 100 L 318 100" stroke="#241B18" stroke-width="6" stroke-linecap="round" />
			<path d="M 238 99 L 270 99 L 267 117 Q 266 124 254 124 Q 241 124 239 115 Z" fill="#1D1A22" stroke="#241B18" stroke-width="4" stroke-linejoin="round" />
			<path d="M 282 99 L 314 99 L 313 115 Q 311 124 298 124 Q 286 124 285 117 Z" fill="#1D1A22" stroke="#241B18" stroke-width="4" stroke-linejoin="round" />
			<path d="M 269 104 Q 276 101 283 104" fill="none" stroke="#241B18" stroke-width="5" stroke-linecap="round" />
			<path d="M 246 118 L 256 104 M 254 119 L 262 108" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" opacity="0.88" />
			<path d="M 290 118 L 300 104 M 298 119 L 306 108" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" opacity="0.88" />
			<circle cx="241" cy="104" r="2" fill="#F4C152" />
			<circle cx="311" cy="104" r="2" fill="#F4C152" />
		</g>
		<path d="M 314 102 L 316.5 94 L 319 102 L 327 104.5 L 319 107 L 316.5 115 L 314 107 L 306 104.5 Z" fill="#FFFFFF" stroke="#241B18" stroke-width="1.8" stroke-linejoin="round" />
	</g>
	<rect x="64" y="216" width="312" height="12" rx="6" fill="#241B18" />
</svg>
