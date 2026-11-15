import * as React from "react";

// SKELETON-OWNED. Every route component and every patch of ours renders inside this boundary. Spike A-04: a render
// error in a component drawn through patch.after("App") blanks the whole of Stash; with this boundary the error is
// caught, `toasty-active` is removed from <body> (Stash's top bar returns) and nothing of ours is drawn.
export class SafeBoundary extends React.Component<{ children?: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    try {
      document.body.classList.remove("toasty-active");
      document.body.classList.add("toasty-theme-off"); // the theme goes too (THEME_OFF_CLASS in src/shell/mount.ts)
    } catch {
      /* ignore */
    }
    console.error("[toasty] render failed; Stash continues", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
