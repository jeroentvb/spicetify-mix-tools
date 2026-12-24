# Find next track — design

## Why

While building a mix it's hard to find a good track to mix further into. Mix-tools already rates
pairs of tracks for the improved automix; this exposes that rating for one outgoing track.

## What

Right-click a track in a mixed playlist you own → **Find next track** submenu:

- **Pick from below** — candidates are the tracks below the clicked row in the same playlist.
- **Pick from playlist…** — candidates come from another playlist (e.g. a crate).

A dialog asks for the transition length (Auto / 16 / 8 / 4 bars), opening on the last choice
(shared with the automix setting, `mix-tools:automix-bars`). For "from playlist" it also has a
source-playlist dropdown. **Find** shows progress, then the top 3 matches with BPM, key and the
transition length that would be used, each with a checkbox (best one pre-checked).
**Add selected** puts the picked tracks directly below the clicked track.

## Decisions

- **Ranking:** the automix pair cost (Camelot harmonic cost + tempo cost + backend transition cost
  for the chosen bar preference) from the clicked track to each candidate. Candidates without
  BPM/key are skipped. Prefilter by key/tempo before fetching backend candidates if the pool is
  large (same cap idea as automix).
- **Exclusions:** from another playlist, skip tracks already in the mix playlist (by URI).
  From below, the pool is only the rows below, so tracks above are excluded by construction.
- **Several picks:** best match goes first; the remaining picks are ordered to chain best
  (cheapest path, brute force over ≤3 tracks). Save the chosen-length transition (via
  `pickTransition` + `saveCustomTransition`) for clicked→first and between the picks. In `'auto'`
  mode reset those pairs to automatic instead. The pair from the last pick into the following
  row is left to Spotify.
- **From below:** move rows with the existing in-place reorder (keeps "date added").
- **From another playlist:** add the tracks into the mix playlist after the clicked row; the
  source playlist is untouched.
- **Guards:** only offered on playlist tracks; acting requires an owned, mix-enabled playlist
  (same checks/notices as `automixTarget`).

## Approaches considered

1. **Context submenu → dialog (settings) → results in the same dialog.** Chosen: matches the
   automix's bar-length choice.
2. Show results immediately using the last bar length. One click fewer, but no way to change the
   length; rejected.

## Non-goals

- Not changing the transition out of the last inserted track into the next row.
- Not removing picked tracks from the source playlist.
- No full re-plan of the rest of the mix.

## Left to the builder

- Where the right-click registration lives (`src/components/` alongside inject).
- How to add tracks at a position (PlaylistAPI `add` with a `before`/`after` location, or
  append + reorder) — confirm on the live client.
- Source playlist list: all user's playlists (including followed), not just editable ones.
