#!/bin/bash
set -eu
cd "$(dirname "$0")"
if ! command -v ollama >/dev/null; then
  echo "Install Ollama first. See README.md."
  exit 1
fi
if ! ollama list >/dev/null 2>&1; then
  open -a Ollama
  for i in {1..30}; do
    if ollama list >/dev/null 2>&1; then break; fi
    sleep 1
  done
fi
for model in nomic-embed-text llama3.2:3b; do
  ollama show "$model" >/dev/null 2>&1 || ollama pull "$model"
done
if [ ! -x .venv/bin/python ]; then python3 -m venv .venv; fi
if ! cmp -s requirements.txt .venv/installed.txt; then
  .venv/bin/python -m pip install -r requirements.txt
  cp requirements.txt .venv/installed.txt
fi
port=${PORT:-8000}
if curl --silent --fail "http://127.0.0.1:$port/library" >/dev/null; then
  echo "Port $port is already in use. Check the running server or set PORT to another number."
  exit 1
fi
(
  for i in {1..30}; do
    if curl --silent --fail "http://127.0.0.1:$port/library" >/dev/null; then
      open "http://127.0.0.1:$port/"
      break
    fi
    sleep 1
  done
) &
exec .venv/bin/python -m uvicorn api:app --host 127.0.0.1 --port "$port"
