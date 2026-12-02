import React, { useEffect, useId, useRef, type ReactNode } from 'react';

import type { PlaylistItem } from '../services/playlist';
import { mount, unmount } from '../utils/mount';

/** Every element Tab can reach inside `root`, in order. */
function focusables(root: HTMLElement): HTMLElement[] {
   return Array.from(root.querySelectorAll<HTMLElement>(
      'input:not([type="radio"]), input[type="radio"]:checked, select, button:not(:disabled), a[href]',
   ));
}

interface DialogProps {
   title: string;
   /** The paragraph under the title, which screen readers announce with it. */
   description: ReactNode;
   children: ReactNode;
   onClose: () => void;
   /** Makes the dialog a form; Enter submits it. */
   onSubmit?: () => void;
   /** Selector for what to focus on open; the first focusable element otherwise. */
   initialFocus?: string;
}

/** A modal dialog on a dimmed backdrop. Keys typed into it never reach the client's shortcuts. */
export function Dialog({ title, description, children, onClose, onSubmit, initialFocus }: DialogProps) {
   const dialogRef = useRef<HTMLFormElement>(null);
   const titleId = useId();
   const descriptionId = useId();

   useEffect(() => {
      const dialog = dialogRef.current;
      if (dialog) {
         const target = initialFocus ? dialog.querySelector<HTMLElement>(initialFocus) : null;
         (target ?? focusables(dialog)[0])?.focus();
      }

      // Capture phase, so the client's global shortcuts (Space = play/pause) never see keys
      // typed into the dialog. Default actions (moving between radios, submitting) still run.
      const onKeydown = (e: KeyboardEvent) => {
         const dialog = dialogRef.current;
         if (!dialog) return;
         e.stopPropagation();

         if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
         } else if (e.key === 'Tab') {
            // Keep focus inside the dialog while it's open.
            const list = focusables(dialog);
            const index = list.indexOf(document.activeElement as HTMLElement);
            const next = e.shiftKey
               ? (index <= 0 ? list.length - 1 : index - 1)
               : (index === list.length - 1 ? 0 : index + 1);
            e.preventDefault();
            list[next]?.focus();
         }
      };

      document.addEventListener('keydown', onKeydown, true);
      return () => document.removeEventListener('keydown', onKeydown, true);
   }, [onClose]);

   return (
      <div
         className="mix-tools-backdrop"
         onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
         }}
      >
         <form
            ref={dialogRef}
            className="mix-tools-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            onSubmit={(e) => {
               e.preventDefault();
               onSubmit?.();
            }}
         >
            <h2 id={titleId} className="mix-tools-dialog-title">{title}</h2>
            <p id={descriptionId} className="mix-tools-dialog-text">{description}</p>
            {children}
         </form>
      </div>
   );
}

/**
 * Render a dialog in its own root on `<body>`: dialogs aren't tied to the action bar, which
 * Spotify re-renders. `close` unmounts it and puts focus back where it was.
 */
export function openDialog(render: (close: () => void) => ReactNode): void {
   const host = document.createElement('div');
   host.className = 'mix-tools-root';
   document.body.append(host);

   const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
   const close = () => {
      unmount(host);
      returnFocus?.focus({ preventScroll: true });
   };
   mount(host, render(close));
}

/** "Title — Artist, Artist", for track pickers. */
export function trackLabel(item: PlaylistItem): string {
   const artists = Array.isArray(item.artists)
      ? (item.artists as { name?: string }[]).map((artist) => artist.name).filter(Boolean).join(', ')
      : '';
   const name = item.name ?? item.uri;
   return artists ? `${name} — ${artists}` : name;
}

interface TrackPickerProps {
   label: string;
   items: PlaylistItem[];
   value: string;
   /** What choosing no particular track means, e.g. "Any track". */
   emptyLabel: string;
   /** A uid that can't be picked here, e.g. the one picked in a paired picker. */
   taken?: string;
   /** Number the options, for pickers where the position matters. */
   numbered?: boolean;
   onChange: (uid: string) => void;
}

export function TrackPicker({ label, items, value, emptyLabel, taken, numbered, onChange }: TrackPickerProps) {
   const id = useId();
   return (
      <div className="mix-tools-picker">
         <label htmlFor={id} className="mix-tools-picker-label">{label}</label>
         <select id={id} className="mix-tools-picker-select" value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">{emptyLabel}</option>
            {items.map((item, i) => (
               <option key={item.uid} value={item.uid} disabled={item.uid === taken}>
                  {numbered ? `${i + 1}. ${trackLabel(item)}` : trackLabel(item)}
               </option>
            ))}
         </select>
      </div>
   );
}
