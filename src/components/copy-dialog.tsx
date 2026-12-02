import React, { useId, useMemo, useState } from 'react';

import { copyPlaylistPart, copySource } from '../services/actions';
import { sliceRange, type CopyDestination, type CopyResult, type SpeedReset } from '../services/copy';
import { itemSpeed } from '../services/mix';
import { getEditablePlaylists, getPlaylistName, type EditablePlaylist, type PlaylistItem } from '../services/playlist';
import { Dialog, openDialog, TrackPicker } from './dialog';

export type CopyMode = 'new' | 'existing';

interface CopyDialogProps {
   mode: CopyMode;
   items: PlaylistItem[];
   sourceName: string;
   /** Only for `existing`: where the tracks can go. */
   playlists: EditablePlaylist[];
   onConfirm: (range: { first?: string; last?: string }, destination: CopyDestination) => void;
   onClose: () => void;
}

function CopyDialog({ mode, items, sourceName, playlists, onConfirm, onClose }: CopyDialogProps) {
   const [first, setFirst] = useState('');
   const [last, setLast] = useState('');
   const [name, setName] = useState(`${sourceName} (copy)`);
   const [target, setTarget] = useState('');
   const nameId = useId();
   const targetId = useId();

   const range = { first: first || undefined, last: last || undefined };
   const selected = useMemo(() => sliceRange(items, range), [items, first, last]);
   const sped = selected.filter((item) => itemSpeed(item) !== 1).length;
   const ready = mode === 'new' ? name.trim() !== '' : target !== '';

   return (
      <Dialog
         title={mode === 'new' ? 'Copy to a new playlist' : 'Copy into another playlist'}
         description={
            'Copies tracks with the transitions you set between them. Pick a range to copy '
            + 'part of the playlist.'
         }
         onClose={onClose}
         onSubmit={() => {
            if (!ready) return;
            onConfirm(range, mode === 'new' ? { kind: 'new', name: name.trim() } : { kind: 'existing', uri: target });
         }}
      >
         <fieldset className="mix-tools-dialog-pickers">
            <legend className="mix-tools-visually-hidden">Tracks to copy</legend>
            <TrackPicker label="From" emptyLabel="First track" numbered items={items} value={first} onChange={setFirst} />
            <TrackPicker label="To" emptyLabel="Last track" numbered items={items} value={last} onChange={setLast} />
         </fieldset>

         <div className="mix-tools-dialog-pickers">
            {mode === 'new' ? (
               <div className="mix-tools-picker">
                  <label htmlFor={nameId} className="mix-tools-picker-label">Name</label>
                  <input
                     id={nameId}
                     className="mix-tools-picker-select mix-tools-picker-input"
                     value={name}
                     maxLength={100}
                     onChange={(e) => setName(e.target.value)}
                  />
               </div>
            ) : (
               <div className="mix-tools-picker">
                  <label htmlFor={targetId} className="mix-tools-picker-label">Into</label>
                  <select
                     id={targetId}
                     className="mix-tools-picker-select"
                     value={target}
                     onChange={(e) => setTarget(e.target.value)}
                  >
                     <option value="" disabled>Choose a playlist</option>
                     {playlists.map((playlist) => (
                        <option key={playlist.uri} value={playlist.uri}>{playlist.name}</option>
                     ))}
                  </select>
               </div>
            )}
         </div>

         <p className="mix-tools-dialog-text">
            {selected.length === 1 ? '1 track' : `${selected.length} tracks`}
            {mode === 'existing' && ', added at the end'}.
            {sped > 0 && (
               <>
                  {' '}
                  {sped === 1 ? '1 of them plays' : `${sped} of them play`} at a changed speed here. Spotify
                  only lets the mobile app set that, so the copy plays {sped === 1 ? 'it' : 'them'} at normal
                  speed. You'll get a list afterwards.
               </>
            )}
         </p>

         <div className="mix-tools-dialog-actions">
            <button type="button" className="mix-tools-dialog-button" onClick={onClose}>Cancel</button>
            <button
               type="submit"
               className="mix-tools-dialog-button mix-tools-dialog-button--primary"
               disabled={!ready}
            >
               Copy
            </button>
         </div>
      </Dialog>
   );
}

/** "+3.7%" / "−2.0%" for a speed factor. */
function speedChange(speed: number): string {
   const percent = (speed - 1) * 100;
   return `${percent > 0 ? '+' : '−'}${Math.abs(percent).toFixed(1)}%`;
}

function describeReset(reset: SpeedReset): string {
   const direction = reset.speed > 1 ? 'Was sped up' : 'Was slowed down';
   const bpm = reset.bpmBefore !== null && reset.bpmAfter !== null ? ` · ${reset.bpmBefore} → ${reset.bpmAfter} BPM` : '';
   return `${direction} ${speedChange(reset.speed)}${bpm}`;
}

function SpeedResetDialog({ result, onClose }: { result: CopyResult; onClose: () => void }) {
   const count = result.speedResets.length;
   return (
      <Dialog
         title={count === 1 ? '1 track is back at normal speed' : `${count} tracks are back at normal speed`}
         description={
            <>
               These played at a changed speed in the original. Spotify only lets the mobile app
               set a track's speed, so the copy plays them at normal speed
               .
               {result.waitingForSpeed > 0 && (
                  <>
                     {' '}
                     {result.waitingForSpeed === 1 ? 'The transition' : `The ${result.waitingForSpeed} transitions`} into
                     or out of them {result.waitingForSpeed === 1 ? 'was' : 'were'} copied for the original speed,
                     so {result.waitingForSpeed === 1 ? 'it plays' : 'they play'} automatic until you set exactly
                     that speed again in the mobile app.
                  </>
               )}
            </>
         }
         initialFocus="button[type=submit]"
         onClose={onClose}
         onSubmit={onClose}
      >
         <ol className="mix-tools-reset-list">
            {result.speedResets.map((reset) => (
               <li key={reset.position} className="mix-tools-reset">
                  <span className="mix-tools-reset-position">{reset.position}</span>
                  <span className="mix-tools-option-text">
                     <span className="mix-tools-option-label">
                        {reset.name}
                        {reset.artists && <span className="mix-tools-reset-artists"> — {reset.artists}</span>}
                     </span>
                     <span className="mix-tools-option-sub">{describeReset(reset)}</span>
                  </span>
               </li>
            ))}
         </ol>

         <div className="mix-tools-dialog-actions">
            <button type="submit" className="mix-tools-dialog-button mix-tools-dialog-button--primary">Done</button>
         </div>
      </Dialog>
   );
}

/**
 * Ask what to copy where, copy it, and list the rows whose speed couldn't come along.
 * `new` copies into a fresh playlist; `existing` appends to one of the user's playlists.
 */
export async function openCopyDialog(mode: CopyMode): Promise<void> {
   const source = await copySource();
   if (!source) return;

   const [sourceName, playlists] = await Promise.all([
      getPlaylistName(source.uri),
      mode === 'existing' ? getEditablePlaylists() : Promise.resolve([]),
   ]);

   openDialog((close) => (
      <CopyDialog
         mode={mode}
         items={source.items}
         sourceName={sourceName}
         playlists={playlists.filter((playlist) => playlist.uri !== source.uri)}
         onClose={close}
         onConfirm={(range, destination) => {
            close();
            void copyPlaylistPart(source.uri, range, destination).then((result) => {
               if (result && result.speedResets.length > 0) {
                  openDialog((closeResult) => <SpeedResetDialog result={result} onClose={closeResult} />);
               }
            });
         }}
      />
   ));
}
