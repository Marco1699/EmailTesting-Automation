import {
  FigmaNode,
  parseFileKey,
  getFileCanvases,
  getNodes,
  findNodes,
  nodeIdFromUrl,
  getRememberedDevNode,
  rememberDevNode,
} from './figma-client';
import { buildEmailDataFromText, PdfEmailData, ImageInfo, PageImages } from './pdf-parser';

/**
 * Parses an email design directly from Figma into the same PdfEmailData shape
 * the PDF parser produces, so every downstream check and agent is unchanged.
 *
 * It relies on the team's dev-handoff conventions in Figma (identical to the
 * PDF export): a "Dev" page with a "Send Name:/Campaign Name:/..." inputs block,
 * module frames carrying "ALT TEXT:/LINK:/CTA:" text with dup= module IDs, and
 * four version frames labeled Mobile/Desktop × Light/Dark.
 */
export async function parseFigmaEmail(urlOrKey: string): Promise<PdfEmailData> {
  const fileKey = parseFileKey(urlOrKey);
  const root = await resolveEmailRoot(fileKey, urlOrKey);

  // Assemble the inputs.
  const devInputs = extractDevInputsText(root);
  const versions = extractVersions(root);
  const moduleText = extractModuleAnnotations(root);
  const versionsText = Object.values(versions).join('   ');

  const fullText = [devInputs, versionsText, moduleText]
    .filter(Boolean)
    .join('   ');

  const pageImages = extractPageImages(root);

  return buildEmailDataFromText(fullText, versions, pageImages);
}

/** True if a fetched node contains the FULL email: Dev Inputs + version frames. */
function looksLikeEmailRoot(root: FigmaNode | undefined): boolean {
  if (!root) return false;
  const hasDevInputs = findNodes(
    root,
    (n) => n.type === 'TEXT' && !!n.characters && n.visible !== false && /Send Name:/i.test(n.characters)
  ).length > 0;
  const hasVersions = findNodes(
    root,
    (n) => n.type === 'TEXT' && !!n.characters && n.visible !== false && /Subject Line\s*:/i.test(n.characters)
  ).length > 0;
  return hasDevInputs && hasVersions;
}

/**
 * Resolves the node subtree that holds the email, avoiding the expensive /files
 * discovery call whenever possible. Resolution order (cheapest first):
 *   1. FIGMA_NODE env override
 *   2. a node id remembered on disk for this file+page (from a previous run)
 *   3. the node-id embedded in the Figma URL (this is the tab/page you copied
 *      the link from, so it already identifies the correct Dev tab)
 *   4. /files discovery (last resort) — narrowed to the page named in FIGMA_PAGE
 *      (e.g. "Dev", "Dev 2") when provided, so it never guesses the wrong tab
 *      when several Dev pages exist. Its result is then remembered so this step
 *      never runs again for this file+page.
 * Each candidate is validated (must contain the "Send Name:" handoff) before use.
 */
async function resolveEmailRoot(fileKey: string, urlOrKey: string): Promise<FigmaNode> {
  const page = process.env.FIGMA_PAGE?.trim() || undefined;
  const candidates: string[] = [];
  const envNode = process.env.FIGMA_NODE;
  const remembered = getRememberedDevNode(fileKey, page);
  const urlNode = nodeIdFromUrl(urlOrKey);
  for (const id of [envNode, remembered, urlNode]) {
    if (id && !candidates.includes(id)) candidates.push(id);
  }

  for (const id of candidates) {
    try {
      const nodes = await getNodes(fileKey, [id]);
      const root = nodes[Object.keys(nodes)[0]];
      if (looksLikeEmailRoot(root)) {
        rememberDevNode(fileKey, id, page); // confirm/refresh so future runs skip /files
        return root;
      }
    } catch {
      /* try the next candidate */
    }
  }

  // Last resort: discover the Dev canvas via /files (rate-limited; cached 24h).
  const canvases = await getFileCanvases(fileKey);
  const devCanvas = page
    ? canvases.find((c) => normalizeName(c.name) === normalizeName(page)) ||
      canvases.find((c) => normalizeName(c.name).includes(normalizeName(page)))
    : canvases.find((c) => /\bdev\b/i.test(c.name)) ||
      canvases.find((c) => c.children !== undefined);
  if (!devCanvas) {
    throw new Error(
      page
        ? `No page matching "${page}" was found in the Figma file. ` +
          `Available pages: ${canvases.map((c) => c.name).join(', ')}.`
        : 'No "Dev" page was found in the Figma file.'
    );
  }
  const nodes = await getNodes(fileKey, [devCanvas.id]);
  const root = nodes[Object.keys(nodes)[0]];
  if (!root) {
    throw new Error(`Could not read node ${devCanvas.id} from the Figma file.`);
  }
  rememberDevNode(fileKey, devCanvas.id, page); // remember so /files never runs again
  return root;
}

/** Lowercases and collapses whitespace so page names compare tolerantly. */
function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Replaces single newlines with a 2+ space boundary so field regexes match. */
function normalize(text: string): string {
  return text.replace(/[\r\n]+/g, '   ').replace(/[ \t]{2,}/g, '   ').trim();
}

/**
 * Concatenates all TEXT under a node in spatial reading order (top-to-bottom,
 * then left-to-right), normalized, joined with 3-space boundaries.
 *
 * Sorting by position is essential: Figma's child array order is not guaranteed
 * to match the visual layout, and it can differ between otherwise-identical
 * frames (e.g. Light vs Dark). Without spatial sorting the same copy serializes
 * in different orders and the version-consistency check reports false mismatches.
 *
 * Only extracts text from visible layers (visible !== false).
 */
function collectText(node: FigmaNode): string {
  const ROW_TOLERANCE = 8; // px; texts within this Y band count as the same row
  return findNodes(node, (n) => n.type === 'TEXT' && !!n.characters && n.visible !== false)
    .slice()
    .sort((a, b) => {
      const ay = a.absoluteBoundingBox?.y ?? 0;
      const by = b.absoluteBoundingBox?.y ?? 0;
      if (Math.abs(ay - by) > ROW_TOLERANCE) return ay - by;
      return (a.absoluteBoundingBox?.x ?? 0) - (b.absoluteBoundingBox?.x ?? 0);
    })
    .map((n) => normalize(n.characters!))
    .filter(Boolean)
    .join('   ');
}

/** Finds the Dev Inputs block (the text node containing the handoff fields). */
function extractDevInputsText(root: FigmaNode): string {
  const node = findNodes(
    root,
    (n) => n.type === 'TEXT' && !!n.characters && n.visible !== false && /Send Name:/i.test(n.characters)
  )[0];
  return node ? normalize(node.characters!) : '';
}

/** Collects every module annotation text (ALT TEXT:/LINK:/CTA:/HYPERLINK:). */
function extractModuleAnnotations(root: FigmaNode): string {
  return findNodes(
    root,
    (n) =>
      n.type === 'TEXT' &&
      !!n.characters &&
      n.visible !== false &&
      /(ALT TEXT:|HYPERLINK(?:\s+TEXT)?:|CTA(?:\s+TEXT)?:|LINK:)/i.test(n.characters)
  )
    .map((n) => normalize(n.characters!))
    .join('   ');
}

const VERSION_KEYS: { key: keyof PdfEmailData['versions']; rx: RegExp }[] = [
  { key: 'mobileLight', rx: /mobile\s+light/i },
  { key: 'mobileDark', rx: /mobile\s+dark/i },
  { key: 'desktopLight', rx: /desktop\s+light/i },
  { key: 'desktopDark', rx: /desktop\s+dark/i },
];

/** Returns the version-label nodes with their X positions. */
function findVersionLabels(root: FigmaNode): { key: keyof PdfEmailData['versions']; x: number }[] {
  const labels: { key: keyof PdfEmailData['versions']; x: number }[] = [];
  for (const { key, rx } of VERSION_KEYS) {
    const node = findNodes(
      root,
      (n) => n.type === 'TEXT' && !!n.characters && n.visible !== false && rx.test(n.characters.trim().slice(0, 30))
    ).find((n) => n.absoluteBoundingBox);
    if (node) labels.push({ key, x: node.absoluteBoundingBox!.x });
  }
  return labels;
}

/** Returns frame/instance nodes that look like rendered email versions (tall, many texts). */
function findVersionFrames(root: FigmaNode): FigmaNode[] {
  return findNodes(root, (n) => (n.type === 'FRAME' || n.type === 'INSTANCE') && !!n.absoluteBoundingBox && n.visible !== false).filter((f) => {
    const texts = findNodes(f, (n) => n.type === 'TEXT' && !!n.characters && n.visible !== false);
    // A version frame contains the full email copy (subject + many text nodes).
    // Reduced from 5 to 3 to support component-based layouts.
    return texts.some((t) => /Subject Line\s*:/i.test(t.characters || '')) && texts.length >= 3;
  });
}

/** Maps each version label to the frame at the nearest X position. */
function extractVersions(root: FigmaNode): PdfEmailData['versions'] {
  const result: PdfEmailData['versions'] = {
    mobileLight: '',
    mobileDark: '',
    desktopLight: '',
    desktopDark: '',
  };

  const labels = findVersionLabels(root);
  const frames = findVersionFrames(root);
  if (!labels.length || !frames.length) return result;

  const used = new Set<string>();
  for (const label of labels) {
    let best: FigmaNode | undefined;
    let bestDist = Infinity;
    for (const f of frames) {
      if (used.has(f.id)) continue;
      const dist = Math.abs(f.absoluteBoundingBox!.x - label.x);
      if (dist < bestDist) {
        bestDist = dist;
        best = f;
      }
    }
    if (best) {
      used.add(best.id);
      result[label.key] = collectText(best);
    }
  }
  return result;
}

/** Builds per-version image metadata from nodes with image fills. */
function extractPageImages(root: FigmaNode): PageImages {
  const result: PageImages = {
    mobileLight: [],
    mobileDark: [],
    desktopLight: [],
    desktopDark: [],
  };

  const labels = findVersionLabels(root);
  const frames = findVersionFrames(root);
  if (!labels.length || !frames.length) return result;

  const used = new Set<string>();
  for (const label of labels) {
    let best: FigmaNode | undefined;
    let bestDist = Infinity;
    for (const f of frames) {
      if (used.has(f.id)) continue;
      const dist = Math.abs(f.absoluteBoundingBox!.x - label.x);
      if (dist < bestDist) {
        bestDist = dist;
        best = f;
      }
    }
    if (!best) continue;
    used.add(best.id);

    const raw = findNodes(
      best,
      (n) => !!n.fills && n.fills.some((fill) => fill.type === 'IMAGE') && !!n.absoluteBoundingBox
    ).map((n) => {
      const b = n.absoluteBoundingBox!;
      return { ref: n.name, x: b.x, y: b.y, width: b.width, height: b.height };
    });

    // Normalize positions relative to the top-left-most image of THIS version,
    // not absolute canvas coordinates. Each version frame sits at a different
    // canvas position (and its bounding box top can vary by a few px), so a
    // shared origin would make identical Light/Dark layouts compare unequal.
    // Anchoring to the first image preserves the relative spacing that actually
    // matters and matches the PDF parser's per-page coordinate convention.
    const minX = raw.length ? Math.min(...raw.map((r) => r.x)) : 0;
    const minY = raw.length ? Math.min(...raw.map((r) => r.y)) : 0;
    const imgs: ImageInfo[] = raw
      .map((r) => ({
        ref: r.ref,
        x: Math.round(r.x - minX),
        y: Math.round(r.y - minY),
        width: Math.round(r.width),
        height: Math.round(r.height),
      }))
      .sort((a, b) => (a.y - b.y) || (a.x - b.x));
    result[label.key] = imgs;
  }
  return result;
}
