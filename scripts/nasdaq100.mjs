// 나스닥100 구성 종목 상위 20개(시가총액·비중 순)를 nasdaq100.json 에 저장한다.
// GitHub Actions(.github/workflows/nasdaq100.yml)가 매주 실행한다.
// 출처를 차례로 시도하고, 모두 실패하면 기존 파일을 그대로 두고 오류로 끝낸다.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const OUT = new URL('../nasdaq100.json', import.meta.url);
const TOP = 20;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const note = (lvl, msg) => console.log(`::${lvl}::${String(msg).replace(/\r?\n/g, ' ').slice(0, 400)}`);
const num = s => Number(String(s ?? '').replace(/[^\d.]/g, '')) || 0;
const unhtml = s => String(s).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').trim();
const clean = n => unhtml(n).replace(/\s+(Class [A-Z]\s+)?(Common Stock|Ordinary Shares|Capital Stock|American Depositary Shares|ADS|Common Shares|Class [A-Z]).*$/i, '').trim();

async function get(url, accept) {
  const res = await fetch(url, { signal: AbortSignal.timeout(25000), headers: {
    'User-Agent': UA, 'Accept': accept, 'Accept-Language': 'en-US,en;q=0.9',
  } });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 120)}`);
  return text;
}

// 1) nasdaq.com 공식 목록 (시가총액 포함)
async function fromNasdaq() {
  const body = JSON.parse(await get('https://api.nasdaq.com/api/quote/list-type/nasdaq100', 'application/json, text/plain, */*'));
  const find = (o, d = 0) => !o || typeof o !== 'object' || d > 5 ? null
    : Array.isArray(o.rows) && o.rows[0]?.symbol ? o.rows : Object.values(o).reduce((r, v) => r || find(v, d + 1), null);
  const rows = find(body);
  if (!rows) throw new Error('rows 없음');
  return rows.map(r => ({ symbol: r.symbol, name: r.companyName || r.name, cap: num(r.marketCap) }));
}
// 2) stockanalysis.com 나스닥100 목록 (시가총액 순 표)
async function fromStockAnalysis() {
  const html = await get('https://stockanalysis.com/list/nasdaq-100-stocks/', 'text/html');
  const out = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const sym = /href="\/stocks\/([a-z0-9.\-]+)\/"/i.exec(tr); if (!sym) continue;
    const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => unhtml(m[1]));
    const capTxt = tds.find(t => /^[\d.,]+\s*[TBM]$/.test(t)) || '';
    const mult = { T: 1e12, B: 1e9, M: 1e6 }[capTxt.slice(-1)] || 0;
    const name = tds.find(t => t && !/^[\d.,%$\-+]+\s*[TBM]?$/.test(t) && t.toUpperCase() !== sym[1].toUpperCase());
    out.push({ symbol: sym[1].toUpperCase(), name, cap: parseFloat(capTxt.replace(/,/g, '')) * mult || 0 });
  }
  return out;
}
// 3) slickcharts.com 나스닥100 (지수 비중 순)
async function fromSlickcharts() {
  const html = await get('https://www.slickcharts.com/nasdaq100', 'text/html');
  const out = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => unhtml(m[1]));
    const sym = /\/symbol\/([A-Za-z0-9.\-]+)/.exec(tr);
    if (!sym || tds.length < 4) continue;
    const w = tds.find(t => /^[\d.]+%$/.test(t));
    out.push({ symbol: sym[1].toUpperCase(), name: tds[1], cap: w ? parseFloat(w) * 1e10 : 0 });
  }
  return out;
}

let rows = null, source = null;
for (const [name, fn] of [['nasdaq.com', fromNasdaq], ['stockanalysis.com', fromStockAnalysis], ['slickcharts.com', fromSlickcharts]]) {
  try {
    const r = (await fn()).filter(x => x.symbol && x.name);
    if (r.length < 90) throw new Error(`종목 수 부족 ${r.length}`);
    if (r.filter(x => x.cap > 0).length < 90) throw new Error('시가총액/비중 없음');
    rows = r; source = name; break;
  } catch (e) { note('warning', `${name} 실패: ${e.message}`); }
}
if (!rows) { note('error', '모든 출처에서 받지 못함. 기존 nasdaq100.json 유지'); process.exit(1); }

// 같은 회사의 여러 주식(예: 알파벳 GOOGL·GOOG)은 하나로 합친다
const byName = new Map();
for (const r of rows) {
  const name = clean(r.name), sym = String(r.symbol).trim().toUpperCase(), prev = byName.get(name);
  if (!prev) { byName.set(name, { symbol: sym, name, cap: r.cap, parts: [{ symbol: sym, cap: r.cap }] }); continue; }
  prev.parts.push({ symbol: sym, cap: r.cap });
  // 두 값이 거의 같으면 회사 전체 시총이 중복 표기된 것, 다르면 주식별 값이라 더함
  if (Math.abs(prev.cap - r.cap) > Math.max(prev.cap, r.cap) * 0.01) prev.cap += r.cap; else prev.cap = Math.max(prev.cap, r.cap);
  if (r.cap > prev.cap / 2 && sym === 'GOOGL') prev.symbol = sym;
}
const list = [...byName.values()].sort((a, b) => b.cap - a.cap);

const prevRank = {};
if (existsSync(OUT)) { try { for (const x of JSON.parse(readFileSync(OUT, 'utf8')).top) prevRank[x.symbol] = x.rank; } catch {} }
const top = list.slice(0, TOP).map((x, i) => ({ rank: i + 1, symbol: x.symbol, name: x.name, cap: x.cap, ...(x.parts.length > 1 ? { parts: x.parts } : {}), prev: prevRank[x.symbol] ?? null }));
const kst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
writeFileSync(OUT, JSON.stringify({ updated: kst, source, count: list.length, top }, null, 1) + '\n');
note('notice', `${source}: ` + top.map(x => `${x.rank}.${x.symbol}`).join(' '));
