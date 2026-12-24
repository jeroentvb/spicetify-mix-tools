import React, { useState } from 'react';

import type { BarPreference } from '../services/automix';
import { automixTarget, improvedAutomix, type AutomixPins } from '../services/actions';
import { getContents, type PlaylistItem } from '../services/playlist';
import { Dialog, openDialog, TrackPicker } from './dialog';

const STORAGE_KEY = 'mix-tools:automix-bars';

interface Option {
   value: BarPreference;
   label: string;
   sublabel: string;
}

/** The bar-length choices, shared with Find next track. */
export const OPTIONS: Option[] = [
   { value: 'auto', label: 'Auto', sublabel: 'Spotify\'s own top-ranked transition for each pair' },
   { value: 16, label: '16 bars', sublabel: 'Long blends. Falls back to 8 where Spotify rates 16 poorly' },
   { value: 8, label: '8 bars', sublabel: 'Spotify\'s usual length. Falls back to 4' },
   { value: 4, label: '4 bars', sublabel: 'Quick blends. Falls back to 2' },
];

/** The last choice, so the dialog opens on it. Storage can be unavailable, hence the guards. */
export function loadPreference(): BarPreference {
   try {
      const stored = localStorage.getItem(STORAGE_KEY);
      const match = OPTIONS.find((option) => String(option.value) === stored);
      if (match) return match.value;
   } catch {
      // Fall through to the default.
   }
   return 'auto';
}

export function savePreference(value: BarPreference): void {
   try {
      localStorage.setItem(STORAGE_KEY, String(value));
   } catch {
      // Not remembering the choice is fine.
   }
}

interface DialogProps {
   items: PlaylistItem[];
   onConfirm: (preference: BarPreference, pins: AutomixPins) => void;
   onClose: () => void;
}

function AutomixDialog({ items, onConfirm, onClose }: DialogProps) {
   const [preference, setPreference] = useState<BarPreference>(loadPreference);
   const [first, setFirst] = useState('');
   const [last, setLast] = useState('');

   return (
      <Dialog
         title="Improved automix"
         description={
            'Reorders this playlist for harmonic mixing and sets the transition between every '
            + 'pair of tracks. Which transition length should it go for?'
         }
         initialFocus="input:checked"
         onClose={onClose}
         onSubmit={() => {
            savePreference(preference);
            onConfirm(preference, { first: first || undefined, last: last || undefined });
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
                     name="mix-tools-automix-bars"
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

         <fieldset className="mix-tools-dialog-pickers">
            <legend className="mix-tools-dialog-text">Optionally, pick the tracks the mix starts and ends with.</legend>
            <TrackPicker label="Start with" emptyLabel="Any track" items={items} value={first} taken={last} onChange={setFirst} />
            <TrackPicker label="End with" emptyLabel="Any track" items={items} value={last} taken={first} onChange={setLast} />
         </fieldset>

         <div className="mix-tools-dialog-actions">
            <button type="button" className="mix-tools-dialog-button" onClick={onClose}>Cancel</button>
            <button type="submit" className="mix-tools-dialog-button mix-tools-dialog-button--primary">
               Mix playlist
            </button>
         </div>
      </Dialog>
   );
}

/**
 * Ask which transition length to go for, then run the improved automix on the current
 * playlist. Checks the playlist can be mixed first, so the user isn't asked for nothing.
 */
export async function openAutomixDialog(): Promise<void> {
   const uri = await automixTarget();
   if (!uri) return;
   const items = await getContents(uri);

   openDialog((close) => (
      <AutomixDialog
         items={items}
         onClose={close}
         onConfirm={(preference, pins) => {
            close();
            void improvedAutomix(uri, preference, pins);
         }}
      />
   ));
}
