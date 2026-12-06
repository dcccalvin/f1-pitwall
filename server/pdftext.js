// Plain text from a simple PDF (FIA decision documents): inflates the streams, reads each
// font's ToUnicode map and the text operators. Enough for these documents, not a general reader.
import zlib from 'node:zlib';

function objects(buf) {
  const s = buf.toString('latin1');
  const out = new Map();
  const re = /(\d+)\s+0\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const end = s.indexOf('endobj', m.index);
    if (end < 0) break;
    const body = s.slice(m.index + m[0].length, end);
    const si = body.indexOf('stream');
    let dict = body, data = null;
    if (si >= 0) {
      dict = body.slice(0, si);
      let start = m.index + m[0].length + si + 6;
      if (s[start] === '\r') start++;
      if (s[start] === '\n') start++;
      const stop = s.indexOf('endstream', start);
      data = buf.subarray(start, stop);
      if (/\/FlateDecode/.test(dict)) {
        try { data = zlib.inflateSync(data); } catch { try { data = zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { data = null; } }
      }
    }
    out.set(Number(m[1]), { dict, data });
    re.lastIndex = end;
  }
  return out;
}

const utf16 = (h) => { let t = ''; for (let i = 0; i + 3 < h.length; i += 4) t += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return t; };

function cmap(text) {
  const map = new Map();
  let width = 2;
  for (const blk of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, a, b] of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) { map.set(parseInt(a, 16), utf16(b)); width = a.length / 2; }
  }
  for (const blk of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, a, b, c] of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16);
      width = a.length / 2;
      if (c.startsWith('[')) [...c.matchAll(/<([0-9a-fA-F]*)>/g)].forEach((x, i) => map.set(lo + i, utf16(x[1])));
      else {
        const base = c.slice(1, -1);
        for (let k = lo; k <= hi; k++) map.set(k, utf16(base.slice(0, -4)) + String.fromCharCode(parseInt(base.slice(-4), 16) + (k - lo)));
      }
    }
  }
  return { map, width };
}

const ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
const literal = (str) => str.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, e) => ESC[e] ?? String.fromCharCode(parseInt(e, 8)));

export function pdfText(buf) {
  const objs = objects(buf);
  const fonts = new Map(); // font object number -> its ToUnicode map
  for (const [n, o] of objs) {
    const tu = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(o.dict);
    const cm = tu && objs.get(Number(tu[1]))?.data;
    if (cm) fonts.set(n, cmap(cm.toString('latin1')));
  }
  const lines = [];
  for (const [, o] of objs) {
    // Only page and form contents hold text: skip images, fonts and colour profiles.
    if (!o.data || /\/Subtype\s*\/Image|\/Length1|\/Type\s*\/(?:Font|Metadata)|\/N\s+[134]\b/.test(o.dict)) continue;
    const s = o.data.toString('latin1');
    if (!/\bBT\b/.test(s)) continue;
    const names = new Map();
    for (const [, name, ref] of o.dict.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+0\s+R/g)) if (fonts.has(Number(ref))) names.set(name, fonts.get(Number(ref)));
    let font = null, line = '', lastY = null;
    const flush = () => { if (line.trim()) lines.push(line.replace(/\s+/g, ' ').trim()); line = ''; };
    const fromHex = (h) => {
      if (!font) return Buffer.from(h, 'hex').toString('latin1');
      const w = font.width * 2;
      let t = '';
      for (let i = 0; i + w <= h.length; i += w) t += font.map.get(parseInt(h.slice(i, i + w), 16)) ?? '';
      return t;
    };
    const fromLit = (x) => (font ? fromHex(Buffer.from(literal(x), 'latin1').toString('hex')) : literal(x));
    const tok = /\/([^\s/<>[\]()]+)\s+[-\d.]+\s+Tf|<([0-9a-fA-F\s]*)>\s*Tj|\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:\\.|[^\]\\])*)\]\s*TJ|[-\d.]+\s+([-\d.]+)\s+T[dD]|\bT\*|\bET\b|(?:[-\d.]+\s+){5}([-\d.]+)\s+Tm/g;
    let m;
    while ((m = tok.exec(s))) {
      if (m[1] != null) font = names.get(m[1]) || null;
      else if (m[2] != null) line += fromHex(m[2].replace(/\s/g, ''));
      else if (m[3] != null) line += fromLit(m[3]);
      else if (m[4] != null) {
        for (const p of m[4].matchAll(/<([0-9a-fA-F\s]*)>|\(((?:\\.|[^\\)])*)\)|(-?[\d.]+)/g)) {
          if (p[1] != null) line += fromHex(p[1].replace(/\s/g, ''));
          else if (p[2] != null) line += fromLit(p[2]);
          else if (Number(p[3]) < -200) line += ' ';
        }
      } else if (m[5] != null) { if (Number(m[5]) !== 0) flush(); else line += ' '; }
      else if (m[0] === 'T*') flush();
      else if (m[0] === 'ET') line += ' ';
      else if (m[6] != null) { if (lastY != null && Number(m[6]) !== lastY) flush(); else line += ' '; lastY = Number(m[6]); }
    }
    flush();
  }
  return lines.join('\n');
}
