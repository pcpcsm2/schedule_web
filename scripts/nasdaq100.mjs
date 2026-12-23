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
  // nasdaq.com 은 주식마다 '회사 전체' 시총을 적어 준다 (알파벳 GOOGL·GOOG 둘 다 회사 전체 값). 더하지 않고 큰 값 사용
  prev.cap = Math.max(prev.cap, r.cap);
  if (r.cap > prev.cap / 2 && sym === 'GOOGL') prev.symbol = sym;
}
const list = [...byName.values()].sort((a, b) => b.cap - a.cap);

// ---------- 순위 기준(약 1주 전) ----------
const kst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
let old = null;
if (existsSync(OUT)) { try { old = JSON.parse(readFileSync(OUT, 'utf8')); } catch {} }
let snaps = old?.snaps || (old?.top ? [{ date: old.updated, ranks: Object.fromEntries(old.top.map(x => [x.symbol, x.rank])) }] : []);
const ranksNow = Object.fromEntries(list.slice(0, 40).map((x, i) => [x.symbol, i + 1]));
snaps = snaps.filter(x => x.date !== kst).concat([{ date: kst, ranks: ranksNow }]).slice(-12);
const weekAgo = new Date(Date.parse(kst) - 7 * 864e5).toISOString().slice(0, 10);
const base = [...snaps].reverse().find(x => x.date <= weekAgo) || (snaps[0].date !== kst ? snaps[0] : null);

// ---------- 52주 주가 ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ymd = d => d.toISOString().slice(0, 10);
async function histNasdaq(sym) {
  const to = new Date(), from = new Date(Date.now() - 375 * 864e5);
  const body = JSON.parse(await get(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym)}/historical?assetclass=stocks&fromdate=${ymd(from)}&limit=9999&todate=${ymd(to)}`, 'application/json, text/plain, */*'));
  const rows = body?.data?.tradesTable?.rows;
  if (!Array.isArray(rows) || rows.length < 5) throw new Error('rows 없음');
  return rows.map(r => { const [m, d, y] = String(r.date).split('/'); return { d: `${y}${m}${d}`, c: num(r.close), h: num(r.high), l: num(r.low) }; });
}
async function histYahoo(sym) {
  const body = JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym.replace('.', '-'))}?range=1y&interval=1d`, 'application/json'));
  const r = body?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  if (!r?.timestamp || !q) throw new Error('chart 없음');
  return r.timestamp.map((t, i) => ({ d: new Date((t + (r.meta?.gmtoffset || 0)) * 1000).toISOString().slice(0, 10).replace(/-/g, ''), c: q.close[i] || 0, h: q.high[i] || 0, l: q.low[i] || 0 }));
}
async function priceOf(sym) {
  for (const [src, fn] of [['nasdaq.com', histNasdaq], ['yahoo', histYahoo]]) {
    try {
      let h = (await fn(sym)).filter(x => x.c > 0 && /^\d{8}$/.test(x.d)).sort((a, b) => a.d < b.d ? -1 : 1);
      h = h.filter((x, i) => i === h.length - 1 || x.d !== h[i + 1].d);
      if (h.length < 5) throw new Error(`데이터 ${h.length}개`);
      const lastD = h[h.length - 1].d, y0 = String(Number(lastD.slice(0, 4)) - 1) + lastD.slice(4);
      h = h.filter(x => x.d > y0);
      let hi = h[0], lo = h[0];
      for (const x of h) { if ((x.h || x.c) > (hi.h || hi.c)) hi = x; if ((x.l || x.c) < (lo.l || lo.c)) lo = x; }
      const last = h[h.length - 1].c, H = hi.h || hi.c, L = lo.l || lo.c;
      const r2 = v => Math.round(v * 100) / 100, dash = d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
      return { src, asOf: dash(lastD), last: r2(last), hi: r2(H), hiD: dash(hi.d), lo: r2(L), loD: dash(lo.d),
        pos: H > L ? Math.round((last - L) / (H - L) * 1000) / 10 : 50, ds: h.map(x => Number(x.d)), c: h.map(x => r2(x.c)) };
    } catch (e) { note('warning', `${sym} 주가(${src}) 실패: ${e.message}`); }
  }
  return null;
}
const oldPx = Object.fromEntries((old?.top || []).filter(x => x.px).map(x => [x.symbol, x.px]));
const top = [];
for (const [i, x] of list.slice(0, TOP).entries()) {
  const px = (await priceOf(x.symbol)) || oldPx[x.symbol] || null;
  top.push({ rank: i + 1, symbol: x.symbol, name: x.name, cap: x.cap, prev: base ? (base.ranks[x.symbol] ?? null) : null, ...(base ? {} : { first: true }), px });
  await sleep(400);
}
// ---------- 달러-원 환율 (원화 환산용 참고값) ----------
async function fxRate() {
  const tries = [
    ['ECB(frankfurter)', async () => { const j = JSON.parse(await get('https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW', 'application/json')); return { rate: j.rates.KRW, date: j.date }; }],
    ['ECB(frankfurter)', async () => { const j = JSON.parse(await get('https://api.frankfurter.app/latest?from=USD&to=KRW', 'application/json')); return { rate: j.rates.KRW, date: j.date }; }],
    ['yahoo', async () => { const j = JSON.parse(await get('https://query1.finance.yahoo.com/v8/finance/chart/KRW=X?range=5d&interval=1d', 'application/json'));
      const m = j.chart.result[0].meta; return { rate: m.regularMarketPrice, date: new Date(m.regularMarketTime * 1000).toISOString().slice(0, 10) }; }],
  ];
  for (const [src, fn] of tries) {
    try { const r = await fn(); if (r.rate > 500 && r.rate < 5000) return { ...r, rate: Math.round(r.rate * 100) / 100, src }; throw new Error('값 이상 ' + r.rate); }
    catch (e) { note('warning', `환율(${src}) 실패: ${e.message}`); }
  }
  return old?.fx || null;
}
const fx = await fxRate();
writeFileSync(OUT, JSON.stringify({ updated: kst, source, count: list.length, base: base?.date || null, fx, top, snaps }) + '\n');
note('notice', `환율: ${fx ? fx.rate + '원 (' + fx.date + ', ' + fx.src + ')' : '없음'}`);
note('notice', `${source}: ` + top.map(x => `${x.rank}.${x.symbol}${x.px ? '$' + x.px.last + '(' + Math.round(x.px.pos) + '%)' : '(주가없음)'}`).join(' '));
