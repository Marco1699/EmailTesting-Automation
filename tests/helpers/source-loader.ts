import * as path from 'path';
import * as fs from 'fs';
import { parsePdfEmail, PdfEmailData } from './pdf-parser';
import { parseFigmaEmail } from './figma-parser';
import { parseFileKey } from './figma-client';

/**
 * Single entry point that loads email data from whichever source is configured:
 *
 *   FIGMA_FILE="<url-or-key>"  npm run qa     → reads live from Figma (no PDF)
 *   PDF_FILE="pdfs/x.pdf"      npm run qa     → reads from the exported PDF
 *
 * Both paths return the identical PdfEmailData contract, so every downstream
 * check and agent is source-agnostic.
 */

export type SourceKind = 'figma' | 'pdf';

export function getSource(): { kind: SourceKind; ref: string } {
  if (process.env.FIGMA_FILE) {
    return { kind: 'figma', ref: process.env.FIGMA_FILE };
  }
  const pdf = process.env.PDF_FILE || path.resolve(__dirname, '../../pdfs/Test_01.pdf');
  return { kind: 'pdf', ref: pdf };
}

export async function loadEmailData(): Promise<PdfEmailData> {
  // Fast path: a parent process already parsed the source and handed us the
  // result as JSON (see run-full-qa). This lets the Playwright subprocess and
  // the semantic pass share ONE parse — critical for Figma's strict API limits.
  if (process.env.EMAIL_DATA_JSON) {
    const raw = fs.readFileSync(process.env.EMAIL_DATA_JSON, 'utf8');
    return JSON.parse(raw) as PdfEmailData;
  }

  const { kind, ref } = getSource();
  if (kind === 'figma') {
    return parseFigmaEmail(ref);
  }
  if (!fs.existsSync(ref)) {
    throw new Error(
      `PDF not found: ${ref}\n` +
        `Use: PDF_FILE="path/file.pdf" or FIGMA_FILE="<figma-url>".`
    );
  }
  return parsePdfEmail(ref);
}

/** A clean, file-system-safe label for naming reports, from either source. */
export function getSourceLabel(): string {
  const { kind, ref } = getSource();
  if (kind === 'figma') {
    return `figma-${parseFileKey(ref)}`;
  }
  return path.basename(ref, '.pdf');
}

/** Human-readable description of the source for logs and report headers. */
export function getSourceDisplay(): string {
  const { kind, ref } = getSource();
  return kind === 'figma' ? `Figma (${parseFileKey(ref)})` : ref;
}
