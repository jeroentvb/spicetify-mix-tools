# Find Next Track Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Right-click a track in a mixed playlist → "Find next track" → pick a bar length (and a source playlist) → see the 3 best tracks to mix into → put the picked ones right below the clicked track with their transitions saved.

**Architecture:** A pure-ish ranking module (`services/next-track.ts`) reuses the automix pair cost, exported from `services/automix.ts`. `services/actions.ts` gets the load/insert workflow (append + `reorderInPlace`, then `saveCustomTransition`), like `improvedAutomix` and copy. A new dialog does settings → results in one modal, and a new module registers the `Spicetify.ContextMenu.SubMenu`.

**Tech Stack:** TypeScript, React 18 (Spotify's copy via spicetify-creator), Spicetify globals.

**Spec:** `docs/superpowers/specs/2026-12-24-find-next-track-design.md`

## Global Constraints

- There's no test framework (CLAUDE.md). Each task is verified with `npm run typecheck`, `npm run lint` and live checks over CDP (port 9222; the scratchpad `cdp.mjs` from CLAUDE.md). The npm and Spicetify watchers are running, so after saving you reload with `location.reload()` and wait about 5 s.
- Read-only CDP checks are fine. **Ask the user before** any check that changes a playlist (Task 2's live check).
- The client UI is Dutch, so don't select by English aria-labels.
- Bar options and their storage key are shared with the automix: `mix-tools:automix-bars`, values `'auto' | 16 | 8 | 4`.
- Show the top **3** matches, with the best one pre-checked.
- Menu copy: submenu **"Find next track"**, items **"Pick from below"** and **"Pick from playlist…"**.
- Notification prefix: `Find next track`.
- Match the existing code style: 3-space indent, single quotes, JSDoc on exports.

## Review Focus

1. **Clicked row is the last one / nothing below has BPM+key.** Expect a notice ("no tracks below with a key and BPM") and no empty dialog. Covered by Task 1's preview check and Task 3's guard.
2. **Clicked track has no BPM or key.** Expect a notice before the dialog opens. Task 3.
3. **Fewer than 3 usable candidates** (a tiny crate, or only crossfade-able pairs). Show the ones there are; with 0, show a message in the dialog. Task 3.
4. **Same song twice:** the clicked track's URI appears below it or in the source, or the source playlist *is* the mix playlist. Exclude candidates with the clicked URI, and leave the mix playlist out of the source dropdown. Task 1 and Task 3.
5. **Playlist changed between Find and Add** (the clicked uid is gone). Throw, and notify "the playlist changed, try again". Never insert at a wrong position. Task 2.

---

### Task 1: Ranking service + dry-run helper

**Files:**
- Modify: `src/services/automix.ts` (export the pair cost and `trackPair`)
- Create: `src/services/next-track.ts`
- Modify: `src/services/playlist.ts` (library playlists)
- Modify: `src/services/actions.ts` (`prepareNextTrack`, `previewNextTrack`)
- Modify: `src/app.tsx` (expose `previewNextTrack` on `window.mixTools`)

**Interfaces:**
- Produces, in `automix.ts`:
  - `export function pairCost(a: MixTrack, b: MixTrack, candidates: TransitionCandidate[] | undefined, preference: BarPreference): number`. This is the body of the cost loop in `planAutomix`, moved out (the harmonic, tempo, and fetched-or-`UNFETCHED` backend terms). `planAutomix` must call it so behaviour doesn't change.
  - `export function trackPair(a: MixTrack, b: MixTrack): TrackPair` (already exists, just export it).
- Produces, in `next-track.ts`:
  - `export interface NextTrackMatch<T extends MixTrack> { track: T; cost: number; transition: TransitionCandidate | null }`
  - `export async function findNextTracks<T extends MixTrack>(from: MixTrack, pool: T[], preference: BarPreference, onProgress?: (done: number, total: number) => void, count = 3): Promise<NextTrackMatch<T>[]>`
  - `export async function chainPicks<T extends MixTrack>(from: MixTrack, picks: T[], preference: BarPreference): Promise<{ ordered: T[]; transitions: Map<string, TransitionCandidate> }>`
- Produces, in `playlist.ts`: `export async function getLibraryPlaylists(): Promise<{ uri: string; name: string; canAdd: boolean }[]>`. This is every rootlist playlist, followed ones included. Rewrite `getEditablePlaylists` as a filter on it.
- Produces, in `actions.ts`:
  - `export type NextTrackSource = { kind: 'below' } | { kind: 'playlist'; uri: string }`
  - `export async function prepareNextTrack(uri: string, fromUid: string, source: NextTrackSource, preference: BarPreference, onProgress?: (done: number, total: number) => void): Promise<{ from: PlaylistItem & MixTrack; matches: NextTrackMatch<PlaylistItem & MixTrack>[] }>`. It throws an `Error` with a user-facing message when the clicked row is missing or has no BPM/key.
  - `export async function previewNextTrack(fromUid: string, source: NextTrackSource = { kind: 'below' }, preference: BarPreference = 'auto'): Promise<unknown[]>`. It uses the current playlist, logs a `console.table` of the matches and returns the rows `{ name, bpm, key, bars, score, cost }`.

- [ ] **Step 1: Refactor `automix.ts`.** Extract `pairCost` and export it along with `trackPair`. `planAutomix` should fill `cost[i * n + j] = pairCost(a, b, candidates.get(pairKey(a.uri, b.uri)), preference)`.

- [ ] **Step 2: Write `findNextTracks`.**
  - Drop pool tracks whose `uri === from.uri`, and dedupe by URI (keep the first).
  - When the pool is over `MAX_CANDIDATES = 300`, keep only the 300 cheapest by `harmonicCost + tempoCost`. (Export `tempoCost` from automix.ts if needed.)
  - Fetch with `getTransitionCandidates(pool.map((b) => trackPair(from, b)), onProgress)`.
  - Rank by `pairCost` ascending, take `count`, and set `transition = pickTransition(candidates, preference)`.

- [ ] **Step 3: Write `chainPicks`.**
  - `picks[0]` is the best match (the caller passes picks in rank order) and stays first.
  - For the rest (at most 2), try every permutation. Fetch the candidates between picks with one `getTransitionCandidates` call, and take the order with the lowest summed `pairCost`.
  - `transitions` holds `pickTransition` for from→first and for each consecutive pick pair, keyed by `pairKey`. Pairs that come back `null` are left out.

- [ ] **Step 4: Write `getLibraryPlaylists`**, and rewrite `getEditablePlaylists` on top of it.

- [ ] **Step 5: Write `prepareNextTrack` and `previewNextTrack`.**
  - Load the rows with `getContents(uri)` and find `fromUid`.
  - The pool is the rows after it (`below`), or `getContents(source.uri)` (`playlist`). For the `playlist` source, also drop URIs that are already in the mix playlist. Then attach `getTrackData` the way `prepareAutomix` does.
  - For the `playlist` source, set each candidate's `formatListAttributes: undefined`. The track will be added at normal speed, so its pair must be rated at speed 1.
  - Expose `previewNextTrack` on `window.mixTools` in `app.tsx`.

- [ ] **Step 6: Static checks.**
  - Run `npm run typecheck && npm run lint`. Expected: no errors.

- [ ] **Step 7: Live dry run (read-only).**
  - Reload the client, open a mixed playlist, and take a uid from the middle:
    `const rows = await window.mixTools.getContents(window.mixTools.getCurrentPlaylistUri()); await window.mixTools.previewNextTrack(rows[5].uid)`
  - Expected: at most 3 rows. None of them is `rows[0..5]` or shares `rows[5].uri`. Costs go up.
  - Repeat with `rows.at(-1).uid`. Expected: rejects with the "no tracks below" message (Review Focus 1).
  - Repeat with `{ kind: 'playlist', uri: <another playlist> }`. Expected: no URI that's already in the current playlist.
  - Run `previewAutomix('auto')` once to confirm the refactor didn't break the automix (it returns a table).

- [ ] **Step 8: Commit.**
  - `git add src && git commit -m "feat(next-track): rank the best tracks to mix into"`

### Task 2: Insert the picks

**Files:**
- Modify: `src/services/actions.ts`

**Interfaces:**
- Consumes: `chainPicks`, `NextTrackSource`, `appendTracks`, `reorderInPlace`, `saveCustomTransition`, `resetCustomTransition`, `getContents`.
- Produces: `export async function insertNextTracks(uri: string, fromUid: string, picks: (PlaylistItem & MixTrack)[], source: NextTrackSource, preference: BarPreference): Promise<void>`. Picks come in rank order. It notifies on success and on failure, and never throws (same pattern as `improvedAutomix`).

- [ ] **Step 1: Write `insertNextTracks`.**
  1. Run `chainPicks(from, picks, preference)`.
  2. For `playlist`: `appendTracks(uri, ordered.map(t => t.uri))`. Its uids stand in for the picks.
  3. Re-read the rows. If `fromUid` is missing, throw `'the playlist changed, try again'` (Review Focus 5).
  4. Target order = the rows without the pick uids, with the pick rows spliced in right after `fromUid`. Then `reorderInPlace(uri, target, busyPercent)`.
  5. Re-read the rows (a fallback reorder makes new uids), so find the chain rows by position: from the clicked track's new index onward. Check that their URIs match `[from, ...ordered]`.
  6. For each consecutive pair in that run: with `'auto'`, call `resetCustomTransition`. Otherwise, if `transitions` has the pair, call `saveCustomTransition`.
  7. Notify, for example `added 2 tracks after "Name" · 2× 16-bar transitions`.
  - Use `setButtonBusy` / `busyPercent` as `improvedAutomix` does, and clear it in `finally`.

- [ ] **Step 2: Static checks.**
  - Run `npm run typecheck && npm run lint`. Expected: no errors.

- [ ] **Step 3: Live check (changes data; ask the user first).**
  - With the user's OK, use a throwaway mixed playlist they name. Run `prepareNextTrack` → `insertNextTracks` on the top 2 matches from below.
  - Expected: the 2 rows sit right after the clicked row, "date added" hasn't changed, and `getMixStats(uri)` shows the custom transitions on those pairs.
  - If the user declines, record it as skipped and rely on Task 3's manual test.

- [ ] **Step 4: Commit.**
  - `git commit -am "feat(next-track): move picked tracks below the clicked one"`

### Task 3: Dialog, context menu, docs

**Files:**
- Modify: `src/components/automix-dialog.tsx` (export `OPTIONS`, `loadPreference`, `savePreference`; nothing else changes)
- Create: `src/components/next-track-dialog.tsx`
- Create: `src/components/context-menu.ts`
- Modify: `src/app.tsx` (call `registerContextMenu()` after `setupInjection()`)
- Modify: `src/assets/css/styles.scss` (only if the results list needs styles; reuse `mix-tools-option` classes first)
- Modify: `README.md` (feature section)

**Interfaces:**
- Consumes: `prepareNextTrack`, `insertNextTracks`, `NextTrackSource`, `getLibraryPlaylists`, `isMixEnabled`, `canModify`, `Dialog`, `openDialog`, `trackLabel`.
- Produces:
  - `export async function openNextTrackDialog(playlistUri: string, fromUid: string, mode: 'below' | 'playlist'): Promise<void>`
  - `export function registerContextMenu(): void`

- [ ] **Step 1: Write the context menu.**
  - Create a `Spicetify.ContextMenu.SubMenu('Find next track', [below, playlist], shouldAdd)` and call `.register()`.
  - `shouldAdd`: `uris.length === 1 && uids?.length === 1 && contextUri?.startsWith('spotify:playlist:')`.
  - Each item's `onClick` calls `openNextTrackDialog(contextUri, uids[0], mode)`.

- [ ] **Step 2: Write `openNextTrackDialog`.**
  - Guards first, with notices: the playlist is owned (`canModify`) and mix-enabled (`isMixEnabled`).
  - **Settings phase:** the bar radios (same markup as the automix), plus a source `<select>` in `playlist` mode, listing `getLibraryPlaylists()` minus `playlistUri` (Review Focus 4). The description names the clicked track. **Find** is disabled until a source is chosen.
  - **Busy phase:** a "Rating transitions… N%" line fed by `onProgress`.
  - **Results phase:** one checkbox row per match, styled with `mix-tools-option`. Each row shows `trackLabel`, `bpm · key` and the bars (`transition.overlap.durationBars`, or "crossfade" when it's null). The first row is pre-checked. **Add selected** is disabled when nothing is checked. With 0 matches, show "No track below / in that playlist blends well with this one." and a Close button (Review Focus 3).
  - When `prepareNextTrack` throws, close the dialog and notify with its message (Review Focus 1 and 2).
  - **Add selected:** call `savePreference`, close the dialog, then `void insertNextTracks(...)` with the checked matches in rank order.

- [ ] **Step 3: README.** Add a short "Find next track" section next to the improved automix one.

- [ ] **Step 4: Static checks.**
  - Run `npm run typecheck && npm run lint`. Expected: no errors.

- [ ] **Step 5: Live check (read-only).**
  - Reload. Over CDP, check that `Spicetify.ContextMenu` is there and that `window.mixTools` loaded.
  - Ask the user to right-click a playlist row. Expected: the "Find next track" submenu with both items. The dialog opens, Find shows progress and then up to 3 results.
  - Adding is the user's call. Ask them to try it on a playlist of their choice.

- [ ] **Step 6: Commit.**
  - `git add -A src README.md && git commit -m "feat(next-track): right-click Find next track dialog"`
