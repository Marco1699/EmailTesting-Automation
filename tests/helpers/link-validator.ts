import { LinkEntry, CtaEntry } from './pdf-parser';

export interface LinkValidationResult {
  url: string;
  module: string;
  issues: string[];
}

/**
 * Validates that a URL contains "en-us" in the path
 */
export function hasEnUs(url: string): boolean {
  return url.toLowerCase().includes('en-us');
}

/**
 * Validates that a URL has UTM parameters
 */
export function hasUtmParams(url: string): { valid: boolean; missing: string[] } {
  const requiredUtms = ['utm_source', 'utm_medium', 'utm_campaign'];
  const missing = requiredUtms.filter(param => !url.toLowerCase().includes(param));
  return { valid: missing.length === 0, missing };
}

/**
 * Validates that a URL has a module/dup identifier
 */
export function hasModuleIdentifier(url: string): boolean {
  return /dup=[A-Z0-9_]+/i.test(url);
}

/**
 * Returns duplicated query parameter names from a URL
 */
export function getDuplicateQueryParams(url: string): string[] {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return [];

  const query = url.slice(queryStart + 1).split('#')[0];
  if (!query) return [];

  const counts = new Map<string, number>();
  for (const part of query.split('&')) {
    if (!part) continue;
    const [rawKey] = part.split('=');
    const key = (rawKey || '').trim().toLowerCase();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([key]) => key);
}

/**
 * Validates campaign name format: name_MMDDYYYY or similar pattern
 */
export function isValidCampaignName(name: string): { valid: boolean; issues: string[] } {
  const issues: string[] = [];

  if (!name) {
    issues.push('Campaign name is empty');
    return { valid: false, issues };
  }

  // Check date pattern at the end (MMDDYYYY)
  const dateMatch = name.match(/(\d{8})$/);
  if (!dateMatch) {
    issues.push('Campaign name should end with date in MMDDYYYY format');
  } else {
    const dateStr = dateMatch[1];
    const month = parseInt(dateStr.substring(0, 2));
    const day = parseInt(dateStr.substring(2, 4));
    if (month < 1 || month > 12) issues.push(`Invalid month: ${month}`);
    if (day < 1 || day > 31) issues.push(`Invalid day: ${day}`);
  }

  // Check has underscores (structured name)
  if (!name.includes('_')) {
    issues.push('Campaign name should use underscores as separators');
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Validates that UTM campaign in links matches the provided campaign name
 */
export function utmMatchesCampaign(url: string, campaignName: string): boolean {
  const match = url.match(/utm_campaign=([^&\s]+)/i);
  if (!match) return false;
  return match[1] === campaignName;
}

/**
 * Validates all links from the PDF
 */
export function validateLinks(links: LinkEntry[], campaignName: string): LinkValidationResult[] {
  return links.map(link => {
    const issues: string[] = [];

    // Clean URL (remove spaces that PDF extraction may introduce)
    const cleanUrl = link.url.replace(/\s+/g, '');

    // Skip mailto and non-http links
    if (cleanUrl.startsWith('mailto:')) {
      return { url: cleanUrl, module: link.module, issues: [] };
    }

    // Check en-us (only for example.com links)
    if (cleanUrl.includes('example.com') && !hasEnUs(cleanUrl)) {
      issues.push('Missing "en-us" in URL path');
    }

    // Check UTMs
    const utmResult = hasUtmParams(cleanUrl);
    if (!utmResult.valid) {
      issues.push(`Missing UTM params: ${utmResult.missing.join(', ')}`);
    }

    const duplicateUtms = getDuplicateQueryParams(cleanUrl).filter(param =>
      param.startsWith('utm_')
    );
    if (duplicateUtms.length > 0) {
      issues.push(`Duplicate UTM params: ${duplicateUtms.join(', ')}`);
    }

    // Check module identifier
    if (!hasModuleIdentifier(cleanUrl)) {
      issues.push('Missing module identifier (dup= parameter)');
    }

    // Check campaign name in UTM
    if (cleanUrl.includes('utm_campaign=') && !utmMatchesCampaign(cleanUrl, campaignName)) {
      issues.push(`UTM campaign doesn't match: expected "${campaignName}"`);
    }

    return { url: cleanUrl, module: link.module, issues };
  });
}

/**
 * Validates CTA links
 */
export function validateCtas(ctas: CtaEntry[], campaignName: string): LinkValidationResult[] {
  return ctas.map(cta => {
    const issues: string[] = [];
    const cleanUrl = cta.url.replace(/\s+/g, '');

    if (!cta.text || cta.text.trim().length === 0) {
      issues.push('CTA has no text');
    }

    if (cleanUrl.includes('example.com') && !hasEnUs(cleanUrl)) {
      issues.push('Missing "en-us" in CTA URL');
    }

    const utmResult = hasUtmParams(cleanUrl);
    if (!utmResult.valid) {
      issues.push(`CTA missing UTM params: ${utmResult.missing.join(', ')}`);
    }

    const duplicateUtms = getDuplicateQueryParams(cleanUrl).filter(param =>
      param.startsWith('utm_')
    );
    if (duplicateUtms.length > 0) {
      issues.push(`CTA has duplicate UTM params: ${duplicateUtms.join(', ')}`);
    }

    if (!hasModuleIdentifier(cleanUrl)) {
      issues.push('CTA missing module identifier (dup= parameter)');
    }

    if (cleanUrl.includes('utm_campaign=') && !utmMatchesCampaign(cleanUrl, campaignName)) {
      issues.push(`CTA UTM campaign doesn't match expected campaign name`);
    }

    return { url: cleanUrl, module: cta.module, issues };
  });
}
