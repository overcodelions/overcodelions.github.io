#!/usr/bin/env node
// Fills release facts into the site's pages from GitHub releases, at deploy time.
//   <!-- rel:<product>:version -->v1.2.3<!-- /rel -->   newest version, with "v"
//   <!-- rel:<product>:number -->1.2.3<!-- /rel -->     newest version, without "v"
//   <!-- rel:<product>:date -->Nov 30<!-- /rel -->      newest release date (America/New_York)
//   <!-- releases:start --> … <!-- releases:end -->      home: the family list (each product's newest, then the newest of the rest)
//   <!-- headlines:start --> … <!-- headlines:end -->    home ribbon: each app page's own ribbon headline, newest release first
//   <!-- releases:<product>:start --> … :end -->         product page: newest release first, then the existing curated entries
// Summaries already on a page are kept; a release new to a list gets the first item under "What's changed".
// Files are written only when something changed. Run: node scripts/sync-releases.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILES = ['index.html', 'overcli/index.html', 'overgit/index.html', 'overdb/index.html', 'overapi/index.html', 'overgo/index.html'];
const OWNER = 'overcodelions';
const FAMILY_SIZE = 6;
const PRODUCT_SIZE = 4;

const PRODUCTS = {
  overcli: { color: '#4434d6', icon: '<path d="M9 9 L16 16 L9 23" /><path d="M18 23 H24" />' },
  overgit: { color: '#0f7b5f', icon: '<circle cx="11" cy="9" r="2.6"/><circle cx="11" cy="23" r="2.6"/><circle cx="22" cy="16" r="2.6"/><path d="M11 11.6 V20.4"/><path d="M11 16 Q16 16 19.4 16"/>' },
  overdb: { color: '#0b6aa2', icon: '<path d="M9 10 Q16 15 23 10"/><path d="M9 16 Q16 21 23 16"/><path d="M9 22 Q16 27 23 22"/>' },
  overapi: { color: '#8b3fd9', icon: '<path d="M12.7 9.4 Q9.9 9.4 9.9 12.2 L9.9 14.5 Q9.9 16 8.2 16 Q9.9 16 9.9 17.8 L9.9 20.1 Q9.9 22.9 12.7 22.9"/><path d="M19.3 9.4 Q22.1 9.4 22.1 12.2 L22.1 14.5 Q22.1 16 23.8 16 Q22.1 16 22.1 17.8 L22.1 20.1 Q22.1 22.9 19.3 22.9"/><circle cx="13.3" cy="16" r="1.35" fill="#0d0f15" stroke="none"/><circle cx="16" cy="16" r="1.35" fill="#0d0f15" stroke="none"/><circle cx="18.7" cy="16" r="1.35" fill="#0d0f15" stroke="none"/>' },
};

const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const key = (r) => `${r.repo}@${r.tag}`;

async function releases(repo) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'overcodelions-site-sync' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${repo}/releases?per_page=20`, { headers });
  if (!res.ok) throw new Error(`${repo}: GitHub answered ${res.status}`);
  return (await res.json())
    .filter((r) => !r.draft && !r.prerelease && r.published_at && /^v?\d+\.\d+\.\d+$/.test(r.tag_name))
    .map((r) => ({ repo, tag: r.tag_name, version: r.tag_name.replace(/^v/, ''), at: new Date(r.published_at), body: r.body || '' }))
    .sort((a, b) => b.at - a.at);
}

// First item under "What's changed" (or the first bullet, without that heading), trimmed to one sentence.
function summarize(body, version) {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#+\s*what'?s changed/i.test(l)); // no such heading: first bullet anywhere
  let text = '';
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s*[-*]\s+(.*)$/);
    if (!m) continue;
    text = m[1];
    for (let k = i + 1; k < lines.length && /^\s{2,}\S/.test(lines[k]) && !/^\s*[-*]\s/.test(lines[k]); k++) text += ' ' + lines[k].trim();
    break;
  }
  text = text.replace(/\s+by @\S+ in https?:\S+\s*$/, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*_]/g, '').replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '').trim();
  if (!text) return `What changed in ${version}.`;
  const sentence = text.match(/^.+?[.!?](?=\s|$)/);
  if (sentence && sentence[0].length >= 40) text = sentence[0];
  if (text.length > 160) text = text.slice(0, 157).replace(/\s+\S*$/, '') + '…';
  if (!/[.!?…]$/.test(text)) text += '.';
  return text[0].toUpperCase() + text.slice(1);
}

const link = (r) => `<a href="https://github.com/${OWNER}/${r.repo}/releases/tag/${r.tag}" target="_blank" rel="noopener">`;
function familyItem(r, t) {
  const { color, icon } = PRODUCTS[r.repo];
  return `${link(r)}<span class="d">${day.format(r.at)}</span><span class="v" style="color: ${color}">${r.version}</span><span class="p" style="color: ${color}"><span style="flex: none; width: 18px; height: 18px; border-radius: 5px; border: 1px solid #cdd2db; background: #ffffff; display: inline-flex; align-items: center; justify-content: center"><svg width="14" height="14" viewBox="0 0 32 32" fill="none" stroke="#0d0f15" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></span>${r.repo}</span><span class="t">${t}</span><span aria-hidden="true">→</span></a>`;
}
const productItem = (r, t) => `${link(r)}<span class="d">${day.format(r.at)}</span><span class="v">${r.version}</span><span class="t">${t}</span><span aria-hidden="true">→</span></a>`;

// Entries already in a list, in order: [{ k: "repo@tag", t: summary html }]
const entries = (html) => [...html.matchAll(/github\.com\/[^/]+\/([^/]+)\/releases\/tag\/([^"]+)"[\s\S]*?<span class="t">([\s\S]*?)<\/span>/g)].map((m) => ({ k: `${m[1]}@${m[2]}`, t: m[3] }));

const byRepo = Object.fromEntries(await Promise.all(Object.keys(PRODUCTS).map(async (repo) => [repo, await releases(repo)])));
const all = Object.values(byRepo).flat().sort((a, b) => b.at - a.at);
const find = Object.fromEntries(all.map((r) => [key(r), r]));
const summaryOf = (r, kept) => kept.get(key(r)) ?? esc(summarize(r.body, r.version));

// The home ribbon repeats what each app's page says in its own ribbon, so a headline is written once, there.
function headline(repo) {
  const page = readFileSync(`${ROOT}${repo}/index.html`, 'utf8');
  const m = page.match(/<a class="release-ribbon"[\s\S]*?<span class="rr-text"><strong>([\s\S]*?)<\/strong>([\s\S]*?)<\/span>/);
  if (!m) { console.warn(`${repo}/index.html: no ribbon headline, left out of the home ribbon`); return null; }
  return { repo, title: m[1].includes(repo) ? m[1] : `${repo} ${m[1]}`, text: m[2].trim() };
}
const headlineItem = ({ repo, title, text }, i) =>
  `<a class="release-ribbon${i ? '' : ' is-on'}" href="${repo}/"><span class="rr-badge">new</span><span class="rr-text"><strong>${title}</strong> ${text}</span><span class="rr-cta">${repo}&nbsp;→</span></a>`;

let marks = 0;
const changed = [];
for (const file of FILES) {
  const path = ROOT + file;
  const original = readFileSync(path, 'utf8');
  let html = original.replace(/(<!-- rel:([a-z]+):(version|number|date) -->)([\s\S]*?)(<!-- \/rel -->)/g, (m, open, repo, kind, old, close) => {
    const latest = byRepo[repo]?.[0];
    if (!latest) { console.warn(`${file}: no release for ${repo}, left as is`); return m; }
    marks++;
    return open + (kind === 'date' ? day.format(latest.at) : kind === 'number' ? latest.version : `v${latest.version}`) + close;
  });
  html = html.replace(/(<!-- headlines:start -->)([\s\S]*?)(<!-- headlines:end -->)/, (_m, open, _current, close) => {
    marks++;
    const apps = Object.keys(PRODUCTS).filter((repo) => byRepo[repo][0]).sort((a, b) => byRepo[b][0].at - byRepo[a][0].at);
    return open + apps.map(headline).filter(Boolean).map(headlineItem).join('') + close;
  });
  html = html.replace(/(<!-- releases:start -->)([\s\S]*?)(<!-- releases:end -->)/, (_m, open, current, close) => {
    marks++;
    const kept = new Map(entries(current).map((e) => [e.k, e.t]));
    const picked = new Set(Object.keys(PRODUCTS).map((repo) => byRepo[repo][0]).filter(Boolean));
    for (const r of all) if (picked.size < FAMILY_SIZE) picked.add(r);
    return open + all.filter((r) => picked.has(r)).map((r) => familyItem(r, summaryOf(r, kept))).join('') + close;
  });
  html = html.replace(/(<!-- releases:([a-z]+):start -->)([\s\S]*?)(<!-- releases:\2:end -->)/g, (m, open, repo, current, close) => {
    const latest = byRepo[repo]?.[0];
    if (!latest) return m;
    marks++;
    const old = entries(current);
    const kept = new Map(old.map((e) => [e.k, e.t]));
    const list = [latest, ...old.map((e) => find[e.k]).filter((r) => r && r !== latest)].sort((a, b) => b.at - a.at).slice(0, PRODUCT_SIZE);
    return open + list.map((r) => productItem(r, summaryOf(r, kept))).join('') + close;
  });
  if (html !== original) { writeFileSync(path, html); changed.push(file); }
}

if (!marks) throw new Error('no release markers found in any page');
console.log(changed.length ? `Updated: ${changed.join(', ')}\n` + Object.entries(byRepo).map(([r, l]) => `  ${r} ${l[0]?.version ?? '-'} ${l[0] ? day.format(l[0].at) : ''}`).join('\n') : 'Release facts already current; nothing written.');
