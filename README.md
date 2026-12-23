# Ripple | Local PDF tutor

## Start on Mac
Use Node 22+, Python 3.10+ and the Ollama desktop app. From this folder run

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
node --test
ollama pull nomic-embed-text
ollama pull llama3.2:3b
node server.js
```

Open http://127.0.0.1:8080 and upload a searchable PDF. Ask about a term from the document and expand View source. For a 503 check Ollama is running and both models downloaded. No API key required. To skip model installation use OFFLINE=1 node server.js instead. This mode selects a short sentence without AI generation. Stop with Ctrl+C and reload after switching modes.

## Pipeline
POST /upload takes multipart file and returns topicId, pages, chunks and mode. Upload a trusted searchable PDF up to 20 MB and 150 pages. Run OCR first for scans. Python pypdf extracts each page. Windows of 220 words overlap by 44 to keep context while retaining page numbers. Short pages remain intact. Up to 600 chunks are embedded in batches of 16 using nomic-embed-text with search_document: prefixes. Normalized vectors, page text and diagram embeddings persist in local JSON under data/. Delete this folder to clear private text or reindex after model changes. IDs hash bytes, mode and image metadata.

POST /chat takes JSON with topicId and question (1–500 characters). A phrase filter blocks common prompt injections and queries without overlapping content terms. The search_query: embedding ranks passages by 70% cosine similarity and 30% word coverage. Opening words get extra weight to favor definitions. Below 0.33 the tutor refuses. Offline mode uses word coverage alone with a 0.30 cutoff. Up to four passages are sent to Llama. Each question stands alone.

## Prompt
Both models use the instructions in public/answers.js. Give the direct answer first, explain concepts in plain language and refuse unsupported questions with UNKNOWN. Only the question and up to four passage texts are included. Page numbers and previews are behind View source. Summary queries sample up to four positions in the PDF and may miss details.

## Document visuals and sources

GET /images/:topicId returns metadata for pages with embedded image objects. Passage ranking selects the source page. The browser uses PDF.js 5.7.284 (see public/vendor/LICENSE) to preview the top page when it detects images or vector paths. A source link opens the original PDF. This shows the complete page, not a separately indexed figure. Some paths are decorative. PDFs with scanned text require OCR first.

## Static deployment

Serve public/ at the site root with no build command. If /status is unavailable, PDF.js reads the file in the browser and search ranks matching sentences. Compatible browsers can use the built-in LanguageModel API to generate an answer locally. If the model requires installation, click Download on-device AI. Otherwise the app uses short extracts. No external model API key is needed. Use a current browser. Clearing or replacing the document resets the conversation. In server mode this does not delete the saved index. The local server supports generated answers through Ollama.

## Tests

Run node --test to check document isolation, retrieval, chunk boundaries, HTTP handlers and the simulated model exchange. Answers can miss paraphrases. Review the page links for context.

## Render preview

Deploy this repository as a Blueprint using render.yaml. The container serves document excerpts by default. It runs independently of the Ollama service on your computer. The preview has no authentication. Use only non-sensitive demo PDFs. Anyone with a topic ID can query that document. Files in data/ may disappear on restart. Keep the local setup above for generated answers.
