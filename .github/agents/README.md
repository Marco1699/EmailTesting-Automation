# Email QA Agents

Project-versioned GitHub Copilot agents that add a **semantic second-pass** on top of the 30 deterministic Playwright checks. They live in the repo so the whole team gets them on clone.

## How the layers fit together

```
Email (Figma o PDF) ──▶ Layer 1: Playwright tests (regex/structure) ──▶ bug-reports/*.md   (source of truth, free, CI)
                                                                    └──▶ Layer 2: these agents (meaning/coherence)
```

Layer 1 owns structure: UTM params, image counts/sizes/positions, campaign format, spelling, alt-text presence, light/dark consistency.
Layer 2 (these agents) owns judgement: claims, alt-vs-image correctness, link destinations, date coherence.

## The agents

| Agent | File | Role |
|-------|------|------|
| **Email QA Orchestrator** | `email-qa-orchestrator.agent.md` | Entry point. Dumps the parsed email from Figma or PDF (`npm run dump`), reads the latest bug report, delegates to the three specialists, applies the final defect-vs-noise gate, and writes one consolidated `bug-reports/<source>-COMBINED-<date>.md`, then refreshes the dashboard. |
| Copy Reviewer | `copy-reviewer.agent.md` | Grammar/mechanics, claims/compliance, alt-text correctness (right image, placeholders, broken mechanics), cross-version copy coherence. (Spelling stays in Layer 1.) |
| URL Reviewer | `url-reviewer.agent.md` | Link **destination** relevance, `dup=` vs module, http/https, provable domain typos, business impact. (Param presence stays in Layer 1.) |
| Date & Event Reviewer | `date-reviewer.agent.md` | Dates not in the past, event logic, format ambiguity, and **date coherence across all four versions**. |

All four follow one shared rulebook, **`REVIEW-PRINCIPLES.md`**, which defines exactly
what counts as a defect (and the long list of false positives that must never be
reported). Edit that file to change review behavior — it keeps the agents reproducible
for anyone, with no reliance on prior chat context.

## Usage

One step. In Copilot Chat, pick **Email QA Orchestrator** from the agent selector and give it the source — **Review A (Figma)** or **Review B (PDF)**:

> QA the Figma file `https://figma.com/design/<KEY>/...`  ·  or  ·  QA `pdfs/YourEmail.pdf`

The orchestrator owns the whole flow end-to-end — you do NOT run anything manually. It:

1. Runs the deterministic layer itself: `<SOURCE> npm run qa` (the 30 Playwright checks + semantic code validation).
2. Dumps the parsed email (`<SOURCE> npm run --silent dump`).
3. Runs the 3 specialists (Copy / URL / Dates).
4. Writes **ONE** final report `bug-reports/<source>-COMBINED-<date>.md` — Playwright + agents merged in a single file — with a verdict, a reconciliation of NEW vs CONFIRMED vs cleared findings, and Actual/Expected for every issue.
5. Refreshes and opens `bug-reports/dashboard.html`.

> `<SOURCE>` is `FIGMA_FILE="https://figma.com/design/<KEY>/...?node-id=2192-11927"` (Review A, requires `FIGMA_TOKEN` in `.env`) or `PDF_FILE="pdfs/YourEmail.pdf"` (Review B).

> **Which Dev tab?** A file can have several Dev pages (`Dev`, `Dev 1`, `Dev 2`, …).
> The tab is normally encoded in the URL's `node-id` (the link you copy from that tab),
> so you usually don't need anything else. To be explicit, pass `FIGMA_PAGE="Dev 2"`
> and the parser targets that page by name instead of guessing.

> **Figma rate limit:** resolution is cheapest-first — the URL's `node-id`, then the
> node remembered on disk for that file+tab, and only as a last resort ONE `/files`
> lookup narrowed to `FIGMA_PAGE`. It never makes many calls hunting for the right
> page, so `429`s are rare. If the token is in a long cooldown from heavy use, wait or
> use a token from another Figma account. *(Optional manual override: `FIGMA_NODE="82:5404"`.)*

> **Dumping data:** always use `npm run dump` (script `tests/helpers/dump-pdf.ts`).
> Do NOT use inline `npx tsx -e "..."` — pdfjs-dist does not release the event loop in
> `-e` mode, so inline dumps hang and print nothing.

Confirmed defects go in the numbered bug list and the dashboard. Items that can't be
proven from extracted text (e.g. a single-version casing oddity that may render fine)
go in a separate **"needs visual verification"** section — they are never counted as
bugs.

The three specialists are `user-invocable: false` — they're meant to be driven by the orchestrator, but the orchestrator can also be asked to run just one ("only re-validate dates").

## Design notes

- Specialists are **read-only** (`tools: [read, search]`); only the orchestrator can run the parser (`execute`) and invoke subagents (`agent`).
- Agents never re-detect what regex already does reliably — they CONFIRM or add context, and focus on what only human-style review catches.
- Every finding is evidence-first: it must quote the exact copy / URL / alt / date it refers to.
- All defect/false-positive rules live in `REVIEW-PRINCIPLES.md`, not in any one agent's head — the review is fully reproducible without prior conversation context.
