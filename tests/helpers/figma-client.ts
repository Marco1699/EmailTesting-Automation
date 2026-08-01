/**
 * Minimal Figma REST API client.
 *
 * Only fetches the structured node JSON we need (text, layer names, bounding
 * boxes) — never the rendered image bytes — so a request is a few KB / MB
 * instead of the multi-MB PDF export. Auth uses a personal access token with
 * read-only "File content" scope.
 */

import './load-env';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';

const FIGMA_API = 'https://api.figma.com/v1';

// Disk cache so repeated calls reuse one fetch instead of hammering the API and
// tripping Figma's 429 rate limit. The /files canvas-discovery call is the most
// expensive and its structure is stable, so it gets a long TTL; node data is
// kept fresh with a short TTL.
const CACHE_DIR = path.join(os.tmpdir(), 'figma-qa-cache');
const NODE_TTL_MS = 5 * 60 * 1000; // 5 minutes for node/content data
const DISCOVERY_TTL_MS = 24 * 60 * 60 * 1000; // 24h for canvas listing (depth=1)

function ttlFor(apiPath: string): number {
  return apiPath.includes('depth=1') ? DISCOVERY_TTL_MS : NODE_TTL_MS;
}

function cacheFileFor(apiPath: string): string {
  const hash = crypto.createHash('md5').update(apiPath).digest('hex');
  return path.join(CACHE_DIR, `${hash}.json`);
}

function readCache(apiPath: string): any | null {
  try {
    const file = cacheFileFor(apiPath);
    const stat = fs.statSync(file);
    if (Date.now() - stat.mtimeMs > ttlFor(apiPath)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeCache(apiPath: string, data: any): void {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cacheFileFor(apiPath), JSON.stringify(data));
  } catch {
    /* cache is best-effort */
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Persistent map of fileKey (optionally namespaced by page/tab) → resolved Dev
 * node id. Unlike the HTTP response cache above, this never expires: once we
 * discover (or confirm) which node holds the email, every future run reuses it
 * and NEVER calls the expensive /files discovery endpoint again — the main
 * source of 429 rate limits.
 */
const DEV_NODE_STORE = path.join(CACHE_DIR, 'dev-nodes.json');

/**
 * Store key for a file. When a specific page/tab is targeted (e.g. "Dev 2"),
 * the key is namespaced so switching between "Dev 1" and "Dev 2" in the SAME
 * file never reuses the wrong remembered node.
 */
function devNodeKey(fileKey: string, page?: string): string {
  const p = page?.trim().toLowerCase();
  return p ? `${fileKey}::${p}` : fileKey;
}

export function getRememberedDevNode(fileKey: string, page?: string): string | undefined {
  try {
    const map = JSON.parse(fs.readFileSync(DEV_NODE_STORE, 'utf8'));
    return map[devNodeKey(fileKey, page)];
  } catch {
    return undefined;
  }
}

export function rememberDevNode(fileKey: string, nodeId: string, page?: string): void {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    let map: Record<string, string> = {};
    try {
      map = JSON.parse(fs.readFileSync(DEV_NODE_STORE, 'utf8'));
    } catch {
      /* start fresh */
    }
    map[devNodeKey(fileKey, page)] = nodeId;
    fs.writeFileSync(DEV_NODE_STORE, JSON.stringify(map));
  } catch {
    /* best-effort */
  }
}

/** Extracts a node id from a Figma URL's node-id param (e.g. 2192-11927 → 2192:11927). */
export function nodeIdFromUrl(urlOrKey: string): string | undefined {
  const m = urlOrKey.match(/node-id=([0-9]+)-([0-9]+)/);
  return m ? `${m[1]}:${m[2]}` : undefined;
}

export interface FigmaNode {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  characters?: string;
  children?: FigmaNode[];
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
  fills?: Array<{ type: string }>;
}

function getToken(): string {
  const token = process.env.FIGMA_TOKEN;
  if (!token) {
    throw new Error(
      'FIGMA_TOKEN is not defined. Create a token in Figma → Settings → Security → ' +
        'Personal access tokens (scope: File content, read-only) and put it in the .env file.'
    );
  }
  return token;
}

async function figmaGet(apiPath: string): Promise<any> {
  const cached = readCache(apiPath);
  if (cached) return cached;

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(`${FIGMA_API}${apiPath}`, {
      headers: { 'X-Figma-Token': getToken() },
    });
    if (res.ok) {
      const json = await res.json();
      writeCache(apiPath, json);
      return json;
    }
    if (res.status === 429 && attempt < maxAttempts) {
      // Exponential backoff, optionally guided by Retry-After — but always
      // capped: Figma sometimes returns an absurd Retry-After (hours), which we
      // must never sleep on. If the server asks for an unreasonably long wait,
      // fail fast with a clear message instead of hanging.
      const retryAfter = Number(res.headers.get('retry-after'));
      const MAX_WAIT_MS = 30000;
      if (Number.isFinite(retryAfter) && retryAfter * 1000 > MAX_WAIT_MS) {
        const body = await res.text().catch(() => '');
        const mins = Math.round(retryAfter / 60);
        throw new Error(
          `Figma API 429: this token is in cooldown and asks to wait ~${mins} min ` +
            `(${Math.round(mins / 60)} h approx).\n` +
            `It is a token/user-level limit from too many calls; it affects all ` +
            `endpoints. Solutions: wait for the cooldown to finish, or use a token from ANOTHER Figma ` +
            `account. Detail: ${body.slice(0, 200)}`
        );
      }
      const wait = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : Math.min(2000 * 2 ** (attempt - 1), MAX_WAIT_MS); // 2s,4s,8s,16s (cap 30s)
      console.warn(`⏳ Figma rate limit (429); retrying in ${Math.round(wait / 1000)}s (attempt ${attempt}/${maxAttempts - 1})...`);
      await sleep(wait);
      continue;
    }
    const body = await res.text().catch(() => '');
    if (res.status === 429) {
      throw new Error(
        `Figma API 429: rate limit exhausted for this token after ${maxAttempts - 1} retries.\n` +
          `Wait a few minutes and try again. If it persists, the token is in a prolonged ` +
          `cooldown: use a token from another Figma account. Detail: ${body.slice(0, 200)}`
      );
    }
    throw new Error(`Figma API ${res.status} ${res.statusText} for ${apiPath}\n${body.slice(0, 300)}`);
  }
  throw new Error(`Figma API: retries exhausted for ${apiPath}`);
}

/** Extracts the file key from a full Figma URL or returns the input if already a key. */
export function parseFileKey(input: string): string {
  const m = input.match(/figma\.com\/(?:file|design)\/([A-Za-z0-9]+)/);
  return m ? m[1] : input;
}

/** Lightweight call: document with only top-level canvases (depth=1). */
export async function getFileCanvases(fileKey: string): Promise<FigmaNode[]> {
  const data = await figmaGet(`/files/${fileKey}?depth=1`);
  return data.document.children as FigmaNode[];
}

/** Fetches the full subtree(s) for the given node id(s). */
export async function getNodes(fileKey: string, ids: string[]): Promise<Record<string, FigmaNode>> {
  const data = await figmaGet(`/files/${fileKey}/nodes?ids=${ids.join(',')}`);
  const out: Record<string, FigmaNode> = {};
  for (const id of Object.keys(data.nodes)) {
    out[id] = data.nodes[id].document as FigmaNode;
  }
  return out;
}

/** Depth-first collect of all descendant nodes (including the root) matching a predicate. */
export function findNodes(root: FigmaNode, pred: (n: FigmaNode) => boolean): FigmaNode[] {
  const acc: FigmaNode[] = [];
  const walk = (n: FigmaNode) => {
    if (pred(n)) acc.push(n);
    (n.children || []).forEach(walk);
  };
  walk(root);
  return acc;
}
