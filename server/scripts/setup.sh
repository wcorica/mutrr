#!/usr/bin/env bash
# Checks this server and creates .env. Changes nothing else on the machine.
set -uo pipefail
cd "$(dirname "$0")/.."
bad=0
ok()   { echo "  ok    $*"; }
warn() { echo "  WARN  $*"; }
fail() { echo "  FAIL  $*"; bad=1; }

if [ ! -f .env ]; then
  key=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  (umask 077; sed "s/^SAYSO_API_KEY=.*/SAYSO_API_KEY=$key/" .env.example > .env)
  echo "Created .env with a new key."
fi
get() { sed -n "s/^$1=//p" .env | tail -1; }
speech_gpu=$(get SPEECH_GPU); cleanup_gpu=$(get CLEANUP_GPU)

echo "Checking the server:"
if docker info >/dev/null 2>&1; then ok "Docker is running"; else fail "Docker is not running, or this user cannot use it"; fi
if docker compose version >/dev/null 2>&1; then ok "Docker Compose is installed"; else fail "Docker Compose plugin is missing"; fi

if command -v nvidia-smi >/dev/null && nvidia-smi >/dev/null 2>&1; then
  ok "NVIDIA driver $(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1)"
  [ "$speech_gpu" = "$cleanup_gpu" ] && fail "SPEECH_GPU and CLEANUP_GPU must be different"
  for pair in "$speech_gpu:20000:speech" "$cleanup_gpu:72000:cleanup"; do
    IFS=: read -r gpu need name <<<"$pair"
    free=$(nvidia-smi -i "$gpu" --query-gpu=memory.free --format=csv,noheader,nounits 2>/dev/null | tr -d ' ')
    if ! [[ "$free" =~ ^[0-9]+$ ]]; then fail "GPU $gpu ($name) not found"
    elif [ "$free" -lt "$need" ]; then fail "GPU $gpu ($name) has ${free} MB free, needs about ${need}. Pick another in .env."
    else ok "GPU $gpu ($name) has ${free} MB free"; fi
  done
  if command -v systemctl >/dev/null && systemctl cat nvidia-fabricmanager >/dev/null 2>&1; then
    if systemctl is-active --quiet nvidia-fabricmanager; then ok "NVIDIA Fabric Manager is running"
    else fail "NVIDIA Fabric Manager is installed but stopped. HGX GPUs need it."; fi
  else warn "NVIDIA Fabric Manager not found. HGX A100 systems need it; other servers may not."; fi
else fail "nvidia-smi does not work, so the NVIDIA driver is missing or broken"; fi

if docker info 2>/dev/null | grep -qi 'nvidia'; then ok "Docker can see the NVIDIA runtime"
else warn "NVIDIA Container Toolkit not detected. The GPU test in the README confirms it."; fi

root=$(docker info --format '{{.DockerRootDir}}' 2>/dev/null | tr -d '\r\n'); root=${root:-/}
free_gb=$(df -Pk "$root" 2>/dev/null | awk 'NR==2 {print int($4/1048576)}')
if [ "${free_gb:-0}" -ge 150 ]; then ok "${free_gb} GB free disk"; else fail "${free_gb:-0} GB free in $root, need about 150"; fi

[ "$(get BIND_ADDRESS)" = "0.0.0.0" ] && fail "BIND_ADDRESS=0.0.0.0 exposes Mutrr on every network. Use the VPN address."

if [ $bad = 0 ]; then echo "Ready."; else echo "Fix the FAIL lines, then run this again."; fi
exit $bad
