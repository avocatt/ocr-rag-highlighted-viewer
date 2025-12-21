import fs from "fs/promises";
import path from "path";
import express from "express";
import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config();

const ROOT = process.cwd();
const DATA_PATH = path.join(ROOT, "data", "index.json");
const OUT_DIR = path.join(ROOT, "out");
const PORT = process.env.PORT || 3000;

if (!process.env.OPENAI_API_KEY) {
  console.error("Missing OPENAI_API_KEY in .env");
  process.exit(1);
}

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const EMBEDDINGS_MODEL = process.env.OPENAI_EMBEDDINGS_MODEL || "text-embedding-3-small";
const CHAT_MODEL = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";

function cosineSimilarity(a, b) {
  let dot = 0;
  let aMag = 0;
  let bMag = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    aMag += a[i] * a[i];
    bMag += b[i] * b[i];
  }
  return dot / (Math.sqrt(aMag) * Math.sqrt(bMag) + 1e-8);
}

async function loadIndex() {
  const raw = await fs.readFile(DATA_PATH, "utf8");
  return JSON.parse(raw);
}

async function embedQuery(text) {
  const response = await openai.embeddings.create({
    model: EMBEDDINGS_MODEL,
    input: text,
  });
  return response.data[0].embedding;
}

function topKBySimilarity(chunks, queryEmbedding, k) {
  return chunks
    .map((chunk) => ({
      ...chunk,
      score: cosineSimilarity(chunk.embedding, queryEmbedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

const STOPWORDS = new Set([
  "ve",
  "veya",
  "ile",
  "icin",
  "için",
  "bu",
  "şu",
  "su",
  "o",
  "bir",
  "da",
  "de",
  "the",
  "a",
  "an",
  "of",
  "to",
  "in",
  "and",
  "or",
  "for",
  "is",
  "are",
  "as",
  "by",
  "on",
  "at",
  "that",
  "this",
  "these",
  "those",
  "from",
  "it",
  "its",
  "which",
  "who",
  "where",
]);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

function lineScores(lines, reference) {
  const refTokens = new Set(tokenize(reference));
  if (refTokens.size === 0) return lines.map(() => 0);
  return lines.map((line) => {
    const tokens = tokenize(line);
    if (tokens.length === 0) return 0;
    let hits = 0;
    for (const t of tokens) {
      if (refTokens.has(t)) hits += 1;
    }
    let score = hits / Math.sqrt(tokens.length);
    const raw = line.trim();
    const isShort = tokens.length < 6;
    const hasPunct = /[.,;:]/.test(raw);
    const isAllCaps = raw.length > 0 && raw === raw.toUpperCase();
    if (isShort && !hasPunct) score *= 0.4;
    if (isAllCaps) score *= 0.6;
    if (hasPunct) score *= 1.2;
    return score;
  });
}

function buildEvidence(chunk, reference, maxLines = 2) {
  const lines = chunk.lineTexts || chunk.text.split("\n");
  const scores = lineScores(lines, reference);
  const indexed = scores
    .map((score, idx) => ({ score, idx }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxLines)
    .sort((a, b) => a.idx - b.idx);
  const evidenceLineIndices = indexed.map((item) => item.idx);
  const excerpt = evidenceLineIndices.length
    ? evidenceLineIndices.map((i) => lines[i]).join(" ")
    : lines.slice(0, maxLines).join(" ");
  const highlightBoxes =
    evidenceLineIndices.length && chunk.lineBoxes
      ? evidenceLineIndices.map((i) => chunk.lineBoxes[i]).filter(Boolean)
      : null;
  const evidenceScore = indexed.length ? indexed[0].score : 0;
  return { evidenceLineIndices, excerpt, highlightBoxes, evidenceScore };
}

async function buildAnswer(question, chunks) {
  const context = chunks.map((c) => c.text).join("\n\n");

  const response = await openai.chat.completions.create({
    model: CHAT_MODEL,
    messages: [
      {
        role: "system",
        content:
          "You are a legal assistant. Answer only using the provided context."
      },
      {
        role: "user",
        content: `Question:\n${question}\n\nContext:\n${context}`,
      },
    ],
    temperature: 0.2,
  });

  const raw = response.choices[0]?.message?.content?.trim() ?? "";
  return raw.replace(/\s*\[#\d+\]/g, "").trim();
}

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use("/out", express.static(OUT_DIR));
app.use(express.static(path.join(ROOT, "web")));
app.use("/data", express.static(path.join(ROOT, "data")));
app.use("/pdf", express.static(ROOT));

let indexCache = null;

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/search", async (req, res) => {
  try {
    const query = (req.body?.query || "").trim();
    const topK = Number(req.body?.topK || 5);
    if (!query) {
      res.status(400).json({ error: "query is required" });
      return;
    }

    indexCache ||= await loadIndex();
    const queryEmbedding = await embedQuery(query);
    const results = topKBySimilarity(indexCache.chunks, queryEmbedding, topK).map(
      ({ embedding, ...rest }) => {
        const evidence = buildEvidence(rest, query);
        return { ...rest, ...evidence };
      }
    );
    res.json({ query, results });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "search failed" });
  }
});

app.post("/answer", async (req, res) => {
  try {
    const question = (req.body?.query || "").trim();
    const topK = Number(req.body?.topK || 5);
    if (!question) {
      res.status(400).json({ error: "query is required" });
      return;
    }

    indexCache ||= await loadIndex();
    const queryEmbedding = await embedQuery(question);
    const results = topKBySimilarity(indexCache.chunks, queryEmbedding, topK);
    const answer = await buildAnswer(question, results);

    const citations = results.map(({ embedding, ...rest }, i) => {
      const evidence = buildEvidence(rest, answer || question);
      return { ...rest, ...evidence, ref: `#${i + 1}` };
    });
    citations.sort((a, b) => {
      if (b.evidenceScore !== a.evidenceScore) return b.evidenceScore - a.evidenceScore;
      return (b.score || 0) - (a.score || 0);
    });

    res.json({
      query: question,
      answer,
      citations: citations.length ? [citations[0]] : [],
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "answer failed" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
