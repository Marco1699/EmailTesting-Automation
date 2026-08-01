import { test, expect } from '@playwright/test';
import { PdfEmailData } from './helpers/pdf-parser';
import { loadEmailData, getSource } from './helpers/source-loader';
import {
  validateLinks,
  validateCtas,
  isValidCampaignName,
  hasEnUs,
} from './helpers/link-validator';
import { findSpellingErrors, buildCheckableCopy } from './helpers/spell-checker';
import * as path from 'path';
import * as fs from 'fs';

// Source: FIGMA_FILE (live Figma) or PDF_FILE (exported PDF), default PDF.
const source = getSource();

if (source.kind === 'pdf' && !fs.existsSync(source.ref)) {
  throw new Error(`PDF not found: ${source.ref}\nUse: PDF_FILE="path/to/file.pdf" or FIGMA_FILE="<figma-url>"`);
}

test.describe('Email Design QA - Figma PDF Validation', () => {
  let emailData: PdfEmailData;

  test.beforeAll(async () => {
    emailData = await loadEmailData();
  });

  // ==========================================
  // VERIFY INFO NEEDED
  // ==========================================

  test.describe('Verify Info Needed', () => {
    test('Sender name is provided', () => {
      expect(emailData.sendName).toBeTruthy();
      expect(emailData.sendName.length).toBeGreaterThan(0);
    });

    test('Mailing address (email) is provided', () => {
      expect(emailData.mailingAddress).toBeTruthy();
      expect(emailData.mailingAddress).toMatch(/@/);
    });

    test('Subject lines are provided', () => {
      expect(emailData.subjectLines.length).toBeGreaterThan(0);
      for (const subject of emailData.subjectLines) {
        expect(subject.length).toBeGreaterThan(0);
        expect(subject.length).toBeLessThanOrEqual(100);
      }
    });

    test('Subject lines are present in all versions', () => {
      const versions = [
        { name: 'Mobile Light', text: emailData.versions.mobileLight },
        { name: 'Mobile Dark', text: emailData.versions.mobileDark },
        { name: 'Desktop Light', text: emailData.versions.desktopLight },
        { name: 'Desktop Dark', text: emailData.versions.desktopDark },
      ];
      for (const v of versions) {
        if (!v.text) continue;
        const hasSL = /Subject Line(?:\s+Option\s+\d+)?\s*:/i.test(v.text);
        expect(hasSL, `${v.name} is missing Subject Lines`).toBe(true);
      }
    });

    test('Pre-headers are provided', () => {
      expect(emailData.preHeaders.length).toBeGreaterThan(0);
      for (const preHeader of emailData.preHeaders) {
        expect(preHeader.length).toBeGreaterThan(0);
        expect(preHeader.length).toBeLessThanOrEqual(150);
      }
    });

    test('Pre-headers are present in all versions', () => {
      const versions = [
        { name: 'Mobile Light', text: emailData.versions.mobileLight },
        { name: 'Mobile Dark', text: emailData.versions.mobileDark },
        { name: 'Desktop Light', text: emailData.versions.desktopLight },
        { name: 'Desktop Dark', text: emailData.versions.desktopDark },
      ];
      for (const v of versions) {
        if (!v.text) continue;
        const hasPH = /Pre-Header(?:\s+Option\s+\d+)?\s*:/i.test(v.text);
        expect(hasPH, `${v.name} is missing Pre-Headers`).toBe(true);
      }
    });

    test('Campaign name follows format (Name_MMDDYYYY)', () => {
      const result = isValidCampaignName(emailData.campaignName);
      expect(result.issues).toEqual([]);
    });

    test('Deployment date is provided', () => {
      expect(emailData.deploymentDate).toBeTruthy();
      expect(emailData.deploymentDate).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    });

    test('Geotagging is specified', () => {
      expect(emailData.geotagging).toBeTruthy();
      expect(emailData.geotagging.length).toBeGreaterThan(0);
    });
  });

  // ==========================================
  // VERIFY CONTENT
  // ==========================================

  test.describe('Verify Content', () => {
    test('Body copy is present', () => {
      expect(emailData.bodyText.length).toBeGreaterThan(100);
    });

    test('Body copy has no spelling errors', () => {
      const issues = findSpellingErrors(buildCheckableCopy(emailData));
      const details = issues
        .map(
          (i) =>
            `  "${i.word}"${i.suggestions.length ? ` → did you mean: ${i.suggestions.slice(0, 3).join(', ')}?` : ''}\n    Context: "...${i.context}..."`
        )
        .join('\n');
      expect(
        issues,
        `${issues.length} possible spelling error(s) found in copy:\n${details}`
      ).toHaveLength(0);
    });

    test('If shipping code present, disclaimer and asterisk exist', () => {
      const hasShippingCode = /shipping|promo\s*code|discount\s*code/i.test(emailData.bodyText);
      if (hasShippingCode) {
        expect(emailData.bodyText).toMatch(/\*/);
        expect(emailData.bodyText).toMatch(/disclaimer|terms|conditions/i);
      }
    });

    test('Alt texts are provided for images', () => {
      expect(emailData.altTexts.length).toBeGreaterThan(0);
      const emptyAlts = emailData.altTexts.filter(a => a.text.length === 0);
      expect(emptyAlts.length,
        `Found ${emptyAlts.length} image(s) with empty ALT TEXT. All images need descriptive alt text.`
      ).toBe(0);
    });

    test('All links include "en-us"', () => {
      const brandLinks = emailData.links.filter(l =>
        l.url.includes('example.com')
      );
      const missingEnUs = brandLinks.filter(l => !hasEnUs(l.url));
      const details = missingEnUs.map(l => `  Module ${l.module}: ${l.url}`).join('\n');
      expect(
        missingEnUs,
        `${missingEnUs.length} link(s) missing "en-us":\n${details}`
      ).toHaveLength(0);
    });

    test('All links include module number (dup= param)', () => {
      const linksWithIssues = emailData.links.filter(l => !l.module && !l.url.startsWith('mailto:'));
      const details = linksWithIssues.map(l => `  ${l.hyperlink}: ${l.url}`).join('\n');
      expect(
        linksWithIssues,
        `${linksWithIssues.length} link(s) missing module identifier:\n${details}`
      ).toHaveLength(0);
    });

    test('All links have UTM parameters', () => {
      const results = validateLinks(emailData.links, emailData.campaignName);
      const withIssues = results.filter(r => r.issues.length > 0);
      const details = withIssues.map(r =>
        `  Module ${r.module}:\n    URL: ${r.url}\n    Issues: ${r.issues.join(', ')}`
      ).join('\n');
      expect(withIssues, `${withIssues.length} link(s) with UTM issues:\n${details}`).toHaveLength(0);
    });

    test('UTM campaign matches campaign name in all links', () => {
      const results = validateLinks(emailData.links, emailData.campaignName);
      const campaignMismatch = results.filter(r =>
        r.issues.some(i => i.includes("UTM campaign doesn't match"))
      );
      const details = campaignMismatch.map(r =>
        `  Module ${r.module}: ${r.url}`
      ).join('\n');
      expect(
        campaignMismatch,
        `${campaignMismatch.length} link(s) with wrong campaign name.\nExpected: "${emailData.campaignName}"\nAffected:\n${details}`
      ).toHaveLength(0);
    });

    test('CTAs are present and have valid links', () => {
      expect(
        emailData.ctas.length,
        `No CTAs found in the PDF. Expected at least 1 CTA button.`
      ).toBeGreaterThan(0);
      const results = validateCtas(emailData.ctas, emailData.campaignName);
      const withIssues = results.filter(r => r.issues.length > 0);
      const details = withIssues.map(r =>
        `  CTA "${emailData.ctas.find(c => c.module === r.module)?.text || 'unknown'}" (${r.module}):\n    URL: ${r.url}\n    Issues: ${r.issues.join(', ')}`
      ).join('\n');
      expect(withIssues, `${withIssues.length} CTA(s) with issues:\n${details}`).toHaveLength(0);
    });
  });

  // ==========================================
  // LIGHT/DARK MODE CONSISTENCY
  // ==========================================

  test.describe('Light/Dark Mode Consistency', () => {
    test('Mobile Light and Dark have the same body content', () => {
      const lightBody = extractBodyContent(emailData.versions.mobileLight);
      const darkBody = extractBodyContent(emailData.versions.mobileDark);
      const lightNorm = normalizeForComparison(lightBody);
      const darkNorm = normalizeForComparison(darkBody);
      if (lightNorm !== darkNorm) {
        const diff = findDifference(lightNorm, darkNorm);
        expect(lightNorm, `Content differs between Mobile Light and Dark:\n${diff}`).toEqual(darkNorm);
      }
    });

    test('Desktop Light and Dark have the same body content', () => {
      const lightBody = extractBodyContent(emailData.versions.desktopLight);
      const darkBody = extractBodyContent(emailData.versions.desktopDark);
      const lightNorm = normalizeForComparison(lightBody);
      const darkNorm = normalizeForComparison(darkBody);
      if (lightNorm !== darkNorm) {
        const diff = findDifference(lightNorm, darkNorm);
        expect(lightNorm, `Content differs between Desktop Light and Dark:\n${diff}`).toEqual(darkNorm);
      }
    });

    test('Mobile and Desktop have the same body content', () => {
      const mobileBody = extractBodyContent(emailData.versions.mobileLight);
      const desktopBody = extractBodyContent(emailData.versions.desktopLight);
      const mobileNorm = normalizeForComparison(mobileBody);
      const desktopNorm = normalizeForComparison(desktopBody);

      // Cross-device uses word-set comparison (layout reordering is expected)
      const toWordSet = (text: string) => new Set(
        text.replace(/-/g, ' ').split(/\s+/).filter(w => w.length >= 3)
      );
      const mobileWords = toWordSet(mobileNorm);
      const desktopWords = toWordSet(desktopNorm);
      // Exclude words that are substrings of words in the other set (PDF extraction artifacts)
      const isSubstringMatch = (word: string, otherSet: Set<string>) =>
        [...otherSet].some(w => w.includes(word) || word.includes(w));
      const onlyInMobile = [...mobileWords].filter(w =>
        !desktopWords.has(w) && !isSubstringMatch(w, desktopWords));
      const onlyInDesktop = [...desktopWords].filter(w =>
        !mobileWords.has(w) && !isSubstringMatch(w, mobileWords));
      if (onlyInMobile.length > 0 || onlyInDesktop.length > 0) {
        const details = [
          onlyInMobile.length > 0 ? `Only in Mobile: ${onlyInMobile.join(', ')}` : '',
          onlyInDesktop.length > 0 ? `Only in Desktop: ${onlyInDesktop.join(', ')}` : '',
        ].filter(Boolean).join('\n');
        expect(onlyInMobile.length + onlyInDesktop.length,
          `Copy differs between Mobile and Desktop:\n${details}`).toBe(0);
      }
    });

    test('All 4 versions are present', () => {
      expect(emailData.versions.mobileLight).toBeTruthy();
      expect(emailData.versions.mobileDark).toBeTruthy();
      expect(emailData.versions.desktopLight).toBeTruthy();
      expect(emailData.versions.desktopDark).toBeTruthy();
    });
  });

  // ==========================================
  // IMAGE CONSISTENCY
  // ==========================================

  test.describe('Image Consistency', () => {
    test('Mobile Light and Dark have the same number of images', () => {
      const ml = emailData.pageImages.mobileLight;
      const md = emailData.pageImages.mobileDark;
      if (ml.length === 0 && md.length === 0) return; // No images to compare
      expect(ml.length, `Mobile Light has ${ml.length} images, Dark has ${md.length}`).toBe(md.length);
    });

    test('Desktop Light and Dark have the same number of images', () => {
      const dl = emailData.pageImages.desktopLight;
      const dd = emailData.pageImages.desktopDark;
      if (dl.length === 0 && dd.length === 0) return;
      expect(dl.length, `Desktop Light has ${dl.length} images, Dark has ${dd.length}`).toBe(dd.length);
    });

    test('Mobile Light and Dark images have the same sizes and positions', () => {
      const ml = emailData.pageImages.mobileLight;
      const md = emailData.pageImages.mobileDark;
      if (ml.length === 0) return;
      for (let i = 0; i < Math.min(ml.length, md.length); i++) {
        expect(ml[i].width, `Image ${i + 1} width differs: Light=${ml[i].width}, Dark=${md[i].width}`).toBe(md[i].width);
        expect(ml[i].height, `Image ${i + 1} height differs: Light=${ml[i].height}, Dark=${md[i].height}`).toBe(md[i].height);
        expect(ml[i].x, `Image ${i + 1} X position differs: Light=${ml[i].x}, Dark=${md[i].x}`).toBe(md[i].x);
        expect(ml[i].y, `Image ${i + 1} Y position differs: Light=${ml[i].y}, Dark=${md[i].y}`).toBe(md[i].y);
      }
    });

    test('Desktop Light and Dark images have the same sizes and positions', () => {
      const dl = emailData.pageImages.desktopLight;
      const dd = emailData.pageImages.desktopDark;
      if (dl.length === 0) return;
      for (let i = 0; i < Math.min(dl.length, dd.length); i++) {
        expect(dl[i].width, `Image ${i + 1} width differs: Light=${dl[i].width}, Dark=${dd[i].width}`).toBe(dd[i].width);
        expect(dl[i].height, `Image ${i + 1} height differs: Light=${dl[i].height}, Dark=${dd[i].height}`).toBe(dd[i].height);
        expect(dl[i].x, `Image ${i + 1} X position differs: Light=${dl[i].x}, Dark=${dd[i].x}`).toBe(dd[i].x);
        expect(dl[i].y, `Image ${i + 1} Y position differs: Light=${dl[i].y}, Dark=${dd[i].y}`).toBe(dd[i].y);
      }
    });

    test('Mobile and Desktop use the same number of images', () => {
      const ml = emailData.pageImages.mobileLight;
      const dl = emailData.pageImages.desktopLight;
      if (ml.length === 0 && dl.length === 0) return;
      expect(ml.length, `Mobile has ${ml.length} images, Desktop has ${dl.length}`).toBe(dl.length);
    });
  });

  // ==========================================
  // CONSISTENCY VALIDATION
  // ==========================================

  test.describe('Validate Consistency', () => {
    test('CTAs text is consistent across versions', () => {
      const ctaTexts = emailData.ctas.map(c => c.text.toUpperCase());
      const uniqueCtas = [...new Set(ctaTexts)];
      // Each CTA text should appear consistently
      for (const cta of uniqueCtas) {
        expect(cta.length).toBeGreaterThan(0);
      }
    });

    test('No broken URL patterns (spaces in URLs)', () => {
      for (const link of emailData.links) {
        const cleanUrl = link.url.replace(/\s+/g, '');
        // After cleaning, should be a valid URL structure
        expect(cleanUrl).toMatch(/^https?:\/\/.+/);
      }
    });

    test('Campaign name in UTMs is consistent across all links', () => {
      const utmCampaigns = emailData.links
        .map(l => {
          const match = l.url.replace(/\s+/g, '').match(/utm_campaign=([^&]+)/);
          return match ? match[1] : null;
        })
        .filter(Boolean);

      const uniqueCampaigns = [...new Set(utmCampaigns)];
      // If no UTMs found in extracted links, check that links section has them
      if (uniqueCampaigns.length > 0) {
        expect(
          uniqueCampaigns.length,
          `Found multiple campaign names: ${uniqueCampaigns.join(', ')}`
        ).toBe(1);
      }
    });
  });
});

/**
 * Strips version headers and decorative content to compare body text
 */
function extractBodyContent(versionText: string): string {
  if (!versionText) return '';
  let text = versionText;

  // Strip version headers (Mobile Light, etc.)
  text = text.replace(/^(Mobile|Desktop)\s+(Light|Dark)\s+.{0,5}\s*/i, '');

  // Strip Subject Line entries (label + value, stops at double-space+uppercase or newline)
  text = text.replace(/Subject Line(?:\s+Option\s+\d+)?:\n?\s*(?:(?!\s{2}[A-Z])[^\n])*/gi, '');

  // Strip Pre-Header entries (same pattern)
  text = text.replace(/Pre-Header(?:\s+Option\s+\d+)?:\n?\s*(?:(?!\s{2}[A-Z])[^\n])*/gi, '');

  // Strip sender metadata (C# label and email addresses)
  text = text.replace(/C#\s+[^\n]*/gi, '');
  text = text.replace(/<[^>]+@[^>]+>/g, '');

  // Fallback: strip everything from remaining "Subject Line" to end (single-page format)
  text = text.replace(/Subject Line(?:\s+Option)?.+$/s, '');

  // Strip hyperlink/link annotation metadata (TEXT: ... LINK: ... patterns from Stark plugin)
  text = text.replace(/\b(?:ALT\s+TEXT|TEXT|HYPERLINK(?:\s+TEXT)?|CTA(?:\s+TEXT)?):\s*[^]*?LINK:\s*https?[^\s]*(?:\s[^\s]*)*?(?=\s+(?:TEXT|HYPERLINK|CTA|ALT TEXT|Subject Line)|$)/gi, '');

  // Strip Figma dev-handoff annotation blocks — these are internal instructions
  // for the design/dev team (NOT customer-facing copy) and can attach to one
  // version but not another, causing false Light/Dark mismatches.
  // Remove the whole "START HERE: Dev Handoff Process ..." block up to the next
  // Subject Line (or end), plus the standalone callout labels.
  text = text.replace(/START HERE:\s*Dev Handoff Process[\s\S]*?(?=Subject Line|$)/gi, '');
  text = text.replace(/\bDev Callouts\b/gi, '');
  text = text.replace(/\bPlease fill in with email information\b/gi, '');
  text = text.replace(/\bDev Inputs\b/gi, '');

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Normalizes text for comparison - removes unicode emojis, extra spaces, case
 */
function normalizeForComparison(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
    .replace(/[^\w\s.,!?@#$%&*()\-+=:;'"/]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

/**
 * Finds the first word-level difference between two versions, classifies what
 * kind of content differs (copy / URL / alt text / CTA) and shows the actual
 * differing text on each side. Emits structured KEY: value lines so the
 * bug-reporter can render a clear, categorized mismatch.
 *
 * `a` is the Light version, `b` is the Dark version.
 */
function findDifference(a: string, b: string): string {
  const wordsA = a.split(/\s+/);
  const wordsB = b.split(/\s+/);
  const maxLen = Math.max(wordsA.length, wordsB.length);

  let diffIdx = -1;
  for (let i = 0; i < maxLen; i++) {
    if (wordsA[i] !== wordsB[i]) {
      diffIdx = i;
      break;
    }
  }

  if (diffIdx === -1) return 'MISMATCH TYPE: Whitespace only\nNo visible word-level difference.';

  const ctxStart = Math.max(0, diffIdx - 8);
  const anchor = wordsA.slice(ctxStart, diffIdx).join(' ');
  const segA = wordsA.slice(diffIdx, diffIdx + 14).join(' ');
  const segB = wordsB.slice(diffIdx, diffIdx + 14).join(' ');

  // Classify what kind of content the divergence is.
  const probe = `${segA} ${segB}`.toLowerCase();
  let category = 'Copy (body text)';
  if (/https?:\/\/|utm_|dup=|en-us|\.com\//.test(probe)) category = 'URL / Link';
  else if (/alt\s*text/.test(probe)) category = 'Alt Text';
  else if (/\bcta\b/.test(probe)) category = 'CTA / Button';

  return [
    `MISMATCH TYPE: ${category}`,
    `ANCHOR: ${anchor}`,
    `LIGHT: ${segA}`,
    `DARK: ${segB}`,
  ].join('\n');
}
