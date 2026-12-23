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

Open http://127.0.0.1:8080 and upload a searchable PDF. Ask about a term from the document and follow up with “tell me more”. For a 503 check Ollama is running and both models downloaded. No API key required. To skip model installation use OFFLINE=1 node server.js instead. This mode selects related sentences without AI generation. Stop with Ctrl+C and reload after switching modes.

## Pipeline
POST /upload takes multipart file and returns topicId, pages, chunks and mode. Upload a trusted searchable PDF up to 20 MB and 150 pages. Run OCR first for scans. Python pypdf extracts each page. The shared chunker detects headings, groups nearby paragraphs and splits long sections at sentence boundaries around 180 words. It reconnects likely page continuations and line-break hyphens. Exceptionally long unpunctuated text uses a word boundary. Browser extraction uses PDF.js line positions and font size. Up to 600 chunks are embedded in batches of 16 using nomic-embed-text with search_document: prefixes. Normalized vectors, section labels and page text persist in local JSON under data/. Delete this folder to clear private text or reindex after model changes. IDs hash bytes, mode and image metadata.

POST /chat takes JSON with topicId and question (1–500 characters). A phrase filter blocks common prompt injections. In Ollama mode queries without shared terms require a cosine score of at least 0.65. The search_query: embedding ranks passages by 70% cosine similarity and 30% word coverage. Opening words get extra weight to favor definitions. Below 0.33 the tutor refuses. Offline mode uses word coverage alone with a 0.30 cutoff. The retriever checks adjacent blocks for context, then orders up to four passages as they appear in the document. The prompt packs whole passages within a 6,500-character evidence budget, giving the best match priority. Thresholds are heuristic. Complex columns, tables and ambiguous headings may still be read incorrectly. Follow-ups can include previous.topic and previous.answer. The UI clears this context on each upload.

## Prompt
Both models use the instructions in public/answers.js. Give the direct answer first, explain concepts in plain language and refuse unsupported questions with UNKNOWN. Follow-up prompts include the previous topic and answer for context. The chat displays the answer alone. Summary queries sample up to four positions in the PDF and may miss details.

## Document visuals and sources

GET /images/:topicId returns metadata for pages with embedded image objects. The interface omits source links, page previews and passages. Scanned text needs OCR first.

## Free browser mode on Vercel

Publish public/ as a static directory using the Other preset. No server function, paid inference, keys or environment variables are required. A compatible browser can use its built-in AI. Otherwise click Download on-device AI to load WebLLM and a 3B instruction model via WebGPU. This can transfer several GB and requires sufficient memory and storage. Browser cache eviction can require another download. The site fetches model assets and runtime code from external hosts, but processes questions and PDFs locally.

Use the localhost setup above if the browser lacks support. The model writes an explanation from the relevant passages. If it repeats a long sequence or a complete sentence of six or more words, Ripple tries one rewrite. An unavailable model produces a setup message instead of copying text. Small models can still miss details or make mistakes. Clear or replace the PDF to reset the topic.

## Tests

Run node --test to check document isolation, retrieval, chunk boundaries, HTTP handlers and the simulated model exchange. Answers can miss paraphrases.
