# 🧪 Email QA — Cheat Sheet (commands at hand)

Everything you need to run the full QA (PDF and Figma), Layer 1 (Playwright)
and Layer 2 (semantic agents). Copy and paste.

---

## ⚡ TL;DR — the fastest end-to-end

**One chat sentence = the entire flow.** In Copilot Chat, select **Email QA Orchestrator** and type:

```
QA pdfs/Test_01.pdf                                   # Review B — PDF
QA the Figma file https://www.figma.com/design/<KEY>/...?node-id=82-5404   # Review A — Figma
```

The orchestrator owns everything: it runs Playwright (30 checks) itself, runs the 3 LLM
agents (Copy / URL / Dates), writes **ONE** combined report (Playwright + agents in a
single file, with Actual/Expected for every issue), and opens the dashboard. You run
nothing manually.

> **Figma — which Dev tab?** If the file has several Dev pages (`Dev`, `Dev 1`, `Dev 2`),
> tell the orchestrator which one (e.g. "…, tab Dev 2"). It passes `FIGMA_PAGE="Dev 2"`
> so the parser targets that page directly. The tab is also encoded in the URL's
> `node-id`, so resolution stays cheap (no searching) and the token won't get blocked.

> **Terminal-only shortcut (no agents):** if you just want the deterministic layer
> without the LLM agents (e.g. in CI), run `npm run qa` directly — it also opens the
> dashboard:
> ```bash
> PDF_FILE="pdfs/Test_01.pdf" npm run qa                                   # PDF
> FIGMA_FILE="https://www.figma.com/design/<KEY>/...?node-id=82-5404" npm run qa  # Figma
> ```
> The agents run inside Copilot (LLM), so they cannot be triggered from a terminal command.

---

## 0. Setup (one time only)

```bash
npm install
npx playwright install

# Figma token (only for Figma Review) → .env file
echo 'FIGMA_TOKEN=figd_your_token_here' > .env
```

---

## 1. PDF Review

### Layer 1 + 2 (full QA: 30 checks + semantic validation + report)
```bash
PDF_FILE="pdfs/Test_01.pdf" npm run qa
```

### Layer 1 only (Playwright)
```bash
PDF_FILE="pdfs/Test_01.pdf" npm test
```

### Dump parsed data to JSON (input for the agents)
```bash
PDF_FILE="pdfs/Test_01.pdf" npm run --silent dump > /tmp/email-data.json
```

### Layer 2 — Agents (in Copilot Chat)
Select the **Email QA Orchestrator** agent and type:
```
QA pdfs/Test_01.pdf
```

---

## 2. Figma Review

> Include `?node-id=...` in the URL to avoid the expensive call and the `429` error.
> If the file has several Dev pages, add `FIGMA_PAGE="Dev 2"` to target the exact tab.

### Layer 1 + 2 (full QA reading directly from Figma)
```bash
FIGMA_FILE="https://www.figma.com/design/<KEY>/...?node-id=82-5404" npm run qa
# …or target a specific Dev tab:
FIGMA_FILE="https://www.figma.com/design/<KEY>/...?node-id=82-5404" FIGMA_PAGE="Dev 2" npm run qa
```

### Layer 1 only (Playwright)
```bash
FIGMA_FILE="https://www.figma.com/design/<KEY>/...?node-id=82-5404" npm test
```

### Dump parsed data to JSON
```bash
FIGMA_FILE="https://www.figma.com/design/<KEY>/..." npm run --silent dump > /tmp/email-data.json
```

### Layer 2 — Agents (in Copilot Chat)
Select the **Email QA Orchestrator** agent and type:
```
QA the Figma file https://www.figma.com/design/<KEY>/...?node-id=82-5404
```

---

## 3. View and compare results

```bash
# Aggregated dashboard with all reports (PDF + Figma side by side)
npm run dashboard
```

- Each run generates: `bug-reports/<source>-COMBINED-<date>.md`
  - PDF  → `bug-reports/<PDFName>-COMBINED-<date>.md`
  - Figma → `bug-reports/figma-<KEY>-COMBINED-<date>.md`
- Key report columns: **Actual vs Expected**.

---

## 4. What the agents do (Layer 2)

With a single sentence (`QA <source>`), the **Email QA Orchestrator**:

1. Runs `npm run qa` (Layer 1 — Playwright + deterministic checks).
2. Dumps the data to JSON (`npm run dump`).
3. Delegates in parallel to 3 specialists: **Copy** / **URL** / **Dates**.
4. Filters out false positives per `.github/agents/REVIEW-PRINCIPLES.md` (real defects only).
5. Marks each finding: **NEW** / **CONFIRMS** / **FALSE-ALARM-CLEARED**.
6. Writes **one combined report** in `bug-reports/`.
7. Regenerates and opens the **dashboard**.

The only thing you provide is the **source** (PDF path or Figma URL).

---

## 5. package.json shortcuts

| Command | What it does |
|---------|--------------|
| `npm run qa` | Full QA (needs `PDF_FILE=` or `FIGMA_FILE=`) |
| `npm run qa:fast` | QA of the `Test_01.pdf` PDF (preconfigured) |
| `npm test` | Playwright checks only |
| `npm run test:ui` | Playwright in interactive visual mode |
| `npm run dump` | Dumps the parsed email to JSON (uses `PDF_FILE=` or `FIGMA_FILE=`) |
| `npm run dashboard` | Regenerates and opens the HTML dashboard |

---

## 6. Notes / troubleshooting

- **Figma `429 Too Many Requests`**: the token is in cooldown from heavy use.
  Wait or use a token from another account. The system fails fast with a clear
  message (no infinite loop) and caches the Dev page for 24h to minimize calls.
- **Do NOT use** `npx tsx -e "..."` inline to dump data: pdfjs-dist hangs in
  `-e` mode. Always use `npm run dump`.
- If you run `npm run qa` **without** `PDF_FILE=` or `FIGMA_FILE=`, it defaults
  to `pdfs/Test_01.pdf`.
- Real PDFs go in `pdfs/`; reports go in `bug-reports/`.
