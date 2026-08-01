# Email QA Automation - Usage Guide

## What is this?

An automated system that validates email designs exported from Figma in PDF format. It works in **two layers**:

1. **Deterministic layer (Playwright):** ~30 structure checks (required info, UTMs, links, alt texts, light/dark consistency). Fast, reliable, and the source of truth.
2. **Semantic layer (Copilot Agents):** a second "human" review pass over copy, URLs, and dates that a regex cannot judge. See `.github/agents/README.md`.

This guide documents the **deterministic layer** in detail. For the full flow (including agents) and the `npm` commands, start with the root **`README.md`**.

---

## Project Structure

```
TestingEmaills/
├── pdfs/
│   └── Test_01.pdf               ← Figma PDF to validate
├── tests/
│   ├── helpers/
│   │   ├── pdf-parser.ts         ← Extracts structured data from the PDF
│   │   └── link-validator.ts     ← URL validation logic
│   └── email-qa.spec.ts          ← Automated tests (checklist)
├── playwright.config.ts          ← Playwright configuration
├── package.json                  ← Dependencies
└── tsconfig.json                 ← TypeScript configuration
```

---

## How to Use

### 1. Prepare the PDF

Export the Figma design to PDF. The PDF must contain:
- The **Dev Inputs** section (sender, campaign name, deployment date, etc.)
- The **4 versions** of the email (Mobile Light, Mobile Dark, Desktop Light, Desktop Dark)
- The **ALT TEXT**, **HYPERLINK**, and **LINK** sections with the URLs and alt texts

### 2. Place the PDF

Copy the exported PDF into the `pdfs/` folder (test PDFs intentionally containing bugs live in `pdfs/_fixtures/`):

```bash
cp "path/to/file.pdf" pdfs/my-email.pdf
```

### 3. Run the full QA

```bash
PDF_FILE="pdfs/my-email.pdf" npm run qa
```

This runs the 30 Playwright checks + the semantic code validation and generates
a consolidated report in `bug-reports/`. For the visual dashboard:

```bash
npm run dashboard
```

> To also run the **agents** layer (Copy / URL / Dates), open the
> **Email QA Orchestrator** agent in Copilot Chat. See `.github/agents/README.md`.

### 4. View results

- In the terminal you will see a summary of passed/failed tests
- For a visual HTML report:

```bash
npx playwright show-report
```

---

## Test Sections

### Verify Info Needed (7 tests)

Validates that all the information required for production is present in the PDF.

| Test | What it validates |
|------|-----------|
| **Sender name is provided** | That a sender name exists (e.g. "Example Academy") |
| **Mailing address (email) is provided** | That a valid email with @ exists |
| **Subject lines are provided** | That there is at least 1 subject line and it doesn't exceed 100 characters |
| **Pre-headers are provided** | That there is at least 1 pre-header and it doesn't exceed 150 characters |
| **Campaign name follows format** | That the campaign name ends in MMDDYYYY and uses underscores |
| **Deployment date is provided** | That a date exists in MM/DD/YYYY format |
| **Geotagging is specified** | That geotagging is indicated (e.g. "National") |

**If it fails:** It means information is missing from the "Dev Inputs" section of the Figma.

---

### Verify Content (9 tests)

Validates the email content: copy, links, alt texts, and CTAs.

| Test | What it validates |
|------|-----------|
| **Body copy is present** | That the email has text content (minimum 100 characters) |
| **Shipping code → disclaimer** | If there is a shipping/promo code, verifies that a disclaimer with an asterisk exists |
| **Alt texts are provided** | That images have alt text defined (not empty, not just "Decoration") |
| **All links include "en-us"** | That example.com links contain "en-us" in the path |
| **All links include module number** | That each link has the `dup=` parameter with a module identifier |
| **All links have UTM parameters** | That each link has `utm_source`, `utm_medium`, and `utm_campaign` |
| **UTM campaign matches campaign name** | That the `utm_campaign` value matches the campaign name from the brief |
| **CTAs are present and have valid links** | That CTAs exist and their URLs have UTMs, en-us, and module |

**If it fails:** It indicates a real problem that must be fixed before going to production.

---

### Light/Dark Mode Consistency (3 tests)

Verifies that the light and dark versions have the same content.

| Test | What it validates |
|------|-----------|
| **Mobile Light and Dark same content** | That the text/copy is identical between mobile light and dark |
| **Desktop Light and Dark same content** | That the text/copy is identical between desktop light and dark |
| **All 4 versions are present** | That the 4 versions exist in the PDF |

**If it fails:** There is different content between the light/dark versions (possibly one version was not updated).

---

### Validate Consistency (3 tests)

General consistency checks.

| Test | What it validates |
|------|-----------|
| **CTAs text is consistent** | That the CTA texts are not empty |
| **No broken URL patterns** | That URLs don't have broken spaces (a common problem when exporting PDFs) |
| **Campaign name in UTMs consistent** | That all URLs use the same campaign name in their UTMs |

**If it fails:** There are inconsistencies between the email modules.

---

## Interpreting the Results

### All green (✓)
```
21 passed (2.7s)
```
The design is ready for production.

### With failures (✘)
```
1 failed
  [email-qa] › Verify Content › All links include "en-us"
20 passed
```
The report indicates exactly which links don't have "en-us". Fix in Figma and re-export/test.

---

## Customization

### Change the PDF path

In `tests/email-qa.spec.ts`, line 12:

```typescript
const PDF_PATH = path.resolve(__dirname, '../pdfs/Test_01.pdf');
```

### Add new validations

Add a new `test()` inside the corresponding `test.describe` in `email-qa.spec.ts`:

```typescript
test('My new validation', () => {
  // emailData contains all the info extracted from the PDF
  expect(emailData.sendName).toContain('Academy');
});
```

### Adapt to another PDF format

If the Figma structure changes, adjust the regexes in `tests/helpers/pdf-parser.ts`.

---

## Quick Commands

```bash
# Full QA (Playwright + semantic validation) — recommended
PDF_FILE="pdfs/my-email.pdf" npm run qa

# Regenerate and open the visual dashboard
npm run dashboard

# Dump the parsed PDF data to JSON (for the agents)
PDF_FILE="pdfs/my-email.pdf" npm run --silent dump > /tmp/email-data.json

# Playwright tests only (no consolidated report)
npm test

# Run only one Playwright section
npx playwright test tests/email-qa.spec.ts -g "Verify Info"
npx playwright test tests/email-qa.spec.ts -g "Verify Content"
npx playwright test tests/email-qa.spec.ts -g "Light/Dark"
npx playwright test tests/email-qa.spec.ts -g "Consistency"

# View Playwright's native HTML report
npx playwright show-report
```

---

## PDF Requirements (Expected Format)

For the parser to work correctly, the PDF exported from Figma must have:

1. **"Dev Inputs" section** with fields:
   - `Send Name:` value
   - `Mailing Address:` value
   - `Campaign Name:` value
   - `Deployment Date:` value
   - `Time, Time Zone:` value
   - `Geotagging:` value

2. **Subject Lines** with format:
   ```
   Subject Line Option 1:
   Subject text
   ```

3. **Pre-Headers** with format:
   ```
   Pre-Header Option 1:
   Pre-header text
   ```

4. **4 versions** of the email (Mobile Light/Dark, Desktop Light/Dark)

5. **Links section** with format:
   ```
   ALT TEXT: description
   HYPERLINK: visible text
   LINK: https://full-url-with-utms
   CTA: button text
   LINK: https://cta-url
   ```
