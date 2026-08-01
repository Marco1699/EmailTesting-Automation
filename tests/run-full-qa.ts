#!/usr/bin/env tsx
/**
 * Full Email QA - Consolidated Report
 * Runs Playwright tests + semantic validation in one command
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadEmailData, getSource, getSourceLabel, getSourceDisplay } from './helpers/source-loader';

const execAsync = promisify(exec);

const source = getSource();

interface ValidationResult {
  domain: string;
  verdict: 'PASS' | 'ISSUES_FOUND';
  issues: Array<{
    severity: 'Critical' | 'High' | 'Medium' | 'Low';
    type: string;
    evidence: string;
    fix: string;
  }>;
}

async function runPlaywrightTests(preParsedJsonPath: string): Promise<{ passed: boolean; bugReportPath?: string }> {
  console.log('🧪 Running 30 Playwright checks...\n');
  
  try {
    // Hand the already-parsed data to the subprocess so it doesn't re-fetch the
    // source (one parse per QA run — essential for Figma's API rate limits).
    const env = `EMAIL_DATA_JSON="${preParsedJsonPath}" EMAIL_SOURCE_LABEL="${getSourceLabel()}"`;
    await execAsync(
      `set -o pipefail; ${env} npx playwright test tests/email-qa.spec.ts --reporter=./tests/reporters/bug-reporter.ts,json 2>&1 | grep -v "Warning:"`,
      { cwd: path.resolve(__dirname, '..'), shell: '/bin/bash' }
    );
    
    // Tests passed - no report generated
    return { passed: true };
  } catch (error) {
    // Tests failed, find the bug report
    const bugReportsDir = path.resolve(__dirname, '../bug-reports');
    const pdfName = getSourceLabel();
    const reports = fs.readdirSync(bugReportsDir)
      .filter(f => f.includes(`${pdfName}-bugs-`))
      .map(f => ({ name: f, path: path.join(bugReportsDir, f), time: fs.statSync(path.join(bugReportsDir, f)).mtime }))
      .sort((a, b) => b.time.getTime() - a.time.getTime());
    
    return { passed: false, bugReportPath: reports[0]?.path };
  }
}

async function validateDates(emailData: any): Promise<ValidationResult> {
  const issues: ValidationResult['issues'] = [];
  const today = new Date();
  
  // Parse deployment date
  const [month, day, year] = emailData.deploymentDate.split('/').map(Number);
  const deployDate = new Date(year, month - 1, day);
  
  // Check if deployment date is in the past
  if (deployDate < today) {
    const daysAgo = Math.floor((today.getTime() - deployDate.getTime()) / (1000 * 60 * 60 * 24));
    issues.push({
      severity: 'Critical',
      type: 'Deployment date in the past',
      evidence: `"${emailData.deploymentDate}" was ${daysAgo} days ago`,
      fix: `Update deployment date to a future date (e.g., ${new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString('en-US')})`
    });
  }
  
  // Check campaign name date matches deployment date
  const campaignDateMatch = emailData.campaignName.match(/_(\d{8})$/);
  if (campaignDateMatch) {
    const campaignDate = campaignDateMatch[1];
    const expectedDate = `${month.toString().padStart(2, '0')}${day.toString().padStart(2, '0')}${year}`;
    if (campaignDate !== expectedDate) {
      issues.push({
        severity: 'High',
        type: 'Campaign name date mismatch',
        evidence: `Campaign has "_${campaignDate}" but deployment is ${emailData.deploymentDate}`,
        fix: `Update campaign name to end with "_${expectedDate}"`
      });
    }
  }
  
  return {
    domain: 'Dates & Events',
    verdict: issues.length > 0 ? 'ISSUES_FOUND' : 'PASS',
    issues
  };
}

async function validateCopy(emailData: any): Promise<ValidationResult> {
  const issues: ValidationResult['issues'] = [];
  
  // Check proof consistency
  const proofMentions = [
    ...emailData.versions.mobileLight.matchAll(/(\d+)\s*proof/gi),
    ...emailData.versions.desktopLight.matchAll(/(\d+)\s*proof/gi)
  ];
  const proofs = [...new Set(Array.from(proofMentions).map(m => m[1]))];
  
  // Cross-version content check (basic)
  const mobileWords = new Set(emailData.versions.mobileLight.toLowerCase().split(/\s+/).filter((w: string) => w.length > 4));
  const desktopWords = new Set(emailData.versions.desktopLight.toLowerCase().split(/\s+/).filter((w: string) => w.length > 4));
  
  const onlyInMobile = [...mobileWords].filter(w => !desktopWords.has(w) && !w.match(/^\d+$/));
  const onlyInDesktop = [...desktopWords].filter(w => !mobileWords.has(w) && !w.match(/^\d+$/));
  
  if (onlyInMobile.length > 5 || onlyInDesktop.length > 5) {
    issues.push({
      severity: 'Medium',
      type: 'Possible copy drift between mobile and desktop',
      evidence: `Mobile has ${onlyInMobile.length} unique words, Desktop has ${onlyInDesktop.length}`,
      fix: 'Review versions for unintended copy differences'
    });
  }
  
  return {
    domain: 'Copy Quality',
    verdict: issues.length > 0 ? 'ISSUES_FOUND' : 'PASS',
    issues
  };
}

async function validateAssets(emailData: any): Promise<ValidationResult> {
  const issues: ValidationResult['issues'] = [];

  // NOTE: alt-text ↔ link-destination matching is NOT done here.
  // The data model has no reliable association between an alt text and a
  // specific link, so any pairing would be a fuzzy guess that produces false
  // positives. Semantic alt/image correctness is owned by the Copy Reviewer
  // agent, which has the visual context to judge it. This layer only flags
  // objective, data-verifiable defects.

  const placeholderPattern = /^(image|img|photo|picture|alt\s*text|placeholder|tbd|todo|lorem\b|xxx+|untitled|asset)\s*\d*$/i;

  emailData.altTexts.forEach((a: any, i: number) => {
    const text = (a.text || '').trim();

    if (!text) {
      issues.push({
        severity: 'High',
        type: 'Empty alt text',
        evidence: `Alt text #${i + 1} is empty`,
        fix: 'Provide descriptive alt text for the image'
      });
      return;
    }

    if (placeholderPattern.test(text)) {
      issues.push({
        severity: 'High',
        type: 'Placeholder alt text',
        evidence: `Alt text #${i + 1}: "${text}"`,
        fix: 'Replace the placeholder with a real description of the image'
      });
    }
  });

  return {
    domain: 'Assets & Alt Text',
    verdict: issues.length > 0 ? 'ISSUES_FOUND' : 'PASS',
    issues
  };
}

async function validateUrls(emailData: any): Promise<ValidationResult> {
  const issues: ValidationResult['issues'] = [];
  
  // Check for http vs https
  for (const link of emailData.links) {
    if (link.url.startsWith('http://') && !link.url.includes('localhost')) {
      issues.push({
        severity: 'High',
        type: 'Insecure HTTP protocol',
        evidence: `${link.module}: ${link.url}`,
        fix: 'Change to https://'
      });
    }
    
    // Check dup= matches module
    const dupMatch = link.url.match(/[?&]dup=([^&]+)/);
    if (dupMatch && link.module && dupMatch[1] !== link.module) {
      issues.push({
        severity: 'High',
        type: 'dup= parameter mismatch with module',
        evidence: `Module ${link.module} has dup=${dupMatch[1]}`,
        fix: `Change dup= to ${link.module}`
      });
    }
  }
  
  return {
    domain: 'URLs & Links',
    verdict: issues.length > 0 ? 'ISSUES_FOUND' : 'PASS',
    issues
  };
}

type Severity = 'Critical' | 'High' | 'Medium' | 'Low';

interface PlaywrightIssue {
  title: string;
  severity: Severity;
  category: string;
  actual: string;
  expected: string;
}

/** Collapses a value to a single safe, readable table cell. */
function cell(value: string | undefined): string {
  if (!value) return '—';
  let v = value.replace(/\r?\n+/g, ' ').replace(/\|/g, '/').replace(/\s{2,}/g, ' ').trim();
  if (!v) return '—';
  const MAX = 180;
  if (v.length > MAX) v = v.slice(0, MAX - 1).trimEnd() + '…';
  return v;
}

function severityIcon(severity: string): string {
  switch (severity) {
    case 'Critical': return '🔴';
    case 'High': return '🟠';
    case 'Medium': return '🟡';
    default: return '🔵';
  }
}

/**
 * Parse the markdown bug report produced by bug-reporter.ts into a flat issue list.
 * Looks for headers like: "### 🔴 Issue #1: Title" followed by "**Category:** X | **Severity:** Y".
 */
function parsePlaywrightIssues(markdown: string): PlaywrightIssue[] {
  const issues: PlaywrightIssue[] = [];
  const blockRegex = /^###\s+\S+\s+Issue\s+#\d+:\s*(.+)$/gm;
  const starts: { title: string; index: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(markdown)) !== null) {
    starts.push({ title: match[1].trim(), index: match.index });
  }
  const firstLine = (s: string | undefined): string => {
    if (!s) return '';
    for (const line of s.split('\n')) {
      const t = line.replace(/^[#>\-*\s`]+/, '').trim();
      if (t) return t;
    }
    return '';
  };

  // Pulls the most actionable "what's actually wrong" out of the Specific
  // Evidence section so a QA can find the issue without opening Figma blind.
  const extractActual = (block: string, evidence: string | undefined, desc: string | undefined): string => {
    // Spelling: list the exact flagged word(s) + where they appear.
    const words = [...block.matchAll(/\*\*Misspelled word #\d+:\s*`([^`]+)`\*\*/g)].map((m) => m[1]);
    if (words.length) {
      const ctx = block.match(/Found in:\s*"([^"]+)"/);
      let s = `Flagged word: ${words.join(', ')}`;
      if (ctx) s += ` — in: "${ctx[1]}"`;
      return s;
    }
    // Light/Dark (or device) content mismatch: show the diverging text.
    const light = block.match(/(?:🌞|Light)\s*\|\s*`?([^|`\n]+?)`?\s*\|/);
    const dark = block.match(/(?:🌙|Dark)\s*\|\s*`?([^|`\n]+?)`?\s*\|/);
    if (light && dark) {
      const diff = block.match(/\*\*What differs:\*\*\s*(.+)/);
      const prefix = diff ? `${diff[1].trim()} — ` : '';
      return `${prefix}Light: "${light[1].trim()}" ≠ Dark: "${dark[1].trim()}"`;
    }
    // Multiple-campaign-name bug already prints WRONG/CORRECT values.
    const wrongName = block.match(/Campaign Name #1 \(WRONG\):\*\*\s*[\s\S]*?Value:\s*`([^`]+)`/);
    const rightName = block.match(/Campaign Name #2 \(CORRECT\):\*\*\s*[\s\S]*?Value:\s*`([^`]+)`/);
    if (wrongName && rightName) {
      return `Used: "${wrongName[1]}" (should be "${rightName[1]}")`;
    }
    // Generic: first couple of meaningful evidence lines beat the boilerplate.
    if (evidence) {
      const lines = evidence
        .split('\n')
        .map((l) => l.replace(/\*\*/g, '').replace(/`/g, '').replace(/^[#>\-*\s📍❌✏️⚠️🌞🌙🔗]+/, '').trim())
        .filter((l) => l && !/^\|?\s*Version\s*\|/.test(l) && !/^\|[-\s|]+\|$/.test(l));
      if (lines.length) return lines.slice(0, 2).join(' — ');
    }
    return firstLine(desc);
  };

  for (let i = 0; i < starts.length; i++) {
    const start = starts[i].index;
    const end = i + 1 < starts.length ? starts[i + 1].index : markdown.length;
    const block = markdown.slice(start, end);
    const sevMatch = block.match(/\*\*Severity:\*\*\s*(Critical|High|Medium|Low)/);
    const catMatch = block.match(/\*\*Category:\*\*\s*([^|]+?)\s*\|/);
    const foundMatch = block.match(/\*\*Found:\*\*\s*(.+)/);
    const expectedMatch = block.match(/\*\*Expected:\*\*\s*(.+)/);
    const descMatch = block.match(/#### Problem Description\s*([\s\S]*?)(?=\n####|\n---|$)/);
    const fixMatch = block.match(/#### How to Fix\s*([\s\S]*?)(?=\n####|\n---|$)/);
    const evidenceMatch = block.match(/#### What's Wrong \(Specific Evidence\)\s*([\s\S]*?)(?=\n####|\n---|$)/);
    // Prefer explicit Found/Expected; otherwise mine the Specific Evidence for the
    // concrete words/values that let a QA actually locate the problem.
    const actual = foundMatch ? foundMatch[1].trim()
      : extractActual(block, evidenceMatch?.[1], descMatch?.[1]);
    const expected = expectedMatch ? expectedMatch[1].trim()
      : firstLine(fixMatch?.[1]);
    issues.push({
      title: starts[i].title,
      severity: (sevMatch ? sevMatch[1] : 'Low') as Severity,
      category: catMatch ? catMatch[1].trim() : '',
      actual,
      expected,
    });
  }
  return issues;
}

async function generateConsolidatedReport(
  playwrightPassed: boolean,
  playwrightReportPath: string | undefined,
  semanticResults: ValidationResult[]
): Promise<string> {
  const pdfName = getSourceLabel();
  const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  
  // Find existing reports for this PDF today and get next version number
  const bugReportsDir = path.resolve(__dirname, '../bug-reports');
  const reportPath = path.resolve(bugReportsDir, `${pdfName}-COMBINED-${today}.md`);
  
  const allSemanticPassed = semanticResults.every(r => r.verdict === 'PASS');
  const totalSemanticIssues = semanticResults.reduce((sum, r) => sum + r.issues.length, 0);
  
  // Parse the Playwright bug report (if any) into a flat list of issues
  const playwrightIssues = playwrightReportPath
    ? parsePlaywrightIssues(fs.readFileSync(playwrightReportPath, 'utf-8'))
    : [];
  
  const totalIssues = playwrightIssues.length + totalSemanticIssues;
  const overallVerdict = playwrightPassed && allSemanticPassed ? 'APPROVED FOR PRODUCTION' : 'NEEDS FIXES';
  
  let report = `# 📧 Full Email QA Report — ${getSourceDisplay()}
**Date:** ${new Date().toLocaleDateString()}
**Verdict:** ${overallVerdict === 'APPROVED FOR PRODUCTION' ? '✅' : '🔴'} ${overallVerdict}
**Total Issues Found:** ${totalIssues}

---

## Summary

| Layer | Result | Issues Found |
|-------|--------|--------------|
| **Automated Tests (30 checks)** | ${playwrightPassed ? '✅ PASS' : '❌ FAIL'} | ${playwrightIssues.length} |
| **Semantic Validation** | ${allSemanticPassed ? '✅ PASS' : '⚠️ ISSUES'} | ${totalSemanticIssues} |

`;

  // Consolidated issue list — one place to see everything from both layers.
  // Includes Actual/Expected so the dashboard can show the diff for every bug.
  report += `## 🎯 Issues Found (Consolidated)\n\n`;
  if (totalIssues === 0) {
    report += `✅ No issues found in either layer. Email is clean.\n\n`;
  } else {
    report += `| # | Source | Severity | Issue | Actual | Expected |\n`;
    report += `|---|--------|----------|-------|--------|----------|\n`;
    let n = 1;
    for (const issue of playwrightIssues) {
      report += `| ${n++} | Automated | ${severityIcon(issue.severity)} ${issue.severity} | ${cell(issue.title)} | ${cell(issue.actual)} | ${cell(issue.expected)} |\n`;
    }
    for (const result of semanticResults) {
      for (const issue of result.issues) {
        report += `| ${n++} | Semantic (${result.domain}) | ${severityIcon(issue.severity)} ${issue.severity} | ${cell(issue.type)} | ${cell(issue.evidence)} | ${cell(issue.fix)} |\n`;
      }
    }
    report += `\n`;
  }

  // Add Playwright section
  report += `\n## 🧪 Layer 1: Automated Checks (Playwright)\n\n`;
  
  if (playwrightPassed) {
    report += `✅ **All 30 automated checks passed**\n\n`;
    report += `The email structure is correct:\n`;
    report += `- ✅ All required info present (sender, subject, pre-header, deployment date, etc.)\n`;
    report += `- ✅ UTM parameters complete and consistent\n`;
    report += `- ✅ Alt texts provided for all images\n`;
    report += `- ✅ Links properly formatted with module identifiers\n`;
    report += `- ✅ No spelling errors in customer-facing copy\n`;
    report += `- ✅ Light/Dark mode consistency verified\n`;
    report += `- ✅ Image counts and positions consistent\n\n`;
  } else if (playwrightReportPath) {
    report += `❌ **${playwrightIssues.length} automated check(s) failed**\n\n`;
    for (const issue of playwrightIssues) {
      report += `${severityIcon(issue.severity)} **[${issue.severity}] ${issue.title}**\n`;
      if (issue.category) report += `   - Category: ${issue.category}\n`;
      report += `\n`;
    }
  }
  
  // Add semantic validation section
  report += `\n## 🔍 Layer 2: Semantic Validation\n\n`;
  
  for (const result of semanticResults) {
    report += `### ${result.domain}\n`;
    report += `**Verdict:** ${result.verdict === 'PASS' ? '✅ PASS' : '⚠️ ISSUES FOUND (' + result.issues.length + ')'}\n\n`;
    
    if (result.issues.length > 0) {
      for (const issue of result.issues) {
        const icon = issue.severity === 'Critical' ? '🔴' : issue.severity === 'High' ? '🟠' : issue.severity === 'Medium' ? '🟡' : '🔵';
        report += `${icon} **[${issue.severity}] ${issue.type}**\n`;
        report += `   - Evidence: ${issue.evidence}\n`;
        report += `   - Fix: ${issue.fix}\n\n`;
      }
    } else {
      report += `All checks passed for this domain.\n\n`;
    }
  }
  
  // Next steps
  report += `\n## 📋 Next Steps\n\n`;
  
  if (overallVerdict === 'APPROVED FOR PRODUCTION') {
    report += `- [ ] Schedule dev handoff meeting\n`;
    report += `- [ ] Create development task in project management system\n`;
    report += `- [ ] Begin HTML/CSS implementation\n`;
    report += `- [ ] Schedule code review when complete\n`;
  } else {
    report += `- [ ] **Fix all Critical and High severity issues**\n`;
    report += `- [ ] Review Medium severity issues\n`;
    report += `- [ ] Re-export PDF from Figma with corrections\n`;
    report += `- [ ] Re-run full QA validation\n`;
  }
  
  fs.writeFileSync(reportPath, report);
  console.log(`\n✅ Consolidated report generated: ${reportPath}\n`);
  return reportPath;
}

async function main() {
  console.log(`📄 Source: ${getSourceDisplay()}\n`);
  
  if (source.kind === 'pdf' && !fs.existsSync(source.ref)) {
    console.error(`❌ PDF not found: ${source.ref}`);
    process.exit(1);
  }
  
  // Parse the source ONCE, up front. Both layers reuse this exact data:
  // Playwright (via a temp JSON handoff) and the semantic validators below.
  console.log('📊 Parsing source...\n');
  let emailData;
  try {
    emailData = await loadEmailData();
  } catch (e: any) {
    console.error(`❌ Could not read the source: ${e.message}`);
    process.exit(1);
  }
  const tmpJson = path.join(os.tmpdir(), `email-qa-data-${Date.now()}.json`);
  fs.writeFileSync(tmpJson, JSON.stringify(emailData));
  
  // Run Playwright tests (reuses the parsed data — no second fetch)
  const { passed: playwrightPassed, bugReportPath } = await runPlaywrightTests(tmpJson);
  console.log(playwrightPassed ? '✅ Playwright tests passed\n' : '⚠️  Playwright found issues\n');
  
  // Run semantic validators on the same parsed data
  console.log('🔍 Running semantic validation...\n');
  
  // Run semantic validators
  const results = await Promise.all([
    validateDates(emailData),
    validateCopy(emailData),
    validateAssets(emailData),
    validateUrls(emailData)
  ]);
  
  // Generate consolidated report
  await generateConsolidatedReport(playwrightPassed, bugReportPath, results);

  // Remove the intermediate Playwright bug report so only ONE final report remains
  if (bugReportPath && fs.existsSync(bugReportPath)) {
    fs.unlinkSync(bugReportPath);
  }

  // Clean up the temp parsed-data handoff file
  if (fs.existsSync(tmpJson)) {
    fs.unlinkSync(tmpJson);
  }

  // Regenerate and open the dashboard so the whole run is a single command
  console.log('📊 Refreshing dashboard...\n');
  try {
    await execAsync('npx tsx tests/helpers/generate-dashboard.ts --open', {
      cwd: path.resolve(__dirname, '..'),
    });
  } catch {
    console.warn('⚠️  Could not open the dashboard automatically. Run: npm run dashboard');
  }

  // Exit with appropriate code
  const allPassed = playwrightPassed && results.every(r => r.verdict === 'PASS');
  process.exit(allPassed ? 0 : 1);
}

main().catch(error => {
  console.error('Error:', error);
  process.exit(1);
});
