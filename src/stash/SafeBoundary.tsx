import * as React from "react";

// SKELETON-OWNED. Every route component and every patch of ours renders inside this boundary. Spike A-04: a render
// error in a component drawn through patch.after("App") blanks the whole of Stash; with this boundary the error is
// caught and nothing of ours is drawn FOR NOW: src/shell/mount.ts (SafeBoundary.caught) sets `failed` back to false
// (bounded) on the next navigation, resize or after a pause, so the children are drawn again. It never touches <body>:
// the theme stays; mount.ts hides the shell only for the shell's own boundary (prop `shell`).
export class SafeBoundary extends React.Component<{ children?: React.ReactNode; shell?: boolean }, { failed: boolean }> {
  /** Set by src/shell/mount.ts: told of every boundary that trips (it draws the boundary again later). */
  static caught?: (c: SafeBoundary) => void;
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[toasty] render failed", error); // hidden for now: drawn again later (mount.ts)
    SafeBoundary.caught?.(this);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
