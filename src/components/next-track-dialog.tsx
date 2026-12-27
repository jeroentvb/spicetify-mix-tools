import React, { useEffect, useRef, useState } from 'react';

import type { BarPreference, MixTrack } from '../services/automix';
import {
   insertNextTracks,
   nextTrackAllowed,
   nextTrackFailed,
   prepareNextTrack,
   type NextTrackSource,
} from '../services/actions';
import type { NextTrackGroup, NextTrackGroupId, NextTrackMatch } from '../services/next-track';
import { getContents, getLibraryPlaylists, type PlaylistItem } from '../services/playlist';
import { getTrackData } from '../services/audio-attributes';
import { loadPreference, OPTIONS, savePreference } from './automix-dialog';
import { Dialog, openDialog, trackLabel } from './dialog';

type Track = PlaylistItem & MixTrack;
type Match = NextTrackMatch<Track>;
type Group = NextTrackGroup<Track>;
type Mode = 'below' | 'playlist';

interface Source {
   uri: string;
   name: string;
}

interface DialogProps {
   playlistUri: string;
   fromUid: string;
   fromLabel: string;
   mode: Mode;
   /** The library playlists to pick from (playlist mode), the mix itself left out. */
   sources: Source[];
   onClose: () => void;
}

type Phase =
   | { name: 'settings' }
   /** `percent` is null while the key + BPM are still being read (no progress to show yet). */
   | { name: 'busy'; percent: number | null }
   | { name: 'results'; from: Track; groups: Group[] };

const GROUP_TITLES: Record<NextTrackGroupId, string> = {
   best: 'Best matches',
   changeKey: 'Change key',
   surprise: 'Surprise me',
};

/** "124 BPM · 8A" */
function tempoKeyLabel(track: Track): string {
   return `${Math.round(track.bpm)} BPM · ${track.camelotKey}`;
}

function barsLabel(match: Match): string {
   const bars = match.transition?.overlap.durationBars;
   return bars ? `${bars} bars` : 'crossfade';
}

function NextTrackDialog({ playlistUri, fromUid, fromLabel, mode, sources, onClose }: DialogProps) {
   const [preference, setPreference] = useState<BarPreference>(loadPreference);
   const [sourceUri, setSourceUri] = useState('');
   const [phase, setPhase] = useState<Phase>({ name: 'settings' });
   const [checked, setChecked] = useState<Set<string>>(new Set());
   const closed = useRef(false);

   useEffect(() => () => {
      closed.current = true;
   }, []);

   const source: NextTrackSource = mode === 'below' ? { kind: 'below' } : { kind: 'playlist', uri: sourceUri };

   const find = async () => {
      setPhase({ name: 'busy', percent: null });
      try {
         const { from, groups } = await prepareNextTrack(playlistUri, fromUid, source, preference, (done, total) => {
            if (!closed.current) setPhase({ name: 'busy', percent: total ? Math.round((done / total) * 100) : 0 });
         });
         if (closed.current) return;
         setChecked(new Set(groups.slice(0, 1).map((group) => group.matches[0].track.uid)));
         setPhase({ name: 'results', from, groups });
      } catch (error) {
         if (closed.current) return;
         onClose();
         nextTrackFailed(error instanceof Error ? error.message : String(error));
      }
   };

   if (phase.name === 'busy') {
      return (
         <Dialog key="busy" title="Find next track" description={phase.percent === null ? 'Reading key + BPM…' : `Rating transitions… ${phase.percent}%`} onClose={onClose}>
            <div className="mix-tools-dialog-actions">
               <button type="button" className="mix-tools-dialog-button" onClick={onClose}>Cancel</button>
            </div>
         </Dialog>
      );
   }

   if (phase.name === 'results') {
      const { from, groups } = phase;
      const matches = groups.flatMap((group) => group.matches);
      const picks = matches.filter((match) => checked.has(match.track.uid));
      return (
         <Dialog
            key="results"
            title="Find next track"
            description={
               matches.length === 0
                  ? `No track ${mode === 'below' ? 'below' : 'in that playlist'} blends well with ${fromLabel} (${tempoKeyLabel(from)}).`
                  : `Tracks that mix well after ${fromLabel} (${tempoKeyLabel(from)}). The topmost ticked track goes right after it; the others follow in the order that mixes best.`
            }
            initialFocus="input:checked"
            onClose={onClose}
            onSubmit={() => {
               if (picks.length === 0) return;
               savePreference(preference);
               onClose();
               void insertNextTracks(playlistUri, fromUid, picks.map((match) => match.track), source, preference);
            }}
         >
            {groups.length > 0 && (
               <div className="mix-tools-dialog-scroll">
                  {groups.map((group) => (
                     <fieldset key={group.id} className="mix-tools-dialog-options">
                        <legend className="mix-tools-group-title">{GROUP_TITLES[group.id]}</legend>
                        {group.matches.map((match) => {
                           const on = checked.has(match.track.uid);
                           return (
                              <label
                                 key={match.track.uid}
                                 className={on ? 'mix-tools-option mix-tools-option--checked' : 'mix-tools-option'}
                              >
                                 <input
                                    type="checkbox"
                                    checked={on}
                                    onChange={() => {
                                       const next = new Set(checked);
                                       if (on) next.delete(match.track.uid);
                                       else next.add(match.track.uid);
                                       setChecked(next);
                                    }}
                                 />
                                 <span className="mix-tools-option-text">
                                    <span className="mix-tools-option-label">{trackLabel(match.track)}</span>
                                    <span className="mix-tools-option-sub">
                                       {`${tempoKeyLabel(match.track)} · ${barsLabel(match)}`}
                                    </span>
                                 </span>
                              </label>
                           );
                        })}
                     </fieldset>
                  ))}
               </div>
            )}
            <div className="mix-tools-dialog-actions">
               <button type="button" className="mix-tools-dialog-button" onClick={onClose}>
                  {matches.length === 0 ? 'Close' : 'Cancel'}
               </button>
               {matches.length > 0 && (
                  <button
                     type="submit"
                     className="mix-tools-dialog-button mix-tools-dialog-button--primary"
                     disabled={picks.length === 0}
                  >
                     Add selected
                  </button>
               )}
            </div>
         </Dialog>
      );
   }

   return (
      <Dialog
         key="settings"
         title="Find next track"
         description={
            `Find the tracks that blend best out of ${fromLabel}, ${mode === 'below'
               ? 'from the tracks below it'
               : 'from another playlist'}. Which transition length should it go for?`
         }
         initialFocus="input:checked"
         onClose={onClose}
         onSubmit={() => {
            if (mode === 'below' || sourceUri) void find();
         }}
      >
         <fieldset className="mix-tools-dialog-options">
            <legend className="mix-tools-visually-hidden">Transition length</legend>
            {OPTIONS.map((option) => (
               <label
                  key={option.value}
                  className={option.value === preference ? 'mix-tools-option mix-tools-option--checked' : 'mix-tools-option'}
               >
                  <input
                     type="radio"
                     name="mix-tools-next-track-bars"
                     checked={option.value === preference}
                     onChange={() => setPreference(option.value)}
                  />
                  <span className="mix-tools-option-text">
                     <span className="mix-tools-option-label">{option.label}</span>
                     <span className="mix-tools-option-sub">{option.sublabel}</span>
                  </span>
               </label>
            ))}
         </fieldset>

         {mode === 'playlist' && (
            <fieldset className="mix-tools-dialog-pickers">
               <div className="mix-tools-picker">
                  <label htmlFor="mix-tools-next-track-source" className="mix-tools-picker-label">Playlist</label>
                  <select
                     id="mix-tools-next-track-source"
                     className="mix-tools-picker-select"
                     value={sourceUri}
                     onChange={(e) => setSourceUri(e.target.value)}
                  >
                     <option value="">Choose a playlist…</option>
                     {sources.map((playlist) => (
                        <option key={playlist.uri} value={playlist.uri}>{playlist.name}</option>
                     ))}
                  </select>
               </div>
            </fieldset>
         )}

         <div className="mix-tools-dialog-actions">
            <button type="button" className="mix-tools-dialog-button" onClick={onClose}>Cancel</button>
            <button
               type="submit"
               className="mix-tools-dialog-button mix-tools-dialog-button--primary"
               disabled={mode === 'playlist' && !sourceUri}
            >
               Find
            </button>
         </div>
      </Dialog>
   );
}

/**
 * Open the Find next track dialog for the row `fromUid` of the playlist `playlistUri`.
 * Checks the playlist can be mixed first, so the user isn't asked for nothing.
 */
export async function openNextTrackDialog(playlistUri: string, fromUid: string, mode: Mode): Promise<void> {
   if (!(await nextTrackAllowed(playlistUri))) return;

   const items = await getContents(playlistUri);
   const rowIndex = items.findIndex((item) => item.uid === fromUid);
   if (rowIndex === -1) {
      nextTrackFailed('that track is no longer in the playlist');
      return;
   }
   const row = items[rowIndex];
   if (mode === 'below' && rowIndex === items.length - 1) {
      nextTrackFailed('there are no tracks below this one');
      return;
   }
   const fromData = (await getTrackData([row])).get(row.uri);
   if (fromData?.bpm == null || fromData.camelotKey == null) {
      nextTrackFailed('Spotify has no key or BPM for this track');
      return;
   }
   const sources = mode === 'playlist'
      ? (await getLibraryPlaylists()).filter((playlist) => playlist.uri !== playlistUri)
      : [];

   openDialog((close) => (
      <NextTrackDialog
         playlistUri={playlistUri}
         fromUid={fromUid}
         fromLabel={trackLabel(row)}
         mode={mode}
         sources={sources}
         onClose={close}
      />
   ));
}
