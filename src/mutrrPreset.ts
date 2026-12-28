// Called by settingsStore.ts before it reads or migrates anything.
// The server settings are written on every launch, so they always match
// src/config/mutrr.json; personal defaults are only written once.
import config from "./config/mutrr.json";

const FIXED: Record<string, string> = {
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
  remoteTranscriptionUrl: config.serverUrl,
  remoteTranscriptionModel: config.dictationModel,
  useCleanupModel: "false",
  cleanupMode: "self-hosted",
  cleanupCloudMode: "byok",
  cleanupRemoteUrl: config.notesUrl,
  cleanupModel: config.notesModel,
  // Call recordings and uploaded files: exact words, in pieces.
  meetingUseLocalWhisper: "false",
  meetingTranscriptionMode: "self-hosted",
  meetingCloudTranscriptionMode: "byok",
  meetingRemoteTranscriptionType: "openai-compatible",
  meetingRemoteTranscriptionUrl: config.serverUrl,
  meetingRemoteTranscriptionModel: config.recordingModel,
  uploadUseLocalWhisper: "false",
  uploadTranscriptionMode: "self-hosted",
  uploadCloudTranscriptionMode: "byok",
  uploadRemoteTranscriptionUrl: config.serverUrl,
  uploadRemoteTranscriptionModel: config.recordingModel,
  // Call notes.
  noteFormattingMode: "self-hosted",
  noteFormattingCloudMode: "byok",
  noteFormattingRemoteUrl: config.notesUrl,
  noteFormattingModel: config.notesModel,
};

const FIRST_LAUNCH: Record<string, string> = {
  activationMode: "push",
};

export function applyMutrrPreset(): void {
  for (const [key, value] of Object.entries(FIXED)) localStorage.setItem(key, value);
  for (const [key, value] of Object.entries(FIRST_LAUNCH)) {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }
}
