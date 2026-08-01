#!/usr/bin/env tsx
/**
 * Generates a single interactive dashboard.html from all *-COMBINED-*.md files
 * found in the bug-reports/ directory.
 *
 * Usage:
 *   npx tsx tests/helpers/generate-dashboard.ts [--open]
 *
 * Output: bug-reports/dashboard.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';

type Severity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Unknown';

interface Issue {
  id: string;
  source: string;
  severity: Severity;
  title: string;
  actual: string;
  expected: string;
  status: string;
}

interface ReportMeta {
  title: string;
  pdf: string;
  date: string;
  campaign: string;
  verdict: string;
}

interface Report {
  filename: string;
  meta: ReportMeta;
  issues: Issue[];
  verdictPass: boolean;
  counts: { Critical: number; High: number; Medium: number; Low: number };
}

function normalizeSeverity(raw: string): Severity {
  const s = raw.toLowerCase();
  if (s.includes('critical') || s.includes('crítico') || s.includes('critico')) return 'Critical';
  if (s.includes('high') || s.includes('alta') || s.includes('alto')) return 'High';
  if (s.includes('medium') || s.includes('media') || s.includes('medio')) return 'Medium';
  if (s.includes('low') || s.includes('baja') || s.includes('bajo')) return 'Low';
  return 'Unknown';
}

function stripEmoji(s: string): string {
  return s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\uFE0F]/gu, '').trim();
}

function parseMeta(md: string): ReportMeta {
  const titleMatch = md.match(/^#\s+(.+)$/m);
  const field = (label: string) => {
    const re = new RegExp(`\\*\\*${label}:\\*\\*\\s*(.+)`, 'i');
    const m = md.match(re);
    if (!m) return '';
    // Header fields are often on one line separated by " · " — stop at the
    // next separator or the next "**Label:**" so one field doesn't swallow the rest.
    return m[1].split(/\s+·\s+|\s+\*\*[^*]+:\*\*/)[0].trim();
  };
  return {
    title: titleMatch ? stripEmoji(titleMatch[1]) : 'Email QA Report',
    pdf: field('PDF'),
    date: field('Fecha') || field('Date'),
    campaign: field('Campaña') || field('Campaign'),
    verdict: stripEmoji(field('Veredicto') || field('Verdict')),
  };
}

function parseIssues(md: string): Issue[] {
  const lines = md.split('\n');
  const issues: Issue[] = [];

  for (let i = 0; i < lines.length; i++) {
    const header = lines[i];
    if (!/^\s*\|/.test(header)) continue;
    const headerCells = header.split('|').map((c) => c.trim().toLowerCase());
    const hasNum = headerCells.some((c) => c === '#');
    const hasSeverity = headerCells.some((c) => c.includes('sever'));
    if (!hasNum || !hasSeverity) continue;

    const idx = (pred: (c: string) => boolean) => headerCells.findIndex(pred);
    const cNum = idx((c) => c === '#');
    const cSource = idx((c) => c.includes('orig') || c.includes('source') || c.includes('capa'));
    const cSeverity = idx((c) => c.includes('sever'));
    const cIssue = idx((c) => c.includes('issue') || c.includes('problema') || c.includes('bug'));
    const cActual = idx((c) => c.includes('actual'));
    const cExpected = idx((c) => c.includes('expected') || c.includes('esperado') || c.includes('correcto'));
    const cStatus = idx((c) => c.includes('estado') || c.includes('status'));

    for (let j = i + 2; j < lines.length; j++) {
      const row = lines[j];
      if (!/^\s*\|/.test(row)) break;
      const cells = row.split('|').map((c) => c.trim());
      const get = (n: number) => (n >= 0 && n < cells.length ? cells[n] : '');
      const num = get(cNum);
      if (!num || num === '#') continue;
      issues.push({
        id: num,
        source: get(cSource),
        severity: normalizeSeverity(get(cSeverity)),
        title: get(cIssue),
        actual: get(cActual),
        expected: get(cExpected),
        status: get(cStatus).replace(/—/g, '').trim(),
      });
    }
    break;
  }
  return issues;
}

function loadReports(dir: string): Report[] {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.match(/COMBINED.*\.md$/i))
    .sort()
    .reverse(); // newest first

  return files.map((filename) => {
    const md = fs.readFileSync(path.join(dir, filename), 'utf-8');
    const meta = parseMeta(md);
    const issues = parseIssues(md);
    const verdictPass = /approved|aprob/i.test(meta.verdict);
    const counts = {
      Critical: issues.filter((i) => i.severity === 'Critical').length,
      High: issues.filter((i) => i.severity === 'High').length,
      Medium: issues.filter((i) => i.severity === 'Medium').length,
      Low: issues.filter((i) => i.severity === 'Low').length,
    };
    return { filename, meta, issues, verdictPass, counts };
  });
}

function buildDashboard(reports: Report[]): string {
  const totalIssues = reports.reduce((s, r) => s + r.issues.length, 0);
  const totalCritical = reports.reduce((s, r) => s + r.counts.Critical, 0);
  const passCount = reports.filter((r) => r.verdictPass).length;

  const reportsJson = JSON.stringify(
    reports.map((r) => ({
      filename: r.filename,
      meta: r.meta,
      issues: r.issues,
      verdictPass: r.verdictPass,
      counts: r.counts,
    }))
  );

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Email QA — Dashboard</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet"/>
<style>
:root {
  --bg:     #0d0b09;
  --s1:     #141210;
  --s2:     #1c1916;
  --s3:     #252220;
  --div:    #2e2a26;
  --text:   #ede5d8;
  --t2:     #9c9080;
  --t3:     #625850;
  --amber:  #d4a843;
  --crit:   #e05252;
  --cdim:   rgba(224,82,82,.1);
  --cbdr:   rgba(224,82,82,.3);
  --high:   #e08844;
  --hdim:   rgba(224,136,68,.1);
  --hbdr:   rgba(224,136,68,.3);
  --med:    #c8a830;
  --mdim:   rgba(200,168,48,.1);
  --mbdr:   rgba(200,168,48,.3);
  --low:    #4d88d4;
  --ldim:   rgba(77,136,212,.1);
  --lbdr:   rgba(77,136,212,.3);
  --ok:     #3daa6e;
  --okdim:  rgba(61,170,110,.1);
  --okbdr:  rgba(61,170,110,.3);
}

* { box-sizing: border-box; margin: 0; padding: 0; }
html { scroll-behavior: smooth; }
body {
  font-family: 'Inter', system-ui, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.55;
  font-size: 15px;
  -webkit-font-smoothing: antialiased;
  min-height: 100vh;
}

.wrap { max-width: 1200px; margin: 0 auto; padding: 32px 24px; }

/* ── Header ── */
.dash-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 20px;
  flex-wrap: wrap;
  margin-bottom: 28px;
}
.dash-title { font-size: 26px; font-weight: 800; letter-spacing: -.3px; }
.dash-title span { color: var(--amber); }
.dash-sub { color: var(--t2); font-size: 13px; margin-top: 4px; }
.generated { font-size: 12px; color: var(--t3); font-family: 'JetBrains Mono', monospace; }

/* ── Global stats ── */
.global-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 12px;
  margin-bottom: 28px;
}
.gstat {
  background: var(--s1);
  border: 1px solid var(--div);
  border-radius: 14px;
  padding: 18px;
  text-align: center;
}
.gstat .n { font-size: 32px; font-weight: 800; }
.gstat .l { font-size: 11px; color: var(--t2); text-transform: uppercase; letter-spacing: .7px; margin-top: 4px; }
.gstat.reports .n { color: var(--amber); }
.gstat.crit    .n { color: var(--crit); }
.gstat.total   .n { color: var(--text); }
.gstat.pass    .n { color: var(--ok); }

/* ── Toolbar ── */
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  background: var(--s1);
  border: 1px solid var(--div);
  border-radius: 12px;
  padding: 12px 16px;
  margin-bottom: 20px;
}
.toolbar input[type=search] {
  flex: 1;
  min-width: 200px;
  background: var(--bg);
  border: 1px solid var(--div);
  border-radius: 8px;
  color: var(--text);
  padding: 8px 12px;
  font-size: 13px;
}
.chip {
  cursor: pointer;
  user-select: none;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  border: 1px solid var(--div);
  background: var(--s2);
  color: var(--t2);
  transition: .15s;
}
.chip.active { color: #fff; border-color: transparent; }
.chip.all.active  { background: var(--amber); color: #1a1200; }
.chip.pass.active { background: var(--ok); color: #001a0d; }
.chip.fail.active { background: var(--crit); color: #fff; }

/* ── Report cards ── */
.reports-grid { display: flex; flex-direction: column; gap: 14px; }

.report-card {
  background: var(--s1);
  border: 1px solid var(--div);
  border-radius: 14px;
  overflow: hidden;
  transition: border-color .2s;
}
.report-card:hover { border-color: var(--amber); }
.report-card.pass-card { border-left: 4px solid var(--ok); }
.report-card.fail-card { border-left: 4px solid var(--crit); }

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 16px 20px;
  flex-wrap: wrap;
  cursor: pointer;
  user-select: none;
}
.card-header:hover { background: var(--s2); }

.card-meta { flex: 1; }
.card-campaign { font-size: 16px; font-weight: 700; }
.card-info {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 5px;
  font-size: 12px;
  color: var(--t2);
  font-family: 'JetBrains Mono', monospace;
}

.verdict-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 4px 12px;
  border-radius: 999px;
  letter-spacing: .4px;
  white-space: nowrap;
}
.verdict-badge.pass { background: var(--okdim); color: var(--ok); border: 1px solid var(--okbdr); }
.verdict-badge.fail { background: var(--cdim); color: var(--crit); border: 1px solid var(--cbdr); }

.card-counts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}
.count-pill {
  font-size: 12px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.count-pill.crit { background: var(--cdim); color: var(--crit); border: 1px solid var(--cbdr); }
.count-pill.high { background: var(--hdim); color: var(--high); border: 1px solid var(--hbdr); }
.count-pill.med  { background: var(--mdim); color: var(--med);  border: 1px solid var(--mbdr); }
.count-pill.low  { background: var(--ldim); color: var(--low);  border: 1px solid var(--lbdr); }
.count-pill.zero { opacity: .35; }
.chevron { font-size: 16px; color: var(--t3); transition: transform .2s; }
.card-body { display: none; padding: 0 20px 18px; border-top: 1px solid var(--div); }
.card-body.open { display: block; }
.card-body.open + .card-header .chevron,
.report-card.expanded .chevron { transform: rotate(180deg); }

/* ── Issues list inside card ── */
.issues-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 12px 0 10px;
}
.issues-toolbar input[type=search] {
  flex: 1;
  min-width: 140px;
  background: var(--bg);
  border: 1px solid var(--div);
  border-radius: 7px;
  color: var(--text);
  padding: 6px 10px;
  font-size: 12px;
}
.mini-chip {
  cursor: pointer;
  user-select: none;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid var(--div);
  background: var(--s2);
  color: var(--t2);
}
.mini-chip.active { color: #fff; border-color: transparent; }
.mini-chip.all.active  { background: var(--amber); color: #1a1200; }
.mini-chip.crit.active { background: var(--crit); }
.mini-chip.high.active { background: var(--high); color: #1a1200; }
.mini-chip.med.active  { background: var(--med);  color: #1a1200; }
.mini-chip.low.active  { background: var(--low);  color: #001a25; }

.issue-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 10px 12px;
  border-radius: 9px;
  margin-bottom: 6px;
  background: var(--s2);
  border-left: 3px solid transparent;
}
.issue-row.crit { border-left-color: var(--crit); }
.issue-row.high { border-left-color: var(--high); }
.issue-row.med  { border-left-color: var(--med); }
.issue-row.low  { border-left-color: var(--low); }
.issue-row.fp   { opacity: .4; filter: grayscale(.5); }
.issue-row.fp .ititle { text-decoration: line-through; }

.sev-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-top: 6px;
  flex-shrink: 0;
}
.sev-dot.crit { background: var(--crit); }
.sev-dot.high { background: var(--high); }
.sev-dot.med  { background: var(--med); }
.sev-dot.low  { background: var(--low); }

.issue-body { flex: 1; }
.ititle { font-size: 13px; font-weight: 600; }
.ibadges { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
.ibadge {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 5px;
  text-transform: uppercase;
  letter-spacing: .4px;
}
.ibadge.src    { background: var(--s3); color: var(--t2); }
.ibadge.status { background: rgba(212,168,67,.12); color: var(--amber); }

.idiff {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.idiff-row {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: 12px;
  line-height: 1.4;
}
.idiff-label {
  flex-shrink: 0;
  width: 58px;
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: .5px;
  padding-top: 1px;
}
.idiff-row.actual   .idiff-label { color: var(--crit); }
.idiff-row.expected .idiff-label { color: var(--ok); }
.idiff-val {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11.5px;
  color: var(--text);
  background: var(--s1);
  border-radius: 4px;
  padding: 2px 7px;
  word-break: break-word;
}
.idiff-row.actual   .idiff-val { border-left: 2px solid var(--cbdr); }
.idiff-row.expected .idiff-val { border-left: 2px solid var(--okbdr); }

.fp-btn {
  font-size: 10px;
  color: var(--t3);
  background: none;
  border: 1px solid var(--div);
  border-radius: 5px;
  padding: 2px 7px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  margin-top: 2px;
}
.fp-btn.marked { color: var(--crit); border-color: var(--cbdr); background: var(--cdim); }

.empty-issues {
  text-align: center;
  color: var(--t3);
  padding: 24px;
  font-size: 13px;
}

/* ── Empty state ── */
.empty-state {
  text-align: center;
  padding: 60px 24px;
  color: var(--t2);
}
.empty-state .icon { font-size: 48px; margin-bottom: 12px; }
.empty-state h2 { font-size: 20px; color: var(--text); }

/* ── Footer ── */
footer {
  margin-top: 40px;
  padding-top: 20px;
  border-top: 1px solid var(--div);
  text-align: center;
  font-size: 12px;
  color: var(--t3);
  font-family: 'JetBrains Mono', monospace;
}
</style>
</head>
<body>
<div class="wrap">

  <div class="dash-header">
    <div>
      <div class="dash-title">Email QA <span>Dashboard</span></div>
      <div class="dash-sub">History of combined reports · bug-reports/</div>
    </div>
    <div class="generated">Generated: ${new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</div>
  </div>

  <div class="global-stats">
    <div class="gstat reports">
      <div class="n">${reports.length}</div>
      <div class="l">Reports</div>
    </div>
    <div class="gstat pass">
      <div class="n">${passCount}</div>
      <div class="l">Passed</div>
    </div>
    <div class="gstat fail-stat">
      <div class="n" style="color:var(--crit)">${reports.length - passCount}</div>
      <div class="l">Needs fixes</div>
    </div>
    <div class="gstat total">
      <div class="n">${totalIssues}</div>
      <div class="l">Total issues</div>
    </div>
    <div class="gstat crit">
      <div class="n">${totalCritical}</div>
      <div class="l">Total critical</div>
    </div>
  </div>

  <div class="toolbar">
    <span class="chip all active" data-filter="all">All</span>
    <span class="chip pass" data-filter="pass">✅ Passed</span>
    <span class="chip fail" data-filter="fail">❌ Needs fixes</span>
    <input type="search" id="globalSearch" placeholder="Search campaign, PDF or issue…"/>
  </div>

  <div class="reports-grid" id="reportsGrid"></div>

  <div class="empty-state" id="emptyState" style="display:none">
    <div class="icon">🔍</div>
    <h2>No results</h2>
    <p>There are no reports matching the filter.</p>
  </div>

</div>

<footer>
  Email QA Dashboard · ${reports.length} report${reports.length !== 1 ? 's' : ''} loaded
</footer>

<script>
const REPORTS = ${reportsJson};
const STORAGE_KEY = 'qa-dashboard:fp';

// fp state: { "filename:id": true }
let fpState = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
const saveFp = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(fpState));

const sevClass = { Critical:'crit', High:'high', Medium:'med', Low:'low', Unknown:'low' };

let activeFilter = 'all';
let globalQuery = '';

/* ── Render a single issue row ── */
function issueRow(r, it) {
  const key = r.filename + ':' + it.id;
  const sc = sevClass[it.severity] || 'low';
  const isFp = !!fpState[key];
  const esc = (s) => (s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const diff = (it.actual || it.expected) ? \`<div class="idiff">
        \${it.actual ? \`<div class="idiff-row actual"><span class="idiff-label">Actual</span><span class="idiff-val">\${esc(it.actual)}</span></div>\` : ''}
        \${it.expected ? \`<div class="idiff-row expected"><span class="idiff-label">Expected</span><span class="idiff-val">\${esc(it.expected)}</span></div>\` : ''}
      </div>\` : '';
  return \`<div class="issue-row \${sc}\${isFp ? ' fp' : ''}" data-sev="\${sc}" data-title="\${(it.title+' '+it.source+' '+it.actual+' '+it.expected).toLowerCase()}" data-key="\${key}">
    <div class="sev-dot \${sc}"></div>
    <div class="issue-body">
      <div class="ititle">#\${it.id} · \${it.title}</div>
      <div class="ibadges">
        \${it.source ? \`<span class="ibadge src">\${it.source}</span>\` : ''}
        \${it.status ? \`<span class="ibadge status">\${it.status}</span>\` : ''}
      </div>
      \${diff}
    </div>
    <button class="fp-btn\${isFp ? ' marked' : ''}" data-fpkey="\${key}">\${isFp ? '↩ Restore' : 'False +'}</button>
  </div>\`;
}

/* ── Render all report cards ── */
function renderCards() {
  const grid = document.getElementById('reportsGrid');
  const empty = document.getElementById('emptyState');
  const q = globalQuery.toLowerCase();

  const visible = REPORTS.filter(r => {
    if (activeFilter === 'pass' && !r.verdictPass) return false;
    if (activeFilter === 'fail' &&  r.verdictPass) return false;
    if (q) {
      const hay = (r.meta.campaign + ' ' + r.meta.pdf + ' ' + r.meta.date + ' ' +
                   r.issues.map(i => i.title + ' ' + i.source).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  grid.innerHTML = '';
  empty.style.display = visible.length === 0 ? 'block' : 'none';

  visible.forEach(r => {
    const sc = r.verdictPass ? 'pass-card' : 'fail-card';
    const v  = r.verdictPass ? 'pass' : 'fail';
    const vt = r.verdictPass ? '✅ Passed' : '❌ Needs fixes';

    const pillOf = (cls, n, label) =>
      \`<span class="count-pill \${cls}\${n===0?' zero':''}">\${label} \${n}</span>\`;

    const card = document.createElement('div');
    card.className = \`report-card \${sc}\`;
    card.dataset.filename = r.filename;

    card.innerHTML = \`
      <div class="card-header" onclick="toggleCard(this)">
        <div class="card-meta">
          <div class="card-campaign">\${r.meta.campaign || r.filename.replace(/-COMBINED.*/, '')}</div>
          <div class="card-info">
            \${r.meta.date ? \`<span>📅 \${r.meta.date}</span>\` : ''}
            \${r.meta.pdf  ? \`<span>📄 \${r.meta.pdf}</span>\`  : ''}
            <span>🐛 \${r.issues.length} issue\${r.issues.length !== 1 ? 's' : ''}</span>
          </div>
        </div>
        <div class="card-counts">
          \${pillOf('crit', r.counts.Critical, 'C')}
          \${pillOf('high', r.counts.High,     'H')}
          \${pillOf('med',  r.counts.Medium,   'M')}
          \${pillOf('low',  r.counts.Low,      'L')}
        </div>
        <span class="verdict-badge \${v}">\${vt}</span>
        <span class="chevron">▾</span>
      </div>
      <div class="card-body" id="body-\${r.filename}">
        <div class="issues-toolbar">
          <span class="mini-chip all active" data-cardfile="\${r.filename}" data-sev="all">All</span>
          <span class="mini-chip crit" data-cardfile="\${r.filename}" data-sev="crit">Critical</span>
          <span class="mini-chip high" data-cardfile="\${r.filename}" data-sev="high">High</span>
          <span class="mini-chip med"  data-cardfile="\${r.filename}" data-sev="med">Medium</span>
          <span class="mini-chip low"  data-cardfile="\${r.filename}" data-sev="low">Low</span>
          <input type="search" class="card-search" data-cardfile="\${r.filename}" placeholder="Search issue…"/>
        </div>
        <div class="issue-list" id="list-\${r.filename}">
          \${r.issues.length === 0
            ? '<div class="empty-issues">No issues recorded in this report.</div>'
            : r.issues.map(it => issueRow(r, it)).join('')}
        </div>
      </div>\`;

    grid.appendChild(card);
  });

  // Re-attach fp button listeners
  document.querySelectorAll('.fp-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const key = btn.dataset.fpkey;
      fpState[key] = !fpState[key];
      saveFp();
      const row = btn.closest('.issue-row');
      row.classList.toggle('fp', fpState[key]);
      btn.textContent = fpState[key] ? '↩ Restaurar' : 'Falso +';
      btn.classList.toggle('marked', fpState[key]);
    });
  });
}

/* ── Toggle card expand/collapse ── */
function toggleCard(header) {
  const card = header.closest('.report-card');
  const body = card.querySelector('.card-body');
  const isOpen = body.classList.contains('open');
  body.classList.toggle('open', !isOpen);
  card.classList.toggle('expanded', !isOpen);
}

/* ── Per-card issue filter ── */
document.addEventListener('click', e => {
  const chip = e.target.closest('.mini-chip[data-cardfile]');
  if (!chip) return;
  const file = chip.dataset.cardfile;
  const sev  = chip.dataset.sev;
  // update active chip
  document.querySelectorAll(\`.mini-chip[data-cardfile="\${file}"]\`).forEach(c => c.classList.remove('active'));
  chip.classList.add('active');
  // filter rows
  const list = document.getElementById('list-' + file);
  if (!list) return;
  list.querySelectorAll('.issue-row').forEach(row => {
    const match = sev === 'all' || row.dataset.sev === sev;
    row.style.display = match ? '' : 'none';
  });
});

document.addEventListener('input', e => {
  const inp = e.target.closest('.card-search[data-cardfile]');
  if (!inp) return;
  const file = inp.dataset.cardfile;
  const q = inp.value.toLowerCase();
  const list = document.getElementById('list-' + file);
  if (!list) return;
  list.querySelectorAll('.issue-row').forEach(row => {
    row.style.display = !q || row.dataset.title.includes(q) ? '' : 'none';
  });
});

/* ── Global toolbar ── */
document.querySelectorAll('.chip[data-filter]').forEach(c => {
  c.addEventListener('click', () => {
    document.querySelectorAll('.chip[data-filter]').forEach(x => x.classList.remove('active'));
    c.classList.add('active');
    activeFilter = c.dataset.filter;
    renderCards();
  });
});

document.getElementById('globalSearch').addEventListener('input', e => {
  globalQuery = e.target.value;
  renderCards();
});

renderCards();
</script>
</body>
</html>`;
}

function main() {
  const args = process.argv.slice(2);
  const shouldOpen = args.includes('--open');
  const dir = path.resolve(process.cwd(), 'bug-reports');

  if (!fs.existsSync(dir)) {
    console.error('❌ The bug-reports/ folder was not found');
    process.exit(1);
  }

  const reports = loadReports(dir);
  if (reports.length === 0) {
    console.warn('⚠️  No *-COMBINED-*.md files were found in bug-reports/');
    process.exit(0);
  }

  const html = buildDashboard(reports);
  const outPath = path.join(dir, 'dashboard.html');
  fs.writeFileSync(outPath, html);
  console.log(`✅ Dashboard generated: ${outPath} (${reports.length} reports)`);
  reports.forEach((r) =>
    console.log(`   · ${r.filename} — ${r.issues.length} issues — ${r.verdictPass ? '✅' : '❌'}`)
  );

  if (shouldOpen) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
    execFile(opener, [outPath], (err) => {
      if (err) console.warn(`⚠️  Could not open automatically. Open: ${outPath}`);
    });
  }
}

main();
