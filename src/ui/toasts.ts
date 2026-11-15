// UI-03: the one toast host. A later show() replaces the shown toast; dismiss() hides it but keeps the last toast
// in the state, so the toast can finish its leaving motion. The host is a small store: a shell (SH-INT) mounts the
// toast with useToastHost() and <Toast> from ./Toast.tsx. Nothing here draws.
import * as React from "react";
import type { ToastHost, ToastRequest } from "./props";

export interface ToastHostState {
  /** The last toast requested; null before the first show. Kept after dismiss() for the leaving motion. */
  readonly current: ToastRequest | null;
  readonly shown: boolean;
  /** Counts every show(); the mounted toast is keyed by it, so a replacing toast starts a fresh timer. */
  readonly serial: number;
}

/** ToastHost plus the store methods the shell needs. */
export interface ToastHostStore extends ToastHost {
  getState(): ToastHostState;
  subscribe(listener: () => void): () => void;
}

export function createToastHost(): ToastHostStore {
  let state: ToastHostState = { current: null, shown: false, serial: 0 };
  const listeners = new Set<() => void>();
  const set = (next: ToastHostState): void => {
    state = next;
    listeners.forEach((l) => l());
  };
  return {
    show(t: ToastRequest): void {
      set({ current: t, shown: true, serial: state.serial + 1 });
    },
    dismiss(): void {
      if (state.shown) set({ ...state, shown: false });
    },
    getState(): ToastHostState {
      return state;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** React hook: the host's state, re-rendered on every change. */
export function useToastHost(host: ToastHostStore): ToastHostState {
  const [s, setS] = React.useState<ToastHostState>(() => host.getState());
  React.useEffect(() => {
    setS(host.getState());
    return host.subscribe(() => setS(host.getState()));
  }, [host]);
  return s;
}
