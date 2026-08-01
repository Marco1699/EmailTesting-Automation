# QA Review Principles — What Counts as a Defect

This is the shared rulebook for every QA reviewer agent (Copy, URL, Date) and the
Orchestrator. It exists so the review is **reproducible by anyone**, without relying
on prior chat context. If you change what the agents report, change it here too.

## The one question

Before reporting anything, ask:

> **"Is this objectively broken, factually wrong, or inconsistent across versions —
> or am I just suggesting a version I'd prefer?"**

If it's a preference, a suggestion, or a guess: **stay silent**. A false positive is
worse than a missed nitpick. QA reports defects, not opinions. QA is not a copywriter.

## ✅ Report (these ARE defects)

- **Cross-version mismatch** — the same field (date, CTA label, claim, alt text, name)
  differs between Mobile/Desktop or Light/Dark.
- **Date defects** — deployment date in the past, event already passed, weekday that
  doesn't match the calendar date, a campaign-name *structured date suffix* that
  disagrees with the deployment date.
- **Broken links** — provable domain typo of the intended brand, `http://` where
  `https://` is expected, a `dup=` module ID that doesn't match its module, a CTA
  pointing at a demonstrably wrong destination.
- **Indisputable grammar/mechanics** — wrong article, subject-verb disagreement,
  doubled/missing word, broken/empty merge tag, truncated text.
- **Contradictory claims/numbers** — proof/ABV/age/awards that disagree with
  themselves elsewhere in the same email.
- **Placeholder/empty alt text** on a meaningful image.

## ❌ NEVER report (these are false positives)

Each rule below comes from a real case that must never be flagged again:

1. **Working URLs that merely look unusual.** An uncommon TLD (e.g. non-`.com`) that
   still opens correctly is not a bug. Never speculate that another version exists.
2. **Proper-noun spelling.** Never assert a person/brand/place name is "misspelled" —
   you cannot know the correct spelling. Only flag a name if it **differs between
   versions**.
3. **Lowercase day/month/word from PDF extraction.** Extracted text is often lowercase
   while the email renders it uppercase via `text-transform`/styling. A single-version
   casing oddity is NOT a confirmed bug — route it to "needs visual verification".
4. **Tone / voice / register.** "Hype", "salesy", "FOMO", "informal", "slang",
   clichéd, "could sound more premium" — tone is the copywriter's decision.
5. **Tone in pre-headers/subjects.** Same as above; a punchy or urgent subject line is
   a choice, not a defect.
6. **Informal register** ("level up", etc.) — not a defect if grammatical and clear.
7. **Rewrites of understandable copy.** If a sentence is grammatical and clear, do not
   propose a "better" preposition/idiom/phrasing.
8. **Informal phrasing** ("go crazy for", etc.) — a stylistic choice, not an error.
9. **Missing year on a date.** A recommendation, not an error.
10. **Unexplained jargon/acronyms** (SOPs, etc.). Expanding them is an enhancement, not
    a defect.
11. **"Verify…" / "confirm…" / "warrants checking" notes.** If you cannot prove it's
    wrong with the data you have, do not raise it. An unverifiable slug/handle is not a
    defect.

## Internal vs customer-facing

Only judge what the customer actually sees: `versions.*`, `subjectLines`,
`preHeaders`, `ctas[].text`, `altTexts[].text`, and the visible body copy.

**Internal/technical identifiers are out of scope for spelling/casing/wording:**
campaign names, module IDs (`M4_CTA2`), tracking parameters, dev notes. For a campaign
name, validate ONLY its structured functional parts (e.g. the `MMDDYYYY` date suffix vs
the deployment date) — never the descriptive label words inside it.

## Needs-visual-verification bucket

Anything you cannot confirm from extracted text alone (most commonly a single-version
casing oddity) is **not** a bug. It goes in a separate "needs visual verification"
section, never in the bug count or the verdict. It's a heads-up for a human to glance
at the render — nothing more.
