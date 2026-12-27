# Spicetify Mix Tools

![preview](docs/preview.png)

DJ-style playlist tools for the Spotify desktop client, via [Spicetify](https://spicetify.app).

> Disclaimer: this extension was built using AI

It sorts a playlist for mixing. By BPM (tempo), or by musical key on the Camelot
wheel with BPM ascending inside each key, and shows how long a mixed playlist really
plays once its transitions are taken into account.

A **BPM** button is added to the playlist action bar (between "Search in playlist" and the
sort/view button). Clicking it offers two destinations, each of which opens a submenu with
the two sort modes:

- **Reorder this playlist** — sorts the tracks in place. Preserves each track's
  "date added". Only works on playlists you own.
- **Sort into new playlist** — creates a new `"<name> (BPM)"` or `"<name> (Key)"` playlist
  and leaves the original untouched (works on any playlist).

Sort modes:

- **by BPM** — tempo, slowest to fastest.
- **by key + BPM** — Camelot order `1A, 1B, 2A, 2B … 12A, 12B`, then tempo ascending within
  each key. Relative minor/major pairs share a number (8A = A minor, 8B = C major), so this
  ordering keeps them adjacent and consecutive tracks are almost always harmonically
  mixable.

**Reorder this playlist** has a third entry, **Improved automix**, for playlists with
Spotify's **mix** mode on. It first asks which transition length to go for: **Auto** (the
default), or **16**, **8** or **4 bars**. It then orders the tracks for harmonic mixing (Camelot neighbours
first, then tempo, building up through the set), favouring pairs that suit that length.
Finally it sets a custom transition on every pair, picked from Spotify's own ranked
suggestions: the chosen length where Spotify rates it well, otherwise half that length.
**Auto** leaves every pair on Spotify's own top-ranked transition. Each transition can still
be edited or reset in Spotify's mix editor.

**Find next track** is in the right-click menu of a track, in playlists you own that have Spotify's
**mix** mode on.
Choose **Pick from below** (the tracks under the clicked one) or **Pick from playlist…**
(another playlist from your library, skipping tracks already in the mix), and a transition
length. It rates how well each candidate blends out of the clicked track and shows up to 3
suggestions in each of these groups:

- **Best matches**: the best blends overall, often in the same key.
- **Change key**: the best blends that aren't in the clicked track's key.
- **Surprise me**: 3 tracks in 3 different keys, none of them the clicked track's key.

Tick one or more and they are placed right below the clicked track, with transitions set for
the new pairs. Tracks from another playlist are added to the mix first.

Tracks without the data the chosen mode needs (local files, podcasts, unavailable or
un-analyzed tracks) are moved to the end rather than being sorted into a wrong position,
and the count is reported.

The BPM and key values are the ones Spotify shows in a playlist's **BPM** and **Key**
columns, including any tempo change made to a track in the mobile app. The columns don't
need to be visible.

## Copy with transitions

**Copy with transitions** copies a whole playlist, or a range of it, together with the
transitions you set between its tracks in Spotify's mix editor. Pick the first and last
track to copy, then either **To a new playlist** (created next to the original) or **Into
another playlist** (added at the end of one you can edit). The destination gets mix mode
turned on.

Tracks whose speed was changed in the mobile app can't keep that speed: Spotify gives the
desktop client no way to set it (its own *Duplicate* button refuses such playlists). The copy
plays them at normal speed and shows a list of them afterwards: sped up or slowed down, by how
much and the BPM before and after. The transitions into and out of them are copied for the
original speed, so they play automatic until you set exactly that speed again in the mobile
app.

## Mixed playtime

Spotify's header playtime adds up full track lengths, even on a playlist with **mix** mode
on, where transitions cut into intros and outros and overlap tracks. On mixed playlists the
extension shows the real length next to it, in the same format:

> 57 songs, 3 hr 43 min • 2 hr 4 min mixed ⓘ

It's calculated from the transitions you hand-edited in Spotify's mix editor. Any pair
without a hand-edited transition uses Spotify's automatic one. The ⓘ button opens a
breakdown:

- **Back to back**: the full length Spotify shows.
- **Intros skipped**: the start of each track, before the point where it's mixed in.
- **Outros skipped**: the end of each track, after its transition finishes.
- **Transition overlap**: time two tracks play at once.
- **Mixed**: what's left, with how many of the transitions are hand-edited.

The value refreshes when tracks are added or removed, and whenever you navigate back to the
playlist (e.g. after editing transitions).

## Development

```sh
npm install
npm run watch      # rebuild on change into the Spicetify Extensions folder
# or
npm run build:local  # minified build into ./dist
npm run typecheck
npm run lint
```

## Install (local)

```sh
npm run build:local
# copy dist/mix-tools.js to the Spicetify Extensions folder:
#   macOS/Linux: ~/.config/spicetify/Extensions
#   Windows:     %appdata%\spicetify\Extensions
spicetify config extensions mix-tools.js
spicetify apply
```
