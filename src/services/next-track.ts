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

/** Pool size past which only the cheapest tracks by key and tempo are rated by the backend. */
const MAX_CANDIDATES = 300;

/**
 * The `count` best tracks to mix into after `from`, best first. Talks to Spotify's backend
 * for the transition candidates but changes nothing.
 */
export async function findNextTracks<T extends MixTrack>(
   from: MixTrack,
   pool: T[],
   preference: BarPreference,
   onProgress?: (done: number, total: number) => void,
   count = 3,
): Promise<NextTrackMatch<T>[]> {
   const seen = new Set<string>([from.uri]);
   let tracks = pool.filter((track) => {
      if (seen.has(track.uri)) return false;
      seen.add(track.uri);
      return true;
   });

   if (tracks.length > MAX_CANDIDATES) {
      tracks = tracks
         .map((track) => ({ track, cost: harmonicCost(from.camelotKey, track.camelotKey) + tempoCost(from.bpm, track.bpm) }))
         .sort((x, y) => x.cost - y.cost)
         .slice(0, MAX_CANDIDATES)
         .map(({ track }) => track);
   }
   if (tracks.length === 0) return [];

   const candidates = await getTransitionCandidates(tracks.map((b) => trackPair(from, b)), onProgress);
   return tracks
      .map((track) => {
         const found = candidates.get(pairKey(from.uri, track.uri));
         return { track, found, cost: pairCost(from, track, found, preference) };
      })
      .sort((x, y) => x.cost - y.cost)
      .slice(0, count)
      .map(({ track, found, cost }) => ({ track, cost, transition: pickTransition(found ?? [], preference) }));
}

function permutations<T>(items: T[]): T[][] {
   if (items.length <= 1) return [items];
   return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

/**
 * Order several picks to follow `from`: the first (the best match) stays first, the others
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

   let ordered: T[] = [first, ...rest];
   let best = Infinity;
   for (const order of permutations(rest)) {
      const chain = [first, ...order];
      const total = chain.slice(0, -1).reduce(
         (sum, a, i) => sum + pairCost(a, chain[i + 1], candidates.get(pairKey(a.uri, chain[i + 1].uri)), preference),
         0,
      );
      if (total < best) {
         best = total;
         ordered = chain;
      }
   }

   const transitions = new Map<string, TransitionCandidate>();
   [from, ...ordered].slice(0, -1).forEach((a, i) => {
      const b = ordered[i];
      const picked = pickTransition(candidates.get(pairKey(a.uri, b.uri)) ?? [], preference);
      if (picked) transitions.set(pairKey(a.uri, b.uri), picked);
   });
   return { ordered, transitions };
}
