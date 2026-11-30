// 장면 폴더(scene.json + clipN.body.js)를 Playwright 테스트로 돌린다 — 영상 장면 = E2E 테스트. 흐름을 두 번 쓰지 않는다.
//
//   node test.mjs <장면폴더> [--base 주소] [--only clip2] [--headed on] [--console warn]
//   node test.mjs <장면폴더> --emit <파일.spec.cjs>     ← 저장소 · CI 에 넣을 테스트 파일만 만든다 (사용자가 시킬 때만)
//
// - 클립 = 테스트 하나, 장면 판정 done(id, pass) = 그 테스트 안의 확인. 클립은 순서대로, keep 데이터를 다음 클립에 넘긴다 (영상과 같음)
// - 영상용 동작은 빠르게 바뀐다: W() 최대 150ms, look() 은 스크롤만, 자막은 안 씀
// - 장면마다 콘솔 에러 · 실패한 요청(4xx · 5xx)을 모아 결과에 붙인다. 콘솔 에러가 있으면 실패 (--console warn 이면 경고만)
// - @playwright/test 는 지금 폴더(프로젝트)에서 찾고, 없으면 --pw-root (또는 환경변수 PR_VISUAL_QA_PW_ROOT) 폴더 아래 프로젝트들의 설치본을 빌려 쓴다. 브라우저도 설치된 Chromium 을 쓴다
// - 결과: 장면별 ✅/❌ 요약 JSON (작업폴더/test/results.json)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'

const [dir, ...rest] = process.argv.slice(2)
if (!dir) throw new Error('사용법: node test.mjs <장면폴더> [--base 주소] [--only clip2] [--emit 파일]')
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]

const sceneDir = path.resolve(dir)
const scene = JSON.parse(fs.readFileSync(path.join(sceneDir, 'scene.json'), 'utf8'))
const feature = path.basename(sceneDir)
const base = opt.base || scene.base
if (!base) throw new Error('앱 주소가 없습니다 — scene.json 의 base 또는 --base 로 주세요 (예: http://localhost:3000)')
// 장면 폴더의 helpers.js (선택) — 로그인처럼 프로젝트마다 다른 도우미를 장면마다 앞에 넣는다
const helpers = fs.existsSync(path.join(sceneDir, 'helpers.js')) ? fs.readFileSync(path.join(sceneDir, 'helpers.js'), 'utf8') : ''
const only = opt.only ? opt.only.split(',') : null
const clips = scene.clips.filter((c) => !only || only.includes(c.name))
if (!clips.length) throw new Error('돌릴 클립이 없습니다: ' + opt.only)

// ── @playwright/test 찾기 ──
function findPlaywright() {
  try { return createRequire(path.join(process.cwd(), 'x.js')).resolve('@playwright/test') } catch {}
  const roots = [opt['pw-root'], process.env.PR_VISUAL_QA_PW_ROOT].filter(Boolean).map((r) => path.resolve(r))
  for (const r of roots) {
    if (!fs.existsSync(r)) continue
    for (const proj of fs.readdirSync(r)) {
      const pnpm = path.join(r, proj, 'node_modules', '.pnpm')
      if (fs.existsSync(pnpm)) {
        const d = fs.readdirSync(pnpm).filter((x) => x.startsWith('@playwright+test@')).sort().pop()
        if (d) return path.join(pnpm, d, 'node_modules', '@playwright', 'test', 'index.js')
      }
      const flat = path.join(r, proj, 'node_modules', '@playwright', 'test', 'index.js')
      if (fs.existsSync(flat)) return flat
    }
  }
  return null
}

// 이 Playwright 가 원하는 브라우저가 없으면 설치된 Chromium 중 가장 새 것을 쓴다
function findChrome(pw) {
  try {
    const want = createRequire(pw)(pw).chromium.executablePath()
    if (want && fs.existsSync(want)) return null // 기본 브라우저 그대로
  } catch {}
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.cache'), 'ms-playwright')
  if (!fs.existsSync(root)) return null
  const dirs = fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +b.split('-')[1] - +a.split('-')[1])
  for (const d of dirs) {
    for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
      const f = path.join(root, d, exe)
      if (fs.existsSync(f)) return f
    }
  }
  return null
}

// ── 테스트 코드 만들기 ──
function specSource({ requirePath, resultsFile }) {
  const clipSrc = clips.map((c) => {
    const [w, h] = (c.size || '1280x800').split('x').map(Number)
    const body = fs.readFileSync(path.join(sceneDir, c.name + '.body.js'), 'utf8')
    return `  { name: ${JSON.stringify(c.name)}, who: ${JSON.stringify(c.who || '')}, w: ${w}, h: ${h}, fresh: ${!!c.fresh}, body: async ({ p, BASE, W, cap, rule, done, click, look }) => {\n${helpers}\n${body}\n  } }`
  }).join(',\n')
  return `// ${scene.title || feature} — pr-visual-qa 장면에서 만든 E2E 테스트 (장면 원본: scenes/${feature}/). 손으로 고치지 말고 장면을 고친 뒤 다시 만든다.
const { test, expect } = require(${JSON.stringify(requirePath)});
const fs = require('node:fs');

const BASE = process.env.BASE_URL || ${JSON.stringify(base)};
const KEEP = ${JSON.stringify(scene.keep || [])};
const CONSOLE_WARN_ONLY = process.env.CONSOLE_WARN === '1';
const RESULTS = ${resultsFile ? JSON.stringify(resultsFile) : 'null'};
// 테스트가 실패하면 Playwright 가 워커를 새로 띄워 변수가 사라진다 → 넘길 데이터 · 결과는 파일에 둔다
const STATE = require('node:path').join(require('node:os').tmpdir(), 'pr-visual-qa-${feature}-state.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const CLIPS = [
${clipSrc}
];

// 순서대로 돌리되 (workers 1), 한 클립이 실패해도 다음 클립은 돈다
test.describe.configure({ mode: 'default' });

for (const clip of CLIPS) {
  test(\`\${clip.name}\${clip.who ? ' · ' + clip.who : ''}\`, async ({ browser }) => {
    if (clip === CLIPS[0]) { fs.rmSync(STATE, { force: true }); if (RESULTS) fs.rmSync(RESULTS, { force: true }); }
    const state = clip.fresh ? null : readJson(STATE, null);
    const ctx = await browser.newContext({ viewport: { width: clip.w, height: clip.h }, locale: ${JSON.stringify(scene.locale || 'ko-KR')} });
    await ctx.addInitScript((st) => {
      try { if (st && !sessionStorage.getItem('__restored')) { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); sessionStorage.setItem('__restored', '1'); } } catch {}
    }, state);
    const p = await ctx.newPage();
    let cur = null; // 지금 장면
    const scenes = [];
    const at = () => cur || { id: clip.name, text: '장면 시작 전', console: [], requests: [] };
    p.on('console', (m) => { if (m.type() === 'error') at().console.push(m.text().slice(0, 200)); });
    p.on('pageerror', (e) => at().console.push('페이지 오류: ' + String(e.message).slice(0, 200)));
    p.on('response', (r) => { if (r.status() >= 400 && !/favicon\\.ico/.test(r.url())) at().requests.push(r.status() + ' ' + r.request().method() + ' ' + r.url().slice(0, 160)); });

    const W = (ms = 700) => p.waitForTimeout(Math.min(ms, 150));
    const cap = async () => {};
    const rule = async (id, text) => { cur = { id, text, pass: null, detail: '', console: [], requests: [] }; scenes.push(cur); };
    const done = async (id, pass, detail = '') => {
      const s = scenes.find((x) => x.id === id) || at();
      s.pass = !!pass; s.detail = String(detail);
      expect.soft(!!pass, \`\${id} \${s.text || ''} — \${detail}\`).toBe(true);
    };
    const click = async (loc) => { await loc.scrollIntoViewIfNeeded(); await loc.click(); await W(); };
    const look = async (loc) => { await loc.scrollIntoViewIfNeeded().catch(() => {}); };

    let error = null;
    try { await clip.body({ p, BASE, W, cap, rule, done, click, look }); }
    catch (e) { error = String((e && e.message) || e).split('\\n')[0].slice(0, 300); if (cur) { cur.pass = false; cur.detail = '멈춤: ' + error; } }
    finally {
      try { fs.writeFileSync(STATE, JSON.stringify(Object.fromEntries((await ctx.storageState()).origins.flatMap((o) => o.localStorage).filter((x) => KEEP.includes(x.name)).map((x) => [x.name, x.value])))); } catch {}
      await ctx.close();
      if (RESULTS) fs.writeFileSync(RESULTS, JSON.stringify([...readJson(RESULTS, []), { clip: clip.name, error, scenes }], null, 1));
    }
    if (error) throw new Error(\`\${cur ? cur.id + ' 도중 ' : ''}멈춤: \${error}\`);
    for (const s of scenes) {
      if (s.pass === null) expect.soft(false, \`\${s.id} 판정(done)이 없음\`).toBe(true);
      if (s.console.length && !CONSOLE_WARN_ONLY) expect.soft(s.console, \`\${s.id} 콘솔 에러\`).toEqual([]);
    }
  });
}
`
}

// ── --emit: 테스트 파일만 만든다 ──
if (opt.emit) {
  const f = path.resolve(opt.emit)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, specSource({ requirePath: '@playwright/test', resultsFile: null }), 'utf8')
  console.log(JSON.stringify({ spec: f, clips: clips.map((c) => c.name), note: 'BASE_URL 환경변수로 주소를 바꿀 수 있다' }, null, 1))
  process.exit(0)
}

// ── 돌리기 ──
const pw = findPlaywright()
if (!pw) {
  console.error('@playwright/test 를 찾지 못했습니다 — 프로젝트에 설치해도 되는지 사용자에게 먼저 묻는다 (npm i -D @playwright/test)')
  process.exit(1)
}
const work = path.join(os.tmpdir(), 'pr-visual-qa', feature, 'test')
fs.rmSync(work, { recursive: true, force: true })
fs.mkdirSync(work, { recursive: true })
const resultsFile = path.join(work, 'results.json').replace(/\\/g, '/')
fs.writeFileSync(path.join(work, 'scenes.spec.cjs'), specSource({ requirePath: pw.replace(/\\/g, '/'), resultsFile }), 'utf8')
const chrome = findChrome(pw)
fs.writeFileSync(path.join(work, 'playwright.config.cjs'), `module.exports = {
  testDir: __dirname, testMatch: /scenes\\.spec\\.cjs$/, outputDir: __dirname + '/out', workers: 1, timeout: 180000,
  reporter: [['list']],
  use: { headless: ${opt.headed !== 'on'}, actionTimeout: 10000, navigationTimeout: 20000, trace: 'retain-on-failure'${chrome ? `, launchOptions: { executablePath: ${JSON.stringify(chrome.replace(/\\/g, '/'))} }` : ''} },
};
`, 'utf8')

const cli = path.join(path.dirname(pw), 'cli.js')
const r = spawnSync(process.execPath, [cli, 'test', '-c', path.join(work, 'playwright.config.cjs')], {
  cwd: work, encoding: 'utf8', env: { ...process.env, BASE_URL: base, CONSOLE_WARN: opt.console === 'warn' ? '1' : '' },
})
fs.writeFileSync(path.join(work, 'run.log'), (r.stdout || '') + (r.stderr || ''), 'utf8')

const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : []
const flat = results.flatMap((c) => c.scenes)
console.log(JSON.stringify({
  ok: r.status === 0,
  base,
  summary: results.map((c) => ({ clip: c.clip, scenes: c.scenes.map((s) => s.id + (s.pass ? ' ✅' : ' ❌')).join(' '), error: c.error })),
  failed: flat.filter((s) => !s.pass).map((s) => `${s.id} ${s.text} — ${s.detail}`),
  console: flat.filter((s) => s.console.length).map((s) => `${s.id}: ${s.console.join(' | ')}`),
  requests: flat.filter((s) => s.requests.length).map((s) => `${s.id}: ${s.requests.join(' | ')}`),
  log: path.join(work, 'run.log'),
  trace: r.status === 0 ? undefined : path.join(work, 'out'),
}, null, 1))
process.exit(r.status === 0 ? 0 : 1)
