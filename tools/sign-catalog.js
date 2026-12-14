#!/usr/bin/env node
// 크루 카탈로그 발행·검증 (Ed25519, Node 기본 crypto만 씀)
//
// 믿는 공개키: v2/keys.json  { "keys": [ { "keyId", "publicKey"(32바이트 base64), "role": "current"|"next" } ] }
//
// 발행 (catalog-release Environment에서만, 승인 후 실행):
//   CATALOG_SIGNING_KEY=<PEM> SOURCE_COMMIT=<커밋> node tools/sign-catalog.js [--first] [--force] [--revoke <keyId>]
//   - 체크아웃한 HEAD가 SOURCE_COMMIT이고 초안 v2/catalog.json이 그 커밋 그대로인지 확인한다.
//   - 이전 발행본이 있으면 믿는 키로 서명을 확인한 뒤 그 번호에 1을 더한다. 읽기·확인에 실패하면 멈춘다.
//   - 이전 발행본이 없을 때는 --first를 줘야 seq 1로 발행한다 (실수로 1로 되돌아가지 않게).
//   - 초안이 지난 발행과 같으면 만들지 않는다 (--force로 다시 서명: 키 교체 등).
//   - --revoke <keyId>: 비상 키로 복구본을 낼 때 유출된 키를 폐기 목록(keyRevoked)에 넣는다. 폐기 목록은 다음 발행에도 이어진다.
// 검증:
//   node tools/sign-catalog.js --verify [공개키 base64]   (공개키를 안 주면 v2/keys.json으로)
//   node tools/sign-catalog.js --verify-release          (발행 직전 검사: 서명 + 초안 해시 + 원본 커밋 = HEAD)
// 열쇠 만들기 (한 번, 폰에서):
//   node tools/sign-catalog.js --keygen <저장할 폴더>   → <keyId>.private.pem(권한 600) + 공개키 출력
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DRAFT = path.join(ROOT, 'v2', 'catalog.json');
const KEYS = path.join(ROOT, 'v2', 'keys.json');
const REL = path.join(ROOT, 'v2', 'release', 'catalog.json');
const SIG = REL + '.sig';
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex'); // Ed25519 공개키 DER 머리
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const rawPub = (keyObj) => keyObj.export({ type: 'spki', format: 'der' }).subarray(SPKI_PREFIX.length);
const keyIdOf = (raw) => sha256(raw).slice(0, 8);
const die = (m) => { console.error('✗ ' + m); process.exit(1); };
const pubFromRaw = (b64) => {
  const raw = Buffer.from(String(b64), 'base64');
  if (raw.length !== 32 || raw.toString('base64') !== b64) die('공개키는 32바이트 base64여야 해요');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' });
};
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const args = process.argv.slice(2);
const argVal = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

// 믿는 공개키 목록 { keyId: KeyObject }
function trustedKeys() {
  let j;
  try { j = JSON.parse(fs.readFileSync(KEYS, 'utf8')); } catch { die('v2/keys.json을 읽지 못했어요'); }
  const out = {};
  for (const k of (j && Array.isArray(j.keys) ? j.keys : [])) {
    const pub = pubFromRaw(k.publicKey);
    if (keyIdOf(rawPub(pub)) !== k.keyId) die(`keys.json의 keyId ${k.keyId}가 공개키와 맞지 않아요`);
    if (k.role !== 'current' && k.role !== 'next') die(`keys.json의 role이 틀려요: ${k.keyId}`);
    out[k.keyId] = pub;
  }
  if (!Object.keys(out).length) die('v2/keys.json에 공개키가 없어요');
  return out;
}

// 발행본 파일 쌍을 확인하고 { body, cat, sig } 반환. 실패하면 멈춘다.
function verifyPair(keys) {
  let body, sig, cat;
  try { body = fs.readFileSync(REL); sig = JSON.parse(fs.readFileSync(SIG, 'utf8')); } catch { die('발행본 또는 서명 파일을 읽지 못했어요'); }
  try { cat = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)); } catch { die('발행본이 올바른 UTF-8 JSON이 아니에요'); }
  const pub = sig && keys[sig.keyId];
  if (!sig || sig.alg !== 'ed25519' || !pub || cat.keyId !== sig.keyId) die('keyId가 맞지 않아요');
  const s = Buffer.from(String(sig.sig), 'base64');
  if (s.length !== 64 || !crypto.verify(null, body, pub, s)) die('서명이 틀려요');
  if (cat.format !== 'gamja-catalog' || cat.version !== 2 || !Number.isSafeInteger(cat.seq) || cat.seq < 1) die('발행본 형식이 틀려요');
  if (!cat.source || !/^[0-9a-f]{40}$/.test(cat.source.commit) || !/^[0-9a-f]{64}$/.test(cat.source.draftSha256)) die('발행본 원본 정보가 틀려요');
  if (Array.isArray(cat.keyRevoked) && cat.keyRevoked.includes(cat.keyId)) die('폐기된 키로 서명한 발행본이에요');
  return { body, cat, sig };
}

if (args[0] === '--keygen') {
  const dir = args[1] || die('저장할 폴더를 알려 주세요');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = rawPub(publicKey);
  const id = keyIdOf(raw);
  const file = path.join(dir, `${id}.private.pem`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify({ keyId: id, publicKey: raw.toString('base64'), privateKeyFile: file }));
  process.exit(0);
}

if (args[0] === '--verify') {
  let keys;
  if (args[1]) { const p = pubFromRaw(args[1]); keys = { [keyIdOf(rawPub(p))]: p }; } else keys = trustedKeys();
  const { cat, sig } = verifyPair(keys);
  console.log(`OK 서명 확인: seq ${cat.seq}, keyId ${sig.keyId}, 원본 ${cat.source.commit.slice(0, 7)}`);
  process.exit(0);
}

if (args[0] === '--verify-release') {
  const { cat, sig } = verifyPair(trustedKeys());
  const head = git('rev-parse', 'HEAD');
  if (cat.source.commit !== head) die(`원본 커밋(${cat.source.commit.slice(0, 7)})이 지금 커밋(${head.slice(0, 7)})과 달라요`);
  if (cat.source.draftSha256 !== sha256(fs.readFileSync(DRAFT))) die('발행본이 지금 초안으로 만든 게 아니에요');
  const { seq, issuedAt, source, keyId, keyRevoked, ...rest } = cat;
  const { seq: _draftSeq, ...draft } = JSON.parse(fs.readFileSync(DRAFT, 'utf8'));
  if (JSON.stringify(rest) !== JSON.stringify(draft)) die('발행본 내용이 초안과 달라요');
  console.log(`OK 발행 직전 검사: seq ${seq}, keyId ${sig.keyId}, 원본 ${head.slice(0, 7)}`);
  process.exit(0);
}

// 발행
const pem = process.env.CATALOG_SIGNING_KEY || die('CATALOG_SIGNING_KEY가 없어요 (catalog-release Environment에서만 실행)');
const commit = process.env.SOURCE_COMMIT || '';
if (!/^[0-9a-f]{40}$/.test(commit)) die('SOURCE_COMMIT(40자 커밋 해시)가 필요해요');
if (git('rev-parse', 'HEAD') !== commit) die('SOURCE_COMMIT이 체크아웃한 커밋과 달라요');
if (git('status', '--porcelain', '--', 'v2/catalog.json') !== '') die('초안이 커밋과 달라요 (고친 채로 발행할 수 없어요)');
let priv;
try { priv = crypto.createPrivateKey(pem); } catch { die('서명 열쇠를 읽지 못했어요'); }
if (priv.asymmetricKeyType !== 'ed25519') die('Ed25519 열쇠가 아니에요');
const keyId = keyIdOf(rawPub(crypto.createPublicKey(priv)));
const keys = trustedKeys();
if (!keys[keyId]) die(`이 열쇠(${keyId})가 v2/keys.json에 없어요`);

let prev = null;
if (fs.existsSync(REL) || fs.existsSync(SIG)) prev = verifyPair(keys).cat;
else if (!args.includes('--first')) die('이전 발행본이 없어요. 첫 발행이면 --first를 주세요');
if (prev && args.includes('--first')) die('이미 발행본이 있어서 --first를 쓸 수 없어요');

const revoked = new Set(prev && Array.isArray(prev.keyRevoked) ? prev.keyRevoked : []);
const newRevoke = argVal('--revoke');
if (args.includes('--revoke')) {
  if (!newRevoke || !keys[newRevoke]) die('--revoke에는 v2/keys.json에 있는 keyId를 주세요');
  revoked.add(newRevoke);
}
if (revoked.has(keyId)) die(`이 열쇠(${keyId})는 폐기됐어요`);

const draftBuf = fs.readFileSync(DRAFT);
const draft = JSON.parse(draftBuf.toString('utf8'));
if (draft.format !== 'gamja-catalog' || draft.version !== 2) die('초안 형식이 틀려요');
const draftSha = sha256(draftBuf);
if (prev && prev.source.draftSha256 === draftSha && prev.keyId === keyId && !newRevoke && !args.includes('--force')) {
  console.log(`바뀐 것이 없어요 (seq ${prev.seq} 그대로)`);
  process.exit(0);
}
const seq = prev ? prev.seq + 1 : 1;
const out = { ...draft, seq, issuedAt: new Date().toISOString(), source: { commit, draftSha256: draftSha }, keyId };
if (revoked.size) out.keyRevoked = [...revoked].sort();
const body = Buffer.from(JSON.stringify(out, null, 2) + '\n');
const sig = crypto.sign(null, body, priv).toString('base64');
fs.mkdirSync(path.dirname(REL), { recursive: true });
fs.writeFileSync(REL, body);
fs.writeFileSync(SIG, JSON.stringify({ alg: 'ed25519', keyId, sig }) + '\n');
console.log(`발행 seq ${seq}, keyId ${keyId}, 원본 ${commit.slice(0, 7)}${out.keyRevoked ? ', 폐기 ' + out.keyRevoked.join(',') : ''}`);
