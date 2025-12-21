# KVKK OCR RAG Demo

End-to-end RAG pipeline using Tesseract TSV layout outputs, OpenAI embeddings, and a simple web UI that highlights retrieved chunks on the source page.

## Prereqs

- Node.js 18+
- OCR outputs in `out/layout-tsv` and page images in `out/kvkk-01.png`, etc.
- Set `OPENAI_API_KEY` in `.env`

## Install

```powershell
npm install
```

## Build chunks

```powershell
npm run build:chunks
```

This writes `data/chunks.json` and `data/pages.json` (page image sizes for PDF highlighting).

## Build embeddings index

```powershell
npm run build:index
```

This writes `data/index.json`.

## Run the app

```powershell
npm run dev
```

Open `http://localhost:3000`.

## Notes

- The viewer uses PDF.js and highlights paragraph spans with evidence lines.
- Re-run `npm run build:chunks` if you regenerate OCR outputs.
