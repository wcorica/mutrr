# Mutrr server

Turns speech into clean text on your own computer.

- **Speech model:** audio to raw text
- **Cleanup model:** raw text to polished text
- **Gateway:** checks the key, adds your vocabulary and runs both models

It saves no recordings or transcripts, and the speech model has no internet access while it runs. The models are downloaded separately and have their own licenses.

## On one PC

The speech model runs in Docker and [Ollama](https://ollama.com) does the cleanup. This was tested on Windows with one 32 GB NVIDIA card; smaller cards may not have enough memory. You need Docker Desktop, Ollama and Git Bash. Run these in Git Bash from this folder.

1. Create `.env` with a new key, set up for one PC:

   ```bash
   sed "s/^SAYSO_API_KEY=.*/SAYSO_API_KEY=$(openssl rand -hex 32)/" .env.example > .env
   printf '\nCOMPOSE_PATH_SEPARATOR=:\nCOMPOSE_FILE=compose.yaml:compose.pc.yaml\n' >> .env
   ```

2. Create the cleanup model:

   ```bash
   printf 'FROM gemma4:12b-it-qat\nPARAMETER num_ctx 32768\nPARAMETER temperature 0\n' > Modelfile
   ollama pull gemma4:12b-it-qat
   ollama create sayso-cleanup -f Modelfile
   ```

3. Download the speech model:

   ```bash
   docker compose --profile download run --rm download 'hf download "$SPEECH_MODEL" --revision "$SPEECH_REVISION"'
   ```

4. Start it. The first start can take several minutes:

   ```bash
   docker compose up -d --build speech gateway
   ```

5. Check it. `"status":"ok"` means it's ready:

   ```bash
   curl http://127.0.0.1:8080/health
   ```

Your access key is the `SAYSO_API_KEY` line in `.env`. Paste it into the app, and don't share the file.

## On a Linux server

You need an NVIDIA driver, Docker with Compose, the NVIDIA Container Toolkit, two free GPUs (about 20 GB and 72 GB) and 150 GB of disk.

1. Run `./scripts/setup.sh`. It checks the machine and creates `.env` with a new key. Fix anything marked `FAIL` and run it again until it says `Ready.`
2. In `.env`, set `BIND_ADDRESS` to the server's private VPN address. Never use a public address: the gateway serves plain HTTP.
3. Download the models, about 57 GB: `docker compose --profile download run --rm download`
4. Start everything: `docker compose up -d --build`

**Call notes** from other computers go through the gateway, with the same key. Only an app using the server on its own PC asks Ollama directly. Ollama has no key of its own, so don't open it to your network.

## Vocabulary

Add names and terms to `config/vocabulary.txt`, one per line. Put private ones in `config/vocabulary.personal.txt`, which Git ignores. Changes apply to the next dictation.

## Limits

- One shared key for everyone.
- 10 minutes or 25 MB per dictation.
- If cleanup fails or changes too much, you get the raw text. The same happens for languages written without spaces, such as Chinese and Japanese.

## Tests

These need Python and ffmpeg, but no GPU.

```bash
pip install -r gateway/requirements.txt pytest
python -m pytest tests
```

`eval/compare.py` measures speed and accuracy on your own clips and builds a blind comparison with another tool.

## Phones

The gateway serves a small web page at `/phone/`. Open it on a phone, enter the key, then add it to the home screen. Tap to talk, tap again to stop, and the text is copied.

Phones only allow the microphone over `https`. With Tailscale on the server and the phone, and HTTPS certificates turned on for your network, run this on the server:

```bash
sudo tailscale serve --bg http://<BIND_ADDRESS>:8080
```

It prints the `https://….ts.net` address to open on the phone. Use `serve`, which stays inside your private network. Don't use `funnel`, which puts the server on the public internet. If your Tailscale rules limit who can reach the server, allow port 443 for the phones.

## Passing dictations to another server

If `UPSTREAM_URL` and `UPSTREAM_KEY` are set (see `compose.pc.yaml`), the gateway sends each dictation to that Mutrr server. If it can't be reached, this server does the work and tries the other one again a minute later.
