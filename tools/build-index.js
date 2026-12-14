#!/usr/bin/env node
// 크루 목록 검사 + index.json·v2/catalog.json 생성. 사용법: node tools/build-index.js [--check]
// --check: 검사만 하고, 생성 파일이 최신이 아니면 실패한다(PR 검사용).
// index.json(v1): 옛 감자알이 지침 업데이트를 확인하는 목록. 형식을 바꾸지 않고, OFFICIAL.json(🌱)의 크루만 넣는다
// v2/catalog.json: 크루 스토어 목록(크루·분류·묶음·제작자·회수). 서명과 발행 번호(seq)는 발행 단계에서 붙인다
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const MAX_BYTES = 64 * 1024;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const SHORT_ID_RE = /^[a-z][a-z0-9-]{1,30}$/; // 분류·묶음
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{1,18}[a-z0-9]$/; // 제작자
const FOLDER_RE = /^[0-9A-Za-z가-힣_-]{1,40}$/;
const VER_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/; // 버전은 n.n.n
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16);
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');
const errors = [];
const err = (m) => errors.push(m);
const verKey = (v) => v.split('.').map(Number);
const cmp = (a, b) => { const x = verKey(a), y = verKey(b); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const isLangMap = (o, max) => o && typeof o === 'object' && typeof o.ko === 'string' && Object.values(o).every((v) => typeof v === 'string' && v.length > 0 && v.length <= max);
const readJson = (f, dflt) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); }
  catch (e) { if (dflt !== undefined && e.code === 'ENOENT') return dflt; err(`${f}을 읽을 수 없어요`); return dflt === undefined ? null : dflt; }
};

const official = readJson('OFFICIAL.json') || [];
// 공식 제작자는 관리자만 고치는 목록에서만 정한다 (제작자 파일에 스스로 official을 적을 수 없음)
const officialPubs = readJson('OFFICIAL-PUBLISHERS.json') || [];

// 제작자: publishers/<handle>.json
const publishers = {};
const pdir = path.join(ROOT, 'publishers');
for (const f of (fs.existsSync(pdir) ? fs.readdirSync(pdir).sort() : [])) {
  const m = /^(.+)\.json$/.exec(f);
  if (!m || !HANDLE_RE.test(m[1])) { err(`publishers/${f}: <handle>.json(영문 소문자·숫자·-, 3~20자)만 둘 수 있어요`); continue; }
  const p = readJson(`publishers/${f}`);
  if (!p || p.handle !== m[1]) { err(`publishers/${f}: handle이 파일 이름과 달라요`); continue; }
  if (!isLangMap(p.name, 40)) err(`publishers/${f}: name은 {ko:"…"} 형식(40자까지)`);
  if (typeof p.github !== 'string' || !/^[A-Za-z0-9-]{1,39}$/.test(p.github)) err(`publishers/${f}: github 계정 이름이 필요해요`);
  if (p.official !== undefined) err(`publishers/${f}: official은 쓸 수 없어요(OFFICIAL-PUBLISHERS.json으로만 정해요)`);
  publishers[p.handle] = { handle: p.handle, name: p.name, github: p.github, official: officialPubs.includes(p.handle) };
}
for (const h of officialPubs) if (!publishers[h]) err(`OFFICIAL-PUBLISHERS.json: ${h} 제작자가 publishers/에 없어요`);
if (!publishers.gamja || !publishers.gamja.official) err('publishers/gamja.json과 OFFICIAL-PUBLISHERS.json의 gamja가 필요해요');

const crews = []; // v1 목록
const store = []; // v2 카탈로그
const dir = path.join(ROOT, 'crews');
for (const id of fs.readdirSync(dir).sort()) {
  const cdir = path.join(dir, id);
  if (!fs.statSync(cdir).isDirectory()) { err(`crews/${id}: 폴더가 아니에요`); continue; }
  if (!ID_RE.test(id)) { err(`crews/${id}: 폴더 이름은 영문 소문자·숫자·-로 3~40자`); continue; }
  let meta;
  try { meta = JSON.parse(fs.readFileSync(path.join(cdir, 'crew.json'), 'utf8')); } catch { err(`crews/${id}: crew.json이 없거나 형식이 틀려요`); continue; }
  if (meta.id !== id) err(`crews/${id}: crew.json의 id가 폴더 이름과 달라요`);
  if (!isLangMap(meta.name, 40)) err(`crews/${id}: name은 {ko:"…"} 형식(40자까지)`);
  if (!isLangMap(meta.blurb, 120)) err(`crews/${id}: blurb는 {ko:"…"} 형식(120자까지)`);
  if (meta.examples !== undefined && !(meta.examples && Array.isArray(meta.examples.ko) && meta.examples.ko.length <= 5 && Object.values(meta.examples).every((a) => Array.isArray(a) && a.every((x) => typeof x === 'string' && x.length <= 80)))) err(`crews/${id}: examples는 {ko:["…"]} 형식(5개, 80자까지)`);
  if (typeof meta.icon !== 'string' || !meta.icon || meta.icon.length > 8) err(`crews/${id}: icon은 이모지 한 칸`);
  if (typeof meta.author !== 'string' || !meta.author || meta.author.length > 60) err(`crews/${id}: author가 필요해요`);
  if (meta.license !== 'Apache-2.0') err(`crews/${id}: license는 Apache-2.0이어야 해요`);
  if (meta.official !== undefined) err(`crews/${id}: crew.json에 official을 쓸 수 없어요(OFFICIAL.json으로만 정해요)`);
  const pub = meta.publisher;
  if (typeof pub !== 'string') err(`crews/${id}: publisher가 필요해요`);
  else if (!publishers[pub]) err(`crews/${id}: publisher(${pub})가 publishers/에 없어요`);
  else if (!publishers[pub].official && !id.startsWith(pub + '-')) err(`crews/${id}: 공식이 아닌 제작자의 크루 이름은 "${pub}-"로 시작해야 해요`);
  if (meta.folder !== undefined && (typeof meta.folder !== 'string' || !FOLDER_RE.test(meta.folder))) err(`crews/${id}: folder는 한글·영문·숫자·-·_ 40자까지`);
  if (meta.order !== undefined && !(Number.isInteger(meta.order) && meta.order >= 0 && meta.order < 10000)) err(`crews/${id}: order는 0 이상 10000 미만의 정수`);
  if (meta.featured !== undefined && typeof meta.featured !== 'boolean') err(`crews/${id}: featured는 true/false`);
  if (!VER_RE.test(String(meta.latest))) err(`crews/${id}: latest 버전 형식이 틀려요`);
  const files = fs.readdirSync(cdir).filter((f) => f !== 'crew.json');
  const versions = {};
  const full = {}; // 버전별 SHA-256 전체·크기 (v2)
  for (const f of files) {
    const m = /^(.+)\.md$/.exec(f);
    if (!m || !VER_RE.test(m[1])) { err(`crews/${id}/${f}: <버전>.md 이외의 파일은 둘 수 없어요`); continue; }
    const buf = fs.readFileSync(path.join(cdir, f));
    if (buf.length > MAX_BYTES) { err(`crews/${id}/${f}: 64KB를 넘어요`); continue; }
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { err(`crews/${id}/${f}: UTF-8 글이 아니에요`); continue; }
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) { err(`crews/${id}/${f}: 제어 문자가 들어 있어요`); continue; }
    if (!text.endsWith('\n')) { err(`crews/${id}/${f}: 마지막 줄이 줄바꿈으로 끝나야 해요`); continue; }
    versions[m[1]] = hash(text);
    full[m[1]] = { sha256: sha256(text), size: buf.length };
  }
  if (!versions[meta.latest]) { err(`crews/${id}: latest(${meta.latest}) 파일이 없어요`); continue; }
  if (cmp(Object.keys(versions).sort(cmp).pop(), meta.latest) > 0) err(`crews/${id}: latest보다 높은 버전 파일이 있어요`);
  const old = Object.entries(versions).filter(([v]) => v !== meta.latest).map(([, h]) => h);
  const oldAll = [...new Set([...(meta.old || []), ...old])];
  const pubOfficial = !!(publishers[pub] && publishers[pub].official);
  const tested = pubOfficial && official.includes(id); // 🌱은 공식 제작자의 크루만
  if (official.includes(id) && !pubOfficial) err(`crews/${id}: OFFICIAL.json에 있지만 공식 제작자의 크루가 아니에요`);
  store.push({
    id, name: meta.name, blurb: meta.blurb, icon: meta.icon,
    ...(meta.group ? { group: meta.group } : {}), ...(meta.examples ? { examples: meta.examples } : {}),
    author: meta.author, publisher: pub, tier: pubOfficial ? 'official' : 'reviewed', tested, license: meta.license,
    ...(meta.folder ? { folder: meta.folder } : {}), ...(meta.order !== undefined ? { order: meta.order } : {}), ...(meta.featured ? { featured: true } : {}),
    latest: meta.latest,
    versions: Object.fromEntries(Object.keys(versions).sort(cmp).map((v) => [v, full[v]])),
    legacy: { hash: versions[meta.latest], old: oldAll },
  });
  if (!tested) continue; // v1 목록에는 🌱 크루만 (옛 감자알의 업데이트 알림을 바꾸지 않으려고)
  crews.push({
    id, name: meta.name, blurb: meta.blurb, icon: meta.icon,
    ...(meta.group ? { group: meta.group } : {}), ...(meta.examples ? { examples: meta.examples } : {}),
    author: meta.author, license: meta.license, official: true,
    latest: meta.latest, hash: versions[meta.latest], old: oldAll, versions: Object.keys(versions).sort(cmp),
  });
}
for (const o of official) if (!crews.some((c) => c.id === o)) err(`OFFICIAL.json: ${o} 크루가 없어요`);

// 분류·묶음·회수
const has = (id) => store.some((c) => c.id === id);
const categories = readJson('categories.json', []);
for (const g of categories) if (!g || !SHORT_ID_RE.test(String(g.id)) || !isLangMap(g.name, 40)) err(`categories.json: 형식이 틀린 항목 ${JSON.stringify(g && g.id)}`);
for (const c of store) if (c.group && !categories.some((g) => g.id === c.group)) err(`crews/${c.id}: group(${c.group})이 categories.json에 없어요`);
const bundles = readJson('bundles.json', []);
for (const b of bundles) {
  if (!b || !SHORT_ID_RE.test(String(b.id)) || !isLangMap(b.name, 40) || !Array.isArray(b.crews)) { err(`bundles.json: 형식이 틀린 항목 ${JSON.stringify(b && b.id)}`); continue; }
  for (const x of b.crews) if (!has(x)) err(`bundles.json: ${b.id}의 ${x} 크루가 없어요`);
}
const revoked = readJson('REVOKED.json', []);
if (!Array.isArray(revoked)) err('REVOKED.json은 배열이어야 해요');
const seenRevoked = new Set();
for (const r of Array.isArray(revoked) ? revoked : []) {
  const c = r && store.find((x) => x.id === r.id);
  const vers = r && Array.isArray(r.versions) ? r.versions : null;
  if (!c || !(r.versions === '*' || (vers && vers.length && new Set(vers).size === vers.length && vers.every((v) => c.versions[v]))) || !['warn', 'block'].includes(r.action) || !isLangMap(r.reason, 200)) { err(`REVOKED.json: 형식이 틀린 항목 ${JSON.stringify(r && r.id)} (크루·버전이 있어야 하고, versions는 "*" 또는 중복 없는 버전 목록)`); continue; }
  if (seenRevoked.has(r.id)) err(`REVOKED.json: ${r.id}가 두 번 나와요(한 크루는 한 항목으로)`);
  seenRevoked.add(r.id);
}

if (errors.length) { console.error(errors.map((e) => '✗ ' + e).join('\n')); process.exit(1); }

const outs = [
  ['index.json', JSON.stringify({ format: 'gamja-crews', version: 1, crews }, null, 2) + '\n'],
  ['v2/catalog.json', JSON.stringify({ format: 'gamja-catalog', version: 2, seq: 0, crews: store, categories, bundles, publishers: Object.values(publishers), revoked }, null, 2) + '\n'],
];
if (process.argv.includes('--check')) {
  for (const [f, out] of outs) {
    let cur = ''; try { cur = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch {}
    if (cur !== out) { console.error(`✗ ${f}이 최신이 아니에요. node tools/build-index.js 를 실행해 올려 주세요.`); process.exit(1); }
  }
  console.log(`OK: 크루 ${store.length}개 (v1 목록 ${crews.length}개)`);
} else {
  for (const [f, out] of outs) { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), out); }
  console.log(`index.json(${crews.length}개)·v2/catalog.json(${store.length}개) 생성`);
}
