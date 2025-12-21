import fs from "fs/promises";
import path from "path";

const ROOT = process.cwd();
const TSV_DIR = path.join(ROOT, "out", "layout-tsv");
const OUTPUT = path.join(ROOT, "data", "chunks.json");
const PAGES_OUTPUT = path.join(ROOT, "data", "pages.json");

function parseTsvLine(line) {
  const parts = line.split("\t");
  if (parts.length < 12) return null;
  const [
    level,
    pageNum,
    blockNum,
    parNum,
    lineNum,
    wordNum,
    left,
    top,
    width,
    height,
    conf,
    text,
  ] = parts;
  return {
    level: Number(level),
    pageNum: Number(pageNum),
    blockNum: Number(blockNum),
    parNum: Number(parNum),
    lineNum: Number(lineNum),
    wordNum: Number(wordNum),
    left: Number(left),
    top: Number(top),
    width: Number(width),
    height: Number(height),
    conf: Number(conf),
    text: text ?? "",
  };
}

function keyFor(row) {
  return `${row.pageNum}-${row.blockNum}-${row.parNum}`;
}

function clampBox(box) {
  return {
    x: Math.max(0, Math.floor(box.x)),
    y: Math.max(0, Math.floor(box.y)),
    w: Math.max(0, Math.ceil(box.w)),
    h: Math.max(0, Math.ceil(box.h)),
  };
}

function mergeBoxes(boxes) {
  if (boxes.length === 0) return null;
  let minX = boxes[0].x;
  let minY = boxes[0].y;
  let maxX = boxes[0].x + boxes[0].w;
  let maxY = boxes[0].y + boxes[0].h;
  for (const b of boxes.slice(1)) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return clampBox({ x: minX, y: minY, w: maxX - minX, h: maxY - minY });
}

async function readPngSize(filePath) {
  const fd = await fs.open(filePath, "r");
  const header = Buffer.alloc(24);
  await fd.read(header, 0, 24, 0);
  await fd.close();
  const signature = header.subarray(0, 8).toString("hex");
  if (signature !== "89504e470d0a1a0a") {
    throw new Error(`Not a PNG file: ${filePath}`);
  }
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  return { width, height };
}

async function listTsvFiles() {
  const entries = await fs.readdir(TSV_DIR);
  return entries
    .filter((name) => name.toLowerCase().endsWith(".tsv"))
    .map((name) => path.join(TSV_DIR, name))
    .sort();
}

function pageFromFilename(filePath) {
  const base = path.basename(filePath);
  const match = base.match(/-(\d+)\.tsv$/i);
  if (!match) return 1;
  return Number(match[1]);
}

function isHeadingLine(text) {
  const cleaned = text.trim();
  if (!cleaned) return false;
  const wordCount = cleaned.split(/\s+/).length;
  const hasPeriod = /[.!?]/.test(cleaned);
  const hasDigitStart = /^\d/.test(cleaned);
  const isAllCaps = cleaned === cleaned.toUpperCase();
  return wordCount <= 8 && !hasPeriod && !hasDigitStart && (isAllCaps || wordCount <= 6);
}

async function buildChunks() {
  const files = await listTsvFiles();
  const chunks = [];
  const pages = {};

  for (const file of files) {
    const content = await fs.readFile(file, "utf8");
    const lines = content.split(/\r?\n/).filter(Boolean);
    if (lines.length <= 1) continue;

    const pageOverride = pageFromFilename(file);
    const byParagraph = new Map();
    const pngPath = path.join(ROOT, "out", `kvkk-${String(pageOverride).padStart(2, "0")}.png`);
    if (!pages[pageOverride]) {
      try {
        pages[pageOverride] = await readPngSize(pngPath);
      } catch (err) {
        console.warn(`Could not read PNG size for page ${pageOverride}: ${err.message}`);
      }
    }

    for (const line of lines.slice(1)) {
      const row = parseTsvLine(line);
      if (!row || row.level !== 5 || !row.text) continue;

      const pKey = `${pageOverride}-${row.blockNum}-${row.parNum}`;
      if (!byParagraph.has(pKey)) {
        byParagraph.set(pKey, new Map());
      }
      const lineKey = `${row.lineNum}`;
      const lineMap = byParagraph.get(pKey);
      if (!lineMap.has(lineKey)) {
        lineMap.set(lineKey, []);
      }
      lineMap.get(lineKey).push(row);
    }

    const paragraphs = [];
    const sortedKeys = Array.from(byParagraph.keys()).sort((a, b) => {
      const [pa, ba, para] = a.split("-").map(Number);
      const [pb, bb, parb] = b.split("-").map(Number);
      if (pa !== pb) return pa - pb;
      if (ba !== bb) return ba - bb;
      return para - parb;
    });

    for (const pKey of sortedKeys) {
      const lineMap = byParagraph.get(pKey);
      const lineEntries = Array.from(lineMap.entries()).sort(
        (a, b) => Number(a[0]) - Number(b[0])
      );
      const lineBoxes = [];
      const lineTexts = [];

      for (const [, words] of lineEntries) {
        const sorted = words.sort((a, b) => a.wordNum - b.wordNum);
        const text = sorted.map((w) => w.text).join(" ").trim();
        if (!text) continue;
        const boxes = sorted.map((w) => ({
          x: w.left,
          y: w.top,
          w: w.width,
          h: w.height,
        }));
        const merged = mergeBoxes(boxes);
        if (!merged) continue;
        lineTexts.push(text);
        lineBoxes.push(merged);
      }

      if (lineTexts.length === 0) continue;
      const [pageStr, blockStr, parStr] = pKey.split("-");
      const page = Number(pageStr);
      const blockNum = Number(blockStr);
      const parNum = Number(parStr);
      paragraphs.push({
        page,
        blockNum,
        parNum,
        lineTexts,
        lineBoxes,
        bbox: mergeBoxes(lineBoxes),
      });
    }

    for (let i = 0; i < paragraphs.length; i += 1) {
      const current = paragraphs[i];
      const next = paragraphs[i + 1];
      const isHeading =
        current.lineTexts.length <= 2 &&
        current.lineTexts.every((line) => isHeadingLine(line));

      if (isHeading && next && next.page === current.page) {
        const mergedLines = current.lineTexts.concat(next.lineTexts);
        const mergedBoxes = current.lineBoxes.concat(next.lineBoxes);
        const mergedBox = mergeBoxes(mergedBoxes);
        const id = `kvkk-${String(current.page).padStart(2, "0")}-${chunks.length + 1}`;
        chunks.push({
          id,
          source: "kvkk.pdf",
          page: current.page,
          text: mergedLines.join("\n"),
          bbox: mergedBox,
          lineBoxes: mergedBoxes.map(clampBox),
          lineTexts: mergedLines,
        });
        i += 1;
        continue;
      }

      const id = `kvkk-${String(current.page).padStart(2, "0")}-${chunks.length + 1}`;
      chunks.push({
        id,
        source: "kvkk.pdf",
        page: current.page,
        text: current.lineTexts.join("\n"),
        bbox: current.bbox,
        lineBoxes: current.lineBoxes.map(clampBox),
        lineTexts: current.lineTexts,
      });
    }
  }

  await fs.writeFile(OUTPUT, JSON.stringify({ chunks }, null, 2), "utf8");
  await fs.writeFile(PAGES_OUTPUT, JSON.stringify({ pages }, null, 2), "utf8");
  console.log(`Wrote ${chunks.length} chunks to ${OUTPUT}`);
}

buildChunks().catch((err) => {
  console.error(err);
  process.exit(1);
});
