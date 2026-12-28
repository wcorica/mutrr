const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// WindowManager pulls in electron and its sibling managers at require time; only
// the pieces the push-to-talk state machine touches need to behave.
const originalLoad = Module._load;
Module._load = function loadWindowManagerWithStubs(request, parent, isMain) {
  if (request === "electron") {
    return {
      app: { on: () => undefined },
      screen: { on: () => undefined, getPrimaryDisplay: () => ({}) },
      BrowserWindow: class {},
      Menu: {},
      shell: {},
      dialog: {},
    };
  }
  if (request === "./debugLogger") {
    return { warn: () => undefined, debug: () => undefined, log: () => undefined };
  }
  if (request === "./hotkeyManager") {
    const FakeHotkeyManager = class {};
    FakeHotkeyManager.isGlobeLikeHotkey = () => false;
    return FakeHotkeyManager;
  }
  if (request === "./dragManager") return class {};
  if (request === "./menuManager") return {};
  if (request === "./devServerManager") {
    return {
      DEV_SERVER_PORT: 5173,
      DEV_SERVER_URL: "http://localhost:5173",
      getAppFilePath: () => ({ path: "/app/index.html", query: {} }),
      waitForDevServer: async () => undefined,
    };
  }
  if (request === "./dockManager") return {};
  if (request === "./i18nMain") return { i18nMain: { t: (key) => key } };
  if (request === "./windowConfig") {
    return {
      MAIN_WINDOW_CONFIG: {},
      CONTROL_PANEL_CONFIG: {},
      NOTIFICATION_WINDOW_CONFIG: {},
      WINDOW_SIZES: { BASE: { width: 96, height: 96 } },
      ONBOARDING_WINDOW_SIZES: { COMPACT: {}, EXPANDED: {} },
      WindowPositionUtil: {
        setupAlwaysOnTop: () => undefined,
        clampToWorkArea: (b) => b,
        getMainWindowPosition: () => ({ x: 0, y: 0 }),
        getNotificationPosition: () => ({ x: 0, y: 0 }),
      },
      fitAssistantWindowToWorkArea: (s) => s,
      fitAssistantContentWindowToWorkArea: (h) => ({ width: 466, height: h }),
      fitDictationErrorWindowToWorkArea: (s) => s,
      fitDictationErrorContentWindowToWorkArea: (h) => ({ width: 466, height: h }),
      resolveHorizontalWindowDirection: () => "right",
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const WindowManager = require("../../src/helpers/windowManager");
Module._load = originalLoad;

// Returns the manager plus the channels it pushed to the renderer, in order.
function makeManager() {
  const sent = [];
  const manager = new WindowManager();
  const hotkeyEvents = [];
  manager.hotkeyManager = {
    isInListeningMode: () => false,
    getSlotHotkeys: () => [],
    logHotkeyEvent: (...args) => hotkeyEvents.push(args),
  };
  // Before mainWindow is attached, so its own teardown sends stay out of `sent`.
  manager.setOnboardingActive(false);
  manager.mainWindow = {
    isDestroyed: () => false,
    webContents: { send: (channel, payload) => sent.push({ channel, payload }) },
  };
  manager.showDictationPanel = () => undefined;
  manager.isDictationProcessing = () => false;
  const hides = [];
  manager.hideDictationPanel = () => hides.push(true);
  return {
    manager,
    sent,
    hides,
    hotkeyEvents,
    channels: () => sent.map((entry) => entry.channel),
  };
}

function startPush(t) {
  const harness = makeManager();
  harness.manager.startWindowsPushToTalk("Control+Space");
  t.mock.timers.tick(150); // MIN_HOLD_DURATION_MS — recording actually begins
  assert.deepEqual(harness.channels(), ["prepare-dictation", "start-dictation"]);
  return harness;
}


const STARTED = ["prepare-dictation", "start-dictation"];
const STOPPED = [...STARTED, "stop-dictation"];
const KEY = "Control+Space";

function startLocked(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => t.mock.timers.reset());
  const harness = startPush(t);
  assert.equal(harness.manager.lockWindowsPushToTalk(KEY), true);
  harness.manager.handleWindowsPushKeyUp(KEY);
  assert.deepEqual(harness.channels(), STARTED, "letting go keeps recording");
  return harness;
}

test("Space locks: recording goes on after release and ends when the next press is released", (t) => {
  const { manager, channels } = startLocked(t);
  t.mock.timers.tick(320_000); // past the 5-minute limit of a held key
  assert.deepEqual(channels(), STARTED);
  manager.startWindowsPushToTalk(KEY);
  assert.deepEqual(channels(), STARTED, "keys are still down, so nothing is pasted yet");
  manager.handleWindowsPushKeyUp(KEY);
  assert.deepEqual(channels(), STOPPED);
  assert.equal(manager.winPushState, null);
});

test("Space tapped before recording begins still locks", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => t.mock.timers.reset());
  const { manager, channels } = makeManager();
  manager.startWindowsPushToTalk(KEY);
  t.mock.timers.tick(50);
  manager.lockWindowsPushToTalk(KEY);
  manager.handleWindowsPushKeyUp(KEY);
  t.mock.timers.tick(100);
  assert.deepEqual(channels(), STARTED);
});

test("a locked recording stops itself before the server's 10-minute limit, as a normal release", (t) => {
  const { channels } = startLocked(t);
  t.mock.timers.tick(9.5 * 60 * 1000);
  assert.deepEqual(channels(), STOPPED);
});

test("cancelling a locked recording drops the lock, so the next hold starts fresh", (t) => {
  const { manager, channels } = startLocked(t);
  manager.setDictationLifecycleState("recording");
  manager.setDictationLifecycleState("idle");
  assert.equal(manager.winPushState, null);
  manager.startWindowsPushToTalk(KEY);
  t.mock.timers.tick(150);
  manager.handleWindowsPushKeyUp(KEY);
  assert.deepEqual(channels(), [...STARTED, ...STOPPED]);
});

test("Space with nothing recording does nothing", () => {
  const { manager, channels } = makeManager();
  assert.equal(manager.lockWindowsPushToTalk(KEY), false);
  assert.deepEqual(channels(), []);
});
