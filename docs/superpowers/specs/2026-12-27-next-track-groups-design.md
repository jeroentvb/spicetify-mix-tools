# Find next track: suggestion groups — design

Extends `2026-12-24-find-next-track-design.md`.

## Why

Suggestions were nearly always in the clicked track's own key. That can be fine, but sometimes
the mix should move to another key to stay interesting. Staying in key costs 0 in the ranking and
every key change adds to it, so same-key tracks win almost by default.

## What

One search, up to nine suggestions, all rated on how well they follow **the clicked track**.
The results dialog shows them in three groups of up to three:

- **Best matches** — the cheapest overall, any key (today's results).
- **Change key** — the cheapest that aren't in the clicked track's key.
- **Surprise me** — three tracks in three different keys, none of them the clicked track's key.

```
BEST MATCHES
 [x] Track A       124 BPM · 8A · 16 bars
 [ ] Track B       125 BPM · 8A · 16 bars
 [ ] Track C       124 BPM · 8A · 8 bars
CHANGE KEY
 [ ] Track D       125 BPM · 9A · 16 bars
 ...
SURPRISE ME
 [ ] Track G       126 BPM · 8B · 16 bars
 ...
```

## Decisions

- **Scoring is unchanged** (key + tempo + Spotify's blend rating). The groups are selections from
  the same rated list, so there are no extra backend calls.
- **No duplicates:** a track appears once; groups are filled in the order above.
- **Surprise me** skips keys shown under Change key, and only uses them when it would otherwise
  have fewer than three tracks. It never repeats a key within the group.
- **Rating cap stays at 300** tracks to keep the wait at about 2–4 s. When there are more
  candidates, 150 places are reserved for tracks in other keys, starting with the 5 closest of each
  key so Surprise me has keys to choose from. Places one side can't fill go to the other.
- **Too few tracks:** a group shows fewer than three; an empty group is left out.
- **Adding works as today:** tick any number from any group (up to nine). The topmost ticked
  track goes directly after the clicked one, the others follow in the order that mixes best. The top best
  match is pre-ticked.

## Approaches considered

1. **Three groups from one search.** Chosen: results can be compared side by side at no extra cost.
2. A separate search per group. Slower for the same outcome.
3. A mode setting before searching. Hides results worth comparing.

## Non-goals

- Searching for one particular key.
- Suggesting sequences where each track is rated against the previous suggestion.
- Changing the scoring or the settings step of the dialog.

## Left to the builder

- Ordering up to nine picks must stay fast (`chainPicks` was written for at most three).
- `previewNextTrack` should show which group each suggestion belongs to.
- Update the README section.
