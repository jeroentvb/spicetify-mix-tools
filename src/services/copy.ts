import { chunk } from '../utils/chunk';
import { getTempos } from './audio-attributes';
import {
   copyCustomTransition,
   enableMix,
   getCustomTransition,
   isMixEnabled,
   itemSpeed,
   type StoredTransition,
} from './mix';
import {
   appendTracks,
   canModify,
   createPlaylist,
   getContents,
   keepAtEnd,
   type PlaylistItem,
} from './playlist';

/**
 * Copy a run of tracks from one playlist to another, keeping the hand-edited transitions
 * between them.
 *
 * A transition is stored on its first track's row (see `mix.ts`) and the client accepts it
 * on any row of that track followed by the second track, so copying one is reading it from
 * the source row and saving it on the new row. The client's own "Duplicate" does the same.
 *
 * What can't be copied is a row's speed (the mobile app's per-track tempo change): nothing in
 * the desktop client can write it, and Spotify's own "Duplicate" refuses such playlists. The
 * copied rows play at normal speed and are reported back so the speed can be redone on mobile.
 * Transitions into or out of them are still saved, for the original speeds: the client ignores
 * a transition whose speeds don't match its rows, so they play automatic until the row gets
 * that speed again. TECHNICAL.md has the details.
 */

/** The rows to copy, by uid, both inclusive. Missing ends mean the playlist's first/last row. */
export interface CopyRange {
   first?: string;
   last?: string;
}

export type CopyDestination = { kind: 'new'; name: string } | { kind: 'existing'; uri: string };

/** A copied row that played at a changed speed in the source and plays at normal speed now. */
export interface SpeedReset {
   /** 1-based position in the destination playlist. */
   position: number;
   name: string;
   artists: string;
   /** The source row's speed, e.g. 1.0368 (sped up) or 0.98 (slowed down). */
   speed: number;
   /** Tempo as the source played it, and as the copy plays it. Null when Spotify has none. */
   bpmBefore: number | null;
   bpmAfter: number | null;
}

export interface CopyResult {
   uri: string;
   tracks: number;
   /** Hand-edited transitions between the copied tracks in the source. */
   transitions: number;
   /** Of those, how many are on the copy and play. */
   copied: number;
   /**
    * On the copy too, but saved for a speed one of their rows no longer has, so they play
    * automatic until that row's speed is set back.
    */
   waitingForSpeed: number;
   /** Saved, but never read back from the copy. */
   failed: number;
   speedResets: SpeedReset[];
}

/** Concurrent transition reads from the source. */
const LOOKUP_BATCH = 20;

/** Read-back attempts per transition before counting it as failed. */
const VERIFY_ROUNDS = 3;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The rows from `range.first` to `range.last`, in playlist order; swapped ends are fine. */
export function sliceRange(items: PlaylistItem[], range: CopyRange): PlaylistItem[] {
   const find = (uid: string | undefined, fallback: number) => {
      const index = uid ? items.findIndex((item) => item.uid === uid) : -1;
      return index === -1 ? fallback : index;
   };
   const a = find(range.first, 0);
   const b = find(range.last, items.length - 1);
   return items.slice(Math.min(a, b), Math.max(a, b) + 1);
}

function artistsOf(item: PlaylistItem): string {
   return Array.isArray(item.artists)
      ? (item.artists as { name?: string }[]).map((artist) => artist.name).filter(Boolean).join(', ')
      : '';
}

const isSpedUp = (item: PlaylistItem) => itemSpeed(item) !== 1;

/** `copy` as if it played at `source`'s speed, to read back a transition saved for that speed. */
function atSpeedOf(copy: PlaylistItem, source: PlaylistItem): PlaylistItem {
   return {
      ...copy,
      formatListAttributes: { ...(copy.formatListAttributes as Record<string, string>), 'item.speed': String(itemSpeed(source)) },
   };
}

async function readTransitions(sourceUri: string, rows: PlaylistItem[]): Promise<(StoredTransition | null)[]> {
   const pairs = rows.slice(0, -1).map((a, i) => ({ a, b: rows[i + 1] }));
   const transitions: (StoredTransition | null)[] = [];
   for (const batch of chunk(pairs, LOOKUP_BATCH)) {
      transitions.push(...await Promise.all(batch.map(({ a, b }) => getCustomTransition(sourceUri, a, b))));
   }
   return transitions;
}

async function resolveDestination(sourceUri: string, destination: CopyDestination): Promise<string> {
   if (destination.kind === 'new') return createPlaylist(destination.name, sourceUri);
   if (!(await canModify(destination.uri))) throw new Error('You can only copy into playlists you can edit');
   return destination.uri;
}

/**
 * Copy `range` of `sourceUri` to the end of `destination`, with its hand-edited transitions.
 * The destination gets mix mode turned on when the source has it.
 */
export async function copyWithTransitions(
   sourceUri: string,
   range: CopyRange,
   destination: CopyDestination,
   onProgress?: (done: number, total: number) => void,
): Promise<CopyResult> {
   const source = sliceRange(await getContents(sourceUri), range);
   if (source.length === 0) throw new Error('Nothing to copy');

   const transitions = await readTransitions(sourceUri, source);
   const transitionCount = transitions.filter(Boolean).length;

   const uri = await resolveDestination(sourceUri, destination);
   if ((transitionCount > 0 || (await isMixEnabled(sourceUri))) && !(await enableMix(uri))) {
      throw new Error('Could not turn on mixing for the destination playlist');
   }

   const uids = await appendTracks(uri, source.map((item) => item.uri));
   const rows = await keepAtEnd(uri, uids);
   const offset = rows.length - uids.length;
   const copies = rows.slice(offset);

   // Save every transition, then read them all back: the client applies a save a moment
   // later, so an immediate read can miss it. Unconfirmed ones are saved again. Transitions
   // touching a row whose speed was reset keep their original speeds, so they're read back
   // at those speeds too.
   const pending = transitions.flatMap((transition, i) => (transition ? [i] : []));
   const readBack = (i: number) =>
      getCustomTransition(uri, atSpeedOf(copies[i], source[i]), atSpeedOf(copies[i + 1], source[i + 1]));

   let remaining = pending;
   for (let round = 0; round < VERIFY_ROUNDS && remaining.length > 0; round++) {
      for (let k = 0; k < remaining.length; k++) {
         const i = remaining[k];
         await copyCustomTransition(uri, copies[i], copies[i + 1], transitions[i]!);
         onProgress?.(pending.length - remaining.length + k + 1, pending.length);
      }
      await Spicetify.Platform.PlaylistAPI.resync?.(uri).catch(() => undefined);
      await delay(1000);
      const stored = await Promise.all(remaining.map(readBack));
      remaining = remaining.filter((_, k) => !stored[k]);
   }

   const speedResets: SpeedReset[] = [];
   const sped = source.filter(isSpedUp);
   if (sped.length > 0) {
      const tempos = await getTempos(sped);
      source.forEach((item, i) => {
         if (!isSpedUp(item)) return;
         const tempo = tempos.get(item.uri);
         speedResets.push({
            position: offset + i + 1,
            name: item.name ?? item.uri,
            artists: artistsOf(item),
            speed: itemSpeed(item),
            bpmBefore: tempo === undefined ? null : Math.round(tempo * itemSpeed(item)),
            bpmAfter: tempo === undefined ? null : Math.round(tempo),
         });
      });
   }

   const saved = pending.filter((i) => !remaining.includes(i));
   const waitingForSpeed = saved.filter((i) => isSpedUp(source[i]) || isSpedUp(source[i + 1])).length;

   return {
      uri,
      tracks: source.length,
      transitions: transitionCount,
      copied: saved.length - waitingForSpeed,
      waitingForSpeed,
      failed: remaining.length,
      speedResets,
   };
}
