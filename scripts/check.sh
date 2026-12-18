#!/usr/bin/env bash
# Local and CI gate: every fast check this repo has. Runs from a fresh clone, makes no paid API calls.
# Exits non-zero if any check fails and lists the failures at the end.
set -u
cd "$(dirname "$0")/.."

[ -d node_modules ] || npm ci --no-audit --no-fund || exit 1

failed=()
run() {
  local name="$1"; shift
  echo "==> $name"
  if ! "$@"; then failed+=("$name"); fi
}

run "syntax: server/app.js"           node --check server/app.js
run "syntax: scripts/build-chunks.js" node --check scripts/build-chunks.js
run "syntax: scripts/build-index.js"  node --check scripts/build-index.js
run "syntax: web/index.html inline script" node -e '
  const html = require("fs").readFileSync("web/index.html", "utf8");
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (!blocks.length) throw new Error("no inline script found");
  blocks.forEach((code) => new (require("vm").Script)(code, { filename: "web/index.html" }));
'
run "data files agree" node -e '
  const c = require("./data/chunks.json").chunks, i = require("./data/index.json"), p = require("./data/pages.json").pages;
  if (c.length !== i.chunks.length) throw new Error("chunks.json has " + c.length + " chunks, index.json " + i.chunks.length);
  const dims = new Set(i.chunks.map((x) => x.embedding.length));
  if (dims.size !== 1) throw new Error("index.json mixes embedding sizes: " + [...dims]);
  const missing = [...new Set(c.map((x) => String(x.page)))].filter((n) => !p[n]);
  if (missing.length) throw new Error("pages.json has no size for page(s) " + missing.join(","));
  console.log(c.length + " chunks, " + Object.keys(p).length + " pages, embedding size " + [...dims][0]);
'

# Server smoke: boots with a placeholder key, answers /health, rejects an empty query
# before any outbound call.
smoke() {
  local port=3917 pid ok=0
  OPENAI_API_KEY=placeholder PORT=$port node server/app.js >/dev/null 2>&1 &
  pid=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    curl -sf "http://127.0.0.1:$port/health" >/dev/null && { ok=1; break; }
    sleep 0.5
  done
  if [ $ok -eq 1 ]; then
    code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' \
      -d '{"query":""}' "http://127.0.0.1:$port/answer")
    [ "$code" = "400" ] || { echo "empty query returned $code, expected 400"; ok=0; }
  else
    echo "server did not answer /health"
  fi
  kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null
  [ $ok -eq 1 ]
}
run "server smoke" smoke

echo
if [ ${#failed[@]} -eq 0 ]; then
  echo "check.sh: all checks passed"
  exit 0
fi
echo "check.sh: FAILED: ${failed[*]}"
exit 1
