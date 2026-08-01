/**
 * PDF Test Generator - Creates PDFs with intentional bugs for QA testing
 * 
 * Usage:
 *   npx tsx tests/helpers/generate-test-pdf.ts [options]
 * 
 * Options:
 *   --bugs all          Inject all bug types
 *   --bugs utms         Remove UTMs from some links
 *   --bugs campaign     Typo/inconsistent campaign name in some links
 *   --bugs subject      Remove subject line
 *   --bugs preheader    Remove pre-header
 *   --bugs versions     Make Light ≠ Dark content
 *   --bugs copy         Introduce copy differences
 *   --output <path>     Output path (default: pdfs/_fixtures/test-with-bugs.pdf)
 *   --clean             Generate a clean PDF (no bugs) for baseline comparison
 */

import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as fs from 'fs';
import * as path from 'path';

interface BugFlags {
  missingUtms: boolean;
  wrongCampaign: boolean;
  missingSubject: boolean;
  missingPreheader: boolean;
  versionMismatch: boolean;
  copyDiff: boolean;
  missingEnUs: boolean;
  missingModule: boolean;
  brokenUrl: boolean;
  emptyAltText: boolean;
  inconsistentUtmCampaign: boolean;
}

function parseArgs(): { bugs: BugFlags; output: string } {
  const args = process.argv.slice(2);
  const bugsArg = args.find((_, i) => args[i - 1] === '--bugs') || '';
  const outputArg = args.find((_, i) => args[i - 1] === '--output') || 'pdfs/_fixtures/test-with-bugs.pdf';
  const isClean = args.includes('--clean');

  const allBugs = bugsArg === 'all';
  const bugs: BugFlags = isClean ? {
    missingUtms: false,
    wrongCampaign: false,
    missingSubject: false,
    missingPreheader: false,
    versionMismatch: false,
    copyDiff: false,
    missingEnUs: false,
    missingModule: false,
    brokenUrl: false,
    emptyAltText: false,
    inconsistentUtmCampaign: false,
  } : {
    missingUtms: allBugs || bugsArg.includes('utms'),
    wrongCampaign: allBugs || bugsArg.includes('campaign'),
    missingSubject: allBugs || bugsArg.includes('subject'),
    missingPreheader: allBugs || bugsArg.includes('preheader'),
    versionMismatch: allBugs || bugsArg.includes('versions'),
    copyDiff: allBugs || bugsArg.includes('copy'),
    missingEnUs: allBugs || bugsArg.includes('en-us'),
    missingModule: allBugs || bugsArg.includes('module'),
    brokenUrl: allBugs || bugsArg.includes('broken'),
    emptyAltText: allBugs || bugsArg.includes('alttext'),
    inconsistentUtmCampaign: allBugs || bugsArg.includes('inconsistent'),
  };

  return { bugs, output: outputArg };
}

// Email content template
const EMAIL_CONFIG = {
  sendName: 'Example Academy',
  mailingAddress: 'us@example.com',
  campaignName: 'academy_Trade_Event_Engagement_3099TestBugs_06162026',
  deploymentDate: '06/16/2026',
  timeAndZone: '11am ET',
  geotagging: 'National',
  subjectLines: ['Test your QA skills', 'Find the bugs in this email'],
  preHeaders: ['Can your automation catch them all?', 'Bugs hiding in plain sight'],
  bodyCopy: `Example Academy presents a masterclass in QA testing. Join us for an interactive session where you'll learn to identify common email design issues before they reach production. From broken links to missing tracking parameters, this session covers it all.`,
};

const BASE_URL = 'https://www.example.com/en-us/events/qa-masterclass';
const CAMPAIGN = EMAIL_CONFIG.campaignName;
const UTM_PARAMS = `utm_source=Newsletter&utm_medium=CRM&utm_campaign=${CAMPAIGN}`;

function buildLink(dup: string, bugs: BugFlags, linkIndex: number): string {
  let url = BASE_URL;

  // Bug: remove UTMs from link index 2
  if (bugs.missingUtms && linkIndex === 2) {
    return `${url}/?dup=${dup}`;
  }

  // Bug: wrong campaign name in link index 3
  if (bugs.wrongCampaign && linkIndex === 3) {
    return `${url}/?utm_source=Newsletter&utm_medium=CRM&utm_campaign=academy_Trade_Event_Engagment_3099TestBugs_06162026&dup=${dup}`;
  }

  // Bug: remove /en-us/ from link index 4
  if (bugs.missingEnUs && linkIndex === 4) {
    return `https://www.example.com/events/qa-masterclass/?${UTM_PARAMS}&dup=${dup}`;
  }

  // Bug: remove dup= module identifier from link index 5
  if (bugs.missingModule && linkIndex === 5) {
    return `${url}/?${UTM_PARAMS}`;
  }

  // Bug: broken URL with spaces in link index 6
  if (bugs.brokenUrl && linkIndex === 6) {
    return `https://www.exam  ple.com/en-us/events/qa-masterclass/?${UTM_PARAMS}&dup=${dup}`;
  }

  // Bug: different utm_campaign value in link index 7
  if (bugs.inconsistentUtmCampaign && linkIndex === 7) {
    return `${url}/?utm_source=Newsletter&utm_medium=CRM&utm_campaign=WRONG_Campaign_99999999&dup=${dup}`;
  }

  return `${url}/?${UTM_PARAMS}&dup=${dup}`;
}

function generateVersionContent(versionLabel: string, bugs: BugFlags, isLight: boolean): string {
  const lines: string[] = [];

  // Subject Line
  if (!(bugs.missingSubject && versionLabel.includes('Mobile Light'))) {
    lines.push(`Subject Line Option 1:`);
    lines.push(EMAIL_CONFIG.subjectLines[0]);
    lines.push(``);
    lines.push(`Subject Line Option 2:`);
    lines.push(EMAIL_CONFIG.subjectLines[1]);
  }

  lines.push(``);
  lines.push(`C#   ${EMAIL_CONFIG.sendName} <${EMAIL_CONFIG.mailingAddress}>`);
  lines.push(``);

  // Pre-Header
  if (!(bugs.missingPreheader && versionLabel.includes('Desktop Dark'))) {
    lines.push(`Pre-Header Option 1:`);
    lines.push(EMAIL_CONFIG.preHeaders[0]);
    lines.push(``);
    lines.push(`Pre-Header Option 2:`);
    lines.push(EMAIL_CONFIG.preHeaders[1]);
  }

  lines.push(``);
  lines.push(`View this email online`);
  lines.push(``);

  // Body
  let body = EMAIL_CONFIG.bodyCopy;
  if (bugs.copyDiff && versionLabel.includes('Desktop Dark')) {
    body = body.replace('masterclass in QA testing', 'masterclass in QA testng');
  }
  if (bugs.versionMismatch && !isLight && versionLabel.includes('Desktop')) {
    body += `\n\nEXTRA PARAGRAPH: This text only appears in the Dark version and should be flagged as inconsistent.`;
  }
  lines.push(body);
  lines.push(``);
  lines.push(`RSVP NOW`);
  lines.push(``);

  return lines.join('\n');
}

function generateAnnotations(bugs: BugFlags): string {
  const lines: string[] = [];

  // Hyperlinks
  lines.push(`HYPERLINK: QA Masterclass`);
  lines.push(`LINK: ${buildLink('M1_TXT1', bugs, 0)}`);
  lines.push(``);
  lines.push(`HYPERLINK: Learn more`);
  lines.push(`LINK: ${buildLink('M2_TXT2', bugs, 1)}`);
  lines.push(``);
  lines.push(`HYPERLINK: Register today`);
  lines.push(`LINK: ${buildLink('M3_TXT3', bugs, 2)}`);
  lines.push(``);
  lines.push(`HYPERLINK: @exampleacademy_us`);
  lines.push(`LINK: https://www.instagram.com/exampleacademy_us/?${UTM_PARAMS}&dup=M5_IG`);
  lines.push(``);

  // ALT TEXTs
  lines.push(`ALT TEXT: Example Academy logo`);
  lines.push(`LINK: ${buildLink('M6_LOGO', bugs, 4)}`);
  lines.push(``);
  lines.push(`ALT TEXT: Event banner showing QA testing session`);
  lines.push(`LINK: ${buildLink('M1_IMG1', bugs, 5)}`);
  lines.push(``);
  // Bug: empty alt text
  if (bugs.emptyAltText) {
    lines.push(`ALT TEXT:`);
    lines.push(`LINK: ${buildLink('M4_IMG2', bugs, 8)}`);
    lines.push(``);
  }
  lines.push(`ALT TEXT: Footer decoration`);
  lines.push(`LINK: ${buildLink('M7_IMG3', bugs, 9)}`);
  lines.push(``);

  // CTAs
  lines.push(`CTA: RSVP NOW`);
  lines.push(`LINK: ${buildLink('M2_CTA1', bugs, 6)}`);
  lines.push(``);
  lines.push(`CTA: LEARN MORE`);
  lines.push(`LINK: ${buildLink('M3_CTA2', bugs, 7)}`);
  lines.push(``);

  return lines.join('\n');
}

async function generatePdf(bugs: BugFlags, outputPath: string) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([1200, 8000]); // tall page like Figma exports
  const fontSize = 11;
  let y = 7950;
  const lineHeight = 14;

  function writeText(text: string) {
    const lines = text.split('\n');
    for (const line of lines) {
      if (y < 50) return; // safety
      page.drawText(line, { x: 50, y, size: fontSize, font });
      y -= lineHeight;
    }
  }

  // Header / Dev Handoff Process
  writeText(`START HERE: Dev Handoff Process`);
  writeText(`CPM confirms that the 4 versions of design (mobile light, mobile dark, desktop light, desktop dark) are available.`);
  writeText(`CPM in charge of including the campaign name, deployment date and geotagging in the Figma (in a text box).`);
  writeText(`CPM in charge of placing the alt texts and links (with the UTMs) under the plug-in (Stark).`);
  writeText(``);
  writeText(`Tools to Use:`);
  writeText(`Campaign Name Generator`);
  writeText(`UTM Generator`);
  writeText(``);

  // Dev Inputs
  writeText(`Please fill in with email information`);
  writeText(`Dev Inputs`);
  writeText(``);
  writeText(`Send Name: ${EMAIL_CONFIG.sendName}`);
  writeText(`Mailing Address: ${EMAIL_CONFIG.mailingAddress}`);
  writeText(`Campaign Name: ${EMAIL_CONFIG.campaignName}`);
  writeText(`Deployment Date: ${EMAIL_CONFIG.deploymentDate}`);
  writeText(`Time, Time Zone: ${EMAIL_CONFIG.timeAndZone}`);
  writeText(`Geotagging: ${EMAIL_CONFIG.geotagging}`);
  writeText(``);
  writeText(`Creative final approved`);
  writeText(``);

  // Version labels
  writeText(`Mobile Light   Mobile Dark   Desktop Light   Desktop Dark`);
  writeText(``);

  // 4 Versions
  const versions = [
    { label: 'Mobile Light', light: true },
    { label: 'Mobile Dark', light: false },
    { label: 'Desktop Light', light: true },
    { label: 'Desktop Dark', light: false },
  ];

  for (const v of versions) {
    writeText(generateVersionContent(v.label, bugs, v.light));
    writeText(``);
  }

  // Annotations section
  writeText(generateAnnotations(bugs));

  // Save
  const pdfBytes = await doc.save();
  const dir = path.dirname(outputPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(outputPath, pdfBytes);

  console.log(`\n✅ PDF generated: ${outputPath}`);
  console.log(`\nInjected bugs:`);
  if (bugs.missingUtms) console.log(`  🐛 1. Link M3_TXT3 missing ALL UTM parameters`);
  if (bugs.wrongCampaign) console.log(`  🐛 2. Link M3_CTA2 has typo in campaign name ("Engagment" vs "Engagement")`);
  if (bugs.missingSubject) console.log(`  🐛 3. Mobile Light version missing Subject Lines`);
  if (bugs.missingPreheader) console.log(`  🐛 4. Desktop Dark version missing Pre-Headers`);
  if (bugs.versionMismatch) console.log(`  🐛 5. Desktop Dark has extra paragraph not in Desktop Light`);
  if (bugs.copyDiff) console.log(`  🐛 6. Desktop Dark has typo: "testng" instead of "testing"`);
  if (bugs.missingEnUs) console.log(`  🐛 7. Link M6_LOGO missing /en-us/ in URL`);
  if (bugs.missingModule) console.log(`  🐛 8. Link M1_IMG1 missing dup= module identifier`);
  if (bugs.brokenUrl) console.log(`  🐛 9. Link M2_CTA1 has broken URL (spaces in domain)`);
  if (bugs.emptyAltText) console.log(`  🐛 10. ALT TEXT for M4_IMG2 is empty (no description)`);
  if (bugs.inconsistentUtmCampaign) console.log(`  🐛 11. Link M3_CTA2 has utm_campaign that doesn't match Campaign Name`);
  if (!Object.values(bugs).some(Boolean)) console.log(`  ✅ None (clean PDF)`);
  console.log(`\nRun: PDF_FILE="${outputPath}" npx playwright test email-qa.spec.ts --reporter=./tests/reporters/bug-reporter.ts`);
}

// Main
const { bugs, output } = parseArgs();
generatePdf(bugs, path.resolve(output));
