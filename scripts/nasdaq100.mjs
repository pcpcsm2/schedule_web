// 나스닥100 구성 종목을 받아 시가총액 순 상위 20개를 nasdaq100.json 에 저장한다.
// GitHub Actions(.github/workflows/nasdaq100.yml)가 매주 실행한다. 실패하면 기존 파일을 그대로 둔다.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const OUT = new URL('../nasdaq100.json', import.meta.url);
const URL_ = 'https://api.nasdaq.com/api/quote/list-type/nasdaq100';
const TOP = 20;

const res = await fetch(URL_, {
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Origin': 'https://www.nasdaq.com',
    'Referer': 'https://www.nasdaq.com/',
  },
});
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const body = await res.json();

// 응답 안에서 rows 배열을 찾는다 (형식이 조금 바뀌어도 동작하게)
function findRows(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 5) return null;
  if (Array.isArray(o.rows) && o.rows.length && o.rows[0].symbol) return o.rows;
  for (const v of Object.values(o)) { const r = findRows(v, depth + 1); if (r) return r; }
  return null;
}
const rows = findRows(body);
if (!rows) throw new Error('rows not found: ' + JSON.stringify(body).slice(0, 300));
if (rows.length < 90) throw new Error(`too few rows: ${rows.length}`);

const num = s => Number(String(s ?? '').replace(/[^\d.]/g, '')) || 0;
const clean = n => String(n || '').replace(/\s+(Class [A-Z]\s+)?(Common Stock|Ordinary Shares|Capital Stock|American Depositary Shares|ADS|Common Shares|Class [A-Z]).*$/i, '').trim();

// 같은 회사의 여러 주식(예: 알파벳 GOOGL·GOOG)은 하나로 합친다
const byName = new Map();
for (const r of rows) {
  const name = clean(r.companyName || r.name), cap = num(r.marketCap), sym = String(r.symbol).trim().toUpperCase();
  const prev = byName.get(name);
  if (!prev) { byName.set(name, { symbol: sym, name, marketCap: cap, symbols: [sym] }); continue; }
  prev.symbols.push(sym);
  // 두 값이 거의 같으면 회사 전체 시총이 중복 표기된 것, 다르면 주식별 시총이라 더함
  if (Math.abs(prev.marketCap - cap) > Math.max(prev.marketCap, cap) * 0.01) prev.marketCap += cap;
  else prev.marketCap = Math.max(prev.marketCap, cap);
}
const list = [...byName.values()].filter(x => x.marketCap > 0).sort((a, b) => b.marketCap - a.marketCap);
if (list.length < 90) throw new Error(`too few companies with market cap: ${list.length}`);

let prevRank = {};
if (existsSync(OUT)) {
  try { for (const x of JSON.parse(readFileSync(OUT, 'utf8')).top) prevRank[x.symbol] = x.rank; } catch {}
}
const top = list.slice(0, TOP).map((x, i) => ({
  rank: i + 1, symbol: x.symbol, name: x.name, marketCap: x.marketCap,
  prev: prevRank[x.symbol] ?? null,
}));
const kst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
writeFileSync(OUT, JSON.stringify({ updated: kst, source: 'nasdaq.com', count: list.length, top }, null, 1) + '\n');
console.log(top.map(x => `${x.rank}. ${x.symbol} ${x.name} ${(x.marketCap / 1e9).toFixed(0)}B`).join('\n'));
