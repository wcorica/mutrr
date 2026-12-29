# Mutrr

Self-hosted dictation and call notes for Windows. A fork of OpenWhispr 1.12.8 (commit `58b4c8a`): Electron, React, TypeScript, Vite. OpenWhispr's own developer guide is `CLAUDE.md` at that commit.

## Rules that must hold

- The app connects only to this PC, the chosen server (`src/helpers/mutrrServer.js`) and the hosts in `src/config/mutrr.json`. `src/helpers/mutrrNetworkGuard.js` enforces it, with tests in `test/helpers/mutrrNetworkGuard.test.js`.
- Server settings are written on every launch by `src/mutrrPreset.ts`. Fixed limits are in `src/helpers/mutrrDevicePolicy.js`.
- The server never stores or logs audio or text.
- Keep the names `X-Sayso-Key`, `SAYSO_API_KEY`, `sayso`, `sayso-raw` and `sayso-cleanup`. Existing installs depend on them.
- Keep the OpenWhispr copyright line in `LICENSE`.
- Never commit `.env`, recordings, transcripts or `*.personal.txt`.

## Where things are

- `src/components/MutrrSetup.tsx`: first-run screen. `MutrrServerSettings.tsx`: the same address and key in Settings
- `src/helpers/mutrrLockListener.js`, `resources/mutrr-lock-listener.cs`: Space to go hands-free, Esc to cancel
- `src/helpers/meetingDetectionEngine.js`: starting call recordings automatically
- `server/`: speech server, run with Docker

## Checks

- `npm run typecheck`, then `npm test`. Ten tests that came from OpenWhispr fail on Windows and are not caused by Mutrr.
- `python -m pytest server/tests` needs ffmpeg but no GPU.
