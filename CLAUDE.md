# OCR RAG highlighted viewer

Demo: retrieval over an OCR'd Turkish statute (`kvkk.pdf`) that highlights the evidence lines on the PDF page.
Node server in `server/app.js`, single-page UI in `web/index.html`.

## Check

`bash scripts/check.sh`: syntax checks, data-file consistency, and a server smoke test with a placeholder key.
It makes no paid API calls. There are no unit tests.

## Things the code does not tell you

- `data/*.json` is committed build output. `npm run build:chunks` needs OCR TSV output in `out/layout-tsv`,
  which is gitignored and not in the repo, so it cannot be rebuilt from a fresh clone.
  `npm run build:index` re-embeds every chunk with paid API calls; run it only when asked.
- `chunks.json`, `index.json` and `pages.json` must describe the same chunks and pages: highlight boxes are in OCR
  image pixels and the UI scales them with the page sizes in `pages.json`. Rebuild both after changing chunking.
- `/search` and `/answer` call the embeddings API on every request; only an empty query is rejected before that.
- The server exits at start without `OPENAI_API_KEY`. Any value boots it; only real queries need a real key.
- `/pdf` serves the repo root as static files (dotfiles excluded), so anything committed is public when the server runs.
