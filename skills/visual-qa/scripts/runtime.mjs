// Playwright 찾기 · 전용 설치 — 프로젝트에 Playwright 가 없어도 검사 · 녹화가 되게 한다.
//
//   node runtime.mjs            → 지금 쓸 Playwright · 브라우저가 어디 있는지 (JSON)
//   node runtime.mjs install    → ~/.visual-qa/runtime 에 @playwright/test + Chromium 을 한 번 설치 (사용자에게 먼저 묻는다)
//
// 찾는 순서: ① 지금 프로젝트의 node_modules → ② ~/.visual-qa/runtime (전용 설치) → ③ --pw-root / VISUAL_QA_PW_ROOT 아래 프로젝트들
// 프로젝트 package.json 은 건드리지 않는다 — 전용 설치는 사용자 폴더 한 곳에만 둔다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const RUNTIME = process.env.VISUAL_QA_RUNTIME || path.join(os.homedir(), '.visual-qa', 'runtime')
export const PW_VERSION = '1.64.1' // 전용 설치 버전 (고정 — 같은 결과가 나오게)

const resolveFrom = (dir, name) => { try { return createRequire(path.join(dir, 'x.js')).resolve(name) } catch { return null } }

function fromRoots(roots) {
  for (const r of roots) {
    if (!r || !fs.existsSync(r)) continue
    for (const proj of fs.readdirSync(r)) {
      const flat = path.join(r, proj, 'node_modules', '@playwright', 'test', 'index.js')
      if (fs.existsSync(flat)) return flat
      const pnpm = path.join(r, proj, 'node_modules', '.pnpm')
      if (fs.existsSync(pnpm)) {
        const d = fs.readdirSync(pnpm).filter((x) => x.startsWith('@playwright+test@')).sort().pop()
        if (d) return path.join(pnpm, d, 'node_modules', '@playwright', 'test', 'index.js')
      }
    }
  }
  return null
}

// @playwright/test 의 index.js 경로와 어디서 찾았는지
export function findPlaywright({ pwRoot } = {}) {
  const proj = resolveFrom(process.cwd(), '@playwright/test')
  if (proj) return { path: proj, from: 'project' }
  const own = resolveFrom(RUNTIME, '@playwright/test')
  if (own) return { path: own, from: 'runtime' }
  const borrowed = fromRoots([pwRoot, process.env.VISUAL_QA_PW_ROOT].filter(Boolean).map((r) => path.resolve(r)))
  if (borrowed) return { path: borrowed, from: 'borrowed' }
  return null
}

// 이 Playwright 가 원하는 Chromium 이 있으면 undefined(기본), 없으면 설치된 Chromium 중 가장 새 것
export function findChrome(pwPath) {
  try {
    const want = createRequire(pwPath)(pwPath).chromium.executablePath()
    if (want && fs.existsSync(want)) return undefined
  } catch {}
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright') : path.join(os.homedir(), '.cache', 'ms-playwright'))
  if (!fs.existsSync(root)) return undefined
  const dirs = fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +b.split('-')[1] - +a.split('-')[1])
  for (const d of dirs) {
    for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium']) {
      const f = path.join(root, d, exe)
      if (fs.existsSync(f)) return f
    }
  }
  return undefined
}

// 브라우저가 하나도 없으면 null
export function browserReady(pwPath) {
  try {
    const want = createRequire(pwPath)(pwPath).chromium.executablePath()
    if (want && fs.existsSync(want)) return want
  } catch {}
  return findChrome(pwPath) || null
}

export const cliOf = (pwPath) => path.join(path.dirname(pwPath), 'cli.js')

export const NOT_FOUND = 'Playwright 를 찾지 못했습니다 — `node runtime.mjs install` 로 전용 설치(약 150MB, 사용자 폴더 ~/.visual-qa/runtime)를 하거나, 프로젝트에 `npm i -D @playwright/test` 를 한다 (어느 쪽이든 사용자에게 먼저 묻는다)'

function install() {
  fs.mkdirSync(RUNTIME, { recursive: true })
  const pkg = path.join(RUNTIME, 'package.json')
  if (!fs.existsSync(pkg)) fs.writeFileSync(pkg, JSON.stringify({ name: 'visual-qa-runtime', private: true, description: 'visual-qa 플러그인 전용 Playwright (지워도 됨 — 다시 설치하면 됨)' }, null, 1))
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const a = spawnSync(npm, ['i', `@playwright/test@${PW_VERSION}`, '--no-audit', '--no-fund', '--loglevel', 'error'], { cwd: RUNTIME, stdio: 'inherit', shell: process.platform === 'win32' })
  if (a.status !== 0) return { ok: false, step: 'npm install', code: a.status }
  const pw = resolveFrom(RUNTIME, '@playwright/test')
  if (!pw) return { ok: false, step: 'npm install', code: 'not found after install' }
  if (!browserReady(pw)) {
    const b = spawnSync(process.execPath, [cliOf(pw), 'install', 'chromium'], { cwd: RUNTIME, stdio: 'inherit' })
    if (b.status !== 0) return { ok: false, step: 'playwright install chromium', code: b.status }
  }
  return { ok: true, runtime: RUNTIME, playwright: pw, browser: browserReady(pw) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2]
  if (cmd === 'install') {
    const r = install()
    console.log(JSON.stringify(r, null, 1))
    process.exit(r.ok ? 0 : 1)
  }
  const pwRootIdx = process.argv.indexOf('--pw-root')
  const pw = findPlaywright({ pwRoot: pwRootIdx > 0 ? process.argv[pwRootIdx + 1] : undefined })
  console.log(JSON.stringify(pw ? { ...pw, browser: browserReady(pw.path), runtime: RUNTIME } : { found: false, runtime: RUNTIME, fix: NOT_FOUND }, null, 1))
}
