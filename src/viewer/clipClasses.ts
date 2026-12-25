/** The class names of a video card's page (Clip.tsx draws them; the zoom controller and the pager's wheel find a clip by them): one place, so a rename cannot go unseen. */
export const CLIP_CLASS = "ts-iv8__clip";
export const CLIP_VIDEO_CLASS = "ts-iv8__video";
/** A selector matching a clip's markup (the class constants as a selector). */
export const CLIP_SELECTOR = "." + CLIP_CLASS + ", ." + CLIP_VIDEO_CLASS;
