# Ripple Drive Q&A

**[Watch the Google Drive RAG demo (3 min 35 s)](https://raw.githubusercontent.com/chavimakana47-ops/Ripple-AI-Tutor/main/rippleAI.mp4)** · [View MP4 on GitHub](https://github.com/chavimakana47-ops/Ripple-AI-Tutor/blob/main/rippleAI.mp4)

This standalone API uses Ripple's local Ollama models. Start with the bundled fictional Nimbus data or connect one Google Drive folder. The PDF tutor at the repository root runs independently.

## Chat interface

On macOS with Python 3.13 and Ollama installed, run `./start.command` from drive_rag. It installs dependencies in a local virtual environment, pulls missing models and opens [Ripple](http://127.0.0.1:8000/). Stop it with Control-C. The first run requires internet access.

Choose **Sync documents**, then ask a question. Click a filename to search that file or use **All documents** to reset the filter. Expand the citation under an answer to inspect the passage. **Files** opens the library on mobile. Syncing clears the visible conversation. Questions are independent and conversation history stays in the tab.

## Local demo

Install Python 3.13 and Ollama. Start the Ollama app or run `ollama serve` in another terminal. From the repository root run

```sh
cd drive_rag
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
ollama pull nomic-embed-text
ollama pull llama3.2:3b
uvicorn api:app --port 8000
```

Open [the chat](http://127.0.0.1:8000/), [interactive API docs](http://127.0.0.1:8000/docs) or use another terminal.

```sh
curl -sX POST http://127.0.0.1:8000/sync-drive
curl -sX POST http://127.0.0.1:8000/ask -H 'Content-Type: application/json' \
  -d '{"query":"How many earned leaves does an intern get?"}'
```

```json
{"answer":"6","sources":["Leave_Policy.docx"]}
```

See [all 11 local model responses and the updated policy](examples.json). Wording can vary. Add an exact `file_name` to the question JSON to restrict retrieval. Set `"include_evidence": true` to inspect the passages the model cited. Each evidence entry contains a passage ID, filename, page and the normalized text shown to the model. PDF page numbers start at 1. Other formats use a single logical page. A missing index returns HTTP 409. Missing evidence returns an empty sources list.

After upgrading, run a sync to reprocess older indexes. If OCR fails, readable pages remain searchable and the next sync retries the document.

The first sync reads the original ZIP directly. It indexed 33 passages here. Repeat the sync to reuse them. Then run

```sh
curl -sX POST 'http://127.0.0.1:8000/sync-drive?changed=true'
curl -sX POST http://127.0.0.1:8000/ask -H 'Content-Type: application/json' \
  -d '{"query":"What is our refund policy?"}'
```

The sample simulates replacing the refund PDF (14 days becomes 10), renaming the security SOP and removing the leave document. Only one passage needs a new embedding. A plain sample sync restores the original state.

## Connect Google Drive

1. Enable the Google Drive API in a Google Cloud project. Create a service account and keep its JSON key outside this repository.
2. Share the intended folder with the service account email as Viewer. Use the folder ID from the Drive URL. To reproduce Nimbus, upload the contents of the ZIP's drive_upload directory with its subfolders. Optionally convert DOCX files to Google Docs and remove the originals.
3. Stop the demo server and restart from drive_rag with the environment below. Run POST /sync-drive after each change. The response should show source gdrive. The changed flag only works with the local sample.

```sh
export GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/service-account.json
export DRIVE_FOLDER_ID=your_folder_id
uvicorn api:app --port 8000
```

Keep this single-user service on localhost. Anyone with API access can query indexed text. Folder exclusions are a demo convention, not per-user Drive access control. Sync again after permission changes. Failed syncs keep the previous snapshot. Protect or remove local data when access changes. Never commit keys.

## How it works

- **connectors.py** lists nested folders with pagination, skips trash and folders named Archive or Restricted, exports native Docs as DOCX to preserve tables and downloads PDF, TXT and DOCX files. It skips files over 20 MiB. Drive IDs and checksums or versions identify changes.
- **processing.py** reads PDF pages, runs RapidOCR on pages without text, including scans inside searchable PDFs, preserves DOCX tables and falls back to Latin-1 for non-UTF-8 text. It splits near line or sentence boundaries at 1,400 characters with 150 characters of overlap. Locked, corrupt, empty and unsupported files receive individual statuses.
- **api.py and embedding.py** serialize syncs, batch up to 16 texts per request and atomically replace a local JSON snapshot under data/ for each folder. Each document carries its ID, path, name, source and chunks with page, text and embedding. A complete listing removes stale records. Use one server worker.
- **search.py** caches query vectors and reuses up to four FAISS cosine indexes by snapshot and filename filter. This suits small collections. Keyword overlap boosts exact matches. Up to five passages go to Llama with table labels and structured citation IDs. The server resolves IDs to filenames. The supplier email's instruction is filtered, but general prompt injection and model errors remain possible.

## Tests and optional Docker

From drive_rag in the active virtual environment run `python -m pip install pytest httpx` then `python -m pytest -q`. Tests exercise the actual ZIP, OCR, table formatting and API with mocked Drive and model calls.

### Docker Desktop on macOS

Start Docker Desktop and Ollama with both models installed. From drive_rag run

```sh
docker compose up -d --build --wait
curl -fsS -X POST http://127.0.0.1:8080/sync-drive
```

Open [chat](http://127.0.0.1:8080). The default configuration uses Nimbus. To switch to live Drive, complete the sharing steps above and set the two environment variables in the same terminal. Use the absolute path of the key outside the repository. Never paste its contents into the compose files.

```sh
docker compose -f compose.yaml -f compose.drive.yaml up -d --build --wait
curl -fsS -X POST http://127.0.0.1:8080/sync-drive
curl -fsS http://127.0.0.1:8080/library
```

Check that the source is gdrive and verify the filenames. The live configuration mounts one read-only key file. The local volume persists across restarts. Use `docker compose logs --tail 50 chat` to troubleshoot or `docker compose down` to stop. Running the first command again switches back to the sample library. The health check verifies the web server only. Ask a question to verify the model connection.
