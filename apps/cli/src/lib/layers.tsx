import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { KeyEvent } from "@opentui/core";
import { useKeyboard, useRenderer } from "@opentui/react";

// A keyboard-routing "z-index" for the terminal. Terminals give us no notion of
// what's on top of what, so we build one: layers register themselves (topmost =
// most recently registered) and a single useKeyboard dispatches each key to the
// topmost layer first, falling through layer by layer — and finally to the
// provider default — until one claims it (returns true). That's what lets Ctrl+C
// and Escape do the right thing depending on what's currently in front.
//
// A handler returns true to claim the key (stop routing) or false to pass it on.
export type LayerHandler = (key: KeyEvent) => boolean;

interface LayerContextValue {
  registerLayer: (id: string, onKey: LayerHandler) => void;
  unregisterLayer: (id: string) => void;
  // The id of the topmost layer, or undefined if none. Reactive — read it in
  // render (e.g. for focus rings) and the component repaints when it changes.
  getTopLayer: () => string | undefined;
}

const LayerContext = createContext<LayerContextValue | null>(null);

export function useLayers(): LayerContextValue {
  const ctx = useContext(LayerContext);
  if (!ctx) throw new Error("useLayers must be used within a <LayerProvider>");
  return ctx;
}

export function LayerProvider({ children }: { children: ReactNode }) {
  const renderer = useRenderer();
  // The Map is the source of truth for dispatch — read live, no re-render needed
  // (IDs can't duplicate). `topLayer` mirrors the top id into state so consumers
  // that show/hide UI on it (focus rings) repaint when the stack changes.
  const layers = useRef(new Map<string, LayerHandler>());
  const [topLayer, setTopLayer] = useState<string | undefined>(undefined);

  const syncTop = useCallback(() => {
    let top: string | undefined;
    for (const id of layers.current.keys()) top = id; // last entry is topmost
    setTopLayer(top);
  }, []);

  const registerLayer = useCallback(
    (id: string, onKey: LayerHandler) => {
      layers.current.set(id, onKey);
      syncTop();
    },
    [syncTop],
  );

  const unregisterLayer = useCallback(
    (id: string) => {
      layers.current.delete(id);
      syncTop();
    },
    [syncTop],
  );

  const getTopLayer = useCallback(() => topLayer, [topLayer]);

  useKeyboard((key) => {
    // Topmost-first; the first layer to claim the key wins.
    const ids = [...layers.current.keys()];
    for (let i = ids.length - 1; i >= 0; i--) {
      if (layers.current.get(ids[i]!)?.(key)) {
        key.preventDefault();
        return;
      }
    }
    // Default: nobody claimed it. Ctrl+C quits. destroy() restores the terminal,
    // then we exit explicitly — background pollers keep the event loop alive, so
    // destroy() alone would leave a half-dead process (same as the /exit command
    // and index.tsx's crash handler).
    if (key.ctrl && key.name === "c") {
      key.preventDefault();
      if (!renderer.isDestroyed) renderer.destroy();
      process.exit(0);
    }
  });

  const value = useMemo(
    () => ({ registerLayer, unregisterLayer, getTopLayer }),
    [registerLayer, unregisterLayer, getTopLayer],
  );
  return <LayerContext.Provider value={value}>{children}</LayerContext.Provider>;
}

// Register a layer for the lifetime of the calling component (mount → unmount).
// The handler lives in a ref so the latest closure runs without re-registering
// every render.
export function useLayer(id: string, onKey: LayerHandler) {
  const { registerLayer, unregisterLayer } = useLayers();
  const handlerRef = useRef(onKey);
  handlerRef.current = onKey;
  useEffect(() => {
    registerLayer(id, (key) => handlerRef.current(key));
    return () => unregisterLayer(id);
  }, [id, registerLayer, unregisterLayer]);
}
