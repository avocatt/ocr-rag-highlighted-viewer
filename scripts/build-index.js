import fs from "fs/promises";
import path from "path";
import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config();

const ROOT = process.cwd();
const CHUNKS_PATH = path.join(ROOT, "data", "chunks.json");
const INDEX_PATH = path.join(ROOT, "data", "index.json");
const MODEL = process.env.OPENAI_EMBEDDINGS_MODEL || "text-embedding-3-small";

if (!process.env.OPENAI_API_KEY) {
  console.error("Missing OPENAI_API_KEY in .env");
  process.exit(1);
}

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function embedTexts(texts) {
  const response = await client.embeddings.create({
    model: MODEL,
    input: texts,
  });
  return response.data.map((item) => item.embedding);
}

async function buildIndex() {
  const raw = await fs.readFile(CHUNKS_PATH, "utf8");
  const { chunks } = JSON.parse(raw);

  const batchSize = 50;
  const indexed = [];

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const embeddings = await embedTexts(batch.map((c) => c.text));
    for (let j = 0; j < batch.length; j += 1) {
      indexed.push({
        ...batch[j],
        embedding: embeddings[j],
      });
    }
    console.log(`Embedded ${Math.min(i + batchSize, chunks.length)} / ${chunks.length}`);
  }

  await fs.writeFile(INDEX_PATH, JSON.stringify({ model: MODEL, chunks: indexed }, null, 2), "utf8");
  console.log(`Wrote index to ${INDEX_PATH}`);
}

buildIndex().catch((err) => {
  console.error(err);
  process.exit(1);
});
