#!/usr/bin/env node
// Rewrites the home page's release facts from GitHub releases:
//   - each product card's version and date (between <!-- rel:<product>:version|date --> … <!-- /rel -->)
//   - the "latest from the family" list (between <!-- releases:start --> … <!-- releases:end -->)
// Text stays in the HTML, so search engines and link previews see it.
// Writes index.html only when something changed. Run: node scripts/sync-releases.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../index.html', import.meta.url));
const OWNER = 'overcodelions';
const LIST_SIZE = 6;

const PRODUCTS = {
  overcli: { color: '#4434d6', icon: '<path d="M9 9 L16 16 L9 23" /><path d="M18 23 H24" />' },
  overgit: { color: '#0f7b5f', icon: '<circle cx="11" cy="9" r="2.6"/><circle cx="11" cy="23" r="2.6"/><circle cx="22" cy="16" r="2.6"/><path d="M11 11.6 V20.4"/><path d="M11 16 Q16 16 19.4 16"/>' },
  overdb: { color: '#0b6aa2', icon: '<path d="M9 10 Q16 15 23 10"/><path d="M9 16 Q16 21 23 16"/><path d="M9 22 Q16 27 23 22"/>' },
  overapi: { color: '#8b3fd9', icon: '<path d="M12.7 9.4 Q9.9 9.4 9.9 12.2 L9.9 14.5 Q9.9 16 8.2 16 Q9.9 16 9.9 17.8 L9.9 20.1 Q9.9 22.9 12.7 22.9"/><path d="M19.3 9.4 Q22.1 9.4 22.1 12.2 L22.1 14.5 Q22.1 16 23.8 16 Q22.1 16 22.1 17.8 L22.1 20.1 Q22.1 22.9 19.3 22.9"/><circle cx="13.3" cy="16" r="1.35" fill="#0d0f15" stroke="none"/><circle cx="16" cy="16" r="1.35" fill="#0d0f15" stroke="none"/><circle cx="18.7" cy="16" r="1.35" fill="#0d0f15" stroke="none"/>' },
};

const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function releases(repo) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'overcodelions-site-sync' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${repo}/releases?per_page=10`, { headers });
  if (!res.ok) throw new Error(`${repo}: GitHub answered ${res.status}`);
  return (await res.json())
    .filter((r) => !r.draft && !r.prerelease && r.published_at && /^v?\d+\.\d+\.\d+$/.test(r.tag_name))
    .map((r) => ({ repo, tag: r.tag_name, version: r.tag_name.replace(/^v/, ''), at: new Date(r.published_at), body: r.body || '' }));
}

// First item under "What's changed", trimmed to one sentence. Used only for releases not yet in the list.
function summarize(body, version) {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#+\s*what'?s changed/i.test(l));
  let text = '';
  for (let i = start + 1; start >= 0 && i < lines.length; i++) {
    const m = lines[i].match(/^\s*[-*]\s+(.*)$/);
    if (!m) continue;
    text = m[1];
    for (let k = i + 1; k < lines.length && /^\s{2,}\S/.test(lines[k]) && !/^\s*[-*]\s/.test(lines[k]); k++) text += ' ' + lines[k].trim();
    break;
  }
  text = text
    .replace(/\s+by @\S+ in https?:\S+\s*$/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .trim();
  if (!text) return `What changed in ${version}.`;
  const sentence = text.match(/^.+?[.!?](?=\s|$)/);
  if (sentence && sentence[0].length >= 40) text = sentence[0];
  if (text.length > 160) text = text.slice(0, 157).replace(/\s+\S*$/, '') + '…';
  if (!/[.!?…]$/.test(text)) text += '.';
  return text[0].toUpperCase() + text.slice(1);
}

function item(r, summaryHtml) {
  const { color, icon } = PRODUCTS[r.repo];
  return `<a href="https://github.com/${OWNER}/${r.repo}/releases/tag/${r.tag}" target="_blank" rel="noopener"><span class="d">${day.format(r.at)}</span><span class="v" style="color: ${color}">${r.version}</span><span class="p" style="color: ${color}"><span style="flex: none; width: 18px; height: 18px; border-radius: 5px; border: 1px solid #cdd2db; background: #ffffff; display: inline-flex; align-items: center; justify-content: center"><svg width="14" height="14" viewBox="0 0 32 32" fill="none" stroke="#0d0f15" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></span>${r.repo}</span><span class="t">${summaryHtml}</span><span aria-hidden="true">→</span></a>`;
}

function replaceOnce(html, re, value, label) {
  const hits = html.match(new RegExp(re.source, 'g')) || [];
  if (hits.length !== 1) throw new Error(`expected one ${label} marker in index.html, found ${hits.length}`);
  return html.replace(re, (_m, open, _old, close) => open + value + close);
}

const original = readFileSync(FILE, 'utf8');
let html = original;
const all = (await Promise.all(Object.keys(PRODUCTS).map(releases))).flat();

for (const repo of Object.keys(PRODUCTS)) {
  const latest = all.filter((r) => r.repo === repo).sort((a, b) => b.at - a.at)[0];
  if (!latest) { console.warn(`${repo}: no published release, card left as is`); continue; }
  html = replaceOnce(html, new RegExp(`(<!-- rel:${repo}:version -->)([\\s\\S]*?)(<!-- /rel -->)`), `v${latest.version}`, `${repo} version`);
  html = replaceOnce(html, new RegExp(`(<!-- rel:${repo}:date -->)([\\s\\S]*?)(<!-- /rel -->)`), day.format(latest.at), `${repo} date`);
}

const listRe = /(<!-- releases:start -->)([\s\S]*?)(<!-- releases:end -->)/;
const current = html.match(listRe)?.[2] ?? '';
const kept = new Map([...current.matchAll(/github\.com\/[^/]+\/([^/]+)\/releases\/tag\/([^"]+)"[\s\S]*?<span class="t">([\s\S]*?)<\/span>/g)]
  .map((m) => [`${m[1]}@${m[2]}`, m[3]]));
// Each product's newest release is always listed; the newest of the rest fill the remaining places.
const byDate = [...all].sort((a, b) => b.at - a.at);
const picked = new Set(Object.keys(PRODUCTS).map((repo) => byDate.find((r) => r.repo === repo)).filter(Boolean));
for (const r of byDate) if (picked.size < LIST_SIZE) picked.add(r);
const newest = byDate.filter((r) => picked.has(r));
const list = newest.map((r) => item(r, kept.get(`${r.repo}@${r.tag}`) ?? esc(summarize(r.body, r.version)))).join('');
html = replaceOnce(html, listRe, list, 'releases');

if (html === original) {
  console.log('Release facts already current; nothing written.');
} else {
  writeFileSync(FILE, html);
  console.log('Updated index.html:\n' + newest.map((r) => `  ${day.format(r.at).padEnd(6)} ${r.repo} ${r.version}`).join('\n'));
}
