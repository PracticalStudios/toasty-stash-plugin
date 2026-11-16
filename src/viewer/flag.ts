/**
 * IV-18: the ONE switch between the plugin's own image viewer and Stash's lightbox for the cards of Home and the Feed.
 * true: a gallery card opens the plugin's viewer (src/viewer). false: every opener behaves as it did before IV-18 (Stash's
 * lightbox through PluginApi.hooks.useGalleryLightbox, and "Details" on a gallery to Stash's own page). One line to revert.
 * No other switch, no setting.
 */
export const USE_PLUGIN_VIEWER = true;

/**
 * Where every "go to the gallery" link leads (Home's and the Feed's "Details" on a gallery, the viewer's gallery chip): false = Stash's
 * OWN gallery page (/galleries/<id>), because the plugin's gallery page (src/screens/Gallery.tsx) is not built yet and shows a blank
 * page. The gallery-page piece flips this to true. With false nothing links to the plugin's gallery route.
 */
export const PLUGIN_GALLERY_PAGE = false;
