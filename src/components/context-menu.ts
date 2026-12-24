import { openNextTrackDialog } from './next-track-dialog';

/**
 * Add "Find next track" to the right-click menu of a single track in a playlist. Only the
 * sub menu is registered; its items aren't, per Spicetify.
 */
export function registerContextMenu(): void {
   const shouldAdd = (uris: string[], uids?: string[], contextUri?: string): boolean =>
      uris.length === 1 && uids?.length === 1 && !!contextUri?.startsWith('spotify:playlist:');

   const item = (name: string, mode: 'below' | 'playlist') => new Spicetify.ContextMenu.Item(
      name,
      (_uris, uids, contextUri) => {
         if (uids?.[0] && contextUri) void openNextTrackDialog(contextUri, uids[0], mode);
      },
   );

   new Spicetify.ContextMenu.SubMenu('Find next track', [
      item('Pick from below', 'below'),
      item('Pick from playlist…', 'playlist'),
   ], shouldAdd).register();
}
