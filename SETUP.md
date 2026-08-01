# Installation guide - Playwright with TypeScript

## Prerequisites
- Node.js installed (v18+)
- npm

## Installation steps

### 1. Initialize the Playwright project

```bash
npm init playwright@latest
```

The wizard will ask you:
- **Language:** TypeScript
- **Tests folder:** `tests`
- **GitHub Actions workflow:** No (optional)
- **Install browsers:** Yes

This automatically:
- Creates `package.json`
- Installs `@playwright/test` and `@types/node`
- Generates `playwright.config.ts`
- Generates `tests/example.spec.ts`
- Downloads the browsers (Chromium, Firefox, WebKit)

### 2. (Optional) If you need to reinstall the browsers

```bash
npx playwright install
```

## Useful commands

| Command | Description |
|---------|-------------|
| `npx playwright test` | Run all tests |
| `npx playwright test --ui` | Interactive visual mode |
| `npx playwright test --project=chromium` | Run only in Chrome |
| `npx playwright test --debug` | Debug mode |
| `npx playwright codegen` | Record actions and generate tests |
| `npx playwright test example` | Run a specific file |

## Project structure

```
TestingEmaills/
├── playwright.config.ts    # Playwright configuration
├── package.json            # Dependencies
├── tests/
│   └── example.spec.ts    # Example test
└── node_modules/
```
