---
name: verify
description: Prove a change works in the running server and viewer, not only that it parses. Use before calling a change done, or when asked to verify, check or demo a change.
---

# Verify a change

Run from the repo root of a fresh clone. No screen is needed for steps 1-3.

1. Install: `npm ci`.
2. Static gate: `bash scripts/check.sh`. It must end with `check.sh: all checks passed`.
3. Start the server with a placeholder key: `OPENAI_API_KEY=placeholder PORT=3000 node server/app.js`, then:
   - `curl -s localhost:3000/health` returns `{"ok":true}`.
   - Something that should fail: `curl -s -X POST localhost:3000/answer -H 'content-type: application/json' -d '{"query":""}'`
     returns 400 `{"error":"query is required"}`.
   - `curl -s -o /dev/null -w '%{http_code}' localhost:3000/data/pages.json` returns 200.
4. A real `/search` or `/answer` query needs a real key in `.env` and costs money; ask the user before running one.
   With their go-ahead, post a question about the statute and check that the returned citation has `highlightBoxes`
   and a `page` that exists in `data/pages.json`.
5. UI changes: open `http://localhost:3000` in the browser tool, ask a question, and screenshot the highlighted page.

Report what you ran and the output. If a step could not run (no key, no approval), say which one and why.
