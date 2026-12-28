# Temi colore (Color Theme System)

> **When to open this guide** — whoever touches `app/globals.css` (the sixteen theme blocks: `:root` + `.dark` and the seven named themes — Lime Frost and Graphite the fork's own —, each as `[data-theme="name"]` + `.dark[data-theme="name"]`), `contexts/ColorThemeContext.tsx`, `lib/hooks/useChartColors.ts`, `lib/hooks/useActionColors.ts`, `lib/hooks/useCssColorTokens.ts` (with `lib/utils/cssColorToHex.ts`), `contexts/ChartColorsContext.tsx`, `lib/hooks/useThemePaletteReader.ts`, `lib/utils/{themePalette,colorParse}.ts`, `lib/utils/costCenterColors.ts`, `lib/constants/colors.ts`, `components/layout/ThemePicker.tsx` or the `COLOR_THEME_SWATCHES` in `app/dashboard/settings/page.tsx`. The palette itself is in `DESIGN.md` → §2 (Colors: The Zero-Chroma Foundation). `AGENTS.md` keeps the stub with the essentials plus the repo-wide token rules (`AGENTS.md § Layout and Color Tokens`, `AGENTS.md § Recharts`); here is the full rule.

## Files

Moved here from `CLAUDE.md` → *Key Files* on 2026-09-19.

- **Temi**: `app/globals.css` (twelve theme blocks, plus the five `--role-*` aliases in `:root`), `contexts/ColorThemeContext.tsx`, `contexts/ChartColorsContext.tsx` (`ChartColorsProvider`, mounted by `app/dashboard/layout.tsx`), `lib/hooks/{useThemePaletteReader,useChartColors,useActionColors,useCssColorTokens}.ts`, pure `lib/utils/themePalette.ts` (`readThemePalette`: the slots through the luminance filter, the action colours, the `--role-*` hexes), `lib/utils/colorParse.ts` (the ONE colour parser: `oklch()`, `lab()`, `#hex`, `rgb()` → OKLCH, and OKLCH → hex), `lib/utils/cssColorToHex.ts` (a served colour → `#rrggbb` for Nivo), `lib/utils/actionColor.ts` (the COMPRA/VENDI/OK clamp), `lib/utils/costCenterColors.ts` — doc/guide/temi.md; tests `__tests__/{chartPaletteDistinctness,cssColorToHex,actionColorContrast,chartColorsContext}.test.ts`, `e2e/motion.layout.spec.ts` (a client navigation reads no palette token)
- **The browser's chrome** (2026-10-17): `lib/utils/themeColor.ts` (`DEFAULT_THEME_COLORS`, `resolveThemeColor`), `components/providers/ThemeColorSync.tsx`, the `viewport.themeColor` export in `app/layout.tsx`, the `html`/`html.dark` rules in `app/globals.css`; tests `__tests__/themeColor.test.ts`, `e2e/shell.boot{,.mobile}.spec.ts` → `expectBrowserChromeFollowsTheme` (`e2e/shellBoot.ts`)

## Color Theme System
- **Parallel theming**: next-themes owns `.dark`, the custom system owns `data-theme` — fully independent. CSS:
  `[data-theme="name"]` for light, `.dark[data-theme="name"]` for dark; `ColorThemeContext` lives inside `AuthProvider`.
  **The theme is an external store** (2026-09-06): `useSyncExternalStore` over localStorage with `'default'` as the
  server snapshot; the `data-theme` attribute is a pure effect on the value, `writeStoredTheme` applies it before the
  re-render, and the Firestore sync depends on `uid` alone (rewriting an equal value is a no-op in every sink).
- **The theme is on `<html>` BEFORE the first paint** (2026-09-28): `app/layout.tsx` inlines
  `COLOR_THEME_INIT_SCRIPT` in `<head>` — a plain function that reads the storage key, accepts only a name from the
  list and sets the attribute — the way next-themes puts `.dark` there. Since that day the dashboard shell is in the
  prerendered HTML, and without the script a reader on a non-default theme would see the default palette until
  hydration. The key, the attribute, the list and the script live in **`lib/constants/colorTheme.ts`**, a module
  WITHOUT `'use client'`: the root layout is a Server Component, and a value imported from a client module there is
  a client reference, not the string. `ColorThemeContext` imports the same constants, and both sides accept a stored
  value through `isColorTheme` (a stale or hand-edited key is the default). The `ColorTheme` union derives from
  `COLOR_THEMES` there (`userPreferencesService` re-exports it). In `<head>`, not in `<body>`: a body script runs
  after the parser may already have had a rendering opportunity. Pinned by `__tests__/colorTheme.test.ts` (the
  script run in a VM) and by `e2e/shell.boot{,.mobile}.spec.ts` (c): the attribute at the first animation frame,
  and set while `document.body` did not exist yet.
- **The palette is read ONCE per theme, by `ChartColorsProvider`** (2026-10-08). Until then every host of
  `useChartColors` (up to twelve on a FIRE tab), `useActionColors` and `useCssColorTokens` ran its own rAF and
  `getComputedStyle`, then rendered a second time one frame after mounting. The provider sits in
  `app/dashboard/layout.tsx`, which outlives the pages: it reads while the shell waits for Firebase Auth, so a page mounts
  with the theme's colours already in hand and its charts render once (census `mount`: Storico's Composizione 2 → 1,
  FIRE's projection and scenarios 2 → 1, the Panoramica's composition bar 2 → 1; script at Storico's mount 1024 → 854
  ms — `doc/guide/velocita.md` § Il census). Its value is the reader's state object, replaced only on a colour-theme or mode
  change, so a consumer re-renders only then. The three hooks keep their signatures and, **without the provider** (the
  landing, the auth pages, a test), read the theme themselves through the same `useThemePaletteReader` — so the palette
  is the same with or without it by construction. **A new hex token for Nivo goes in `THEME_HEX_TOKENS`**
  (`lib/utils/themePalette.ts`): with the provider mounted, `useCssColorTokens` answers its fallback for a token outside
  that list. A client navigation reads no `--chart-*` / `--role-*` token (`e2e/motion.layout.spec.ts`, seen red at 85
  with the provider removed); `getComputedStyle(<html>)` itself is still called twice per navigation — by Next's router,
  for its scroll handling.
- **The timing**: `useEffect + useState + requestAnimationFrame`, NOT `useMemo` — `getComputedStyle` during render runs
  before next-themes has updated the DOM and yields stale colours on a theme switch. It lives in ONE place,
  `useThemePaletteReader`; the provider renders three times per session (mount, next-themes' `resolvedTheme` after
  hydration, the read).
- **The luminance filter — LIVE since 2026-10-08**: L > 0.82 in light or L < 0.30 in dark falls back to the static
  palette at that index, so a theme with chart colours at extreme luminance always falls back — fix it at the CSS level.
  It reads the SERVED string through `cssColorToOklch` (`lib/utils/colorParse.ts`: `lab()`, `#hex`, `rgb()`, `oklch()`);
  a form it cannot model (a keyword, `color-mix()`, `color(display-p3 …)`) passes UNFILTERED. Measured in the browser
  that day on the twelve blocks: every slot served as `lab()`, 0 slots changed — the highest light L 0,683, the lowest
  dark L 0,56; `__tests__/chartColorsContext.test.ts` holds it on the authored slots in their served form. Below ~0.015
  chroma everything looks identically gray, so `--card`/`--background`/`--muted` need chroma ≥ 0.020.
- **The token you AUTHOR is not the token the browser RETURNS.** Turbopack's CSS transform transpiles `oklch()` for the
  build's browser targets, and `getComputedStyle(document.documentElement).getPropertyValue('--chart-6')` came back as a
  `lab(…)` string under `npm run dev:e2e` (measured 2026-08-30). Two consequences. A Playwright assertion on a resolved
  token must compare CHANNELS or DISTINCTNESS — never match `/^oklch\(/`, a regex on the authored syntax that fails on a
  correct value and can only ever pass by accident. And the luminance fallback above read the L with a regex on
  `oklch(` (`parseOklchL`) until 2026-10-08, so it was **inert** wherever the served string is transpiled — which is
  everywhere: the colour passed through unfiltered. Read the served string before trusting a reader of it.
- **Action/semantic colors that must follow the theme: clamp lightness, do not index-fallback.** `useActionColors` clamps
  only the oklch L channel, preserving hue and chroma; `useChartColors`' same-index fallback would lose the theme hue and
  can collapse two states onto one colour. Resolve **once per section** and pass the colour down.
- **Sign tokens must be verified per theme**: `--positive` is declared twice and no theme overrides it, so one value fixes
  all fourteen combinations, while `--destructive` is declared **fourteen times** (cyberpunk's is orange) and must be
  measured per theme. Never assume a token change lands globally without counting its declarations.
- **A user-chosen identity colour is a SLOT, not a hex** (`'chart-1'..'chart-8'`, resolved by `resolveCostCenterColor`).
  Three rules: **migrate without a backfill** (`LEGACY_HEX_SLOTS` maps each old hex to the slot at the same position);
  **derive the no-colour fallback from the document id** (FNV-1a), never from the row's rank, which repaints half the
  list on every period switch; **indices 0-7 are theme-aware** since 2026-08-30 (`--chart-1..8` in all twelve blocks),
  index 8 (`--chart-9`) since 2026-09-20, only 9 pads from the static `CHART_COLORS`.
- **The default theme's light slots hold the dark hue bands** (2026-09-13): `:root --chart-1..5` were re-pitched from
  the shadcn preset (three oranges and two teals — Liquidità measured ΔE00 10.1 from Immobili on the real account's
  Composizione bar, and the hero's rising curve wore the hue of `--destructive`) onto blue · green · amber · violet ·
  coral with L and C set for white. **The floor is a test**, `__tests__/chartPaletteDistinctness.test.ts`: it reads
  `globals.css` itself, ΔE00 ≥ 14 between any two slots of a mode, every slot inside the `useChartColors` luminance
  guard, each slot ≤ 30° of hue from its twin in the other mode. **All twelve blocks since 2026-09-20** (below). A slot
  change re-derives `PRINT_CHART_HEX` (`__tests__/printTokens.test.ts` says the new hex); `PRINT_RANK_HEX` moved to
  slot 7 the same day because slot 3 became crypto's amber.
- **The named themes are held to the same floor** (2026-09-20, from the owner's tour of Storico on solar-dusk).
  Measured that day, by reading `globals.css`: solar-dusk light had Obbligazioni and Immobili as the SAME grey (ΔE00
  0.0) and Azioni ~ Criptovalute at 9.5; elegant-luxury six pairs under 14 in light and three in dark (three reds, two
  golds); retro-arcade and midnight-bloom Immobili ~ Liquidità at 10 in both modes; cyberpunk passed on distance but
  its light slots 3-5 sat at L 0.84–0.92, above the luminance guard. Slots 2-8 of those blocks were re-pitched — slot 1
  stays the theme's primary (the hero curve wears it), 6/7/8 keep their hue, and every slot is ΔE00 ≥ 17 from the
  others, inside the sRGB gamut and ≥ 3:1 against the theme's own card. The hues per theme: solar-dusk orange · dusk
  blue · sun yellow · a warm NEUTRAL grey for Immobili (chroma 0.012 — a neutral has no hue to hold across the modes,
  and the test exempts it) · sage green; elegant-luxury burgundy · navy · plum · gold · deep green; retro-arcade blue ·
  teal · magenta · orange · violet; midnight-bloom violet · orchid · coral · blue · mint. **The values came from a
  search, not from taste** (a throwaway annealing over L, C and a few degrees of hue, maximising the closest pair under
  those constraints): re-run the idea, not the numbers, when a theme is added.
- **`--muted-foreground` is held to 4,5:1 on THREE surfaces, in all twelve blocks** (2026-10-08,
  `__tests__/mutedForegroundContrast.test.ts`, reading `globals.css`): `--background`, `--card` and `--muted` — the
  reading line, the eyebrow and every inactive label are printed on all three, and the pill (`bg-muted`) is where the
  floor was lowest. Measured that day from the file (WCAG from oklch, the same arithmetic as `actionColorContrast`):
  `:root` 4,73 on the page but 4,34 on the pill (the detector's 4,46 of 2026-09-21 was this ink on a tinted surface);
  retro-arcade dark 2,01 on the pill (its muted was a MID tone, L 0.52, under an ink equal to the foreground);
  midnight-bloom light 2,93 (a beige pill, L 0.82); midnight-bloom dark 3,87; solar-dusk light 3,98 on the pill and 4,38
  on the card; cyberpunk dark 4,44 on the card. Re-pitched to the nearest L that clears all three: the ink alone on
  `:root` (0.556 → 0.546), cyberpunk dark (0.63), solar-dusk light (0.523), midnight-bloom dark (0.761); ink AND surface
  where the surface was the fault — retro-arcade dark muted 0.52 → 0.36 with the ink 0.70 → 0.76, midnight-bloom light
  muted 0.82 → 0.90 with the ink 0.54 → 0.49. The values come from a search along L at the theme's own chroma and hue
  (the throwaway `mutedSuggest.mjs` of that session, the idea of the chart annealing above). A new theme runs this test
  first; a token that fails it is a surface problem as often as an ink problem — look at `--muted` before darkening
  the ink past the theme's `--foreground`.
- **`--chart-9` is Storico's «Previdenza» band, in all twelve blocks** (2026-09-20). It was the static indigo
  `#6366F1` from `CHART_COLORS[8]`, a ninth colour no theme had been measured against: ΔE00 3.8 from midnight-bloom's
  Azioni, 8.4 from retro-arcade dark's Liquidità, 10.3 from the DEFAULT theme's Azioni. `useChartColors` now resolves
  indices 0-8 from the theme (only 9 pads from the static palette) and the test measures nine slots. Its hue is one per
  theme, kept ≥ 24° from every other chromatic slot: a lighter tint of a class's own hue passes ΔE00 and still reads as
  that class. A user-chosen identity colour still ranges over `chart-1..8` — slot 9 is not offered to cost centers.
- **A brand-new custom property reads `''` on a running dev server** (seen again 2026-09-20 with `--chart-9`): the
  hook fell back to the static colour and the fix looked like it had done nothing. Stop the server, delete `.next/dev`
  (`.next-e2e` for the suite) and restart before doubting the stylesheet (doc/guide/e2e-emulatori.md § Emulator Exercise Scripts).
- **`--chart-6/7/8` carry a meaning across every theme** (2026-08-30): 6 = Materie Prime (gold/olive), 7 = Trend
  Following (teal/cyan), 8 = Carry (rose/magenta) — the hue band is held per theme across light AND dark so a slot does
  not change identity when the mode flips, and only L and C are re-pitched to the block's surface. Before this the tail
  padded from `CHART_COLORS`, where the static teal at index 6 measured **ΔE00 0.87** from the default theme's
  `--chart-2`: Trend Following and Obbligazioni were not similar, they were the same colour.
- **`ASSET_CLASS_CSS_VAR` no longer exists.** `getAssetClassCssVar` DERIVES the token from `ASSET_CLASS_CHART_INDEX`
  (`--chart-${slot + 1}`), because the hand-written map was a second source that disagreed with the first: crypto's chip
  was `--chart-4` while its chart slot was 2, so one class wore two hues on one screen. `cash` keeps
  `--muted-foreground` on purpose — liquidity is the absence of a position, not a series.
- **Adding a theme**: CSS blocks `[data-theme="name"]` + `.dark[data-theme="name"]`, the name in `COLOR_THEMES`
  (`lib/constants/colorTheme.ts` — the union and the pre-hydration script both derive from it), an entry in
  `COLOR_THEME_SWATCHES` (module level in `settings/page.tsx`), the swatch grid columns, `tsc`. The swatch previews carry
  each theme's own literal oklch values ON PURPOSE — they preview a palette that is NOT active, which no CSS token can
  express — and the accessible name is the POSITION («Colore 3 di 7: Midnight Bloom»), never the hue.
  **A new theme or a moved slot runs `__tests__/chartPaletteDistinctness.test.ts` first** — solar-dusk shipped two
  classes as the same grey for months.
- **Porting a theme from a registry is a conversion, not a paste** (Lime Frost, 2026-09-12, from 21st.dev — the source
  tokens come from `GET https://21st.dev/api/trpc/themes.getBySlug?input={"json":{"slug":"<slug>"}}`, the page itself is
  client-rendered). Convert hex → oklch, add what the registry does not know (`--chart-6/7/8` in their hue bands,
  `--warning*`), drop fonts/shadows/letter-spacing, then **measure** every sign token and chart slot against the block's
  own `--card` and re-pitch L/C with the hue held: Lime Frost's light red-500 was 3.76:1 and its lime/green-500/slate-400
  chart slots 2.04-2.56:1. The deviations are listed in the comment above the CSS block.
- **A light primary is also a TEXT colour — measure it as one.** `--primary` backs 48 `text-primary` uses (links,
  checks, the sidebar's account label) and thin `border-primary` rings, so a registry's electric accent that works as a
  button fill can vanish as text: Lime Frost's lime (L 0.887) measured 1.34:1 on white. The owner's call after the tour
  (2026-09-12): keep the electric lime in DARK only (13.36:1) and darken it in LIGHT to L 0.52 (5.25:1 on `--card`,
  4.69:1 on `--background`), which flips `--primary-foreground` to white. **Darkening a light `--background` moves
  every text token that sits on it**: lifting the tiles (card/background 1.03 → 1.12:1) took `--muted-foreground` and
  `--destructive` down with it, because the verdict's prose and sign values sit on the ground, not on a card.
- **Lime Frost light is a ROLE palette, not a re-pitched source** (owner's retouch, 2026-09-13/14, Agentation
  annotations on the mirror account). The drivers: green owns the ground and the action (flat ground L 0.955 hue 133,
  lime `--action` fill with a slate label, deep green `--primary` only as text/marks); cold owns data and selection
  (net worth `--hero-series` ice 228, spending `--flow-out` ice 232, income `--flow-in` 138, lavender 295 for secondary
  series, white `--segment-active`); the sign colours judge, a type never takes them (a spend, a sale, cash, a bear
  scenario). The full vocabulary, the ten rules and the page-by-page audit live in the «Carta del tema Lime Frost»
  artifact; the token families are indexed in the comment that opens the role tokens in `globals.css`.
- **Role tokens default to what the component painted before** (`--flow-in: var(--chart-2)`, `--hero-series:
  var(--chart-1)`, `--scenario-*`, `--trade-*`, `--toggle-on`, `--outline-surface`…), so only a theme that names one
  changes. **A light block that writes a role token as a literal must take it back in its dark block**: `.dark` and
  `[data-theme]` share specificity and the later rule wins, which is how the light hero blue once reached Lime Frost
  dark. `--category-icon(-bg)` is the exception — undeclared in `:root` so `var(…, saved hue)` falls back; the dark
  block resets it with `initial`.
- **The served CSS is `#hex` / `lab()`, never `oklch()`** (Lightning CSS down-levels it), and `getComputedStyle` hands
  that form back. Any JS that parses a theme colour must handle all three: `lib/utils/colorLightness.ts` does, for the
  action colours; the underwater chart now passes `var(--drawdown)` instead of wrapping a read value in `oklch(…)`
  (which painted it black in every theme). **`useChartColors` reads L through `colorLightness`** since 2026-09-15, so
  its too-light / too-dark fallback to `CHART_COLORS` now fires on the served forms too (before, it never did): a theme
  whose served chart slot is above L 0.82 in light, or below 0.30 in dark, now paints the static slot instead.
  **`colorToHex`** turns any served form into `#rrggbb` for Nivo, through `lib/hooks/useCssColorTokens.ts`.
- **A token `useCssColorTokens` asks for must be in `THEME_HEX_TOKENS`** (`lib/utils/themePalette.ts`), or it silently gets
  its fallback: the seven of the Flusso (`--role-income`, `--role-budget`, `--type-flow-*`) were missing until 2026-12-22
  and «Per tipo» drew the historical palette in Lime Frost. Pinned by `__tests__/flussoTokens.test.ts`.
- **The 50/30/20 roles** (`--role-income · --role-budget · --role-need · --role-want · --role-saving ·
  --role-unclassified · --role-deficit`, Analisi's Flusso): aliases in `:root` (`--flow-in`, `--muted-foreground`,
  `--flow-out`, `--chart-4`, `--flow-in`, `--muted-foreground`, `--destructive`), the approved triad in Lime Frost
  light — need = `--flow-out` ice 232, want lavender 295, saving green-teal 175 (ΔE_ok 0.084 from `--flow-in`; 165 read
  as the income green), unclassified `--chart-5`, deficit the sign red — each ≥ 3:1 on the white tile. Chosen from a
  swatch preview on the owner's figures (2026-09-15). In **Lime Frost dark** the Sankey family (`--role-*`,
  `--type-flow-*`) has its own values, the same hues at L 0.83 — a step above the bars' flows (0.745), because the
  ribbons sit at 50% on the night ground (owner's tour, 2026-09-26); `--role-income` / `--role-budget` exist so the
  role view's sources and Budget node lift with it.
- **Lime Frost dark (roadmap step 4, closed 2026-09-26)**: `.dark[data-theme="lime-frost"]`, the owner's calls in
  doc/guide/fork-scelte-ui.md § 3 step 4. Two traps it found, both theme-wide:
  a **`dark:` utility on a button variant beats every theme's token** — `ghost` carried `dark:hover:bg-accent/50`,
  `outlineDestructive` `dark:bg-input/30 …`, so no dark block could name its own hover or «Elimina» veil. They now
  live in the default `.dark` block as `--ghost-hover` / `--destructive-surface(-hover)` / `--destructive-outline`
  with the same washes (other themes unchanged, measured); `limeFrostTheme.test.ts` keeps `dark:` backgrounds off
  those two variants. And **nivo's Sankey multiplies its ribbons into the ground** (`linkBlendMode` default
  `multiply`): invisible on a light tile, near-black on a dark one — `CashflowSankeyChart` blends `normal` in dark.
- **Charts slots mean asset classes.** A series that is not a class (net worth, income, spending, a scenario) takes its
  role token, never a `--chart-N`; in Lime Frost light `--chart-5` (Liquidità) is a neutral ice grey. Still on slots:
  the Analisi Sankey (hard-coded hex, planned with the 50/30/20 split) and a few FIRE Dettaglio lines.

- **Lime Frost light, second pass on the mirror (2026-09-15, owner's annotations).** New tokens, each defaulting to the
  look of every other theme and reset in Lime Frost dark:
  `--milestone-far/near` (a doubling's track warms from pale ice to `--hero-series` as it closes in, `RaddoppiTile`);
  `--estimate-figure` (an estimate, e.g. Previdenza's IRPEF saving) and `--cost-figure` (Panoramica's annual cost,
  Sintesi's estimated tax) — ink by default, **amber in Lime Frost light**; `--allocation-row-bar` (`initial` in Lime
  Frost light, so each Per classe row wears its class slot) and `--exposure-bar` (neutral ice);
  `--sign-chart-gain/loss` (the savings bars, the returns heatmap, the Driver's losing market: the sign, lighter);
  `--ghost-destructive-hover` (a ghost bin warms red under the pointer instead of the ice of harmless icons — the
  `ghost` button variant matches `has-[svg.text-destructive]`); `--type-flow-*` (the Sankey's «Per tipo» view in the
  role register, undeclared in `:root` so other themes keep the historical hex palette). The sign rule for income and
  spending figures stays **Lime Frost only** (owner, 2026-09-15). `--progress-fill` now also fills Previdenza's
  deduction track. Theme-independent in the same pass: the current month of every monthly bar chart is a faint
  column plus a pill label (`CurrentSlotBand`, `CURRENT_SLOT_LABEL_CLASS` in `components/ui/chart-hover.tsx`), never
  an outline; labels are never truncated (two-line clamp) on RankedRows, Hall of Fame records, the feed, Strumenti
  and the Piano; the Sankey is thin in every desktop view, subcategories included.
- **Turbopack trap**: an edit to `app/globals.css` made by a script (`sed -i`, a Python rewrite) was not picked up by
  the dev server — not even after a restart — until the file was edited in place again; check a new token with
  `getComputedStyle(document.documentElement).getPropertyValue('--x')` before trusting a screenshot.

- **The five `--role-*` tokens are `:root` aliases that no theme block redefines** (`--role-need: var(--chart-1)`,
  `--role-want: var(--chart-4)`, `--role-saving: var(--chart-2)`, `--role-unclassified: var(--muted-foreground)`,
  `--role-deficit: var(--destructive)`; `grep -n -- '--role-' app/globals.css` finds those five lines and nothing else).
  The theme attribute and `.dark` sit on the same root element, so the alias resolves against the active block's slots
  — no block names a role, and `chartPaletteDistinctness` measures the slots, not the aliases. A theme may declare its
  own later. The bucket → token map is ONE constant, `lib/constants/spendingRoleColors.ts` (`SPENDING_ROLE_TOKEN`, and
  `spendingRoleColorVar` for a `var()`), read by its three painters. The phone's 50/30/20 bar and the Impostazioni
  badge read them as `var()`; Nivo cannot, so the roles Sankey reads them through
  **`useCssColorTokens(tokens, fallbacks, enabled)`** — since 2026-10-08 the hexes `ChartColorsProvider` resolved once
  per theme (`tokenHex`, through `lib/utils/cssColorToHex.ts` on `lib/utils/colorParse.ts`, the ONE colour parser),
  memoized on the objects' identity. **`enabled` is whether the caller paints them this render**: it matters only
  without the provider, where the hook's own read runs only while enabled — `FlussoTile` passes it only while the roles
  Sankey is on screen (the setting on, «Per ruolo», from 640px), so a tile that draws nothing with them never calls
  `getComputedStyle`.

## Graphite and the fork's default theme (2026-11-02, fork only)

**The fork's default is Lime Frost.** `lib/constants/colorTheme.ts` splits two names that were one:
`BASE_COLOR_THEME = 'default'` is the `:root` block (upstream's zinc, the only theme with no `data-theme` on `<html>`),
`DEFAULT_COLOR_THEME = 'lime-frost'` is what a reader who never chose gets — nothing stored, a value that is not a
theme, a storage that throws, the server snapshot of `ColorThemeContext`. The `<head>` script paints Lime Frost in all
those cases; a stored «Default» still leaves `<html>` bare. `DEFAULT_THEME_COLORS` in `lib/utils/themeColor.ts` (the
prerendered `<meta name="theme-color">`) are Lime Frost's grounds, `#ebf3e6` / `#020617`. The `:root` block is never
edited for the fork, so a realignment does not conflict on it.

**Graphite** (`[data-theme="graphite"]` + `.dark[data-theme="graphite"]`) is the owner's own clone of zinc with
Lime Frost's functional rules mapped onto zinc's register, never onto Lime Frost's hues (the owner: «il significato è
intra tema»). Charter and before/after: the artifact «Carta del tema Graphite»; the research on colour and judgement:
`/mnt/project-files/tema-zinc/ricerca-colore-e-giudizio.md` (project files).

- **Structure**: zinc's greys, ink for the main action (`--action`, near-black light / near-white dark), radius 1rem
  and the quiet scrollbar (`.lime-quiet-scroll` also matches Graphite).
- **ONE blue (hue 255)** for the main data: net worth (`--hero-series`), income (`--flow-in`), progress, COMPRA, the
  three scenarios as three blues (Bear pale, Base = the hero, Bull deep), Necessità/Desideri; spending is the pale blue.
- **ONE green (hue 155–158)**, which is also the positive sign: savings and Risparmi (`--role-saving`), gain bars,
  the Switch on (`--switch-on`), a goal reached, the feed's incoming «+».
- **Red only for a negative judgement**; no amber for costs or estimates: a cost is ink (`--cost-figure`), an estimate
  muted grey (`--estimate-figure`).
- **Class slots** at about 2/3 of zinc's chroma, Liquidità neutral grey; held to `chartPaletteDistinctness` in both
  modes (minimum ΔE00 15.2 light, 17.0 dark). The other floors in `__tests__/graphiteTheme.test.ts` (same as Lime Frost's).

**Two tokens added for every theme, with defaults that change nothing outside the fork's two themes:**
`--feed-income-figure` / `--feed-expense-figure` (the amount on a movement row: `CompactExpenseRow`,
`TransactionFeed`, `ExpenseTable`, Analisi's `FocusTransactions`; default = `--income-figure` / `--expense-figure`)
and `--switch-on` (the checked `Switch`; default `--primary`, in `.dark` the old blue-600, so the `dark:bg-blue-600`
class could go). Lime Frost and Graphite set the feed pair to `--positive` / `--foreground`: **the feed exception**
to «sign = judgement only» — an incoming movement wears a green «+», an outgoing one stays ink, never red.
`--jar-figure` (violet, one value in light and one in dark for every theme) is the amount of a salvadanaio's movement.

## The browser's chrome follows the page (2026-10-17)

- **`<html>` carries the background and the `color-scheme`, `<meta name="theme-color">` the resolved colour**
  (owner, 2026-10-17: with dark mode following the system, Chrome for Android painted the bar under the app white at
  times). Three pieces, one rule: `app/globals.css` gives `html` `bg-background` and `color-scheme: light`, `html.dark`
  `color-scheme: dark` — the overscroll canvas, the area under a collapsed toolbar, scrollbars and native controls
  follow the mode next-themes puts on `<html>`; `app/layout.tsx` ships the default theme's two backgrounds as a
  `prefers-color-scheme` pair (`viewport.themeColor`, `DEFAULT_THEME_COLORS` in `lib/utils/themeColor.ts`, held equal to
  `oklch(1 0 0)` / `oklch(0.145 0 0)` by `__tests__/themeColor.test.ts`), right before any script runs for the default
  theme in system mode; `ThemeColorSync` (`components/providers`, mounted under `ColorThemeProvider` in the root layout)
  rewrites every meta from the RESOLVED `--background` on each change of the colour theme or of `resolvedTheme`, with
  this guide's timing (`useEffect` + `requestAnimationFrame`, never a read during render) and through `colorToHex`,
  the one route from a served token to `#rrggbb`. A retuned default theme fails the test; a new theme needs nothing —
  its background is read live. `e2e/shellBoot.ts` → `expectBrowserChromeFollowsTheme` holds the metas equal to
  `<html>`'s painted background and the `color-scheme` to the mode, at 1440 and 390 (seen red the same day with
  `bg-background` taken off `html`: the root painted `#000000` under a white body); the probe reads the colour as a
  PIXEL painted on a canvas, because `getComputedStyle` serves `lab(100 0 0)` and the canvas `fillStyle` getter keeps
  that form. The bars themselves are outside the page — the owner looks at them on the phone; the dark branch runs
  only on a stored dark mode, which no fixture holds.

## The Calendario's four steps (2026-11-03, fork only)

Cashflow › Analisi › Calendario delle spese fills a day with `--flow-out` at 35/55/75/100% over `--card` (`SPENDING_CALENDAR_STEPS`); a quiet day is `--muted`. Measured contrast in the four fork blocks (Lime Frost light/dark, Graphite light/dark): step 1 against `--muted` 1,22–1,57; adjacent steps 1,25–1,68 (the first pass, 22/45/70/100, left step 1 at 1,04–1,18 from the quiet day); the day number of the month calendar reads at 4,5:1 at least through `calendarDayInkClass` — `--foreground` on steps 1–2, a dark ink on step 3 in Lime Frost dark and on step 4 in Lime Frost and Graphite light and Lime Frost dark, white on step 4 in Graphite dark. A change of `--flow-out`, `--card` or `--muted` in those blocks re-opens the table (the throwaway page that measured it renders the four blocks and reads the pixels).

## Per-page blind spots

- **Retro-arcade dark prints its `--foreground` on a pill at 4,02:1** (2026-10-08): the theme's foreground is a light
  teal (L 0.70) and the pill (`--muted`) now sits at L 0.36 — lowering it further would make it indistinguishable from
  the card (L 0.31). Only `--muted-foreground` is held to the floor on `--muted` (`mutedForegroundContrast`); an active
  pill label in that theme is the one place a foreground reads under AA, and the fix is a lighter foreground for the
  whole theme, a decision on its look rather than a token.

- **The chart slots are measured for DISTANCE, not for every surface they land on** (2026-09-20): ΔE00 ≥ 14 and the luminance guard hold on all twelve blocks, and the re-pitched slots were searched at ≥ 3:1 against their card — but that contrast is NOT asserted by the suite, the default theme's two slots under 3:1 (next entry) are untouched, and a colour-blind reader is not modelled: a composition is never readable by colour alone, which is why every band is also a named row.
- **Two DEFAULT-theme chart slots and the row focus ring sit under 3:1 as non-text signals** (measured 2026-09-18 on a
  card, re-derived by hand): `--chart-3` light `#da8b00` on white 2,74:1, `--chart-1` dark `#1447e6` on `#171717` 2,62:1,
  `ring-ring` `#a1a1a1` on white 2,58:1 — against AGENTS.md's «worst case 3.38:1». Theme tokens: a `doc/guide/temi.md` session. (moved from `CLAUDE.md` → Known Issues on 2026-09-19)
  **Where a slot is printed as TEXT the floor is 4,5:1 and it is now enforced**: `useActionColors` clamps
  COMPRA/VENDI/OK into a measured lightness band before they reach a chip label, a plan amount or a gap column
  (`lib/utils/actionColor.ts`, all twelve blocks held by `__tests__/actionColorContrast.test.ts`, 2026-09-21). The
  entry above is about a slot used as a NON-text signal, which is a different floor and is still open.
- **Index 9 of `useChartColors()` is still the static lime** (`CHART_COLORS[9]`): no surface uses it. Indices 0-7 are theme-aware since 2026-08-30, index 8 (`--chart-9`, Previdenza) since 2026-09-20.
- **Sign-colour CHIPS sit below AA, structurally** (`bg-positive/10 text-positive` washes the background with the text's hue: 15 of 24 combinations at 3.34–4.40:1; deliberately not fixed). `MonthlyReturnsHeatmap` fills its cells with the sign tokens at 30/55/85% (the figure is never printed in the cell, so the AA text floor does not apply). (moved from `CLAUDE.md` → Known Issues on 2026-09-19)
- **Una tinta del chrome viola la Zero-Chroma Rule** (`switch.tsx` ON blu in dark; lo spinner di `ProtectedRoute` è sparito il 2026-09-28 con la shell prima dell'auth, l'attesa è lo skeleton a tessere; la mask-icon smeraldo è stata rimossa il 2026-09-13; il `text-emerald-*` di `ExpenseTable` è passato a `text-positive` il 2026-09-14); gli altri ~100 hex DOM-side sono eccezioni dichiarate in DESIGN.md → The DOM-side hex inventory. (moved from `CLAUDE.md` → Known Issues on 2026-09-19)

## Fix 2026-10-09: Lime Frost light outlines, default `--muted-foreground`
- **Lime Frost light `--border` / `--input` / `--sidebar-border`** went from the ground's green (hue 133, C 0.032) to a neutral slate (hue 257, C 0.008), same L 0.89: on white dialogs and tiles the green hairline tinted every field. The ground, `--accent`, `--outline-surface` stay green.
- **Default light `--muted-foreground`** L 0.556 → 0.54 (`#737373` → `#6f6f6f`, 4.73 → 5.06:1 on white); `printTokens.ts` and its test follow. The 4,46:1 once logged was not reproducible from the tokens (every theme's `--muted-foreground` clears 4.5:1 on its `--background`; the lowest is solar-dusk 4.64:1), so it was a browser/display measurement; the token now has margin.

## Anti-slop session 5 (2026-11-03, fork)

- **Immobili is brown, not violet**, in Lime Frost and Graphite (`--chart-4`, hue 55; doc/unslop/README.md D-AS20). Storico's «Tasse sulle vendite» reads the same slot. A teal try collided with Trend Following under `chartPaletteDistinctness`.
- **Lime Frost light: the sidebar's active row is neutral** (`--sidebar-accent` 0.94 0.004 257, D-AS21).
- **Lime Frost dark: the sidebar is the tiles' surface** (`--sidebar` = `--card`, slate 0.2077 0.0398 265.8) on the night-blue ground, the mirror of light's white sidebar and tiles on the green ground (D-AS16). The ground itself stays night blue.

## The top band (2026-11-06, fork only)

Below `desktop:` the phone's top bar is a band in `--top-band` with its ink `--top-band-foreground` (Lime Frost: the lime of `--action` in both modes; Graphite: the theme's blue, at night depth in dark), the page under it a sheet whose 24px corners flatten over the first 24px of scroll (`PageHeader` → `.top-band`, `useTopBandProgress`). The shared default is the ground and its ink, so the other twelve themes are untouched. The reader picks the band in a popover that opens on the theme's card in Impostazioni › Aspetto › Tema colori when the theme is picked (the active card says «Fascia: …»; three colours of the theme + «Nessuna», one per theme on the account, `lib/constants/topBand.ts`, `data-band` on `<html>` from a `<head>` script after the theme's); Lime Frost and Graphite lead the theme list there. Every button in the bar, in every theme, is one 44px square with a 20px icon (the main action filled, the rest outlined in the bar's ink; `[data-band-actions]` in `app/globals.css`, doc/fascia/README.md § I pulsanti della barra). Rules, decisions and open points: `doc/fascia/README.md`; DESIGN.md → The Top-Band Rule; contrast held by `__tests__/topBandTheme.test.ts`.
