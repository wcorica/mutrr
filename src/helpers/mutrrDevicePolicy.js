// The fixed rules every Mutrr install follows, in the shape managedDevicePolicy.js
// reads from company-managed PCs: speech and text go to the configured Mutrr server only.
const policy = {
  version: 1,
  transcription: {
    allowedModes: ["self-hosted"],
    allowedByokProviders: [],
    allowedEnterpriseProviders: [],
  },
  llm: { allowedModes: ["self-hosted"], allowedByokProviders: [], allowedEnterpriseProviders: [] },
  features: {
    agentEnabled: false,
    webSearchEnabled: false,
    screenContextEnabled: false,
    connectorsEnabled: false,
    desktopControlEnabled: false,
    apiAccessEnabled: false,
    meetingRecordingEnabled: true,
    audioUploadEnabled: true,
  },
  sharing: { externalLinkSharing: "disabled" },
  dataRetention: {
    audioRetentionMaxDays: null,
    localHistoryMode: "user_choice",
    cloudBackupAllowed: false,
  },
  requiredLocalModels: [],
  minAppVersion: null,
  updates: { mode: "it_managed" },
};

const readMutrrDeviceValues = async () => ({
  Policy: JSON.stringify(policy),
  RequireSignIn: false,
  SelfHostedOnly: true,
});

module.exports = { readMutrrDeviceValues };
