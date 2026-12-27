import { pairCost, pickTransition, tempoCost, trackPair, type BarPreference, type MixTrack } from './automix';
import { harmonicCost } from './camelot';
import { getTransitionCandidates, pairKey, type TransitionCandidate } from './mix';

/**
 * "Find next track": rank the tracks that mix best out of a given one, using the same pair
 * cost as the improved automix (key distance, tempo jump, Spotify's rating of the transition).
 */

export interface NextTrackMatch<T extends MixTrack> {
   track: T;
   cost: number;
   /** The transition to use into this track; null when nothing beatmatches. */
   transition: TransitionCandidate | null;
}

export type NextTrackGroupId = 'best' | 'changeKey' | 'surprise';

export interface NextTrackGroup<T extends MixTrack> {
   id: NextTrackGroupId;
   matches: NextTrackMatch<T>[];
}

/** Suggestions per group. */
const GROUP_SIZE = 3;
/** Pool size past which only the cheapest tracks by key and tempo are rated by the backend. */
const MAX_CANDIDATES = 300;
/** Of those, how many are kept for tracks in another key, which the cost alone would crowd out. */
const OTHER_KEY_PLACES = 150;
/** And of those, how many for each key, so the nearest keys don't crowd out the rest. */
const PLACES_PER_KEY = 5;

/** Which tracks to have rated by the backend: the cheapest by key and tempo, with room for other keys. */
export function shortlist<T extends MixTrack>(from: MixTrack, tracks: T[]): T[] {
   if (tracks.length <= MAX_CANDIDATES) return tracks;

   const sorted = tracks
      .map((track) => ({ track, cost: harmonicCost(from.camelotKey, track.camelotKey) + tempoCost(from.bpm, track.bpm) }))
      .sort((x, y) => x.cost - y.cost)
      .map(({ track }) => track);
   const others = sorted.filter((track) => track.camelotKey !== from.camelotKey);

   const keep = new Set<T>();
   const perKey = new Map<string, number>();
   for (const track of others) {
      const count = perKey.get(track.camelotKey) ?? 0;
      if (count >= PLACES_PER_KEY) continue;
      perKey.set(track.camelotKey, count + 1);
      keep.add(track);
   }
   const fill = (source: T[], size: number) => {
      for (const track of source) {
         if (keep.size >= size) return;
         keep.add(track);
      }
   };
   fill(others, OTHER_KEY_PLACES);
   fill(sorted, MAX_CANDIDATES);
   return sorted.filter((track) => keep.has(track));
}

/**
 * Split tracks, ranked best first, into groups that share no tracks: the best overall, the
 * best outside the key of `from`, and a "surprise" group where every track has a different
 * key. Surprise prefers keys the second group doesn't show. Empty groups are left out.
 */
export function groupMatches<T extends { track: MixTrack }>(from: MixTrack, ranked: T[]): { id: NextTrackGroupId; matches: T[] }[] {
   const best = ranked.slice(0, GROUP_SIZE);
   const otherKey = ranked.slice(GROUP_SIZE).filter(({ track }) => track.camelotKey !== from.camelotKey);
   const changeKey = otherKey.slice(0, GROUP_SIZE);

   const rest = otherKey.slice(GROUP_SIZE);
   const shown = new Set(changeKey.map(({ track }) => track.camelotKey));
   const picked = new Map<string, T>();
   for (const pool of [rest.filter(({ track }) => !shown.has(track.camelotKey)), rest]) {
      for (const match of pool) {
         if (picked.size < GROUP_SIZE && !picked.has(match.track.camelotKey)) picked.set(match.track.camelotKey, match);
      }
   }
   const surprises = new Set(picked.values());
   const surprise = rest.filter((match) => surprises.has(match));

   const groups: { id: NextTrackGroupId; matches: T[] }[] = [
      { id: 'best', matches: best },
      { id: 'changeKey', matches: changeKey },
      { id: 'surprise', matches: surprise },
   ];
   return groups.filter(({ matches }) => matches.length > 0);
}

/**
 * The best tracks to mix into after `from`, in groups (see `groupMatches`), best first. Talks
 * to Spotify's backend for the transition candidates but changes nothing.
 */
export async function findNextTracks<T extends MixTrack>(
   from: MixTrack,
   pool: T[],
   preference: BarPreference,
   onProgress?: (done: number, total: number) => void,
): Promise<NextTrackGroup<T>[]> {
   const seen = new Set<string>([from.uri]);
   const tracks = shortlist(from, pool.filter((track) => {
      if (seen.has(track.uri)) return false;
      seen.add(track.uri);
      return true;
   }));
   if (tracks.length === 0) return [];

   const candidates = await getTransitionCandidates(tracks.map((b) => trackPair(from, b)), onProgress);
   const ranked = tracks
      .map((track) => {
         const found = candidates.get(pairKey(from.uri, track.uri));
         return { track, found, cost: pairCost(from, track, found, preference) };
      })
      .sort((x, y) => x.cost - y.cost);

   return groupMatches(from, ranked).map(({ id, matches }) => ({
      id,
      matches: matches.map(({ track, found, cost }) => ({ track, cost, transition: pickTransition(found ?? [], preference) })),
   }));
}

/** The cheapest order for `rest` after `first`: tries every order, dropping one as soon as it can't win. */
function cheapestOrder<T>(first: T, rest: T[], cost: (a: T, b: T) => number): T[] {
   let best: T[] = rest;
   let bestCost = Infinity;
   const extend = (last: T, chain: T[], left: T[], total: number) => {
      if (total >= bestCost) return;
      if (left.length === 0) {
         best = chain;
         bestCost = total;
         return;
      }
      left.forEach((next, i) => {
         extend(next, [...chain, next], [...left.slice(0, i), ...left.slice(i + 1)], total + cost(last, next));
      });
   };
   extend(first, [], rest, 0);
   return best;
}

/**
 * Order several picks to follow `from`: the first one stays first, the others
 * go in whichever order mixes best. Also the transition for each consecutive pair, by
 * `pairKey`; pairs where nothing beatmatches are left out.
 */
export async function chainPicks<T extends MixTrack>(
   from: MixTrack,
   picks: T[],
   preference: BarPreference,
): Promise<{ ordered: T[]; transitions: Map<string, TransitionCandidate> }> {
   const [first, ...rest] = picks;
   if (!first) return { ordered: [], transitions: new Map() };

   const pairs = rest.flatMap((a) => [trackPair(first, a), ...rest.filter((b) => b !== a).map((b) => trackPair(a, b))]);
   const candidates = await getTransitionCandidates([trackPair(from, first), ...pairs]);

   // Clamped at 0, since `cheapestOrder` relies on costs never bringing a total down.
   const costs = new Map<string, number>();
   for (const a of picks) {
      for (const b of rest) {
         const key = pairKey(a.uri, b.uri);
         if (a !== b) costs.set(key, Math.max(0, pairCost(a, b, candidates.get(key), preference)));
      }
   }
   const ordered = [first, ...cheapestOrder(first, rest, (a, b) => costs.get(pairKey(a.uri, b.uri)) ?? 0)];

   const transitions = new Map<string, TransitionCandidate>();
   [from, ...ordered].slice(0, -1).forEach((a, i) => {
      const b = ordered[i];
      const picked = pickTransition(candidates.get(pairKey(a.uri, b.uri)) ?? [], preference);
      if (picked) transitions.set(pairKey(a.uri, b.uri), picked);
   });
   return { ordered, transitions };
}
