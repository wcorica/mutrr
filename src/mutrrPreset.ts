// Called by settingsStore.ts before it reads or migrates anything.
// The server settings are written on every launch, so they always match
// the chosen server and src/config/mutrr.json; personal defaults are only written once.
import config from "./config/mutrr.json";

// The server in mutrr.json leaves call notes to Ollama on the same PC. Any other server
// writes them itself, behind the same key.
const fixedSettings = (serverUrl: string): Record<string, string> => {
  const notesUrl = serverUrl === config.serverUrl ? config.notesUrl : serverUrl;
  return {
    authenticationSkipped: "true",
    skipAuth: "true",
    finishSetupRetired: "true",
    upgradeProDismissed: "true",
    aiCTADismissed: "true",
    _providerSettingsMigrated: "1",
    telemetryEnabled: "false",
    cloudBackupEnabled: "false",
    // Dictation: the Mutrr server transcribes and tidies the text in one step.
    useLocalWhisper: "false",
    transcriptionMode: "self-hosted",
    cloudTranscriptionMode: "byok",
    remoteTranscriptionType: "openai-compatible",
    remoteTranscriptionUrl: serverUrl,
    remoteTranscriptionModel: config.dictationModel,
    useCleanupModel: "false",
    cleanupMode: "self-hosted",
    cleanupCloudMode: "byok",
    cleanupRemoteUrl: notesUrl,
    cleanupModel: config.notesModel,
    // Call recordings and uploaded files: exact words, in pieces.
    meetingUseLocalWhisper: "false",
    meetingTranscriptionMode: "self-hosted",
    meetingCloudTranscriptionMode: "byok",
    meetingRemoteTranscriptionType: "openai-compatible",
    meetingRemoteTranscriptionUrl: serverUrl,
    meetingRemoteTranscriptionModel: config.recordingModel,
    uploadUseLocalWhisper: "false",
    uploadTranscriptionMode: "self-hosted",
    uploadCloudTranscriptionMode: "byok",
    uploadRemoteTranscriptionUrl: serverUrl,
    uploadRemoteTranscriptionModel: config.recordingModel,
    // Call notes.
    noteFormattingMode: "self-hosted",
    noteFormattingCloudMode: "byok",
    noteFormattingRemoteUrl: notesUrl,
    noteFormattingModel: config.notesModel,
  };
};

const FIRST_LAUNCH: Record<string, string> = {
  activationMode: "push",
};

export function applyMutrrPreset(serverUrl: string): void {
  for (const [key, value] of Object.entries(fixedSettings(serverUrl)))
    localStorage.setItem(key, value);
  for (const [key, value] of Object.entries(FIRST_LAUNCH)) {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }
}
