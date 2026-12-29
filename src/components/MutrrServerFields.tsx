import type { useMutrrServer } from "../hooks/useMutrrServer";
import { Input } from "./ui/input";

export default function MutrrServerFields({
  server,
  autoFocus = false,
}: {
  server: ReturnType<typeof useMutrrServer>;
  autoFocus?: boolean;
}) {
  const { problem, problemText } = server;
  const describedBy = problem ? "mutrr-server-problem" : undefined;
  return (
    <>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Server address
        <Input
          dir="ltr"
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          placeholder="100.64.0.1:8080"
          value={server.address}
          onChange={(event) => server.setAddress(event.target.value)}
          aria-invalid={problem === "address" || problem === "insecure" || problem === "server"}
          aria-describedby={describedBy}
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Mutrr key
        <Input
          dir="ltr"
          type="password"
          autoComplete="off"
          value={server.key}
          onChange={(event) => server.setKey(event.target.value)}
          aria-invalid={problem === "key"}
          aria-describedby={describedBy}
        />
      </label>
      {problemText && (
        <p id="mutrr-server-problem" role="alert" className="text-sm text-danger">
          {problemText}
        </p>
      )}
    </>
  );
}
