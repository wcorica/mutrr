import { useState, type FormEvent } from "react";
import { CompactOnboardingFrame } from "./onboarding/OnboardingShell";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { useSettingsStore, type SelfHostedSttSurface } from "../stores/settingsStore";

const KEY_HEADER = "X-Sayso-Key";
const SURFACES: SelfHostedSttSurface[] = ["dictation", "upload", "meeting"];

const PROBLEMS = {
  key: "That key wasn't accepted. Check that you copied all of it.",
  server: "Can't reach the Mutrr server. Check that it's running, then try again.",
  microphone:
    "Windows isn't letting Mutrr use the microphone. Turn it on under Settings > Privacy & security > Microphone, then try again.",
} as const;

export default function MutrrSetup({ onComplete }: { onComplete: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null);

  const start = async (event: FormEvent) => {
    event.preventDefault();
    const value = key.trim();
    if (!value || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = (await window.electronAPI?.mutrrTestKey?.(value)) ?? "server";
      if (result !== "ok") return setProblem(result);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch {
        return setProblem("microphone");
      }
      for (const surface of SURFACES) {
        useSettingsStore.getState().setSelfHostedSttHeaders(surface, [{ name: KEY_HEADER, value }]);
      }
      onComplete();
    } finally {
      setBusy(false);
    }
  };

  return (
    <CompactOnboardingFrame showLegalNotice={false}>
      <form onSubmit={start} className="flex flex-1 flex-col gap-5 px-10 pt-48 pb-8">
        <div className="text-center">
          <h1 className="text-xl font-semibold">Welcome to Mutrr</h1>
          <p className="mt-2 text-sm text-[var(--onboarding-text-secondary)]">
            Your voice goes only to your own Mutrr server.
          </p>
        </div>
        <label className="flex flex-col gap-2 text-sm font-medium">
          Mutrr key
          <Input
            type="password"
            autoFocus
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            aria-invalid={problem === "key"}
            aria-describedby={problem ? "mutrr-setup-problem" : undefined}
          />
        </label>
        {problem && (
          <p id="mutrr-setup-problem" role="alert" className="text-sm text-danger">
            {PROBLEMS[problem]}
          </p>
        )}
        <ul className="flex flex-col gap-1.5 text-sm text-[var(--onboarding-text-secondary)]">
          <li>
            <b>Hold Ctrl + Windows</b> and talk. Let go to type it.
          </li>
          <li>
            <b>Tap Space while holding</b> to keep recording hands-free.
          </li>
          <li>
            <b>Press Ctrl + Windows again</b> to finish. Esc cancels.
          </li>
        </ul>
        <Button type="submit" disabled={!key.trim() || busy} className="mt-auto w-full">
          {busy ? "Checking…" : "Start using Mutrr"}
        </Button>
      </form>
    </CompactOnboardingFrame>
  );
}
