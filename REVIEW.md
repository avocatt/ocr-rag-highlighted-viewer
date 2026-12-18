# Review rules

## Important (blocks merge)

- A change to chunking or OCR parsing in `scripts/build-chunks.js` without regenerated `data/chunks.json`,
  `data/pages.json` and `data/index.json`, or any change that leaves them describing different chunks or pages.
- Highlight geometry that mixes coordinate spaces: `bbox` and `lineBoxes` are OCR image pixels and must be scaled by
  the page size in `data/pages.json` before drawing on the PDF canvas in `web/index.html`.
- An embeddings model change in `server/app.js` (`OPENAI_EMBEDDINGS_MODEL`) that does not match the `model` recorded
  in `data/index.json`; similarity scores become meaningless without an error.
- A request path that calls the paid API before validating input, or that lets a client pick an unbounded `topK`.
- New files under the repo root that should not be public: `/pdf` serves the whole root as static files.
- Secrets or a real `.env` in commits, logs or fixtures.

Every behavior claim needs a file and line, and a short reason it fails.

## Nit

Style and naming are a Nit. Report five of those at most.

## Skip

`package-lock.json`, the generated `data/*.json`, `tessdata/`, `kvkk.pdf`, and anything CI already checks (syntax,
data-file consistency, the server smoke test).
