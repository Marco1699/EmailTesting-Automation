import * as fs from 'fs';
import * as path from 'path';

/**
 * Minimal .env loader (no dependency). Loads KEY=VALUE pairs from the project
 * root .env into process.env if not already set. Runs once on import.
 *
 * We deliberately avoid adding the `dotenv` package to keep install light;
 * the format we need is just `FIGMA_TOKEN=...`.
 */
let loaded = false;

export function loadEnv(): void {
  if (loaded) return;
  loaded = true;
  const envPath = path.resolve(__dirname, '../../.env');
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnv();
