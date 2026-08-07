import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_MODEL_ID } from "@arthurcode/ai/models";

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

export interface ChatConfigValue {
  modelId: string;
  setModelId: (modelId: string) => void;
  // Current model id, read through a ref — never stale, safe inside callbacks
  // that were created on an earlier render.
  getModelId: () => string;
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
  children,
}: {
  // Starting model; defaults to the registry default. Overridable for tests.
  initialModelId?: string;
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

  const value = useMemo<ChatConfigValue>(
    () => ({ modelId, setModelId, getModelId }),
    [modelId, setModelId, getModelId],
  );

  return (
    <ChatConfigContext.Provider value={value}>
      {children}
    </ChatConfigContext.Provider>
  );
}
