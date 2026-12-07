// 장면 폴더(scene.json + clipN.body.js)를 Playwright 테스트로 돌린다 — 영상 장면 = E2E 테스트. 흐름을 두 번 쓰지 않는다.
//
//   node check.mjs <장면폴더> [--base 주소] [--only clip2] [--headed on] [--console warn] [--layout warn|fail|off]
//   node check.mjs <장면폴더> --emit <파일.spec.cjs>     ← 저장소 · CI 에 넣을 테스트 파일만 만든다 (사용자가 시킬 때만)
//
// - 클립 = 테스트 하나, 장면 판정 done(id, pass) = 그 테스트 안의 확인. 클립은 순서대로, keep 데이터를 다음 클립에 넘긴다 (영상과 같음)
// - 영상용 동작은 빠르게 바뀐다: W() 최대 150ms, look() 은 스크롤만, 자막은 안 씀
// - 장면마다 콘솔 에러 · 실패한 요청(4xx · 5xx)을 모아 결과에 붙인다. 콘솔 에러가 있으면 실패 (--console warn 이면 경고만)
// - 판정(done) 순간마다 화면 문제(가로 넘침 · 글자 잘림 · 글자 겹침 · 깨진 이미지)를 자동으로 찾는다 (layout.mjs).
//   기본은 경고만, --layout fail 이면 실패로 · --layout off 또는 scene.json "layout": false 면 끈다. "layoutIgnore": [선택자] 는 보지 않는다
// - @playwright/test 는 지금 폴더(프로젝트)에서 찾고, 없으면 --pw-root (또는 환경변수 VISUAL_QA_PW_ROOT) 폴더 아래 프로젝트들의 설치본을 빌려 쓴다. 브라우저도 설치된 Chromium 을 쓴다
// - 결과: 장면별 ✅/❌ 요약 JSON (작업폴더/test/results.json)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { findPlaywright, findChrome, NOT_FOUND } from './runtime.mjs'
import { scanLayout, freshIssues, issueLine } from './layout.mjs'
import { authFile, loadAuth } from './login.mjs'

const [dir, ...rest] = process.argv.slice(2)
if (!dir) throw new Error('사용법: node check.mjs <장면폴더> [--base 주소] [--only clip2] [--emit 파일]')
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
const LAYOUT = opt.layout || (scene.layout === false ? 'off' : 'warn')
// 저장된 로그인 상태 (scene.json "auth") — 파일 경로만 넘긴다 (테스트 파일에 토큰을 넣지 않는다)
if (scene.auth) loadAuth(scene.auth)
const AUTH_FILE = scene.auth ? authFile(scene.auth).replace(/\\/g, '/') : null
if (!clips.length) throw new Error('돌릴 클립이 없습니다: ' + opt.only)

// ── 테스트 코드 만들기 ──
function specSource({ requirePath, resultsFile }) {
  const clipSrc = clips.map((c) => {
    const [w, h] = (c.size || '1280x800').split('x').map(Number)
    const body = fs.readFileSync(path.join(sceneDir, c.name + '.body.js'), 'utf8')
    return `  { name: ${JSON.stringify(c.name)}, who: ${JSON.stringify(c.who || '')}, w: ${w}, h: ${h}, fresh: ${!!c.fresh}, auth: ${c.auth !== false && !!scene.auth}, body: async ({ p, BASE, W, cap, rule, done, click, look }) => {\n${helpers}\n${body}\n  } }`
  }).join(',\n')
  return `// ${scene.title || feature} — visual-qa 장면에서 만든 E2E 테스트 (장면 원본: scenes/${feature}/). 손으로 고치지 말고 장면을 고친 뒤 다시 만든다.
const { test, expect } = require(${JSON.stringify(requirePath)});
const fs = require('node:fs');

const BASE = process.env.BASE_URL || ${JSON.stringify(base)};
const KEEP = ${JSON.stringify(scene.keep || [])};
// 로그인 상태 파일 (login.mjs) — CI 등 다른 곳에서는 AUTH_FILE 환경변수로
const AUTH = process.env.AUTH_FILE || ${JSON.stringify(AUTH_FILE)};
const CONSOLE_WARN_ONLY = process.env.CONSOLE_WARN === '1';
const RESULTS = ${resultsFile ? JSON.stringify(resultsFile) : 'null'};
// 화면 문제 자동 검사 (layout.mjs) — warn: 결과에만 · fail: 실패로 · off: 안 함
const LAYOUT = process.env.VQA_LAYOUT || ${JSON.stringify(LAYOUT)};
const LAYOUT_OPT = ${JSON.stringify({ ignore: scene.layoutIgnore || [] })};
const scanLayout = ${scanLayout.toString()};
const freshIssues = ${freshIssues.toString()};
// 테스트가 실패하면 Playwright 가 워커를 새로 띄워 변수가 사라진다 → 넘길 데이터 · 결과는 파일에 둔다
const STATE = require('node:path').join(require('node:os').tmpdir(), 'visual-qa-${feature}-state.json');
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
    const ctx = await browser.newContext({ viewport: { width: clip.w, height: clip.h }, ...(clip.auth && AUTH ? { storageState: AUTH } : {}), locale: ${JSON.stringify(scene.locale || 'ko-KR')} });
    await ctx.addInitScript((st) => {
      try { if (st && !sessionStorage.getItem('__restored')) { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); sessionStorage.setItem('__restored', '1'); } } catch {}
    }, state);
    const p = await ctx.newPage();
    let cur = null; // 지금 장면
    const scenes = [];
    const seenLayout = new Set();
    const at = () => cur || { id: clip.name, text: '장면 시작 전', console: [], requests: [] };
    p.on('console', (m) => { if (m.type() === 'error') at().console.push(m.text().slice(0, 200)); });
    p.on('pageerror', (e) => at().console.push('페이지 오류: ' + String(e.message).slice(0, 200)));
    p.on('response', (r) => { if (r.status() >= 400 && !/favicon\\.ico/.test(r.url())) at().requests.push(r.status() + ' ' + r.request().method() + ' ' + r.url().slice(0, 160)); });

    const W = (ms = 700) => p.waitForTimeout(Math.min(ms, 150));
    const cap = async () => {};
    const rule = async (id, text) => { cur = { id, text, pass: null, detail: '', console: [], requests: [], missing: [] }; scenes.push(cur); };
    // 못 찾은 요소 · 실패 순간의 화면 구조 — repair.mjs 가 바뀐 문구 · 이름을 찾는 데 쓴다
    const miss = (s, d) => { if (!s.missing) s.missing = []; if (d && !s.missing.includes(d)) s.missing.push(d); };
    const seen = async (loc) => {
      await loc.first().waitFor({ state: 'attached', timeout: 2500 }).catch(() => {});
      if ((await loc.count().catch(() => -1)) === 0) { miss(at(), String(loc)); return false; }
      return true;
    };
    const snap = async (s) => { if (s && !s.snap) s.snap = String(await p.locator('body').ariaSnapshot({ timeout: 3000 }).catch(() => '')).slice(0, 30000); };
    const done = async (id, pass, detail = '') => {
      const s = scenes.find((x) => x.id === id) || at();
      s.pass = !!pass; s.detail = String(detail);
      if (!pass) await snap(s);
      expect.soft(!!pass, \`\${id} \${s.text || ''} — \${detail}\`).toBe(true);
      if (LAYOUT !== 'off') {
        s.layout = freshIssues(seenLayout, await p.evaluate(scanLayout, LAYOUT_OPT).catch(() => []));
        if (LAYOUT === 'fail' && s.layout.length) expect.soft(s.layout.map((x) => x.kind + ' · ' + x.where), \`\${id} 화면 문제\`).toEqual([]);
      }
    };
    // 없는 걸 누르려 하면 10초 기다리지 않고 바로 멈춘다 (repair.mjs 가 고칠 거리로 남는다)
    const click = async (loc) => { if (!(await seen(loc))) throw new Error('누를 곳을 못 찾음: ' + String(loc)); await loc.scrollIntoViewIfNeeded(); await loc.click(); await W(); };
    const look = async (loc) => { await seen(loc); await loc.scrollIntoViewIfNeeded().catch(() => {}); };

    let error = null;
    try { await clip.body({ p, BASE, W, cap, rule, done, click, look }); }
    catch (e) {
      const full = String((e && e.message) || e);
      error = full.split('\\n')[0].slice(0, 300);
      const s = at(); if (!cur) scenes.push(s);
      s.pass = false; s.detail = '멈춤: ' + error;
      const w = full.match(/waiting for (.+)/); if (w) miss(s, w[1].trim());
      await snap(s);
    }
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
const found = findPlaywright({ pwRoot: opt['pw-root'] })
if (!found) {
  console.error(NOT_FOUND)
  process.exit(1)
}
const pw = found.path
const work = path.join(os.tmpdir(), 'visual-qa', feature, 'test')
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
  cwd: work, encoding: 'utf8', env: { ...process.env, BASE_URL: base, CONSOLE_WARN: opt.console === 'warn' ? '1' : '', VQA_LAYOUT: LAYOUT },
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
  layout: LAYOUT === 'off' ? undefined : flat.flatMap((s) => (s.layout || []).map((x) => `${s.id}: ${issueLine(x)}`)),
  log: path.join(work, 'run.log'),
  trace: r.status === 0 ? undefined : path.join(work, 'out'),
}, null, 1))
process.exit(r.status === 0 ? 0 : 1)
