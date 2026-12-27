import { getCurrentPlaylistUri } from '../services/current-uri';
import { isMixEnabled } from '../services/mix';
import { isOwned } from '../services/playlist';
import { openNextTrackDialog } from './next-track-dialog';

/**
 * The playlist a right-clicked row belongs to. Current clients call the menu callbacks with
 * only `(uris, uids)`, without a context uri, so fall back to the playlist page being viewed.
 */
function playlistOf(contextUri?: string): string | null {
   return contextUri?.startsWith('spotify:playlist:') ? contextUri : getCurrentPlaylistUri();
}

/**
 * Add "Find next track" to the right-click menu of a single track in a mixed playlist the
 * user owns. Only the sub menu is registered; its items aren't, per Spicetify.
 */
export function registerContextMenu(): void {
   /** Last known answer per playlist: whether it's the user's own and has mix on. */
   const ownMixes = new Map<string, boolean>();

   /**
    * `shouldAdd` has to answer synchronously but playlist metadata is async, so it uses the
    * last known answer (hidden until there is one) and looks again each time, as mix can be
    * toggled. Registering again redraws an open menu; only done on a change, or it would loop.
    */
   const refresh = async (playlist: string): Promise<void> => {
      const [owned, mixed] = await Promise.all([isOwned(playlist), isMixEnabled(playlist)]);
      const allowed = owned && mixed;
      const changed = allowed !== (ownMixes.get(playlist) ?? false);
      ownMixes.set(playlist, allowed);
      if (changed) menu.register();
   };

   const shouldAdd = (uris: string[], uids?: string[], contextUri?: string): boolean => {
      if (uris.length !== 1 || !uris[0].startsWith('spotify:track:') || uids?.length !== 1) return false;
      const playlist = playlistOf(contextUri);
      if (!playlist) return false;
      void refresh(playlist);
      return ownMixes.get(playlist) ?? false;
   };

   const item = (name: string, mode: 'below' | 'playlist') => new Spicetify.ContextMenu.Item(
      name,
      (_uris, uids, contextUri) => {
         const playlist = playlistOf(contextUri);
         if (uids?.[0] && playlist) void openNextTrackDialog(playlist, uids[0], mode);
      },
   );

   const menu = new Spicetify.ContextMenu.SubMenu('Find next track', [
      item('Pick from below', 'below'),
      item('Pick from playlist…', 'playlist'),
   ], shouldAdd);
   menu.register();
}
