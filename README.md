<p align="center">
  <img src="src/assets/logo.svg" alt="" width="96" />
</p>

<h1 align="center">Mutrr</h1>

<p align="center">Talk, and it types. Dictation and call notes that run on your own server.</p>

Hold two keys, say what you mean, and clean text appears at your cursor. Your voice goes to a server you run. The app refuses to connect anywhere else.

Mutrr is free and open source, made by [Clean Nutra](https://mutrr.ai) and based on [OpenWhispr](https://github.com/OpenWhispr/openwhispr).

## Status

- **Windows 10 and 11, 64-bit.** Mac, iPhone, iPad and Android are planned.
- **No signed installer yet.** For now you build the app yourself. Windows Smart App Control blocks unsigned builds, and there is no per-app exception.
- **Call recording is still being tested.** It can start by itself when a call begins and shows a notice while it records. Tell everyone on the call that you are recording.

## Using it

| Keys | What happens |
|---|---|
| Hold **Ctrl + Win** | Talk, then let go to type it |
| Tap **Space** while holding | Keep recording hands-free. Press **Ctrl + Win** again to finish |
| **Esc** | Cancel a hands-free recording |

## Set it up

You need a computer with an NVIDIA graphics card to be the server. It can be the same PC.

1. **Start the server.** Follow [server/README.md](server/README.md). It creates your access key.
2. **Point the app at it.** Edit [src/config/mutrr.json](src/config/mutrr.json). The defaults work when the server is on the same PC. These addresses are built into the app, and they are the only ones it will connect to.
3. **Build the app** on Windows with [Node.js 24](https://nodejs.org):

   ```powershell
   npm ci
   npm run build:win
   ```

   The build downloads some helper programs. The installer appears in `dist`.
4. **Install it** and paste your access key.

## Privacy

- **The app** connects only to this PC and the two addresses in `src/config/mutrr.json`. The rule is in [src/helpers/mutrrNetworkGuard.js](src/helpers/mutrrNetworkGuard.js). It covers what the app itself does, not links you open in your browser.
- **The server** keeps audio in memory while it transcribes, then discards it. It doesn't log what you say.
- **Your history** (text, notes and recordings) stays on your PC.
- **The connection is plain HTTP.** Between two computers, use a VPN or a private network you trust.

## Working on the code

```powershell
npm run dev        # run the app
npm run typecheck
npm test
```

Mutrr is a small layer on top of OpenWhispr 1.12.8 (commit `58b4c8a`). Most of what is specific to Mutrr is in files with `mutrr` in their names, plus `server/`. Much of the original code, including accounts and cloud features, is still here but turned off. OpenWhispr's mobile app, release workflows and most of its documentation were removed.

Some internal names, such as the `X-Sayso-Key` header and the `sayso` models, come from the project's first name. They are kept so existing installs keep working.

## License

[MIT](LICENSE). Copyright OpenWhispr Team and Clean Nutra. Bundled fonts, models and helper programs have their own licenses.

Mutrr is a separate project and isn't affiliated with or endorsed by OpenWhispr.
