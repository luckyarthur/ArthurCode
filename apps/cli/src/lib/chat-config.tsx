import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { z } from "zod";
import { DEFAULT_MODEL_ID } from "@arthurcode/ai/models";
import { DEFAULT_MODE_ID, modes } from "@arthurcode/ai/modes";

// Per-session chat settings that outlive any one screen — currently just which
// model a turn runs on. Held here (not in a screen) so the /model dialog, the
// chat screen, and Home all read and write the same value.
//
// Two ways to read it, deliberately:
//   - `modelId` — reactive state, for rendering (the text area's model label,
//     the dialog's current selection).
//   - `getModelId()` — reads a ref, for *submit time*. The chat transport is
//     constructed once per session, so a value captured in its closure would
//     freeze at whatever the model was on mount; going through the ref means a
//     turn always sends the model that's selected right now.

// What a message is sent under: the model and mode selected when Enter was
// pressed. It travels with the message — through /sessions/new's router state
// to the chat screen, and onto the message itself — and the whole turn runs on
// it, every request of its tool loop included. So Tab or /model pressed while a
// reply is coming applies to the next message, not the rest of this one.
export const turnConfigSchema = z.object({
  modelId: z.string(),
  modeId: z.string(),
});
export type TurnConfig = z.infer<typeof turnConfigSchema>;

export interface ChatConfigValue {
  modelId: string;
  setModelId: (modelId: string) => void;
  // Which mode the agent runs in — it decides the tool set, so it travels with
  // every turn exactly like modelId does.
  modeId: string;
  setModeId: (modeId: string) => void;
  getModeId: () => string;
  // Step to the next mode in the registry, wrapping — what Tab does in the input.
  cycleMode: () => void;
  // Current model id, read through a ref — never stale, safe inside callbacks
  // that were created on an earlier render.
  getModelId: () => string;
  // Both, as of now — what a message being sent right now is sent under.
  snapshot: () => TurnConfig;
}

const ChatConfigContext = createContext<ChatConfigValue | null>(null);

export function useChatConfig(): ChatConfigValue {
  const ctx = useContext(ChatConfigContext);
  if (!ctx) {
    throw new Error("useChatConfig must be used within a <ChatConfigProvider>");
  }
  return ctx;
}

export function ChatConfigProvider({
  initialModelId = DEFAULT_MODEL_ID,
  initialModeId = DEFAULT_MODE_ID,
  children,
}: {
  // Starting model; defaults to the registry default. Overridable for tests.
  initialModelId?: string;
  initialModeId?: string;
  children: ReactNode;
}) {
  const [modelId, setModelIdState] = useState(initialModelId);
  // Mirrors the state so getModelId() never reads a stale closure.
  const modelIdRef = useRef(modelId);

  const setModelId = useCallback((next: string) => {
    modelIdRef.current = next; // update first: the ref is the submit-time source
    setModelIdState(next);
  }, []);

  const getModelId = useCallback(() => modelIdRef.current, []);

  const [modeId, setModeIdState] = useState(initialModeId);
  const modeIdRef = useRef(modeId);
  const setModeId = useCallback((next: string) => {
    modeIdRef.current = next;
    setModeIdState(next);
  }, []);
  const getModeId = useCallback(() => modeIdRef.current, []);
  const cycleMode = useCallback(() => {
    const at = modes.findIndex((mode) => mode.id === modeIdRef.current);
    const next = modes[(at + 1) % modes.length];
    if (next) setModeId(next.id);
  }, [setModeId]);

  const snapshot = useCallback(
    () => ({ modelId: modelIdRef.current, modeId: modeIdRef.current }),
    [],
  );

  const value = useMemo<ChatConfigValue>(
    () => ({
      modelId,
      setModelId,
      getModelId,
      modeId,
      setModeId,
      getModeId,
      cycleMode,
      snapshot,
    }),
    [
      modelId,
      setModelId,
      getModelId,
      modeId,
      setModeId,
      getModeId,
      cycleMode,
      snapshot,
    ],
  );

  return (
    <ChatConfigContext.Provider value={value}>
      {children}
    </ChatConfigContext.Provider>
  );
}
