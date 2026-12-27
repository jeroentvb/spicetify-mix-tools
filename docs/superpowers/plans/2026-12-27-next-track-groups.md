# Next Track Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find next track shows up to nine suggestions in three groups (Best matches, Change key, Surprise me) from one search.

**Architecture:** `services/next-track.ts` keeps rating every candidate against the clicked track, then two pure functions decide which tracks get rated (`shortlist`) and how the rated list is split (`groupMatches`). `actions.ts` passes the groups through, and the dialog renders one fieldset per group. Adding tracks is unchanged apart from a faster ordering in `chainPicks`.

**Tech Stack:** TypeScript, React 18 (Spotify's copy via spicetify-creator), Spicetify globals.

**Spec:** `docs/superpowers/specs/2026-12-27-next-track-groups-design.md`

## Global Constraints

- Work on branch `feature/next-track-groups`. Commit the spec and this plan first (`docs: next track groups design and plan`).
- There is no test framework; don't add one. Logic is checked with a throwaway script in the session scratchpad, bundled by the repo's own `node_modules/.bin/esbuild` (`--bundle --platform=node --format=esm`) and run with node. UI is checked over CDP (CLAUDE.md; run `spicetify refresh -e` after a build, before reloading).
- **Ask the user before** any check that changes a playlist.
- Scoring (`pairCost`, `harmonicCost`, `tempoCost`) does not change. No extra backend calls in the search.
- Group size 3; rating cap 300; 150 places reserved for other keys.
- Group titles, verbatim: **Best matches**, **Change key**, **Surprise me**.
- Code style: 3-space indent, single quotes, JSDoc on exports.

## Review Focus

1. **Short window:** nine rows are taller than a small Spotify window. The list scrolls and the buttons stay visible. Task 2.
2. **Small pool (1–8 tracks), or every track in one key:** groups come up short or are left out, with no duplicates and no empty headings. Task 1 and Task 2.
3. **Many ticks:** nine picks must be ordered without freezing the client. Task 1.
4. **Only a Change key or Surprise me track ticked:** it is placed directly after the clicked track. Task 2.
5. **Big playlist mostly in the clicked key:** other keys still get rated. Task 1.

---

### Task 1: Grouped search

**Files:**
- Modify: `src/services/next-track.ts`
- Modify: `src/services/actions.ts` (`prepareNextTrack`, `previewNextTrack`)
- Modify: `src/components/next-track-dialog.tsx` (only enough to typecheck: flatten the groups)
- Test: `<scratchpad>/groups.test.ts` (throwaway)

**Interfaces (produces):**

```ts
export type NextTrackGroupId = 'best' | 'changeKey' | 'surprise';
export interface NextTrackGroup<T extends MixTrack> { id: NextTrackGroupId; matches: NextTrackMatch<T>[] }

/** Which tracks to have rated, at most 300. */
export function shortlist<T extends MixTrack>(from: MixTrack, tracks: T[]): T[];
/** Split tracks ranked best first into groups; empty groups are left out. */
export function groupMatches<T extends { track: MixTrack }>(from: MixTrack, ranked: T[]): { id: NextTrackGroupId; matches: T[] }[];
/** The `count` parameter is dropped. */
export function findNextTracks<T extends MixTrack>(from: MixTrack, pool: T[], preference: BarPreference, onProgress?: (done: number, total: number) => void): Promise<NextTrackGroup<T>[]>;
// actions.ts
prepareNextTrack(...): Promise<{ from: PlaylistItem & MixTrack; groups: NextTrackGroup<PlaylistItem & MixTrack>[] }>
```

- [ ] **Step 1: Write the failing test script.** Helper `t(uri, camelotKey, bpm = 124)` makes a `MixTrack`; `from = t('from', '8A')`; `ids(groups)` maps to `[id, uris]`. Assertions (`node:assert/strict`, `deepEqual`):

```ts
const ranked = (...tracks: MixTrack[]) => tracks.map((track) => ({ track }));

// Three groups, no duplicates; surprise skips Change key's keys (9A, 7A) and never repeats one.
ids(groupMatches(from, ranked(t('a','8A'), t('b','8A'), t('c','8A'), t('d','9A'), t('e','9A'), t('f','7A'),
   t('g','9A'), t('h','8B'), t('i','8B'), t('j','10A'), t('k','9B'))))
// → [['best',['a','b','c']], ['changeKey',['d','e','f']], ['surprise',['h','j','k']]]

// Surprise falls back to Change key's keys when short, still without repeating a key. Ranking order kept.
ids(groupMatches(from, ranked(t('a','8A'), t('b','8A'), t('c','8A'), t('d','9A'), t('e','9A'), t('f','7A'),
   t('g','9A'), t('h','9A'), t('i','8B'))))
// → surprise: ['g','i']

// One key only: just the best group. Empty input: [].
ids(groupMatches(from, ranked(t('a','8A'), t('b','8A'), t('c','8A'), t('d','8A')))) // → [['best',['a','b','c']]]
groupMatches(from, []) // → []

// shortlist: 400 same-key + 200 other-key (9A at 140 BPM) → 300 tracks, 150 of them not 8A.
// 400 same-key + 20 other-key → 300 tracks, all 20 others included.
// 10 same-key + 500 other-key → 300 tracks, all 10 same-key included. 50 tracks → all 50.
```

Then `chainPicks` with a fake `globalThis.Spicetify.Platform.PlaylistMixingAPI._automixClient.getComputedTransitions` that returns one beatmatched 16-bar candidate (`computedScore: 3.5`) per pair:

```ts
// 9 picks with BPMs 125,133,126,132,127,131,128,130,129 (all 8A) → ordered by BPM 125…133, in under 500 ms.
// chainPicks(from, [], 'auto') → ordered []; one pick → that pick, with a transition from→pick.
```

- [ ] **Step 2: Run it.** Expected: the bundle fails, `groupMatches` is not exported.

- [ ] **Step 3: Implement `shortlist` and `groupMatches`, and use them in `findNextTracks`.**
   - `shortlist`: sort by key + tempo cost and take the top 300. If fewer than 150 of those are in another key, take the cheapest `min(150, available)` other-key tracks and fill the remaining places with the cheapest same-key tracks.
   - `groupMatches`: fill `best`, `changeKey`, `surprise` in that order, skipping tracks already used. `surprise` takes a first pass over keys not in `changeKey`, then, if short, a second pass that allows them. Sort its result back into ranking order.
   - `findNextTracks`: call `pickTransition` only for tracks that ended up in a group.

- [ ] **Step 4: Make `chainPicks` fast for nine picks.** Compute each pair's cost once into a map keyed by `pairKey`, and replace `permutations` with a depth-first search that abandons an order once its cost reaches the best so far. The first pick stays first. Prune only on non-negative costs: clamp each pair's cost with `Math.max(0, …)`. Update its JSDoc.

- [ ] **Step 5: Pass groups through `actions.ts`.** `prepareNextTrack` returns `groups`; `previewNextTrack` adds a leading `group: id` column to its table. In the dialog, use `groups.flatMap((g) => g.matches)` for now.

- [ ] **Step 6: Run the script, `npm run typecheck` and `npm run lint`.** Expected: all pass.

- [ ] **Step 7: Live read-only check.** Build and reload. On a mixed playlist, run `window.mixTools.previewNextTrack(uid, …)` for sources `below` and `playlist`. Expected: up to 9 rows, no repeated track; no `changeKey` or `surprise` row in the clicked key; `surprise` keys all differ.

- [ ] **Step 8: Commit** `feat(next-track): group suggestions into best matches, change key and surprise me`

### Task 2: Grouped dialog and README

**Files:**
- Modify: `src/components/next-track-dialog.tsx`
- Modify: `src/assets/css/styles.scss`
- Modify: `README.md:39-45`

**Interfaces (consumes):** `NextTrackGroup`, `NextTrackGroupId` from Task 1; `prepareNextTrack` returning `groups`.

- [ ] **Step 1: Render the groups.** The `results` phase holds `groups`. Inside one `<div className="mix-tools-dialog-scroll">`, render a `<fieldset className="mix-tools-dialog-options">` per group with a visible `<legend className="mix-tools-group-title">` holding the title. Rows are unchanged. Picks are the ticked rows in display order across all groups; only the very first match is pre-ticked. Description when there are results:

   > `Tracks that mix well after ${fromLabel}. The topmost ticked track goes right after it; the others follow in the order that mixes best.`

   With no groups, keep the current "No track … blends well" text.

- [ ] **Step 2: Style it.** `.mix-tools-dialog-scroll`: `max-height: 55vh; overflow-y: auto; margin-bottom: 20px`, with no bottom margin on its last fieldset. `.mix-tools-group-title`: 0.75rem, bold, subdued text colour, small bottom margin, no padding.

- [ ] **Step 3: Update the README paragraph.** Replace "shows the 3 best" with the three groups and what each contains, in the README's existing tone.

- [ ] **Step 4: Run `npm run typecheck` and `npm run lint`.** Expected: both pass.

- [ ] **Step 5: Live check without adding anything.** Build, reload, open the dialog from a row's context menu, press Find and take a CDP screenshot. Expected: three titled groups with the first row ticked and focused. With `Emulation.setDeviceMetricsOverride` at 600 px height, the list scrolls and both buttons are visible (clear the override afterwards). From a row with only two tracks below it: at most two rows and no empty headings. Cancel closes the dialog.

- [ ] **Step 6: Ask the user, then check adding.** On a playlist they name, tick only one Surprise me track and add it. Expected: it sits directly below the clicked track. Then tick several across groups: all are placed below the clicked track, and the notice gives the right count.

- [ ] **Step 7: Commit** `feat(next-track): show suggestion groups in the dialog`
