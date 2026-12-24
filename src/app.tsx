import { registerContextMenu } from './components/context-menu';
import { setupInjection } from './components/inject';
import { getContents } from './services/playlist';
import { getTrackData } from './services/audio-attributes';
import { getCurrentPlaylistUri } from './services/current-uri';
import { getMixStats } from './services/mix';
import { previewAutomix, previewNextTrack } from './services/actions';

import './assets/css/styles.scss';

async function main() {
   while (!Spicetify?.Platform?.History) {
      await new Promise((resolve) => setTimeout(resolve, 100));
   }

   setupInjection();
   registerContextMenu();

   // Debug helpers for the BPM/key-correctness verification step (see TECHNICAL.md).
   (window as typeof window & { mixTools?: Record<string, unknown> }).mixTools = {
      getCurrentPlaylistUri,
      getContents,
      getMixStats,
      getTrackData,
      previewAutomix,
      previewNextTrack,
   };
}

export default main;
