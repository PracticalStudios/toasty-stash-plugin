// The Saved screen (owner 2026-11-19: Watch later and playlists, as in the Android app). The build registers both routes and builds
// dist/app/screens/saved.js: the list of playlists at /plugins/toasty/saved and one playlist at /plugins/toasty/saved/:id.
import * as React from "react";
import { useParams } from "react-router-dom";
import SavedPage from "../saved/SavedPage";
import PlaylistPage from "../saved/PlaylistPage";

export default function Saved(): React.ReactElement {
  const { id } = useParams<{ id?: string }>();
  return id ? <PlaylistPage key={id} listId={id} /> : <SavedPage />;
}
export const routes = ["/plugins/toasty/saved", "/plugins/toasty/saved/:id"];
