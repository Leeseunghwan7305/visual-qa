// 녹화를 Playwright MCP 없이 직접 돌린다 — MCP 브라우저를 다른 세션이 쓰고 있거나(「Browser is already in use」) MCP 가 없을 때.
//
//   node record.mjs <장면폴더> [--only clip2,clip3] [--base 주소] [--tag before|after] [--headed on] [--pw-root 폴더]
//
// - wrap.mjs 가 만드는 것과 같은 녹화 코드를 새 브라우저에서 실행한다. 결과(녹화본 · storage.json)도 같은 작업 폴더에 남아서 build.mjs · compare.mjs 를 그대로 쓴다
// - 따로 띄운 브라우저라 다른 세션의 MCP 브라우저와 부딪히지 않고, MCP 호출 시간 한도도 없다
// - Playwright 는 지금 프로젝트에서 찾고, 없으면 --pw-root (또는 환경변수 VISUAL_QA_PW_ROOT) 아래 프로젝트들의 설치본을 빌린다
// - 브라우저: Playwright 가 원하는 Chromium 이 없으면 설치된 Chromium 중 가장 새 것을 쓴다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const [dir, ...rest] = process.argv.slice(2)
if (!dir) throw new Error('사용법: node record.mjs <장면폴더> [--only clip2] [--base 주소] [--tag before|after] [--headed on] [--pw-root 폴더]')
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]
const here = path.dirname(fileURLToPath(import.meta.url))

function findPlaywright() {
  for (const name of ['@playwright/test', 'playwright']) {
    try { return createRequire(path.join(process.cwd(), 'x.js')).resolve(name) } catch {}
  }
  const roots = [opt['pw-root'], process.env.VISUAL_QA_PW_ROOT].filter(Boolean).map((r) => path.resolve(r))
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

function findChrome(chromium) {
  try { const want = chromium.executablePath(); if (want && fs.existsSync(want)) return undefined } catch {}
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

const pwPath = findPlaywright()
if (!pwPath) {
  console.error('Playwright 를 찾지 못했습니다 — 프로젝트에 설치하거나(npm i -D @playwright/test && npx playwright install chromium — 사용자에게 먼저 묻는다) --pw-root 로 설치본이 있는 폴더를 주세요')
  process.exit(1)
}

// 1) wrap.mjs 로 같은 녹화 코드를 만든다 (실행 파일은 작업 폴더 밖 임시 위치에)
const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-qa-run-'))
const pass = ['only', 'base', 'tag', 'work', 'domcap'].flatMap((k) => (opt[k] ? ['--' + k, opt[k]] : []))
const w = spawnSync(process.execPath, [path.join(here, 'wrap.mjs'), dir, ...pass, '--run-dir', runDir], { encoding: 'utf8' })
if (w.status !== 0) { console.error(w.stderr || w.stdout); process.exit(1) }
const info = JSON.parse(w.stdout)

// 2) 새 브라우저에서 실행
const { chromium } = createRequire(import.meta.url)(pwPath)
const browser = await chromium.launch({ headless: opt.headed !== 'on', executablePath: findChrome(chromium) })
let summary
try {
  const page = await (await browser.newContext()).newPage()
  // eslint-disable-next-line no-eval
  const fn = (0, eval)('(' + fs.readFileSync(info.run, 'utf8') + ')')
  summary = await fn(page)
} finally {
  await browser.close()
  fs.rmSync(runDir, { recursive: true, force: true })
}
console.log(JSON.stringify({ work: info.work, clips: summary }, null, 1))
process.exit(summary.some((c) => c.error) ? 1 : 0)
