// The stewards' decisions for the latest event, from the FIA's documents page (free, no
// account). F1's live feed closes soon after the chequered flag, so a penalty given later
// only appears here: in Abu Dhabi 2026 Norris's 5 s for leaving the track at turn 6 came
// three hours after the race and dropped him from P4 to P5.
//
// Each decision is a PDF ("Doc 62 - Infringement - Car 1 - ..."); its text says which
// session it was for and what the stewards decided. The PDFs never change (a correction is
// a new document), so each one is read once and kept in cache/fia.
import fs from 'node:fs';
import path from 'node:path';
import { pdfText } from './pdftext.js';
import { decisionPenalty } from '../public/js/classification.js';

const SITE = 'https://www.fia.com';
const LIST = `${SITE}/documents/championships/fia-formula-one-world-championship-14`;
const UA = { 'user-agent': 'pitwall-dashboard' };
const KEEP_MS = 5 * 60000;

let cacheDir = null;
let cache = { at: 0, data: null };

/** Where to keep the PDFs' text (cache/fia). */
export function setStewardsCache(dir) { cacheDir = dir; }

const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();

/** "06.12.26 18:35" (Central European time on the FIA's site) -> ISO UTC. */
function publishedUtc(s, zone) {
  const m = /(\d\d)\.(\d\d)\.(\d\d)\s+(\d\d):(\d\d)/.exec(s || '');
  if (!m) return null;
  const off = /CEST/.test(zone || '') ? 2 : 1;
  return new Date(Date.UTC(2000 + Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]) - off, Number(m[5]))).toISOString();
}

/** The latest event's name and its documents that concern a car: [{ doc, title, url, published, car }]. */
export function parseList(html) {
  const parts = html.split(/<div class="event-title[^"]*">/).slice(1);
  if (!parts.length) return null;
  const first = parts[0];
  const event = decode(first.slice(0, first.indexOf('<')));
  const docs = [];
  const row = /<li class="document-row key-(\d+)">\s*<a href="([^"]+)"[\s\S]*?<div class="title">([\s\S]*?)<\/div>[\s\S]*?date-display-single">([^<]*)<\/span>\s*([A-Z]{3,4})?/g;
  for (const m of first.matchAll(row)) {
    const title = decode(m[3]);
    // Decisions about a car: "Infringement" or "Offence" (a penalty) and "Decision" (often no
    // further action). Summonses, notices and the rest don't decide anything.
    const t = /^Doc \d+ - (Infringement|Offence|Decision)\b.*?\bCar (\d+)\b/i.exec(title);
    if (!t) continue;
    docs.push({ doc: Number(m[1]), title, url: SITE + m[2], published: publishedUtc(m[4], m[5]), car: t[2] });
  }
  return { event, docs };
}

/** The fields of a decision document's text: driver, session, decision, fact. */
export function parseDecision(text) {
  // The labels sit on lines of their own ("No / Driver" is sometimes split over two).
  const t = `\n${String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).join('\n')}\n`;
  const block = (label, until) => {
    const m = new RegExp(`\\n${label}\\n([\\s\\S]*?)\\n(?:${until})\\n`, 'i').exec(t);
    return m ? m[1].replace(/\s+/g, ' ').trim() : null;
  };
  const who = /Driver\n(\d+)\s*-\s*([^\n]+)/i.exec(t);
  return {
    num: who?.[1] || null,
    driver: who?.[2]?.trim() || null,
    session: /\nSession\n([^\n]+)/i.exec(t)?.[1].trim() || null,
    decision: block('Decision', 'Reason|The Stewards'),
    fact: block('Fact', 'Infringement|Offence|Decision'),
  };
}

async function fetchText(url, kind = 'text') {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return kind === 'buffer' ? Buffer.from(await r.arrayBuffer()) : r.text();
}

/** A document's text, read once and kept on disk. */
async function docText(url) {
  const file = cacheDir && path.join(cacheDir, `${path.basename(new URL(url).pathname, '.pdf').replace(/[^\w.-]/g, '_')}.txt`);
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const text = pdfText(await fetchText(url, 'buffer'));
  if (file && text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
  return text;
}

/**
 * { event, fetched, decisions: [{ doc, title, url, published, car, driver, session, decision,
 *   fact, penalty: { kind: 'time'|'dt'|'sg'|'dsq', secs } | null }] } for the latest event.
 */
export async function stewards({ force = false } = {}) {
  if (!force && cache.data && Date.now() - cache.at < KEEP_MS) return cache.data;
  try {
    const list = parseList(await fetchText(LIST));
    if (!list) throw new Error('no events on the FIA documents page');
    const prev = new Map((cache.data?.decisions || []).map((d) => [d.url, d]));
    const decisions = [];
    for (const d of list.docs) {
      if (prev.has(d.url)) { decisions.push(prev.get(d.url)); continue; }
      try {
        const f = parseDecision(await docText(d.url));
        decisions.push({ ...d, ...f, car: f.num || d.car, penalty: decisionPenalty(f.decision) });
      } catch (e) {
        console.warn('[stewards]', d.title, e.message);
      }
    }
    cache = { at: Date.now(), data: { event: list.event, fetched: Date.now(), decisions } };
  } catch (e) {
    // Keep the last good list; try again in a minute.
    console.warn('[stewards]', e.message);
    if (cache.data) cache.at = Date.now() - KEEP_MS + 60000;
    else cache = { at: Date.now() - KEEP_MS + 60000, data: { event: null, fetched: Date.now(), decisions: [], error: e.message } };
  }
  return cache.data;
}
