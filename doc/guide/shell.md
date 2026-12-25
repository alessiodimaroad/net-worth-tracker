# Shell

> **When to open this guide** — anyone touching `app/dashboard/layout.tsx` (the shell outside `ProtectedRoute`, `<main>` = `page-main`), `app/dashboard/template.tsx` (the fallback fade), `components/layout/*` (`Sidebar`, `BottomNavigation`, `SecondaryMenuDrawer`, `SceneLink`, `PageHeader`, `PageTabs`, `PageTabBar`, `PageContainer`), `lib/constants/navigation.ts` (the ONE source of the nav arrays), `lib/utils/viewTransition.ts` (the ONE `startViewTransition`), `lib/hooks/useSceneNavigation.ts` (the page scene), `components/ui/sidebar.tsx` (`SIDEBAR_WIDTH_ICON`, the icon rail), `lib/hooks/useMediaQuery.ts`, or adding a route to the nav, a tab bar to a page or a `view-transition-name` to anything. `AGENTS.md` keeps the stub in § Navigation (and the rest of § Motion); here is the full rule, the two page-scene bullets of § Motion included. Files: § *Files* below. Exercised by `e2e/shell.boot.spec.ts` (1440) and `e2e/shell.boot.mobile.spec.ts` (390), whose shared assertions live in `e2e/shellBoot.ts`.

## Files

Compiled on 2026-09-30, when § Navigation and two § Motion bullets moved here from `AGENTS.md`: only the files the
rules below name.

- **Layout and scene**: `app/dashboard/layout.tsx` (`<main>` = `page-main`), `app/dashboard/template.tsx`,
  `lib/hooks/useSceneNavigation.ts`, `lib/utils/viewTransition.ts`, `lib/utils/themeTransition.ts`, the `::view-transition-*` rules in `app/globals.css`, `next.config.ts`
- **Navigation**: `lib/constants/navigation.ts` (`assistantNavItem`), `components/layout/SceneLink.tsx`,
  `components/layout/{Sidebar,BottomNavigation,SecondaryMenuDrawer}.tsx` (`AppSidebar`, `NavItems`, `AddExpenseFab`),
  `components/layout/{FolderNav,AccountMenu}.tsx` + `lib/utils/folderNav.ts` (the folder row, 2026-11-20: from `desktop:` and on a tablet in landscape; it replaced the sidebar there and `TabletRail`), the `tablet-landscape` custom variant
  in `app/globals.css`, `components/ui/sidebar.tsx` (`SIDEBAR_WIDTH_ICON`, `sidebarMenuButtonVariants`)
- **Page frame**: `components/layout/{PageHeader,PageTabs,PageTabBar,PageContainer}.tsx` (`PageHeaderSkeleton`,
  `pageTabPanelId`), `components/ProtectedRoute.tsx`, `contexts/AuthContext.tsx`, `lib/hooks/useMediaQuery.ts`,
  `components/ui/{tile,tile-grid-skeleton,skeleton,page-verdict}.tsx` (`TILE_EYEBROW_CLASS`); the «Crea snapshot»
  action in `app/dashboard/page.tsx`
- **Specs**: `e2e/shell.boot.spec.ts`, `e2e/shell.boot.mobile.spec.ts`, their helper `e2e/shellBoot.ts`;
  `e2e/cashflow.split.spec.ts` (a `PageTabs` panel's name)

## Navigation
- **The shell renders BEFORE Firebase Auth resolves** (2026-09-28): `app/dashboard/layout.tsx` keeps the
  skip link, `AppSidebar`, `<main>` and `BottomNavigation` OUTSIDE `ProtectedRoute`, which wraps only `{children}`
  inside `<main>` with the compact header's silhouette (`PageHeaderSkeleton`, no `h1`) and the generic
  `TileGridSkeleton` (labelled «Verifica dell'accesso») as its `fallback`, kept on screen through the redirect to
  `/login`; `main h1` therefore still means «the page has mounted». So every shell component runs on the server and
  hydrates: nothing in it reads `window`/`document` during render, `AppSidebar` and `SecondaryMenuDrawer` accept
  `user` null (the profile is two `Skeleton` lines on a 44px button, no layout shift when the name lands), the demo
  banner appears WITH the user, and `AuthContext` sets `user` and `loading` in the same commit with nothing awaited in
  front (the Firestore `displayName` fallback lands afterwards, doc/guide/accesso-registrazione.md).
  `npm run perf:budget`'s «testo» column reads that HTML: a dashboard route back at 0 has put the shell behind the
  gate again.
- **`useMediaQuery` is SSR-safe — `false` on the server and during hydration, the real value right after**
  (`useSyncExternalStore`, 2026-09-28). The shell's FIRST frame is therefore decided by CSS — the fixed sidebar is
  `hidden desktop:block`, the bottom nav `desktop:hidden`, the mobile Sheet mounts only when opened — never by that
  value; a component mounted AFTER login is not hydrating and still reads the real value on its first render.
  `e2e/shell.boot.spec.ts` and `shell.boot.mobile.spec.ts` assert the console carries no hydration message at 1440
  and 390, and that a stored theme is on `<html>` at the first frame (the `<head>` script, doc/guide/temi.md).
- **A `PageTabs` panel names ITSELF** (2026-09-21): `PageTabBar` renders plain buttons, not Radix
  `TabsTrigger`s, so every `TabsContent` was born with an `aria-labelledby` naming a trigger id that
  does not exist and had an EMPTY accessible name. A panel takes `id={pageTabPanelId(layoutId,
  value)}`, an `aria-label`, and `aria-labelledby={undefined}` to drop Radix's own; the tabs take
  `aria-controls` through `renderedPanels`, which a page with lazily mounted panels must pass — an
  `aria-controls` naming a panel that was never opened is the same dangling reference from the other
  end. Pinned by `e2e/cashflow.split.spec.ts`.
- **An inactive `PageTabs` panel keeps its `div`, not its CONTENT** (2026-09-22): Radix renders the panel (so its id
  and `aria-controls` survive) but unmounts the children, so a field of another tab is not in the DOM and a spec
  anchors on the OPENED panel (`#<layoutId>-panel-<tab> section`), never on a tile of a tab that is not showing.
  **Cashflow's panels are `forceMount`** (every visited tab stays mounted, hidden by Radix's `data-state="inactive"`), so there a
  hidden tab IS in the DOM: since 2026-10-12 each tab's composition ids are prefixed (`trk-`, `bud-`, `cdc-`, `spl-`,
  `dvd-`), the memory is per tab, and the page passes `active` so the one `role="alert"` of `PageRest` is remounted
  for the tab that shows (doc/guide/cashflow.md § The tabs load their code on demand). A locator on a Cashflow
  phone spec scopes to the tabpanel by name (`getByRole('tabpanel', { name: 'Budget' })`) or counts only what is visible.
- **The groups (RU1, 2026-11-20)**: `navGroups` is the one source of the menu's groups and order (Panoramica · Entrate e spese: Cashflow, Buste paga (Analisi spese is a tab of Cashflow since 2026-12-25) · Investimenti: Patrimonio, Allocazione, Rendimenti · Futuro: FIRE (was «FIRE e Simulazioni» until RU10), Previdenza · Storia: Storico, Hall of Fame · Assistente AI); `Sidebar`, `SecondaryMenuDrawer`, `TabletRail` and `pension/page.tsx` read it, `secondaryHrefs` derives from it, `primaryNav` stays the pill. Traguardi and Hall of Fame as a Storico tab are wave 3 (`doc/riordino-ui/README.md` § 5.3).
- **Single source for nav arrays**: `lib/constants/navigation.ts` — Sidebar, BottomNavigation and SecondaryMenuDrawer all
  import from it, never redeclare inline. **A route link in the shell is a `SceneLink`** (`components/layout/SceneLink.tsx`,
  a `next/link` whose plain left click runs the page scene — prefetch, modifier clicks, `target` and the caller's own
  `onClick` are untouched); a bare `<Link>` there navigates without the scene. **The assistant is `assistantNavItem`**,
  a route rendered by the same `NavItems` as the groups (gated by `NEXT_PUBLIC_ASSISTANT_AI_ENABLED` at render); there
  is no banner component to restyle.
- **The shell's label is the tiles' eyebrow**: sidebar group labels, the drawer's section labels and the compact
  `PageHeader` all use `TILE_EYEBROW_CLASS` (`components/ui/tile.tsx`) — on the sidebar surface with
  `text-sidebar-foreground/60`, because `text-muted-foreground` is tuned against `--background`, not `--sidebar`.
  Do not reintroduce a 12px label in the chrome (DESIGN.md → The One-Eyebrow Rule).
- **`PageHeader` has ONE variant, the compact one**: `variant="legacy"` was deleted on 2026-08-26 with Previdenza, the
  last page that declared it (DESIGN.md; the pre-redesign 30px title survives only in `git log`). The desktop title is
  `text-sm` and the phone navbar's `h1` 17px, so never put an icon sized for the old title inside it (FIRE's 32px flame
  was dropped, not shrunk). (Corrected on 2026-09-30: this bullet still described the default `compact` and the opt-out.)
- **Icon rail geometry lives in the primitive**: `SIDEBAR_WIDTH_ICON` (3.5rem) and the `group-data-[collapsible=icon]`
  size on `sidebarMenuButtonVariants` (`size-11!`, `p-3.5!`, `justify-center`) are what make every collapsed target
  44×44; `SidebarGroup`/`SidebarHeader`/`SidebarFooter` drop to `p-1.5` in icon mode for the same reason. A custom
  button in the rail (the collapse toggle) needs its own `group-data-[state=collapsed]:size-11`.
- **`PageHeader` mounts its `actions` — and its `h1` — TWICE** (desktop row, phone navbar): a `ref` on an action lands
  on whichever copy mounted last and `querySelector` finds the HIDDEN one first (width 0, 2026-09-18). Take the pressed
  node from `event.currentTarget` (`app/dashboard/page.tsx`, «Crea snapshot»); measure the copy with `offsetWidth > 0`;
  in a spec `main h1` is a strict-mode violation until it is `.filter({ visible: true })` (2026-09-28, `e2e/shellBoot.ts`).
- **`PageContainer`** is the 1920px root of a tile page (its only width since 2026-09-06); the loading state must use
  the same width or the page jumps when data lands (the Panoramica's skeleton was 1600 while the page was 1920). The
  loading state of a tile page is `TileGridSkeleton` with the page's own `cells` — never a per-page skeleton component.
- **A shell component that reads `useSearchParams` puts it in a child rendered inside `<Suspense>`** (`AddExpenseFab` in
  `BottomNavigation`): the layout is a `'use client'` component that is
  still prerendered — the shell is in the HTML since 2026-09-28 — and the hook bails static rendering out without a
  boundary. **A PAGE under `ProtectedRoute` needs no boundary** (verified 2026-10-08, Impostazioni and Cashflow read
  `useSearchParams` at their root and `/dashboard/settings` is in the prerender manifest): on the server `loading` is
  always true, so `ProtectedRoute` renders only its fallback and the page function never runs at prerender — the rule
  above is for what sits OUTSIDE it.
- **The `PageTabBar` pill's tabs are 44×44 since 2026-10-10** (`min-h-11 min-w-11 justify-center`, DESIGN.md →
  Segmented Pill Control; they measured 38×32 on touch until then): the pill grew from ~40 to 52px, so every tabbed surface
  of the first-screen budget moved ~12px (`perf/mobile-budget.json`, `raisedBy: "2026-10-10: pill a 44 px"`). `layout="size"`
  on the tab stays. `e2e/cashflow.mobile.spec.ts` holds the size of every visible tab.
- **The bottom nav's layout animations run only where it is visible** (2026-10-08): it stays mounted at every
  width (it is in the prerendered shell), but `layout` on the `motion.nav` and the active pill's `layoutId` follow
  `useMediaQuery('(max-width: 1439px) and (orientation: portrait)')` — the complement of its `desktop:hidden
  max-desktop:landscape:hidden` classes, `PILL_VISIBLE_QUERY` beside them. The `motion.nav` carries a `key` on that
  value: a `layoutId` turned on after mount never animates (the query is `true` only after hydration). Pinned by
  `e2e/motion.layout{,.mobile}.spec.ts` (0 measures at 1440, measures at 390).
- **The pill is frosted glass** (2026-10-23, the owner's card after the «+» one; DESIGN.md → the glassmorphism Don't
  names it as the one justified blur): `.nav-glass` in `app/globals.css` — the theme's `--sidebar` at 55% (`color-mix`),
  `backdrop-filter: blur(20px) saturate(180%)` (with the `-webkit-` twin for Safari), a hairline edge from
  `--sidebar-foreground` at 14%, a 1px white highlight on top; every theme from its own tokens, no new ones. Solid (the
  pill as before) under `@supports not` and `prefers-reduced-transparency: reduce`. The true iOS 26 lens (an SVG
  displacement inside `backdrop-filter: url()`) is Chromium-only, so out. **Pill and «+» cast a two-layer shadow** (a
  close `0 2px 6px`, a wide `0 10px 32px` on the pill and `0 10px 15px -3px` at 45% on the «+»), so they lift off the page
  under them (the owner, 2026-10-23, after the glass).
- **Where the pill shows, a navigation is the SOFT scene, not a view transition** (2026-10-23, the owner after #138;
  `useSceneNavigation`, `PILL_VISIBLE_QUERY` in `lib/constants/navigation.ts`). A view transition paints snapshots over
  the whole document and a snapshot is painted alone, so the glass pill had nothing to blur for the scene however it
  was named (clear on Safari, a grey box on Chromium; a denser tint, #138, and a `backdrop-filter` on the pseudo-element
  were tried and dropped). Now `data-page-leaving` on `<html>` fades `<main>` out in 140 ms, the route is pushed, and
  `template.tsx` takes the attribute off on the next page's mount and fades it in; the pill stays live glass throughout.
  Given up: the cross-fade (it is out then in) and the header and verdict morph, on the phone only — 1440 and the
  landscape rail keep The Page Scene. The attribute falls off on its own after 2 s if no page lands.
- **The pill holds navigation only and is the same box on every page** (2026-10-23, the owner's p1 card with Phone and
  Reddit for reference; Apple HIG → Tab bars: «use a tab bar to support navigation, not to provide actions», «don't
  disable or hide tab bar buttons»). Until then Cashflow › Tracciamento's «+» sat BESIDE it and the centred group
  pill + «+» pushed the pill off centre on that tab alone; the pill no longer carries `layout`. The «+» (`AddExpenseFab`,
  56px) floats ABOVE the pill at the right edge (`absolute bottom-full right-4 mb-3` inside the fixed container): it
  rises out of the pill with a spring (opacity, `y` 20 → 0, scale 0.5 → 1, its glyph turning a quarter in) and sinks back
  in 160ms; under reduced motion it only fades. «Altro» open sinks it too, and it rises again when the sheet closes on
  Tracciamento (under the drawer's backdrop it read as a dimmed, dead button). `main` reserves 88px for the pill alone, so Tracciamento's root adds
  `max-desktop:portrait:pb-16` and the end of its list clears the «+». Pinned by `e2e/motion.layout.mobile.spec.ts` (one left edge in every
  frame from Panoramica to Tracciamento, centred, the «+» above the pill and inside the viewport). In dev the page
  scene freezes rendering while the route compiles, so that spec runs without view transitions.
- **A tablet in landscape has the folder row, not the bar** (2026-11-20, D-FD9; before it, from 2026-10-16, a 56px icon rail — the paragraph below is the history; the live selector is `nav[data-nav="folders"]`, and `expectLandscapeShell` holds every folder ≥ 44px, the current one marked, `main` under the row) (2026-10-16, the landscape redesign, which left the landscape bar below to a phone alone; DESIGN.md → Navigation):
  `components/layout/TabletRail.tsx` is the 1440 sidebar's routes as a 56px rail on the left (`primaryNav`, `analysisNav`,
  `planningNav`, the Assistente behind its flag, Impostazioni at the foot), every target 44px, the current page marked (`aria-current="page"`, `--sidebar-accent`), the same landmark «Navigazione principale» as the phone's pill and first in the DOM — a tool that means one of them selects `nav[data-nav="rail"]` or `nav[data-nav="pill"]` (the census and eight E2E files read the rail by mistake on 2026-10-16: eleven red); its last button («Account e preferenze») calls `toggleSidebar`, which below
  1440 opens the sidebar's sheet — the account, the theme and the logout stay there. It shows by CSS alone through the
  **`tablet-landscape:` variant** (`app/globals.css`: `orientation: landscape` and 1000–1439px — a viewport condition, the
  shell has no container; declared after the core variants so it beats `max-desktop:landscape:` on the same property), so
  the prerendered shell paints it before hydration. With it, in landscape: the page header is the 1440 one-row header
  (`PageHeader`/`PageHeaderSkeleton`: the compact block `tablet-landscape:hidden`, the desktop row `tablet-landscape:flex`,
  and `tablet-landscape:static` — no sticky header over the stage), and `PageTabBar` (Cashflow, FIRE) is the 1440 underline
  bar with labels, its tabs `tablet-landscape:min-h-11`, in place of the centred icon pill. `main` keeps the whole 768px
  of a 1024×768 tablet (715 with the bar). The content keys its stage on its own width, not on this variant
  (`max-desktop:@[880px]:`, AGENTS.md § Tailwind Breakpoints, `lib/utils/tabletComposition.ts`). Held by `expectLandscapeShell`
  (`e2e/tabletLayout.ts`: the rail at x 0 and 56px wide, every target ≥ 44, one current page, `main` at top 0 with the
  viewport's height, no visible trigger).
- **The landscape bar is a PHONE turned sideways only** (since 2026-10-16; 53px with a 44px trigger since the landscape
  tablet's first implementation that day): below 1000px in landscape — where the bottom pill is hidden — `app/dashboard/layout.tsx`'s
  bar is `py-1` + `SidebarTrigger` at `size-11` (the primitive's default, `components/ui/sidebar.tsx`; it was `size-7`,
  28px under a thumb, with `py-2.5`: 49px) + `border-b`, and `tablet-landscape:hidden`. A phone loses 4px to it — no
  budget there (not one of the three viewports). Cashflow › Tracciamento's «Aggiungi» in the verdict's axis, the only add
  affordance in landscape (phone or tablet), is `h-11` (it was `h-9`; its container is `desktop:hidden`).
- **Sidebar active state for `/dashboard` must be `pathname === item.href`**, never `startsWith`. **Bottom nav is
  portrait-only** (the «+» with it), so an in-page button duplicating the FAB must be hidden **only in portrait** — in landscape the FAB
  is gone and it is the only add affordance.

## Motion — the page scene and view transitions
- **A tab panel fades in after the reader's first change of tab** (AN1, 2026-10-23, doc/animazioni/README.md § 5.2, D-AN8):
  `PageTabs` sets `data-tab-switched` on its root at the first `onValueChange`, and ONE rule in `app/globals.css`
  (`[data-tab-switched] > [role="tabpanel"][data-state="active"]`, 200 ms ease-out-quart, 0→1 and 6 px, inside
  `prefers-reduced-motion: no-preference`) animates the panel that becomes active — a Cashflow `forceMount` panel restarts it
  when it goes from `hidden` to visible. Before the first change nothing animates (the page scene owns the entrance); Cashflow's
  five `motion.div` and `tabPanelSwitch` are gone. Pinned by `e2e/motion.reduced.spec.ts`.
- **Page transitions use `template.tsx`, NOT `layout.tsx` + `AnimatePresence`** (it re-mounts on every navigation);
  remove page-level `motion.div variants` wrappers once it is in place (compounded opacity: t²). **Since 2026-09-12 a
  click on a shell link is a page SCENE** — a native view transition (`lib/hooks/useSceneNavigation.ts` →
  `runViewTransition('page', …)`, whose DOM update resolves when `usePathname()` changes, with a 700 ms guard for a route
  the dev server is still compiling) — and `template.tsx` stands down for that mount (`<html data-vt="page">` read once in
  a `useState` initializer): two fades on one page compound. React 19.2 stable exports no `ViewTransition` and
  `next.config` enables no experimental flag; the native API is the whole mechanism, and a browser without it (Firefox)
  or a reader with reduced motion gets a plain `router.push` and the template's fade.
- **`lib/utils/viewTransition.ts` is the ONE entry to `document.startViewTransition`**, and it stamps `data-vt="theme"` or
  `data-vt="page"` on `<html>` for the length of the transition: every `::view-transition-*` rule in `globals.css` is
  scoped by that attribute. An unscoped `::view-transition-new(root)` rule runs on EVERY transition — the theme's
  circle-clip used to be global and would have clipped every navigation. **A `view-transition-name` must be unique among
  the RENDERED elements of a page**, or the browser skips the whole transition (the update still applies, silently):
  `page-verdict` lives on `PageVerdict` and on the skeleton's verdict block (never both mounted), `page-header` on
  `PageHeader`, `page-main` on the layout's `<main>`; a `forceMount`
  tab panel is `display: none` and does not count. Do not name the tile grid — several pages render more than one.
- **A named element leaves `root` for EVERY view transition, not only its own scene** (2026-10-08, found on the
  owner's tour; both defects dated from 2026-09-12). Two consequences, both pinned by `e2e/motion.layout{,.mobile}.spec.ts`
  and seen red: (1) the theme's circle is drawn on `::view-transition-new(root)`, so with the page scene's names on
  it revealed only the sidebar while the page cross-faded — `html[data-vt="theme"] *` switches every name off for the
  theme scene (`globals.css`; `data-vt` is stamped before `startViewTransition`); (2) a named region paints in a layer
  ABOVE `root`, so on a phone `page-main` covered the fixed bottom pill for the whole page scene (it faded under the
  figures and popped back at the end) — the pill's container had its own name until 2026-10-23, when the phone left the
  view transition for the soft scene. A new fixed piece of shell over `<main>` at 1440 needs a name of its own.

## Per-page blind spots

- **The collapsed 1440 sidebar's icon rail (`SIDEBAR_WIDTH_ICON`) has its 44px targets measured with a mouse**; no
  fixture covers a ≥1440px tablet in landscape. (The tablet's folder row, 1000–1439, is held by `expectLandscapeShell`.)
  (moved from `CLAUDE.md` → Known Issues on 2026-10-07)

No shell-wide open item crosses every page any more: the `PageTabBar` pill reached 44×44 on 2026-10-10 (§ Navigation
above) and the `Switch` its 44×44 hit box on 2026-10-08, and the `CLAUDE.md` → Known Issues entry went with them.

## `desktop:` since RU0 (2026-11-20, N4)

`desktop:` is no longer a plain 1440px breakpoint: it is `(width >= 1440px) or ((width >= 1280px) and (pointer: fine))`, so a laptop at 1280 with a mouse gets the desktop composition (full sidebar, 12 columns, no closed rows) while a touch tablet keeps today's up to 1439. `max-desktop:` is its negation, `tablet-landscape:` excludes it. Defined as `@custom-variant`s at the top of `app/globals.css`; JS readers use `DESKTOP_QUERY` / `COMPACT_QUERY` from `lib/hooks/useCompactLayout.ts`; `__tests__/desktopQuery.test.ts` holds the two in step. Three traps: ONE media query with `or` (a comma list is split by Tailwind and the second rule loses its `@media`); `tablet-landscape` must be declared AFTER `max-desktop`, or `max-desktop:landscape:flex` beats `tablet-landscape:hidden` and a landscape tablet gets the hamburger bar again; a changed `@custom-variant` is not picked up by a running dev server (stop it, delete `.next*`). Cost: +0.8/0.9 KB gz per route (budget raised with its `raisedBy`). A tall viewport at 1280 flips to portrait: shoot 1280×800.


## Il fascicolo (the shell's band, 2026-11-20)

Dossier `doc/fascia-desktop/README.md` (D-FD1–D-FD22; § Seconda versione wins), DESIGN.md → The Folder-Row Rule. `ShellBand` (above `<main>`, under the demo banner, `hidden band:block`) reads `navGroups` through `lib/utils/folderNav.ts` (`buildFolders`, `findOpenFolder`, `bandPages` — the tabs by their menu names, D-FD19 —, `folderTarget`: a group opens on the last page read in it, `sessionStorage`, D-FD11); `ShellBandProvider` (`components/layout/ShellBandSlots.tsx`, light on purpose: the landing's `PageHeader` imports it; in `app/dashboard/layout.tsx`, around the band and `<main>`) holds the band's two slots, and `PageHeader` portals the page's fact (description + freshness) and actions into them (`ShellBandPortals`, keyed by path so they fade in with the page), keeping an `sr-only` `h1` in `<main>`; outside the provider (the landing) `PageHeader` keeps its compact row. The variant `band:`/`max-band:` and `BAND_QUERY` (`lib/constants/navigation.ts`, `PILL_VISIBLE_QUERY` derives from it) pick the shell; `desktop:` still picks the page's composition (D-FD17). At `band:` a navigation is the soft scene (`useSceneNavigation`, D-FD22): the band is live DOM, so its group bar and open tab (`layoutId` `band-group-bar`, `band-page-<group>`) slide at the click on an optimistic `pending` href. Tokens in `app/globals.css` (`--page-ground`, `--page-ink`, `--shell-band-fill`, `--folder-rule`, `--folder-bar` on the root; `--band-ink-closed`, `--band-hover` on `.shell-band`; `.band-page-joint` and `.band-tab-closed:hover` — the open tab's silhouette and the hover's, same geometry, held by `__tests__/bandTabSilhouette.test.ts` —, `.shell-band-in`; the hidden scrollbar of `#page-main`). `AppSidebar` returns `null` outside the Sheet's width. Blind spots: at 960–1439 CSS px with a mouse the band is the desktop's while the page under it is still the compact composition (D-FD17, by choice); the person shows no email on the button, the menu does; the account button is a box of its size until Auth answers (`e2e/account.ts` waits on it).

## La vista Essenziale (F17 ES1, 2026-11-26, `doc/essenziale/README.md`)

The viewer's «Essenziale · Completa» view hides DOORS, never rooms (DESIGN → The Door-Not-Room Rule).

- **One table, one resolver.** `lib/constants/viewAreas.ts` lists the seven areas (`VIEW_AREAS`, a dependant right
  under its head) and which routes and tabs belong to them (`VIEW_ROUTES`); `lib/utils/viewAreas.ts` resolves
  (`resolveViewAreas`: preset → overrides → dependencies), builds the menu (`resolveNavGroups`, the ONE filter of
  `navGroups`), the tabs (`filterTabsByArea`) and the line (`hiddenAreaAt`). `navGroups` stays the whole list:
  `ShellBand` (through `buildFolders(showAssistant, groups)`), `AppSidebar` and `SecondaryMenuDrawer` read
  `useViewNavGroups()`. `secondaryHrefs` stays whole on purpose: a hidden page opened from a link is still «Altro».
- **The open page stays in its group** while the reader is on it (`resolveNavGroups(…, pathname)`), and never carries
  `data-view-area`; «Traguardi» (`GOALS_NAV_ITEM`, `/dashboard/traguardi`, RU11) is the account's entry, not an
  area's: `resolveNavGroups` shows it with `goalBasedInvestingEnabled` on, in every view, and hides it with the switch off
  (unless the reader is on its page). `useViewNavGroups` always reads the settings for it.
- **First paint** (D-ES15), as the theme: `localStorage['view-areas']` → `VIEW_AREAS_INIT_SCRIPT` in `<head>` puts
  `data-view-off="…"` on `<html>`; every entry, band tab and band folder of an area carries `data-view-area`, and the
  inline `<style>` from `buildViewAreasStyle` hides it with `display:none` before hydration (a folder hides only when
  ALL its areas are off: one rule per group combination, from `navAreaCombinations`). The server's snapshot is
  Completa; `ViewAreasContext` re-renders with the stored view and, after the authentication, aligns it with
  `userPreferences/{uid}` once per uid (the document wins; absent = Completa). On a new device the first load shows
  the full menu for the length of that read: declared. `__tests__/viewAreas.test.ts` runs the inline script against
  the TypeScript; `e2e/essenziale.spec.ts` samples every frame of a reload.
- **Tabs**: the four tabbed pages pass `filterTabsByArea(route, tabs, areas, activeTab)` to `PageTabs` and publish
  their open tab (`usePublishOpenTab`: FIRE keeps it in state, not in the URL). A hidden tab asked for by `?tab=`
  opens and keeps its place in the bar while open. `PageTabs` draws no bar under two tabs (FIRE reduced to Traguardi).
- **«{Area} non è nel tuo menu.»** (`HiddenAreaNotice`) is rendered by `PageHeader` inside the dashboard, after the
  sticky box; «Mostrala nel menu» turns that area (and its head) on. A `role="status"`, an outline button.
- **The account menu** holds «Vista» (`ViewPicker`, a `radiogroup`) and «Scegli le aree…» under the theme.
- **Fixture**: `essenziale@example.com` (`npm run e2e:seed:essenziale`: the base portfolio under ids prefixed with the
  uid, then `viewPreset: 'essenziale'`), projects `essenziale` and `essenziale-mobile`. Every other fixture and the
  census stay in Completa (`allowUser` writes no view).
