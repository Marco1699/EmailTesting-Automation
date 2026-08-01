import * as fs from 'fs';
import * as path from 'path';
// @ts-ignore - nspell has no types
import nspell from 'nspell';

export interface SpellIssue {
  word: string;
  context: string;
  suggestions: string[];
}

/**
 * Builds the customer-facing copy string to spell-check from structured
 * email data: rendered body copy (one version is enough since all match),
 * alt texts, CTA labels, and hyperlink labels. Excludes internal dev
 * notes, URLs, campaign names, and module identifiers.
 */
export function buildCheckableCopy(data: {
  versions: { mobileLight: string };
  altTexts: { text: string }[];
  ctas: { text: string }[];
  links: { hyperlink: string }[];
}): string {
  const parts: string[] = [];
  parts.push(data.versions.mobileLight || '');
  for (const a of data.altTexts) parts.push(a.text);
  for (const c of data.ctas) parts.push(c.text);
  for (const l of data.links) parts.push(l.hyperlink);
  return parts.join('  \n  ');
}

/**
 * Custom dictionary: brand names, industry terms, and known-good words
 * that are not in the standard English dictionary. Add words here to
 * avoid false positives (they will be treated as correctly spelled).
 */
const CUSTOM_WORDS = [
  // Brands / product names (add your own brand terms here)
  'Acme', 'Example',
  // Whiskey / spirits terminology
  'bourbon', 'rye', 'rickhouse', 'nonchill', 'unfiltered', 'cask',
  'distillery', 'distiller', 'mashbill', 'proofing', 'oaky', 'toffee',
  'uncut', 'barreling', 'bunghole', 'charring', 'mellowed',
  // Marketing / email terms
  'unsubscribe', 'preheader', 'newsletter', 'geotagging', 'pour',
  'pours', 'savor', 'savored', 'sippable', 'callout', 'callouts',
  'upsell', 'upselling', 'handoff', 'roundup', 'trainings',
  // Social platforms / handles (lowercase as they appear in link text)
  'instagram', 'facebook', 'twitter', 'linkedin', 'tiktok', 'youtube',
  'pinterest', 'snapchat',
  // Web / technical tokens that can leak from links
  'https', 'http', 'www', 'pdf', 'url', 'html',
  // Common proper nouns / abbreviations
  'Kentucky', 'NY', 'USA', 'CRM', 'RSVP', 'utm', 'CTA', 'alc', 'vol',
  'Dev', 'CPM', 'TPM', 'Figma', 'Stark', 'UTMs', 'TXT', 'IMG',
];

let cachedSpell: any = null;

function getSpellChecker(): any {
  if (cachedSpell) return cachedSpell;

  // Load Hunspell dictionary files directly to avoid ESM/top-level-await issues
  const dictDir = path.dirname(require.resolve('dictionary-en'));
  const aff = fs.readFileSync(path.join(dictDir, 'index.aff'));
  const dic = fs.readFileSync(path.join(dictDir, 'index.dic'));

  const spell = nspell(aff, dic);

  // Add custom words (and lowercase variants) to the personal dictionary
  for (const w of CUSTOM_WORDS) {
    spell.add(w);
    spell.add(w.toLowerCase());
  }

  cachedSpell = spell;
  return spell;
}

/**
 * Removes non-copy noise from extracted PDF text so we only spell-check
 * the human-readable email copy. Strips URLs, query params, metadata
 * labels, email addresses, and module/code identifiers.
 */
export function cleanCopyText(raw: string): string {
  let text = raw;

  // Remove URLs (and any trailing query strings)
  text = text.replace(/https?:\/\/[^\s]+/gi, ' ');
  // Remove www-prefixed and bare domain-like tokens (e.g. www.x.com, foo.com)
  text = text.replace(/\b(?:www\.)[^\s]+/gi, ' ');
  text = text.replace(/\b[A-Za-z0-9-]+\.(?:com|net|org|io|co|us)\b/gi, ' ');
  // Remove leftover query params / UTM fragments
  text = text.replace(/[?&][^\s]+/g, ' ');
  // Remove email addresses
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ');
  // Remove angle-bracket wrapped tokens like <news@...>
  text = text.replace(/<[^>]*>/g, ' ');
  // Remove social handles (@handle)
  text = text.replace(/@[A-Za-z0-9_.]+/g, ' ');

  // Remove known metadata labels
  text = text.replace(
    /\b(Subject Line|Pre-?Header|HYPERLINK(?:\s+TEXT)?|ALT TEXT|CTA(?:\s+TEXT)?|LINK|Send Name|Mailing Address|Campaign Name|Deployment Date|Geotagging|Time, Time Zone|Option \d+|dup)\s*:?/gi,
    ' '
  );

  // Remove module identifiers (e.g., M9_TXT9, M3_CTA2, M5_TXT)
  text = text.replace(/\bM\d+_[A-Z0-9]+\b/gi, ' ');
  // Remove campaign-name-like tokens (multiple underscores)
  text = text.replace(/\b[\w]+_[\w]+_[\w]+\b/g, ' ');
  // Remove standalone codes (words containing digits)
  text = text.replace(/\b\w*\d\w*\b/g, ' ');

  return text;
}

/**
 * Extracts candidate words from cleaned text. Keeps apostrophes within
 * words (e.g., "O'Brien"). Skips ALL-CAPS tokens (abbreviations) and
 * very short tokens.
 */
function extractWords(text: string): string[] {
  const matches = text.match(/[A-Za-z][A-Za-z'’]*[A-Za-z]/g) || [];
  return matches.filter((w) => {
    if (w.length < 3) return false;
    // Skip very long tokens — almost always concatenated handles/URLs,
    // not real copy words (real typos like "experiance" are short)
    if (w.length > 16) return false;
    return true;
  });
}

/**
 * Spell-checks the given copy text and returns a de-duplicated list of
 * misspelled words with context and suggestions.
 */
export function findSpellingErrors(rawText: string): SpellIssue[] {
  const spell = getSpellChecker();
  const cleaned = cleanCopyText(rawText);
  const words = extractWords(cleaned);

  const issues: SpellIssue[] = [];
  const seen = new Set<string>();

  for (const word of words) {
    // Normalize curly apostrophes to straight for the checker
    const normalized = word.replace(/’/g, "'");
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;

    if (!spell.correct(normalized)) {
      seen.add(key);

      // Build a small context snippet around the first occurrence
      const idx = rawText.toLowerCase().indexOf(word.toLowerCase());
      let context = '';
      if (idx >= 0) {
        const start = Math.max(0, idx - 35);
        const end = Math.min(rawText.length, idx + word.length + 35);
        context = rawText
          .substring(start, end)
          .replace(/\s+/g, ' ')
          .trim();
      }

      const suggestions = (spell.suggest(normalized) || []).slice(0, 4);
      issues.push({ word, context, suggestions });
    }
  }

  return issues;
}
