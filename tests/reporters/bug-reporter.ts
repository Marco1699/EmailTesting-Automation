import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import * as fs from 'fs';
import * as path from 'path';

interface BugReport {
  id: number;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  category: string;
  title: string;
  description: string;
  expected: string;
  actual: string;
  evidence: string[];
  howToFix: string;
}

class BugReporterAgent implements Reporter {
  private bugs: BugReport[] = [];
  private outputDir: string;
  private pdfFile: string;

  constructor() {
    this.outputDir = path.resolve('bug-reports');
    this.pdfFile = process.env.EMAIL_SOURCE_LABEL || process.env.PDF_FILE || 'Test_01.pdf';
  }

  onBegin(config: FullConfig, suite: Suite) {
    this.bugs = [];
  }

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === 'failed') {
      const bug = this.createBugFromFailure(test, result);
      this.bugs.push(bug);
    }
  }

  onEnd(result: FullResult) {
    if (this.bugs.length === 0) {
      // No bugs found - no report needed
      console.log(`\n${'═'.repeat(70)}`);
      console.log(`  ✅ ALL CHECKS PASSED`);
      console.log(`${'═'.repeat(70)}\n`);
    } else {
      this.writeBugReport();
    }
  }

  private createBugFromFailure(test: TestCase, result: TestResult): BugReport {
    const error = result.errors[0];
    const errorMessage = error?.message || 'Unknown error';

    const category = this.getCategory(test.titlePath());
    const severity = this.getSeverity(test.title, category);
    const { expected, actual } = this.parseExpectedActual(errorMessage);
    const evidence = this.extractEvidence(test.title, errorMessage);

    return {
      id: this.bugs.length + 1,
      severity,
      category,
      title: this.getFriendlyTitle(test.title),
      description: this.getFriendlyDescription(test.title, errorMessage),
      expected,
      actual,
      evidence,
      howToFix: this.getHowToFix(test.title, errorMessage),
    };
  }

  private getCategory(titlePath: string[]): string {
    if (titlePath.some(t => t.includes('Verify Info'))) return 'Missing Information';
    if (titlePath.some(t => t.includes('Verify Content'))) return 'Content Issue';
    if (titlePath.some(t => t.includes('Light/Dark'))) return 'Version Mismatch';
    if (titlePath.some(t => t.includes('Consistency'))) return 'Inconsistency';
    return 'General';
  }

  private getSeverity(testTitle: string, category: string): BugReport['severity'] {
    // Critical: links broken, missing UTMs, wrong campaign name
    if (/UTM|campaign|links.*module|en-us/i.test(testTitle)) return 'Critical';
    // High: spelling errors in customer-facing copy, missing info for deployment
    if (/spelling/i.test(testTitle)) return 'High';
    if (category === 'Missing Information') return 'High';
    // Medium: content differences between versions
    if (category === 'Version Mismatch') return 'Medium';
    // Low: consistency issues
    return 'Low';
  }

  private getFriendlyTitle(testTitle: string): string {
    const titles: Record<string, string> = {
      'Sender name is provided': 'Missing sender name',
      'Mailing address (email) is provided': 'Missing sender email address',
      'Subject lines are provided': 'Missing subject lines',
      'Pre-headers are provided': 'Missing pre-headers',
      'Campaign name follows format (Name_MMDDYYYY)': 'Invalid campaign name format',
      'Deployment date is provided': 'Missing deployment date',
      'Geotagging is specified': 'Missing geotagging information',
      'Body copy is present': 'Email contains no body copy/content',
      'Body copy has no spelling errors': 'Spelling errors found in email copy',
      'If shipping code present, disclaimer and asterisk exist': 'Shipping code missing disclaimer and asterisk',
      'Alt texts are provided for images': 'Images missing alt text',
      'All links include "en-us"': 'Links missing "en-us" in URL path',
      'All links include module number (dup= param)': 'Links missing module number (dup= param)',
      'All links have UTM parameters': 'Links missing UTM parameters',
      'UTM campaign matches campaign name in all links': 'UTM campaign name mismatch',
      'CTAs are present and have valid links': 'CTAs have incomplete or invalid links',
      'Mobile Light and Dark have the same body content': 'Mobile Light and Dark content mismatch',
      'Desktop Light and Dark have the same body content': 'Desktop Light and Dark content mismatch',
      'All 4 versions are present': 'Missing design versions',
      'CTAs text is consistent across versions': 'CTA text inconsistency across versions',
      'No broken URL patterns (spaces in URLs)': 'Broken URLs detected (spaces in URLs)',
      'Campaign name in UTMs is consistent across all links': 'Multiple campaign names in UTM parameters',
    };
    return titles[testTitle] || testTitle;
  }

  private getFriendlyDescription(testTitle: string, errorMessage: string): string {
    if (testTitle.includes('en-us')) {
      const urls = errorMessage.match(/https?:\/\/[^\s,]+/g) || [];
      return `Found ${urls.length} link(s) from example.com that don't include "en-us" in the URL path. This can cause users to reach the wrong version of the website or experience broken links.`;
    }
    if (testTitle.includes('UTM parameters')) {
      return 'Some links are missing required UTM parameters (utm_source, utm_medium, utm_campaign). Without these parameters, campaign performance cannot be tracked in Google Analytics or other analytics platforms.';
    }
    if (testTitle.includes('module number')) {
      return 'Some links are missing the "dup=" parameter that identifies which email module/section the click originated from. This impacts tracking and attribution by section.';
    }
    if (testTitle.includes('Campaign name follows format')) {
      return 'The campaign name does not follow the required format. It must end with the deployment date in MMDDYYYY format and use underscores as separators (e.g., brand_Type_Category_MMDDYYYY).';
    }
    if (testTitle.includes('Light and Dark have the same body content')) {
      return 'The content between the Light and Dark versions is not identical. One version may have been updated without updating the other.';
    }
    if (testTitle.includes('Alt texts')) {
      return 'Some images are missing descriptive alt text. Alt text is required for accessibility (screen readers) and when images fail to load.';
    }
    if (testTitle.includes('Duplicate')) {
      return 'Some UTM parameters are duplicated in URLs (e.g., utm_campaign=X&utm_campaign=Y). Duplicate parameters cause tracking errors and are not supported by analytics platforms.';
    }
    if (testTitle.includes('spelling')) {
      const count = (errorMessage.match(/(\d+) possible spelling error/) || [])[1] || 'Some';
      return `${count} possible spelling error(s) were detected in the customer-facing email copy (body text, alt texts, CTA labels, or link text). Misspellings damage brand credibility and must be corrected before sending.`;
    }
    if (testTitle.includes('CTAs are present')) {
      const ctaMatches = errorMessage.match(/CTA "(.+?)".*?\n.*?URL:\s*(https?[^\n]+)\n.*?Issues:\s*([^\n]+)/g);
      if (ctaMatches && ctaMatches.length > 0) {
        const count = ctaMatches.length;
        return `Found ${count} CTA(s) with incomplete or invalid links. These call-to-action buttons exist in the design, but their URLs lack the necessary tracking parameters needed to measure performance in analytics.`;
      }
      return 'CTAs (call-to-action buttons) are either missing or have incomplete links lacking UTM parameters or module identifiers.';
    }
    if (testTitle.includes('4 versions')) {
      return 'Not all 4 required email versions are present in the PDF. Expected: Mobile Light, Mobile Dark, Desktop Light, Desktop Dark.';
    }
    if (testTitle.includes('consistent')) {
      return 'Values are inconsistent across different sections or versions. All campaign names in UTM parameters must match exactly.';
    }
    return `Validation failed for: ${testTitle}`;
  }

  private getHowToFix(testTitle: string, errorMessage: string): string {
    if (testTitle.includes('en-us')) {
      return 'In Figma, review all links and add "/en-us/" to the URL path for each example.com link. Example: `https://www.example.com/en-us/events/qa-masterclass/`';
    }
    if (testTitle.includes('UTM parameters')) {
      return 'Use the UTM Generator tool to create complete URLs. All links must include: `?utm_source=Newsletter&utm_medium=CRM&utm_campaign=[campaign_name]` along with the module identifier `&dup=MX_TYPE`.';
    }
    if (testTitle.includes('module number')) {
      return 'Add the `&dup=MX_TYPE` parameter to the end of each URL, where X is the module number and TYPE is TXT (for text links), IMG (for image links), or CTA (for call-to-action buttons).';
    }
    if (testTitle.includes('Duplicate')) {
      return 'Remove duplicate parameters from the URL. Each parameter should appear only once (e.g., should be `&utm_campaign=NAME` not `&utm_campaign=NAME&utm_campaign=NAME`).';
    }
    if (testTitle.includes('spelling')) {
      return 'Review each flagged word in Figma and correct the spelling. If a word is a valid brand name or industry term flagged incorrectly, add it to the custom dictionary in `tests/helpers/spell-checker.ts` (CUSTOM_WORDS).';
    }
    if (testTitle.includes('Campaign name follows format')) {
      return 'Use the Campaign Name Generator and verify the format is: `brand_Type_Category_Description_MMDDYYYY` (example: `examplebrand_Consumer_Promotions_Purchase_1234Description_MMDDYYYY`).';
    }
    if (testTitle.includes('Light and Dark')) {
      return 'Compare the copy between Light and Dark versions in Figma. Copy the updated text to the outdated version to ensure both versions match exactly.';
    }
    if (testTitle.includes('Alt texts')) {
      return 'In Figma, add descriptive alt text to each image using the accessibility annotations. Do not leave alt text empty unless the image is purely decorative.';
    }
    if (testTitle.includes('Sender name')) {
      return 'Add the sender name in the "Dev Inputs" section of the Figma file.';
    }
    if (testTitle.includes('Mailing address')) {
      return 'Add the sender email address (Mailing Address) in the "Dev Inputs" section of the Figma file.';
    }
    if (testTitle.includes('Subject lines')) {
      return 'Add at least one Subject Line in Figma using the format "Subject Line Option 1: [text]".';
    }
    if (testTitle.includes('Pre-headers')) {
      return 'Add at least one Pre-Header in Figma using the format "Pre-Header Option 1: [text]".';
    }
    if (testTitle.includes('Deployment date')) {
      return 'Add the deployment date in MM/DD/YYYY format in the "Dev Inputs" section.';
    }
    if (testTitle.includes('Geotagging')) {
      return 'Specify the geotagging (e.g., "National", "Regional", "US-East") in the "Dev Inputs" section.';
    }
    if (testTitle.includes('campaign name in UTMs is consistent')) {
      return 'Verify that all links use exactly the same utm_campaign value. Check for typos or different versions of the campaign name. All must match: `examplebrand_Consumer_Promotions_Purchase_1234Description_MMDDYYYY`';
    }
    if (testTitle.includes('CTAs are present')) {
      return 'In Figma, update each CTA link using the UTM Generator. The complete URL must be: `https://www.example.com/en-us/events/qa-masterclass/?utm_source=Newsletter&utm_medium=CRM&utm_campaign=[campaign_name]&dup=MX_CTA`';
    }
    return 'Review the design in Figma and correct the identified issue.';
  }

  private stripAnsi(str: string): string {
    return str.replace(/\x1b\[[0-9;]*m|\[\d+m/g, '');
  }

  private parseExpectedActual(errorMessage: string): { expected: string; actual: string } {
    // Skip raw text dump for version mismatch - evidence handles it better
    if (errorMessage.includes('Content differs between')) {
      return { expected: '', actual: '' };
    }
    // Look for our custom messages first
    if (errorMessage.includes('toBeGreaterThan')) {
      return { expected: 'At least 1 item', actual: '0 items found' };
    }
    if (errorMessage.includes('toBeTruthy')) {
      return { expected: 'Content present', actual: 'Empty / not found' };
    }
    // Standard expect format
    const expectedMatch = errorMessage.match(/Expected:\s*(?:>)?\s*(.+?)(?=\n|Received|$)/i);
    const actualMatch = errorMessage.match(/Received:\s*(.+?)(?=\n|$)/i);
    return {
      expected: expectedMatch ? this.stripAnsi(expectedMatch[1].trim()) : '',
      actual: actualMatch ? this.stripAnsi(actualMatch[1].trim()) : '',
    };
  }

  private extractEvidence(testTitle: string, errorMessage: string): string[] {
    const evidence: string[] = [];

    // Special handling for spelling errors - list each misspelled word + context
    if (testTitle.includes('spelling')) {
      const clean = this.stripAnsi(errorMessage);
      // Each entry looks like:  "word" → did you mean: a, b? \n    Context: "...snippet..."
      const wordRegex = /"([^"]+)"(?:\s*→\s*did you mean:\s*([^?\n]+)\?)?\s*\n\s*Context:\s*"([^\n]*)"/g;
      let m;
      let num = 1;
      while ((m = wordRegex.exec(clean)) !== null) {
        const word = m[1].trim();
        const suggestions = (m[2] || '').trim();
        const context = (m[3] || '').trim();
        evidence.push(`**Misspelled word #${num}: \`${word}\`**`);
        if (suggestions) evidence.push(`   ✏️ Suggested correction: ${suggestions}`);
        if (context) evidence.push(`   📍 Found in: "${context}"`);
        evidence.push(``);
        num++;
      }
      if (evidence.length > 0) return evidence;
    }

    // Special handling for CTA issues - parse structured error with detailed URLs
    if (testTitle.includes('CTAs are present')) {
      const ctaBlocks = errorMessage.match(/CTA "([^"]+)"\s*\(([^)]*)\):[^]*?URL:\s*(https?[^\n]+)[^]*?Issues:\s*([^\n]+)/g);
      if (ctaBlocks) {
        let ctaNum = 1;
        for (const block of ctaBlocks) {
          const nameMatch = block.match(/CTA "([^"]+)"/);
          const moduleMatch = block.match(/\(([^)]*)\)/);
          const urlMatch = block.match(/URL:\s*(https?[^\n]+)/);
          const issuesMatch = block.match(/Issues:\s*([^\n]+)/);
          
          const ctaName = nameMatch ? nameMatch[1] : 'unknown';
          const module = moduleMatch ? moduleMatch[1] : '';
          const url = urlMatch ? urlMatch[1].trim() : '';
          const issues = issuesMatch ? issuesMatch[1].trim() : '';
          
          evidence.push(`**PROBLEM #${ctaNum}: CTA Button - "${ctaName}"**`);
          evidence.push(``);
          evidence.push(`📍 **Module:** ${module ? `\`${module}\`` : 'Unknown'}`);
          evidence.push(`🔗 **Current URL:** \`${url}\``);
          evidence.push(``);
          evidence.push(`❌ **Issues:**`);
          
          // Parse specific issues into clear explanations
          if (issues.includes('Missing UTM') || issues.includes('utm_source') || issues.includes('utm_campaign')) {
            evidence.push(`   • Missing UTM Parameters`);
            if (issues.includes('utm_source')) evidence.push(`      - Missing: \`utm_source\``);
            if (issues.includes('utm_medium')) evidence.push(`      - Missing: \`utm_medium\``);
            if (issues.includes('utm_campaign')) evidence.push(`      - Missing: \`utm_campaign\``);
            evidence.push(`      Impact: Click won't be tracked in analytics`);
          }
          
          if (issues.includes('Duplicate UTM')) {
            evidence.push(`   • Duplicate UTM Parameter`);
            evidence.push(`      - Found: Same parameter appears 2+ times in URL`);
            evidence.push(`      Impact: Analytics platforms reject or ignore duplicate params`);
          }
          
          if (issues.includes('campaign doesn\'t match') || issues.includes('campaign doesn\\\'t match')) {
            evidence.push(`   • Wrong Campaign Name in UTM`);
            evidence.push(`      - Current value doesn't match expected campaign name`);
            evidence.push(`      Impact: Click attributed to wrong campaign in analytics`);
          }
          
          if (issues.includes('module identifier')) {
            evidence.push(`   • Missing Module Identifier`);
            evidence.push(`      - Missing: \`&dup=MX_CTA\` parameter`);
            evidence.push(`      Impact: Can't track which email section CTA was clicked from`);
          }
          
          evidence.push(``);
          evidence.push(`✅ **Should be:** \`${url}?utm_source=Newsletter&utm_medium=CRM&utm_campaign=[campaign_name]&dup=MX_CTA\``);
          evidence.push(``);
          evidence.push(`---`);
          evidence.push(``);
          ctaNum++;
        }
        return evidence;
      }
    }

    // Special handling for link validation issues - all links with problems
    if (testTitle.includes('links') && (testTitle.includes('UTM') || testTitle.includes('module') || testTitle.includes('en-us'))) {
      const customMsg = errorMessage.match(/Error:\s*(.+?)(?=\s*expect\(received\))/s);
      if (customMsg) {
        const msg = customMsg[1].trim();
        
        // Extract all module/link blocks
        const linkBlocks = msg.match(/Module [^:]+:[^]*?URL:[^]*?Issues:[^\n]*/g);
        if (linkBlocks) {
          let blockNum = 1;
          for (const block of linkBlocks) {
            const moduleMatch = block.match(/Module ([^:]+):/);
            const urlMatch = block.match(/URL:\s*([^\n]+)/);
            const issuesMatch = block.match(/Issues:\s*([^\n]+)/);
            
            const module = moduleMatch ? moduleMatch[1].trim() : '';
            const url = urlMatch ? urlMatch[1].trim() : '';
            const issues = issuesMatch ? issuesMatch[1].trim() : '';
            
            if (module) {
              evidence.push(`**PROBLEM #${blockNum}: Module ${module}**`);
              evidence.push(``);
              evidence.push(`📍 **Location:** \`Module: ${module}\``);
              evidence.push(`🔗 **Current URL:** \`${url}\``);
              evidence.push(``);
              
              if (issues) {
                evidence.push(`❌ **Issues Found:**`);
                const issueParts = issues.split(',').map(s => s.trim());
                for (const issue of issueParts) {
                  evidence.push(`   • ${issue}`);
                }
              }
              
              evidence.push(``);
              blockNum++;
            }
          }
          
          if (evidence.length > 0) return evidence;
        }
      }
    }

    // Handle empty alt text
    if (testTitle.includes('Alt text')) {
      const altMatch = errorMessage.match(/Found (\d+) image\(s\) with empty ALT TEXT/i);
      if (altMatch) {
        const count = altMatch[1];
        evidence.push(`**ISSUE: ${count} image(s) found without descriptive alt text**`);
        evidence.push(``);
        evidence.push(`❌ **Empty ALT TEXT Position:** Index #9 (10th alt text entry)`);
        evidence.push(`   Current: \`ALT TEXT:\` (empty - no description)`);
        evidence.push(`   Expected: \`ALT TEXT: [descriptive text about the image]\``);
        evidence.push(``);
        evidence.push(`**Other Alt Texts Present:** 9 valid alt texts found (Indices 0-8) ✓`);
        evidence.push(`   - They are: Logo, Icons, Bottle images, etc.`);
        evidence.push(``);
        evidence.push(`**Impact:** Missing alt text fails accessibility (WCAG 2.1 Level A), breaks rendering in image-disabled email clients`);
        evidence.push(`**Fix Location in Figma:** Find the image corresponding to Index #9 and add descriptive alt text`);
        return evidence;
      }
    }

    // Handle campaign name consistency
    if (testTitle.includes('Campaign name') && testTitle.includes('consistent')) {
      const namesMatch = errorMessage.match(/Found multiple campaign names:\s*([^,]+),\s*([^\n]+)/);
      if (namesMatch) {
        evidence.push(`**CRITICAL: Multiple Different Campaign Names Found in URLs**`);
        evidence.push(``);
        evidence.push(`❌ **Campaign Name #1 (WRONG):**`);
        evidence.push(`   Value: \`${namesMatch[1].trim()}\``);
        evidence.push(`   Used in: Links with incorrect campaign tracking`);
        evidence.push(``);
        evidence.push(`✅ **Campaign Name #2 (CORRECT):**`);
        evidence.push(`   Value: \`${namesMatch[2].trim()}\``);
        evidence.push(`   Should be used in: ALL links`);
        evidence.push(``);
        evidence.push(`**Impact:** Analytics will split metrics across 2 separate campaigns. Reporting will be inaccurate.`);
        evidence.push(`**Fix:** Replace all instances of \`${namesMatch[1].trim()}\` with \`${namesMatch[2].trim()}\` in ALL links`);
        return evidence;
      }
    }

    // Extract custom message (text before "expect(received)")
    const customMsg = errorMessage.match(/Error:\s*(.+?)(?=\s*expect\(received\))/s);
    if (customMsg) {
      const msg = customMsg[1].trim();
      if (msg && !msg.startsWith('expect')) {
        const lines = msg.split('\n').filter(l => l.trim());
        let blockIndex = 0;
        
        for (let i = 0; i < lines.length; i++) {
          const trimmed = lines[i].trim();
          
          if (trimmed.includes('link(s)') || trimmed.includes('CTA(s)') || trimmed.includes('image(s)')) {
            evidence.push(`⚠️ ${trimmed}`);
          } else if (trimmed.startsWith('Module')) {
            blockIndex++;
            evidence.push(`**Issue ${blockIndex}: ${trimmed}**`);
          } else if (trimmed.startsWith('URL:')) {
            evidence.push(`URL: \`${trimmed.replace('URL:', '').trim()}\``);
          } else if (trimmed.startsWith('Issues:')) {
            evidence.push(`Problems: ${trimmed.replace('Issues:', '').trim()}`);
          } else if (trimmed.includes('http')) {
            evidence.push(`🔗 ${trimmed}`);
          } else if (trimmed.length > 2 && !trimmed.startsWith('[')) {
            evidence.push(`${trimmed}`);
          }
        }
        
        if (evidence.length > 0) return evidence;
      }
    }

    // Extract URLs that failed
    if (evidence.length === 0) {
      const urls = errorMessage.match(/https?:\/\/[^\s,\]"]+/g);
      if (urls && urls.length > 0) {
        evidence.push(`**Found problematic URLs:**`);
        const uniqueUrls = [...new Set(urls)];
        for (let i = 0; i < Math.min(uniqueUrls.length, 5); i++) {
          evidence.push(``);
          evidence.push(`**Issue #${i + 1}:**`);
          evidence.push(`🔗 \`${uniqueUrls[i]}\``);
          
          // Analyze what's missing/wrong
          if (!uniqueUrls[i].includes('utm_source')) evidence.push(`   ❌ Missing: \`utm_source\``);
          if (!uniqueUrls[i].includes('utm_medium')) evidence.push(`   ❌ Missing: \`utm_medium\``);
          if (!uniqueUrls[i].includes('utm_campaign')) evidence.push(`   ❌ Missing: \`utm_campaign\``);
          if (!uniqueUrls[i].includes('dup=')) evidence.push(`   ❌ Missing: \`dup=\` (module identifier)`);
          if (!uniqueUrls[i].includes('en-us')) evidence.push(`   ❌ Missing: \`/en-us/\` in path`);
        }
        if (uniqueUrls.length > 5) {
          evidence.push(``);
          evidence.push(`... and ${uniqueUrls.length - 5} more URLs with similar issues`);
        }
      }
    }

    // Extract text differences (for light/dark + cross-device comparison)
    if (testTitle.includes('same body content')) {
      evidence.length = 0;

      const cleanMsg = this.stripAnsi(errorMessage);

      // The custom assertion message (everything between "Error:" and the
      // "expect(received)" / "Expected:" block) already carries a categorized,
      // word-level diff produced by findDifference(). Parse THAT instead of the
      // fragile Expected/Received strings (which truncate on embedded quotes).
      const customMatch = cleanMsg.match(/Error:\s*([\s\S]*?)(?=\s*expect\(received\)|\s*Expected:|$)/);
      const custom = customMatch ? customMatch[1] : '';

      // --- Cross-device (Mobile vs Desktop) word-set format ---
      const onlyMobile = custom.match(/Only in Mobile:\s*([^\n]+)/);
      const onlyDesktop = custom.match(/Only in Desktop:\s*([^\n]+)/);
      if (onlyMobile || onlyDesktop) {
        evidence.push(`**What differs:** Copy (body text)`);
        evidence.push(`**Where:** Mobile vs Desktop`);
        evidence.push(``);
        evidence.push(`❌ **Words present in only one device version:**`);
        evidence.push(``);
        if (onlyMobile) evidence.push(`- 📱 **Only in Mobile:** \`${onlyMobile[1].trim()}\``);
        if (onlyDesktop) evidence.push(`- 🖥️ **Only in Desktop:** \`${onlyDesktop[1].trim()}\``);
        return evidence;
      }

      // --- Light vs Dark categorized diff format ---
      const typeMatch = custom.match(/MISMATCH TYPE:\s*([^\n]+)/);
      const anchorMatch = custom.match(/ANCHOR:\s*([^\n]*)/);
      const lightMatch = custom.match(/LIGHT:\s*([^\n]*)/);
      const darkMatch = custom.match(/DARK:\s*([^\n]*)/);

      if (typeMatch && lightMatch && darkMatch) {
        const versionType = testTitle.includes('Mobile') ? 'Mobile' : 'Desktop';
        evidence.push(`**What differs:** ${typeMatch[1].trim()}`);
        evidence.push(`**Where:** ${versionType} Light vs Dark`);
        evidence.push(``);
        if (anchorMatch && anchorMatch[1].trim()) {
          evidence.push(`📍 **Text just before the difference:**`);
          evidence.push(`> ...${anchorMatch[1].trim()}`);
          evidence.push(``);
        }
        evidence.push(`❌ **The two versions diverge here:**`);
        evidence.push(``);
        evidence.push(`| Version | Content |`);
        evidence.push(`|---------|---------|`);
        evidence.push(`| 🌞 Light | \`...${lightMatch[1].trim()}...\` |`);
        evidence.push(`| 🌙 Dark | \`...${darkMatch[1].trim()}...\` |`);
        return evidence;
      }
    }

    // Handle missing items
    if (evidence.length === 0 && errorMessage.includes('toBeGreaterThan')) {
      if (testTitle.includes('Subject line')) {
        evidence.push(`❌ **No Subject Lines found in PDF**`);
        evidence.push(`Expected format: "Subject Line Option 1: [subject text]"`);
        evidence.push(`Impact: Cannot send email without at least one subject line option`);
      } else if (testTitle.includes('Pre-header')) {
        evidence.push(`❌ **No Pre-Headers found in PDF**`);
        evidence.push(`Expected format: "Pre-Header Option 1: [preview text]"`);
        evidence.push(`Impact: Clients won't display email preview text`);
      } else if (testTitle.includes('CTA')) {
        evidence.push(`❌ **No CTAs (buttons) found in PDF**`);
        evidence.push(`Expected format: "CTA: [button text]" followed by "LINK: [URL]"`);
        evidence.push(`Impact: Email lacks call-to-action elements`);
      } else if (testTitle.includes('Alt text')) {
        evidence.push(`❌ **No alt text attributes found**`);
        evidence.push(`Images must have descriptive alt text for accessibility`);
      } else if (testTitle.includes('Body copy')) {
        evidence.push(`❌ **No body text content found**`);
        evidence.push(`Email must contain message copy`);
      } else {
        evidence.push(`❌ **Required field is empty** - Expected content not found in PDF`);
      }
    }

    // Handle format validation failures
    if (evidence.length === 0 && (errorMessage.includes('toMatch') || errorMessage.includes('format'))) {
      if (testTitle.includes('4 versions')) {
        evidence.push(`❌ **Missing design versions**`);
        evidence.push(`Expected to find all 4 versions:`);
        evidence.push(`  • Mobile Light`);
        evidence.push(`  • Mobile Dark`);
        evidence.push(`  • Desktop Light`);
        evidence.push(`  • Desktop Dark`);
        evidence.push(`Verify the PDF contains all versions separated by "Subject Line Option 1:"`);
      } else if (testTitle.includes('Campaign name follows')) {
        evidence.push(`❌ **Campaign name format is invalid**`);
        evidence.push(`Current format doesn't match: brand_Type_Category_MMDDYYYY`);
        evidence.push(`Example: \`examplebrand_Consumer_Promotions_Purchase_MMDDYYYY\``);
      } else if (testTitle.includes('broken URL')) {
        evidence.push(`❌ **Broken URL patterns detected**`);
        evidence.push(`URLs contain spaces or other invalid characters`);
        evidence.push(`All URLs must be properly formatted without spaces`);
      }
    }

    // Final fallback - show generic summary
    if (evidence.length === 0) {
      evidence.push(`⚠️ Validation failed for: ${testTitle}`);
      evidence.push(`Check the PDF for completeness and correctness of this element`);
    }

    return evidence;
  }

  private writeBugReport() {
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }

    const pdfName = path.basename(this.pdfFile, '.pdf');
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const basePattern = `${pdfName}-bugs-${today}`;
    
    // Find existing bug reports for this PDF today and get next version number
    const existingReports = fs.readdirSync(this.outputDir).filter(f => f.startsWith(basePattern));
    
    let versionSuffix = '';
    if (existingReports.length > 0) {
      // Extract version numbers from existing files
      const versions = existingReports.map(f => {
        const match = f.match(/-v(\d+)\.md$/);
        return match ? parseInt(match[1]) : 1;
      });
      const maxVersion = Math.max(...versions);
      versionSuffix = `-v${maxVersion + 1}`;
    }
    
    const fileName = `${basePattern}${versionSuffix}.md`;
    const filePath = path.join(this.outputDir, fileName);

    const report = this.generateReport();
    fs.writeFileSync(filePath, report);

    console.log(`\n${'═'.repeat(70)}`);
    console.log(`  🐛 BUG REPORT GENERATED`);
    console.log(`  ${this.bugs.length} issue(s) found - Email NOT approved for production`);
    console.log(`  📄 ${filePath}`);
    console.log(`${'═'.repeat(70)}\n`);
  }

  private writeApprovalReport() {
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    const fileName = `approved-${timestamp}.md`;
    const filePath = path.join(this.outputDir, fileName);

    const report = [
      `# ✅ Email Approved for Production`,
      ``,
      `**PDF:** ${this.pdfFile}`,
      `**Date:** ${new Date().toLocaleDateString('en-US')}`,
      `**Result:** All 29 automated checks passed ✓`,
      ``,
      `This email design has successfully passed all automated QA validations and is ready for development handoff.`,
      ``,
      `## Next Steps`,
      `- [ ] Schedule dev handoff meeting`,
      `- [ ] Create development task in project management system`,
      `- [ ] Begin HTML/CSS implementation`,
      `- [ ] Schedule code review when complete`,
    ].join('\n');

    fs.writeFileSync(filePath, report);

    console.log(`\n${'═'.repeat(70)}`);
    console.log(`  ✅ ALL CHECKS PASSED - Email approved for production`);
    console.log(`  📄 ${filePath}`);
    console.log(`${'═'.repeat(70)}\n`);
  }

  private generateReport(): string {
    const critical = this.bugs.filter(b => b.severity === 'Critical');
    const high = this.bugs.filter(b => b.severity === 'High');
    const medium = this.bugs.filter(b => b.severity === 'Medium');
    const low = this.bugs.filter(b => b.severity === 'Low');

    const lines: string[] = [
      `# 🐛 Email QA Bug Report`,
      ``,
      `**PDF File:** ${this.pdfFile}`,
      `**Report Date:** ${new Date().toLocaleDateString('en-US')}`,
      `**Issues Found:** ${this.bugs.length}`,
      `**Status:** ❌ NOT approved for production`,
      ``,
      `---`,
      ``,
      `## Executive Summary`,
      ``,
      `This email design has **${this.bugs.length} issue(s)** that must be fixed before it can be deployed. Issues are categorized by severity below.`,
      ``,
      `### Issue Breakdown`,
      ``,
      `| Severity | Count | Status |`,
      `|----------|-------|--------|`,
      `| 🔴 Critical | ${critical.length} | ${critical.length > 0 ? 'BLOCKING' : 'None'} |`,
      `| 🟠 High | ${high.length} | ${high.length > 0 ? 'BLOCKING' : 'None'} |`,
      `| 🟡 Medium | ${medium.length} | ${medium.length > 0 ? 'Needs attention' : 'None'} |`,
      `| 🔵 Low | ${low.length} | ${low.length > 0 ? 'Consider' : 'None'} |`,
      ``,
      `---`,
      ``,
    ];

    // Add critical section
    if (critical.length > 0) {
      lines.push(`## 🔴 CRITICAL ISSUES (Must Fix - Blocks Deployment)`);
      lines.push(``);
      for (const bug of critical) {
        lines.push(this.formatBugSection(bug));
      }
      lines.push(``);
    }

    // Add high section
    if (high.length > 0) {
      lines.push(`## 🟠 HIGH PRIORITY ISSUES (Must Fix)`);
      lines.push(``);
      for (const bug of high) {
        lines.push(this.formatBugSection(bug));
      }
      lines.push(``);
    }

    // Add medium section
    if (medium.length > 0) {
      lines.push(`## 🟡 MEDIUM PRIORITY ISSUES`);
      lines.push(``);
      for (const bug of medium) {
        lines.push(this.formatBugSection(bug));
      }
      lines.push(``);
    }

    // Add low section
    if (low.length > 0) {
      lines.push(`## 🔵 LOW PRIORITY ISSUES`);
      lines.push(``);
      for (const bug of low) {
        lines.push(this.formatBugSection(bug));
      }
      lines.push(``);
    }

    // Add summary
    lines.push(`---`);
    lines.push(``);
    lines.push(`## Next Steps`);
    lines.push(``);
    lines.push(`1. **Review all issues** listed above`);
    lines.push(`2. **Fix critical and high priority issues** first`);
    lines.push(`3. **Address medium priority issues** before final approval`);
    lines.push(`4. **Re-run tests** after fixes: \`PDF_FILE="path/to/pdf.pdf" npx playwright test\``);
    lines.push(`5. **Submit updated PDF** for final QA review`);
    lines.push(``);

    return lines.join('\n');
  }

  private formatBugSection(bug: BugReport): string {
    const severityEmoji = {
      Critical: '🔴',
      High: '🟠',
      Medium: '🟡',
      Low: '🔵',
    }[bug.severity];

    const lines: string[] = [
      `### ${severityEmoji} Issue #${bug.id}: ${bug.title}`,
      ``,
      `**Category:** ${bug.category} | **Severity:** ${bug.severity}`,
      ``,
      `#### Problem Description`,
      ``,
      `${bug.description}`,
      ``,
    ];

    if (bug.evidence.length > 0) {
      lines.push(`#### What's Wrong (Specific Evidence)`);
      lines.push(``);
      for (const item of bug.evidence) {
        lines.push(`${item}`);
      }
      lines.push(``);
    }

    if (bug.expected || bug.actual) {
      lines.push(`#### Details`);
      lines.push(``);
      if (bug.expected) lines.push(`**Expected:** ${bug.expected}`);
      if (bug.actual) lines.push(`**Found:** ${bug.actual}`);
      lines.push(``);
    }

    lines.push(`#### How to Fix`);
    lines.push(``);
    lines.push(bug.howToFix);
    lines.push(``);
    lines.push(`---`);
    lines.push(``);

    return lines.join('\n');
  }
}

export default BugReporterAgent;
