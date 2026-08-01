import * as fs from 'fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface PdfEmailData {
  // Dev Inputs
  sendName: string;
  mailingAddress: string;
  campaignName: string;
  deploymentDate: string;
  timeAndZone: string;
  geotagging: string;

  // Subject & PreHeader
  subjectLines: string[];
  preHeaders: string[];

  // Content
  bodyText: string;

  // Links with metadata
  links: LinkEntry[];

  // Alt texts
  altTexts: AltTextEntry[];

  // CTAs
  ctas: CtaEntry[];

  // Raw text per version
  versions: {
    mobileLight: string;
    mobileDark: string;
    desktopLight: string;
    desktopDark: string;
  };

  // Image metadata per version
  pageImages: PageImages;
}

export interface LinkEntry {
  hyperlink: string;
  url: string;
  module: string; // e.g. M7_TXT9, M2_CTA
}

export interface AltTextEntry {
  text: string;
}

export interface CtaEntry {
  text: string;
  url: string;
  module: string;
}

export interface ImageInfo {
  ref: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageImages {
  mobileLight: ImageInfo[];
  mobileDark: ImageInfo[];
  desktopLight: ImageInfo[];
  desktopDark: ImageInfo[];
}

export async function parsePdfEmail(pdfPath: string): Promise<PdfEmailData> {
  const dataBuffer = new Uint8Array(fs.readFileSync(pdfPath));
  const doc = await pdfjsLib.getDocument({ data: dataBuffer }).promise;

  // Read all pages
  const pageTexts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const textContent = await page.getTextContent();
    pageTexts.push(textContent.items.map((item: any) => item.str).join(' '));
  }

  // For multi-page PDFs (one page per version), combine all text
  const fullText = pageTexts.join(' ');

  // Extract annotations from all pages
  const embeddedLinks: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const annotations = await page.getAnnotations();
    embeddedLinks.push(
      ...annotations
        .filter((a: any) => a.subtype === 'Link' && a.url)
        .map((a: any) => a.url)
    );
  }

  // For multi-page PDFs (4 pages = 4 versions), assign pages to versions
  const isMultiPage = doc.numPages >= 4;
  const versions = isMultiPage
    ? {
        mobileLight: pageTexts[0] || '',
        mobileDark: pageTexts[1] || '',
        desktopLight: pageTexts[2] || '',
        desktopDark: pageTexts[3] || '',
      }
    : extractVersions(fullText);

  return buildEmailDataFromText(
    fullText,
    versions,
    isMultiPage
      ? await extractPageImages(doc)
      : { mobileLight: [], mobileDark: [], desktopLight: [], desktopDark: [] }
  );
}

/**
 * Assembles a PdfEmailData object from already-extracted text.
 *
 * This is the shared, source-agnostic core: it runs the regex extractors on a
 * `fullText` string plus pre-computed per-version texts and image metadata.
 * Both the PDF parser and the Figma parser feed into this, so the 30 Playwright
 * checks and the agents see an identical data contract regardless of source.
 */
export function buildEmailDataFromText(
  fullText: string,
  versions: PdfEmailData['versions'],
  pageImages: PageImages
): PdfEmailData {
  return {
    sendName: extractField(fullText, 'Send Name:'),
    mailingAddress: extractField(fullText, 'Mailing Address:'),
    campaignName: extractField(fullText, 'Campaign Name:'),
    deploymentDate: extractField(fullText, 'Deployment Date:'),
    timeAndZone: extractField(fullText, 'Time, Time Zone:'),
    geotagging: extractField(fullText, 'Geotagging:'),
    subjectLines: extractSubjectLines(fullText),
    preHeaders: extractPreHeaders(fullText),
    bodyText: fullText,
    links: extractLinks(fullText),
    altTexts: extractAltTexts(fullText),
    ctas: extractCtas(fullText),
    versions,
    pageImages,
  };
}

async function extractPageImages(doc: any): Promise<PageImages> {
  const keys: (keyof PageImages)[] = ['mobileLight', 'mobileDark', 'desktopLight', 'desktopDark'];
  const result: PageImages = { mobileLight: [], mobileDark: [], desktopLight: [], desktopDark: [] };

  for (let p = 0; p < Math.min(doc.numPages, 4); p++) {
    const page = await doc.getPage(p + 1);
    const ops = await page.getOperatorList();
    const images: ImageInfo[] = [];
    let currentTransform = [1, 0, 0, 1, 0, 0];
    const transformStack: number[][] = [];

    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];

      if (fn === (pdfjsLib as any).OPS.save) {
        transformStack.push([...currentTransform]);
      } else if (fn === (pdfjsLib as any).OPS.restore) {
        currentTransform = transformStack.pop() || [1, 0, 0, 1, 0, 0];
      } else if (fn === (pdfjsLib as any).OPS.transform) {
        currentTransform = args;
      } else if (fn === (pdfjsLib as any).OPS.paintImageXObject) {
        const t = currentTransform;
        images.push({
          ref: args[0],
          x: Math.round(t[4]),
          y: Math.round(t[5]),
          width: Math.round(Math.abs(t[0])),
          height: Math.round(Math.abs(t[3])),
        });
      }
    }
    result[keys[p]] = images;
  }
  return result;
}

function extractField(text: string, label: string): string {
  const regex = new RegExp(`${label}\\s*(.+?)(?=\\s{2,}|$)`, 'i');
  const match = text.match(regex);
  return match ? match[1].trim() : '';
}

function extractSubjectLines(text: string): string[] {
  const lines: string[] = [];

  // Try multiple options format first: "Subject Line Option 1:"
  const multiRegex = /Subject Line Option \d+\s*:\s*\n?\s*(.+?)(?=\s*Subject Line Option|\s*[CR]#|\s*Pre-Header)/g;
  let match;
  while ((match = multiRegex.exec(text)) !== null) {
    const line = match[1].trim();
    if (line) lines.push(line);
  }

  // Fallback: single "Subject Line:" format
  if (lines.length === 0) {
    const singleRegex = /Subject Line\s*:\s*\n?\s*(.+?)(?=\s{2,}|\s*[CR]#|\s*Pre-Header|\s*<)/g;
    while ((match = singleRegex.exec(text)) !== null) {
      const line = match[1].trim();
      if (line) lines.push(line);
    }
  }

  // Deduplicate (appears once per version)
  return [...new Set(lines)];
}

function extractPreHeaders(text: string): string[] {
  const headers: string[] = [];

  // Try multiple options format: "Pre-Header Option 1:"
  const multiRegex = /Pre-Header Option \d+\s*:\s*\n?\s*(.+?)(?=\s*Pre-Header Option|\s*View this email|\s{3,})/g;
  let match;
  while ((match = multiRegex.exec(text)) !== null) {
    const header = match[1].trim();
    if (header) headers.push(header);
  }

  // Fallback: single "Pre-Header:" format
  if (headers.length === 0) {
    const singleRegex = /Pre-Header\s*:\s*\n?\s*(.+?)(?=\s{2,}|\s*View this email|\s*<)/g;
    while ((match = singleRegex.exec(text)) !== null) {
      const header = match[1].trim();
      if (header) headers.push(header);
    }
  }

  // Deduplicate (appears once per version)
  return [...new Set(headers)];
}

function extractLinks(text: string): LinkEntry[] {
  const links: LinkEntry[] = [];
  const seen = new Set<string>();

  // Pattern 1: HYPERLINK: <text> LINK: <url> (standard format)
  const hyperlinkRegex = /HYPERLINK:\s*(.+?)\s*LINK:\s*(https?:[^\n]*?)(?=\s+ALT TEXT:|\s+HYPERLINK(?:\sTEXT)?:|\s+CTA(?:\sTEXT)?:|\s*$)/gi;
  let match;
  while ((match = hyperlinkRegex.exec(text)) !== null) {
    const hyperlink = match[1].trim();
    const rawUrl = match[2].replace(/\s+/g, '').trim();
    const moduleMatch = rawUrl.match(/dup=([A-Z0-9_]+)/i);
    const key = `${hyperlink}|${rawUrl}`;
    if (!seen.has(key)) {
      seen.add(key);
      links.push({ hyperlink, url: rawUrl, module: moduleMatch ? moduleMatch[1] : '' });
    }
  }

  // Pattern 2: HYPERLINK TEXT: <text> LINK: <url> (Test_01 format)
  const hyperlinkTextRegex = /HYPERLINK TEXT:\s*(.+?)\s*LINK:\s*(https?:[^\n]*?)(?=\s+ALT TEXT:|\s+HYPERLINK(?:\sTEXT)?:|\s+CTA(?:\sTEXT)?:|\s*$)/gi;
  while ((match = hyperlinkTextRegex.exec(text)) !== null) {
    const hyperlink = match[1].trim();
    const rawUrl = match[2].replace(/\s+/g, '').trim();
    const moduleMatch = rawUrl.match(/dup=([A-Z0-9_]+)/i);
    const key = `${hyperlink}|${rawUrl}`;
    if (!seen.has(key)) {
      seen.add(key);
      links.push({ hyperlink, url: rawUrl, module: moduleMatch ? moduleMatch[1] : '' });
    }
  }

  // Pattern 3: ALT TEXT: <text> LINK: <url> (ALT TEXT + LINK format - image links)
  const altLinkRegex = /ALT TEXT:\s*(.+?)\s*LINK:\s*(https?:[^\n]*?)(?=\s+ALT TEXT:|\s+HYPERLINK(?:\sTEXT)?:|\s+CTA(?:\sTEXT)?:|\s+Subject Line\s*:|\s*$)/gi;
  while ((match = altLinkRegex.exec(text)) !== null) {
    const hyperlink = match[1].trim();
    const rawUrl = match[2].replace(/\s+/g, '').trim();
    const moduleMatch = rawUrl.match(/dup=([A-Z0-9_]+)/i);
    const key = `${hyperlink}|${rawUrl}`;
    if (!seen.has(key)) {
      seen.add(key);
      links.push({ hyperlink, url: rawUrl, module: moduleMatch ? moduleMatch[1] : '' });
    }
  }

  return links;
}

function extractAltTexts(text: string): AltTextEntry[] {
  const altTexts: AltTextEntry[] = [];
  const regex = /ALT TEXT:\s*(.*?)(?=\s*LINK:|\s{2,}HYPERLINK|\s{2,}ALT TEXT|\s{2,}CTA:|$)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const altText = match[1].trim();
    if (altText === 'Decoration') continue;
    altTexts.push({ text: altText });
  }
  return altTexts;
}

function extractCtas(text: string): CtaEntry[] {
  const ctas: CtaEntry[] = [];
  const seen = new Set<string>();

  // Pattern 1: CTA: <text> LINK: <url> (CTA-labeled format)
  const ctaRegex = /CTA:\s*\n?\s*(.+?)\s*\n?\s*LINK:\s*\n?\s*(https?:[^\n]*?)(?=\s+ALT TEXT:|\s+HYPERLINK(?:\sTEXT)?:|\s+CTA(?:\sTEXT)?:|\s+CTA:|\s+Subject Line\s*:|\s*$)/gi;
  let match;
  while ((match = ctaRegex.exec(text)) !== null) {
    const ctaText = match[1].trim();
    const rawUrl = match[2].replace(/\s+/g, '').trim();
    const moduleMatch = rawUrl.match(/dup=([A-Z0-9_]+)/i);
    const key = `${ctaText}|${rawUrl}`;
    if (!seen.has(key)) {
      seen.add(key);
      ctas.push({ text: ctaText, url: rawUrl, module: moduleMatch ? moduleMatch[1] : '' });
    }
  }

  // Pattern 2: CTA TEXT: <text> LINK: <url> (Test_01 format)
  const ctaTextRegex = /CTA TEXT:\s*\n?\s*(.+?)\s*\n?\s*LINK:\s*\n?\s*(https?:[^\n]*?)(?=\s+ALT TEXT:|\s+HYPERLINK(?:\sTEXT)?:|\s+CTA(?:\sTEXT)?:|\s+CTA:|\s+Subject Line\s*:|\s*$)/gi;
  while ((match = ctaTextRegex.exec(text)) !== null) {
    const ctaText = match[1].trim();
    const rawUrl = match[2].replace(/\s+/g, '').trim();
    const moduleMatch = rawUrl.match(/dup=([A-Z0-9_]+)/i);
    const key = `${ctaText}|${rawUrl}`;
    if (!seen.has(key)) {
      seen.add(key);
      ctas.push({ text: ctaText, url: rawUrl, module: moduleMatch ? moduleMatch[1] : '' });
    }
  }

  return ctas;
}

function extractVersions(text: string): PdfEmailData['versions'] {
  const versionMarkers = [
    { key: 'mobileLight', marker: 'Mobile Light' },
    { key: 'mobileDark', marker: 'Mobile Dark' },
    { key: 'desktopLight', marker: 'Desktop Light' },
    { key: 'desktopDark', marker: 'Desktop Dark' },
  ];

  const result: any = { mobileLight: '', mobileDark: '', desktopLight: '', desktopDark: '' };

  // Strategy 1: Find Subject Line markers (works for both "Subject Line Option 1:" and "Subject Line:")
  const subjectLinePattern = /Subject Line(?:\s+Option\s+1)?\s*:/g;
  const subjectLinePositions: number[] = [];
  let slMatch;
  while ((slMatch = subjectLinePattern.exec(text)) !== null) {
    subjectLinePositions.push(slMatch.index);
  }

  // Strategy 2: If subject lines found, use them as version boundaries
  if (subjectLinePositions.length >= 4) {
    const altTextStart = text.search(/\bALT TEXT:|\bHYPERLINK:|\bHYPERLINK TEXT:|\bCTA(?:\s+TEXT)?:/i);
    for (let i = 0; i < 4; i++) {
      const start = subjectLinePositions[i];
      let end: number;
      if (i < 3) {
        end = subjectLinePositions[i + 1];
      } else {
        // For the last version (Desktop Dark), stop BEFORE the annotation section
        // Use the earliest of: ALT TEXT section or 5th Subject Line (if exists)
        const candidates: number[] = [];
        
        if (altTextStart > start) {
          candidates.push(altTextStart);
        }
        if (subjectLinePositions.length > 4 && subjectLinePositions[4] > start) {
          candidates.push(subjectLinePositions[4]);
        }
        
        // Use the earliest boundary, or end of text if none found
        end = candidates.length > 0 ? Math.min(...candidates) : text.length;
      }
      result[versionMarkers[i].key] = text.substring(start, end).trim();
    }
    return result;
  }

  // Strategy 3: Use version label markers directly (Mobile Light 🌞, etc.)
  const positions: { key: string; pos: number }[] = [];
  for (const vm of versionMarkers) {
    const idx = text.indexOf(vm.marker);
    if (idx > -1) positions.push({ key: vm.key, pos: idx });
  }
  positions.sort((a, b) => a.pos - b.pos);

  if (positions.length >= 4) {
    // Content for each version starts after its marker label and ends before the next marker
    // But the actual content starts at the Subject Line after the marker
    for (let i = 0; i < positions.length; i++) {
      const startSearch = positions[i].pos;
      // Find the Subject Line after this version marker
      const slIdx = text.indexOf('Subject Line', startSearch);
      const start = slIdx > -1 && slIdx < (positions[i + 1]?.pos ?? text.length) ? slIdx : startSearch;
      const end = i < positions.length - 1 ? positions[i + 1].pos : text.length;
      result[positions[i].key] = text.substring(start, end).trim();
    }
  }

  return result;
}
