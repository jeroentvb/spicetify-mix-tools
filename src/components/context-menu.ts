import { getCurrentPlaylistUri } from '../services/current-uri';
import { openNextTrackDialog } from './next-track-dialog';

/**
 * The playlist a right-clicked row belongs to. Current clients call the menu callbacks with
 * only `(uris, uids)`, without a context uri, so fall back to the playlist page being viewed.
 */
function playlistOf(contextUri?: string): string | null {
   return contextUri?.startsWith('spotify:playlist:') ? contextUri : getCurrentPlaylistUri();
}

/**
 * Add "Find next track" to the right-click menu of a single track in a playlist. Only the
 * sub menu is registered; its items aren't, per Spicetify.
 */
export function registerContextMenu(): void {
   const shouldAdd = (uris: string[], uids?: string[], contextUri?: string): boolean =>
      uris.length === 1 && uris[0].startsWith('spotify:track:') && uids?.length === 1 && playlistOf(contextUri) !== null;

   const item = (name: string, mode: 'below' | 'playlist') => new Spicetify.ContextMenu.Item(
      name,
      (_uris, uids, contextUri) => {
         const playlist = playlistOf(contextUri);
         if (uids?.[0] && playlist) void openNextTrackDialog(playlist, uids[0], mode);
      },
   );

   new Spicetify.ContextMenu.SubMenu('Find next track', [
      item('Pick from below', 'below'),
      item('Pick from playlist…', 'playlist'),
   ], shouldAdd).register();
}
