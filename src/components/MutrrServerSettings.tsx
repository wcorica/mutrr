import { useState } from "react";
import { useMutrrServer } from "../hooks/useMutrrServer";
import MutrrServerFields from "./MutrrServerFields";
import { Button } from "./ui/button";
import { SettingsPanel, SettingsPanelRow, SettingsRow } from "./ui/SettingsSection";

export default function MutrrServerSettings() {
  const [open, setOpen] = useState(false);
  const [current] = useState(() => window.electronAPI?.mutrrServerUrl ?? "");
  return (
    <SettingsPanel>
      <SettingsPanelRow>
        <SettingsRow
          label="Mutrr server"
          description={<span className="block break-all">{current.replace(/\/v1$/, "")}</span>}
        >
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Cancel" : "Change"}
          </Button>
        </SettingsRow>
      </SettingsPanelRow>
      {open && (
        <SettingsPanelRow>
          <ServerForm onSaved={() => setOpen(false)} />
        </SettingsPanelRow>
      )}
    </SettingsPanel>
  );
}

function ServerForm({ onSaved }: { onSaved: () => void }) {
  const server = useMutrrServer();
  return (
    <form
      className="flex flex-col gap-4 py-2"
      onSubmit={(event) => {
        event.preventDefault();
        void server.connect({ onSaved });
      }}
    >
      <MutrrServerFields server={server} autoFocus />
      <p className="text-xs text-secondary">Mutrr restarts to switch servers.</p>
      <Button type="submit" size="sm" className="self-start" disabled={!server.ready}>
        {server.busy ? "Checking…" : "Save"}
      </Button>
    </form>
  );
}
