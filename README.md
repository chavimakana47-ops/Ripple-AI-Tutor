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
POST /upload takes multipart file and returns topicId, pages, chunks and mode. Upload a trusted searchable PDF up to 20 MB and 150 pages. Run OCR first for scans. Python pypdf extracts each page. Windows of 220 words overlap by 44 to keep context while retaining page numbers. Short pages remain intact. Up to 600 chunks are embedded in batches of 16 using nomic-embed-text with search_document: prefixes. Normalized vectors, page text and diagram embeddings persist in local JSON under data/. Delete this folder to clear private text or reindex after model changes. IDs hash bytes, mode and image metadata.

POST /chat takes JSON with topicId and question (1–500 characters). A phrase filter blocks common prompt injections and queries without overlapping content terms. The search_query: embedding ranks passages by 70% cosine similarity and 30% word coverage. Opening words get extra weight to favor definitions. Below 0.33 the tutor refuses. Offline mode uses word coverage alone with a 0.30 cutoff. Up to four passages are sent to Llama. Follow-ups can include previous.topic and previous.answer. The UI clears this context on each upload.

## Prompt
Both models use the instructions in public/answers.js. Give the direct answer first, explain concepts in plain language and refuse unsupported questions with UNKNOWN. Follow-up prompts include the previous topic and answer for context. The chat displays the answer alone. Summary queries sample up to four positions in the PDF and may miss details.

## Document visuals and sources

GET /images/:topicId returns metadata for pages with embedded image objects. The interface omits source links, page previews and passages. Scanned text needs OCR first.

## Vercel and on-device answers

Use the repository root, Other preset, no build command and public as output. Keep api/answer.js in the repository root alongside public/. PDF.js reads the PDF in the browser. The app sends only text for model inference when you choose cloud mode.

1. For local generation on a compatible browser, select Download on-device AI if prompted. No OpenAI key is needed.
2. For cloud generation, add OPENAI_API_KEY and RIPPLE_ACCESS_CODE to the Vercel project's Production environment variables. Use a unique random ASCII access code of at least 12 characters, different from the API key. Keep both values out of Git. Redeploy after setting them.
3. Enter the access code in Ripple to enable OpenAI. Never paste your API key into the site. Anyone with the code can consume your API quota. For a public service add user authentication and per-user limits. API usage may cost money.
4. After upload, ask a question. In cloud mode, Vercel forwards the question, relevant PDF text and follow-up context to OpenAI (gpt-4.1-mini). The access code stays at the Vercel endpoint. A browser without a code uses on-device generation if available. The UI never substitutes extracted paragraphs for missing AI.
5. The app retries once if a generated answer duplicates a long word sequence or a full sentence of six or more words. This is a heuristic. Technical terms, numbers and short phrases can overlap. Model mistakes and retrieval misses are possible.

Clearing or replacing the document resets chat context. In server mode this does not delete the saved index. Local server mode uses Ollama by default.

## Tests

Run node --test to check document isolation, retrieval, chunk boundaries, HTTP handlers and the simulated model exchange. Answers can miss paraphrases. Review the page links for context.

## Render preview

Deploy this repository as a Blueprint using render.yaml. The container uses browser AI by default. It runs independently of the Ollama service on your computer. The preview has no authentication. Use only non-sensitive demo PDFs. Anyone with a topic ID can query that document. Files in data/ may disappear on restart. Keep the local setup above for generated answers.
