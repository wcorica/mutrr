import { useMutrrServer } from "../hooks/useMutrrServer";
import MutrrServerFields from "./MutrrServerFields";
import logo from "../assets/logo.svg";
import { Button } from "./ui/button";
import { getPlatform } from "../utils/platform";

const isMac = getPlatform() === "darwin";
const TALK_KEY = isMac ? "🌐 (Fn)" : "Ctrl + Windows";

const checkMicrophone = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return null;
  } catch {
    return "microphone" as const;
  }
};

// macOS only lets an app type into other apps once it is allowed under Accessibility.
const checkPermissions = async () => {
  const problem = await checkMicrophone();
  if (problem || !isMac) return problem;
  const api = window.electronAPI;
  if (await api?.checkAccessibilityPermission?.(true)) return null;
  await api?.promptAccessibilityPermission?.();
  return "accessibility" as const;
};

export default function MutrrSetup({ onComplete }: { onComplete: () => void }) {
  const server = useMutrrServer("");

  return (
    <main className="flex min-h-screen flex-col items-center bg-surface-primary text-primary">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void server.connect({ beforeSave: checkPermissions, onSaved: onComplete });
        }}
        className="flex w-full max-w-[30rem] flex-1 flex-col gap-5 px-10 pt-14 pb-8"
      >
        <div className="text-center">
          <img src={logo} alt="" className="mx-auto mb-5 size-19" />
          <h1 className="text-xl font-semibold">Welcome to Mutrr</h1>
          <p className="mt-2 text-sm text-secondary">
            Your voice goes only to your own Mutrr server.
          </p>
        </div>
        <MutrrServerFields server={server} autoFocus />
        <ul className="flex flex-col gap-1.5 text-sm text-secondary">
          <li>
            <b>Hold {TALK_KEY}</b> and talk. Let go to type it.
          </li>
          {!isMac && (
            <>
              <li>
                <b>Tap Space while holding</b> to keep recording hands-free.
              </li>
              <li>
                <b>Press {TALK_KEY} again</b> to finish. Esc cancels.
              </li>
            </>
          )}
        </ul>
        <Button type="submit" disabled={!server.ready} className="mt-auto w-full">
          {server.busy ? "Checking…" : "Start using Mutrr"}
        </Button>
      </form>
    </main>
  );
}
