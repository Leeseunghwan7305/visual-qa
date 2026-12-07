// 로그인 상태 저장 — 한 번 직접 로그인하면(카카오 · 구글 · 사내 SSO 등) 그 상태로 검사 · 녹화한다. 장면에 비밀번호를 적지 않는다.
//
//   node login.mjs --name <이름> --url <로그인 시작 주소> [--done <주소 일부>]   ← 브라우저가 뜬다. 사용자가 직접 로그인
//   node login.mjs --name <이름> --show                                          ← 저장된 상태 요약 (값은 안 보임)
//   node login.mjs --name <이름> --forget                                        ← 지우기
//
// - 저장: ~/.visual-qa/auth/<이름>.json (쿠키 + 브라우저 저장소). 프로젝트 폴더 · 저장소에는 두지 않는다
// - 끝내기: --done 을 주면 주소에 그 글자가 들어가는 순간(예: /dashboard) 저장하고 닫는다. 없으면 사용자가 창을 닫을 때 저장한다
// - 장면에서 쓰기: scene.json 에 "auth": "<이름>" → check · record 가 그 상태로 시작한다. 로그아웃 상태가 필요한 클립은 클립 설정에 "auth": false
// - 이 명령은 사용자가 화면 앞에 있을 때만 쓴다 (로그인은 사람이 한다). 토큰 값은 화면 · 결과에 찍지 않는다
// - 실제 고객 계정이 아니라 테스트 · 본인 계정으로 로그인한다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { findPlaywright, findChrome, NOT_FOUND } from './runtime.mjs'

export const AUTH_DIR = path.join(os.homedir(), '.visual-qa', 'auth')
export const authFile = (name) => path.join(AUTH_DIR, String(name).replace(/[^\w.-]/g, '_') + '.json')

/** 저장된 상태 요약 — 값은 빼고 이름 · 개수 · 만료만 */
export function authSummary(st) {
  const now = Date.now() / 1000
  const exp = (st.cookies || []).map((c) => c.expires).filter((e) => e && e > 0)
  const soonest = exp.length ? Math.min(...exp) : null
  return {
    cookies: (st.cookies || []).length,
    origins: (st.origins || []).map((o) => ({ origin: o.origin, keys: (o.localStorage || []).map((x) => x.name) })),
    expires: soonest ? new Date(soonest * 1000).toISOString().slice(0, 16).replace('T', ' ') : '브라우저를 닫으면 끝나는 쿠키뿐 (또는 쿠키 없음)',
    expired: soonest !== null && soonest < now,
  }
}

/** scene.json 의 auth → 저장된 상태 (없으면 알기 쉬운 오류) */
export function loadAuth(name) {
  if (!name) return null
  const f = authFile(name)
  if (!fs.existsSync(f)) throw new Error(`로그인 상태 「${name}」 가 없습니다 — 먼저 사용자가 직접 로그인: node login.mjs --name ${name} --url <로그인 주소>`)
  return JSON.parse(fs.readFileSync(f, 'utf8'))
}

async function main() {
  const opt = {}
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); const v = args[i + 1]; if (v === undefined || v.startsWith('--')) opt[k] = 'on'; else { opt[k] = v; i++ } }
  if (!opt.name) throw new Error('사용법: node login.mjs --name <이름> --url <로그인 주소> [--done <주소 일부>] | --show | --forget')
  const f = authFile(opt.name)
  if (opt.show) {
    if (!fs.existsSync(f)) { console.log(JSON.stringify({ name: opt.name, saved: false })); return }
    console.log(JSON.stringify({ name: opt.name, saved: true, file: f, savedAt: fs.statSync(f).mtime, ...authSummary(JSON.parse(fs.readFileSync(f, 'utf8'))) }, null, 1))
    return
  }
  if (opt.forget) { fs.rmSync(f, { force: true }); console.log(JSON.stringify({ name: opt.name, removed: true })); return }
  if (!opt.url) throw new Error('--url <로그인 시작 주소> 가 필요합니다')

  const found = findPlaywright({ pwRoot: opt['pw-root'] })
  if (!found) { console.error(NOT_FOUND); process.exit(1) }
  const { chromium } = createRequire(import.meta.url)(found.path)
  const browser = await chromium.launch({ headless: false, executablePath: findChrome(found.path) })
  const ctx = await browser.newContext({ viewport: null, locale: 'ko-KR' })
  const page = await ctx.newPage()
  await page.goto(opt.url).catch(() => {})
  console.error(`브라우저에서 로그인해 주세요. ${opt.done ? `주소에 「${opt.done}」 가 나오면` : '다 되면 창을 닫으면'} 저장됩니다. (최대 10분)`)

  let last = null; let finished = false
  const startUrl = page.url()
  const end = Date.now() + 10 * 60e3
  browser.on('disconnected', () => { finished = true })
  while (!finished && Date.now() < end) {
    try {
      last = await ctx.storageState()
      const u = page.url()
      if (opt.done && u !== startUrl && u.includes(opt.done)) { await page.waitForTimeout(1500); last = await ctx.storageState(); break }
    } catch { break } // 창이 닫혔다 — 마지막으로 읽은 상태를 쓴다
    await new Promise((r) => setTimeout(r, 800))
  }
  await browser.close().catch(() => {})
  if (!last || (!last.cookies.length && !last.origins.some((o) => (o.localStorage || []).length))) {
    console.error('저장할 로그인 상태가 없습니다 (쿠키 · 저장소가 비어 있음) — 로그인이 끝났는지 확인해 주세요')
    process.exit(1)
  }
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  fs.writeFileSync(f, JSON.stringify(last), { encoding: 'utf8', mode: 0o600 })
  console.log(JSON.stringify({ name: opt.name, saved: f, ...authSummary(last), use: `scene.json 에 "auth": "${opt.name}"` }, null, 1))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1) })
}
