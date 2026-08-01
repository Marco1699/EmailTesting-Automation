# Email QA Automation

Validates emails exported from Figma (PDF) before production. Replaces the manual
QA checklist with two automatic layers:

| Layer | What it does | Deterministic | Where |
|------|----------|----------------|-------|
| **1 — Playwright** | ~30 structure checks: required info, UTMs, links, alt texts, light/dark consistency, spelling | ✅ Yes (source of truth) | `tests/email-qa.spec.ts` |
| **2 — Copilot Agents** | Second semantic pass over copy, URLs, and dates that regex cannot judge | ⚠️ Assisted (LLM) | `.github/agents/` |

Layer 1 decides whether the email passes. Layer 2 adds "human" judgment over what
only a semantic review catches. **Both report only objective defects**, never
style recommendations (see `.github/agents/REVIEW-PRINCIPLES.md`).

## Requirements

- Node.js v18+
- macOS / Linux / Windows
- (Layer 2) GitHub Copilot in VS Code, with the agents in `.github/agents/`

## Installation

```bash
npm install
npx playwright install
```

## Quick start

There are **two possible sources**: a PDF exported from Figma, or **directly from
Figma** via API (recommended — avoids exporting/downloading heavy PDFs).

### Option A — Directly from Figma (recommended)

```bash
# 1. Configure your Figma token (one time only) in .env
echo 'FIGMA_TOKEN=figd_your_token_here' > .env

# 2. Run the full QA pointing at the Figma file (URL or key)
FIGMA_FILE="https://www.figma.com/design/<KEY>/...?node-id=82-5404" npm run qa
```

> 💡 **About the rate limit:** the system automatically detects the file's "Dev"
> page (it reads the URL's `node-id` and remembers the result), so the expensive
> discovery call (`/files`) happens **only once per file** and you will almost
> never see a `429`. If the token still ends up in cooldown from heavy use, wait
> or use a token from another account. *(Optional manual override:
> `FIGMA_NODE="82:5404"`.)*

### Option B — From an exported PDF

```bash
# 1. Place your PDF exported from Figma
cp "path/your-email.pdf" pdfs/my-email.pdf

# 2. Run the full QA (Playwright + semantic code validation)
PDF_FILE="pdfs/my-email.pdf" npm run qa
```

```bash
# And in either case, open the visual dashboard with all the reports
npm run dashboard
```

The QA step generates `bug-reports/<source>-COMBINED-<date>.md` with the bugs (Actual
vs Expected). The dashboard displays them in `bug-reports/dashboard.html`.

### Layer 2 — Agents (semantic review)

In **Copilot Chat**, select the **Email QA Orchestrator** agent and ask it:

> QA `pdfs/my-email.pdf`

The orchestrator dumps the email data, delegates to 3 specialists (Copy / URL / Dates),
discards false positives per the rulebook, and writes a consolidated report + refreshes
the dashboard. Details in [`.github/agents/README.md`](.github/agents/README.md).

## Commands (`package.json`)

| Command | What it does |
|---------|----------|
| `FIGMA_FILE="..." npm run qa` | Full QA reading **directly from Figma** (no PDF) |
| `PDF_FILE="..." npm run qa` | Full QA from a PDF: 30 Playwright checks + semantic validation + report |
| `npm run dashboard` | Regenerates and opens the HTML dashboard from all reports |
| `FIGMA_FILE="..." npm run --silent dump` | Dumps the parsed email (Figma or PDF) to JSON (input for the agents) |
| `PDF_FILE="..." npm run --silent dump` | Same, from a PDF |
| `npm test` | Playwright tests only |
| `npm run test:ui` | Playwright in interactive visual mode |

> ⚠️ To dump data always use `npm run dump`. **Do not** use
> `npx tsx -e "..."` inline: pdfjs-dist does not release the event loop in `-e` mode and the
> command hangs without printing anything.


## Structure

```
TestingEmaills/
├── README.md                     ← you are here (entry point)
├── GUIDE.md                      ← detailed reference for the Layer 1 checks
├── SETUP.md                      ← installing Playwright from scratch
├── pdfs/
│   ├── *.pdf                     ← real PDFs to validate
│   └── _fixtures/                ← test PDFs (intentionally with bugs)
├── bug-reports/
│   ├── *-COMBINED-*.md           ← generated reports
│   └── dashboard.html            ← aggregated dashboard (the only HTML we keep)
├── tests/
│   ├── email-qa.spec.ts          ← the ~30 Playwright checks
│   ├── run-full-qa.ts            ← orchestrates Playwright + semantic code validation
│   ├── reporters/bug-reporter.ts ← writes the .md reports
│   └── helpers/
│       ├── pdf-parser.ts         ← extracts structured data from the PDF (pdfjs-dist)
│       ├── dump-pdf.ts           ← `npm run dump` (reliable JSON dump)
│       ├── spell-checker.ts      ← copy spelling
│       ├── link-validator.ts     ← URL validation
│       └── generate-dashboard.ts ← builds dashboard.html
└── .github/agents/
    ├── README.md                 ← how the agents work
    ├── REVIEW-PRINCIPLES.md      ← what counts as a defect (shared rulebook)
    ├── email-qa-orchestrator.agent.md
    ├── copy-reviewer.agent.md
    ├── url-reviewer.agent.md
    └── date-reviewer.agent.md
```

## Expected PDF format

The Figma PDF must include the **Dev Inputs** section (sender, campaign name,
deployment date, geotagging…), the **4 versions** (Mobile/Desktop × Light/Dark), and the
**ALT TEXT / HYPERLINK / LINK / CTA** sections. Full details in `GUIDE.md`.

## How to extend

- **New deterministic check:** add a `test()` in `tests/email-qa.spec.ts`.
- **Change what the agents report:** edit `.github/agents/REVIEW-PRINCIPLES.md`
  (it is the source of truth shared by the 4 agents).
- **Another PDF format:** adjust the regexes in `tests/helpers/pdf-parser.ts`.
