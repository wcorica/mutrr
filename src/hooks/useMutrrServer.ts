import { useState } from "react";
import {
  useSettingsStore,
  waitForSecretPublication,
  type SelfHostedSttSurface,
} from "../stores/settingsStore";
import { getPlatform } from "../utils/platform";

const KEY_HEADER = "X-Sayso-Key";
const SURFACES: SelfHostedSttSurface[] = ["dictation", "upload", "meeting"];
const SECRETS = ["selfHostedSttHeaders", "cleanupCustomApiKey", "noteFormattingCustomApiKey"];

const PROBLEMS = {
  address: "That address doesn't look right. It should look like 100.64.0.1:8080.",
  insecure: "Use https:// for a server on the public internet, so nobody can read your key.",
  key: "That key wasn't accepted. Check that you copied all of it.",
  server:
    "Can't reach a Mutrr server at that address. Check the address and that the server is running, then try again.",
  microphone:
    getPlatform() === "darwin"
      ? "Your Mac isn't letting Mutrr use the microphone. Turn it on under System Settings > Privacy & Security > Microphone, then try again."
      : "Windows isn't letting Mutrr use the microphone. Turn it on under Settings > Privacy & security > Microphone, then try again.",
  accessibility:
    "Mutrr needs permission to type for you. Turn it on under System Settings > Privacy & Security > Accessibility, then try again.",
  save: "Mutrr couldn't save that. Try again.",
} as const;

export type MutrrServerProblem = keyof typeof PROBLEMS;

const currentAddress = () =>
  (window.electronAPI?.mutrrServerUrl ?? "").replace(/^http:\/\//, "").replace(/\/v1$/, "");

/** The server address and key, as typed, checked and saved by setup and Settings. */
export function useMutrrServer(startAddress?: string) {
  const [address, setAddress] = useState(() => startAddress ?? currentAddress());
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MutrrServerProblem | null>(null);

  /** `beforeSave` may stop the save by returning a problem. `onSaved` runs before any restart. */
  const connect = async ({
    beforeSave,
    onSaved,
  }: {
    beforeSave?: () => Promise<MutrrServerProblem | null>;
    onSaved: () => void;
  }) => {
    const value = key.trim();
    const api = window.electronAPI;
    if (!value || !address.trim() || busy || !api?.mutrrConnect) return;
    setBusy(true);
    setProblem(null);
    try {
      const { result, restart } = await api.mutrrConnect(address, value);
      if (result !== "ok") return setProblem(result);
      const stopped = await beforeSave?.();
      if (stopped) return setProblem(stopped);
      // The key goes first, so an old key is never sent to a new server.
      const store = useSettingsStore.getState();
      for (const surface of SURFACES) {
        store.setSelfHostedSttHeaders(surface, [{ name: KEY_HEADER, value }]);
      }
      store.setCleanupCustomApiKey(value);
      store.setNoteFormattingCustomApiKey(value);
      await Promise.all(SECRETS.map(waitForSecretPublication));
      if (restart) await api.mutrrSaveServer?.(address);
      onSaved();
      if (restart) await api.relaunchApp?.();
    } catch {
      setProblem("save");
    } finally {
      setBusy(false);
    }
  };

  return {
    address,
    setAddress,
    key,
    setKey,
    busy,
    ready: !busy && !!key.trim() && !!address.trim(),
    problem,
    problemText: problem && PROBLEMS[problem],
    connect,
  };
}
