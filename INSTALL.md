# Installation — Email QA

Quick guide to get the project running. ~5 minutes.

## 1. Requirements

- **Node.js v18 or higher** → check with `node -v`
  If you don't have it: https://nodejs.org (download the LTS version)
- **VS Code + GitHub Copilot** (only for Layer 2 agents)

## 2. Get the project

Copy the `TestingEmaills/` folder to your machine (for now via shared folder;
soon via git).

## 3. Install dependencies

Open a terminal **inside** the project folder:

```bash
cd TestingEmaills
npm install
```

## 4. Verify it works

```bash
PDF_FILE="pdfs/Test_01.pdf" npm run qa
```

You should see `✅ Playwright tests passed` and the path of a generated report.
If you see it, the installation is ready. ✅

## 5. Enable file editing for the orchestrator (one-time)

The **Email QA Orchestrator** agent needs permission to edit files (to write the consolidated report). VS Code should automatically suggest applying the workspace settings when you open the project, but if it doesn't:

**Option A — Let VS Code apply workspace settings:**
- When you open the project, VS Code may show a notification: *"This workspace has settings. Apply them?"*
- Click **"Apply"** or **"Yes"**

**Option B — Enable manually (if no notification appears):**
1. Press `Cmd+Shift+P` (Command Palette)
2. Type: `Preferences: Open User Settings (JSON)`
3. Press Enter
4. Add this line inside the `{...}`:
   ```json
   "github.copilot.chat.fileEditing.enabled": true
   ```
5. Save (`Cmd+S`)

This is a one-time setup. Once enabled, the orchestrator can write the final consolidated report automatically.

## 6. View the dashboard

```bash
npm run dashboard
```

Opens `bug-reports/dashboard.html` in the browser with all the reports.

---

## Validate your own email

There are two ways: **directly from Figma** (recommended) or from an exported PDF.

### Option A — Directly from Figma (recommended)

Avoids exporting/downloading heavy PDFs; reads the data via the Figma API.

```bash
# 1. Create a Figma token (one time only):
#    Figma → Settings → Security → Personal access tokens
#    Scope: "File content" (read-only). Copy it.

# 2. Save it in the project's .env file:
echo 'FIGMA_TOKEN=figd_your_token_here' > .env

# 3. Run the QA pointing at the Figma file URL (or key):
FIGMA_FILE="https://www.figma.com/design/<KEY>/...?node-id=2192-11927" npm run qa

# 4. Look at the dashboard
npm run dashboard
```

> 💡 The "Dev" page is detected automatically (from the URL's `node-id`, and it is
> remembered for future runs), so the expensive `/files` call happens only once
> per file and you will rarely see a `429`. If the token ends up in cooldown from
> heavy use, wait or use a token from another account.

### Option B — From an exported PDF

```bash
# 1. Copy your Figma PDF into the pdfs/ folder
cp "path/your-email.pdf" pdfs/my-email.pdf

# 2. Run the QA
PDF_FILE="pdfs/my-email.pdf" npm run qa

# 3. Look at the dashboard
npm run dashboard
```

## Layer 2 — Agents (optional, requires Copilot)

1. Open the project folder in **VS Code**.
2. In **Copilot Chat**, select the **Email QA Orchestrator** agent.
3. Type: `QA pdfs/my-email.pdf`

---

## Common problems

| Error | Solution |
|-------|----------|
| `command not found: node` | Install Node.js (step 1) |
| `Cannot find module` | Run `npm install` (step 3) |
| The command hangs when dumping data | Use `npm run dump`, never `npx tsx -e "..."` |
| The agent doesn't appear in Copilot | Open the project folder (not a loose file) in VS Code |
| `FIGMA_TOKEN is not defined` | Create `.env` with `FIGMA_TOKEN=figd_...` (Option A, step 2) |
| Figma `429 Too Many Requests` | The token is in cooldown from heavy use; wait or use a token from another account |
