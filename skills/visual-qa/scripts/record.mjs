// 녹화를 Playwright MCP 없이 직접 돌린다 — MCP 브라우저를 다른 세션이 쓰고 있거나(「Browser is already in use」) MCP 가 없을 때.
//
//   node record.mjs <장면폴더> [--only clip2,clip3] [--base 주소] [--tag before|after] [--sharp on] [--layout warn|fail|off] [--changed on] [--headed on] [--pw-root 폴더]
//
// - wrap.mjs 가 만드는 것과 같은 녹화 코드를 새 브라우저에서 실행한다. 결과(녹화본 · storage.json)도 같은 작업 폴더에 남아서 build.mjs · compare.mjs 를 그대로 쓴다
// - 따로 띄운 브라우저라 다른 세션의 MCP 브라우저와 부딪히지 않고, MCP 호출 시간 한도도 없다
// - Playwright: 지금 프로젝트 → 전용 설치(~/.visual-qa/runtime, `node runtime.mjs install`) → --pw-root 순서로 찾는다 (runtime.mjs)
// - 브라우저: Playwright 가 원하는 Chromium 이 없으면 설치된 Chromium 중 가장 새 것을 쓴다
// - --changed on: 바뀐 클립만 다시 찍는다 (장면 코드 지문 비교, changes.mjs). 하나도 안 바뀌었으면 찍지 않고 끝난다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { findPlaywright, findChrome, NOT_FOUND } from './runtime.mjs'
import { changedClips } from './changes.mjs'
import { hasClip } from './frames.mjs'

const [dir, ...rest] = process.argv.slice(2)
if (!dir) throw new Error('사용법: node record.mjs <장면폴더> [--only clip2] [--base 주소] [--tag before|after] [--headed on] [--pw-root 폴더]')
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]
const here = path.dirname(fileURLToPath(import.meta.url))

const found = findPlaywright({ pwRoot: opt['pw-root'] })
if (!found) {
  console.error(NOT_FOUND)
  process.exit(1)
}
const pwPath = found.path

// 0) --changed on: 장면 코드가 바뀐 클립 · 녹화가 없는 클립 · 지난번에 멈춘 클립만 (changes.mjs)
if (opt.changed === 'on' && !opt.only) {
  const sceneDir = path.resolve(dir)
  const scene = JSON.parse(fs.readFileSync(path.join(sceneDir, 'scene.json'), 'utf8'))
  const work = path.resolve(opt.work || path.join(os.tmpdir(), 'visual-qa', path.basename(sceneDir), opt.tag || ''))
  const todo = changedClips(sceneDir, scene, work, opt, { hasVideo: (n) => hasClip(work, n) })
  if (!todo.length) {
    console.log(JSON.stringify({ work, clips: [], unchanged: scene.clips.map((c) => c.name), note: '바뀐 클립이 없어 다시 찍지 않았습니다 — 그대로 build.mjs 로 조립하면 됩니다' }, null, 1))
    process.exit(0)
  }
  opt.only = todo.map((t) => t.name).join(',')
  console.error('다시 찍을 클립: ' + todo.map((t) => `${t.name}(${t.why})`).join(', '))
}

// 1) wrap.mjs 로 같은 녹화 코드를 만든다 (실행 파일은 작업 폴더 밖 임시 위치에)
const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-qa-run-'))
const pass = ['only', 'base', 'tag', 'work', 'domcap', 'fast', 'sharp', 'layout'].flatMap((k) => (opt[k] ? ['--' + k, opt[k]] : []))
const w = spawnSync(process.execPath, [path.join(here, 'wrap.mjs'), dir, ...pass, '--run-dir', runDir], { encoding: 'utf8' })
if (w.status !== 0) { console.error(w.stderr || w.stdout); process.exit(1) }
const info = JSON.parse(w.stdout)

// 2) 새 브라우저에서 실행
const { chromium } = createRequire(import.meta.url)(pwPath)
const browser = await chromium.launch({ headless: opt.headed !== 'on', executablePath: findChrome(pwPath) })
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
