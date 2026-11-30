// 준비물 확인 — 운영체제(Windows · macOS · Linux)에 맞는 설치 명령까지 알려 준다.
//
//   node doctor.mjs [--pw-root 폴더]
//
// 결과(JSON): items[] = { name, ok, found?, need, fix? } · os · canTest · canRecord · canBuild
// - Playwright MCP 는 스크립트가 확인할 수 없다 — Claude 가 자기 도구 목록(browser_run_code_unsafe)으로 확인한다
// - Node 가 없으면 이 스크립트도 못 돈다 — Claude 가 먼저 `node -v` 로 확인하고, 없으면 아래 NODE_FIX 를 안내한다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { findPlaywright, browserReady, RUNTIME } from './runtime.mjs'

const opt = {}
const rest = process.argv.slice(2)
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]

const OS = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux'
const has = (cmd, args = ['-version']) => { try { execFileSync(cmd, args, { stdio: 'ignore' }); return true } catch { return false } }
const linuxPm = () => (has('apt', ['--version']) ? 'apt' : has('dnf', ['--version']) ? 'dnf' : has('pacman', ['-V']) ? 'pacman' : 'apt')

const FIX = {
  node: {
    windows: 'winget install OpenJS.NodeJS.LTS   (또는 https://nodejs.org 에서 LTS 설치)',
    macos: 'brew install node   (Homebrew 가 없으면 먼저 https://brew.sh 의 한 줄 설치)',
    linux: { apt: 'sudo apt install -y nodejs npm   (버전이 18 보다 낮으면 https://nodejs.org 안내대로)', dnf: 'sudo dnf install -y nodejs', pacman: 'sudo pacman -S nodejs npm' },
  },
  ffmpeg: {
    windows: 'winget install Gyan.FFmpeg   (설치 후 터미널을 다시 열기)',
    macos: 'brew install ffmpeg   (Homebrew 가 없으면 먼저 https://brew.sh 의 한 줄 설치)',
    linux: { apt: 'sudo apt install -y ffmpeg', dnf: 'sudo dnf install -y ffmpeg   (RPM Fusion 저장소가 필요할 수 있음)', pacman: 'sudo pacman -S ffmpeg' },
  },
  font: {
    linux: { apt: 'sudo apt install -y fonts-noto-cjk', dnf: 'sudo dnf install -y google-noto-sans-cjk-fonts', pacman: 'sudo pacman -S noto-fonts-cjk' },
  },
  playwrightTest: `node <플러그인 폴더>/skills/visual-qa/scripts/runtime.mjs install   (전용 설치 → ${RUNTIME}, 프로젝트는 그대로 · 사용자에게 먼저 묻는다)   또는 프로젝트에 npm i -D @playwright/test`,
  browser: 'node <@playwright/test 폴더>/cli.js install chromium   (runtime.mjs install 이 같이 해 준다)',
  mcp: '이 플러그인에 같이 들어 있음 — Claude Code 를 다시 시작하고 /mcp 에서 확인   (그래도 없으면 claude mcp add playwright -- npx -y @playwright/mcp@latest --isolated)',
}
const pick = (f) => (typeof f === 'string' ? f : f[OS] && typeof f[OS] === 'object' ? f[OS][linuxPm()] : f[OS])

// ffmpeg 찾기 — PATH, 그다음 운영체제별 흔한 설치 위치 (build.mjs 와 같은 순서)
function findFfmpeg() {
  if (has('ffmpeg')) return 'ffmpeg'
  const cands = []
  if (OS === 'macos') cands.push('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg')
  if (OS === 'linux') cands.push('/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/snap/bin/ffmpeg')
  for (const c of cands) if (fs.existsSync(c)) return c
  if (OS === 'windows') {
    const root = path.join(os.homedir(), 'AppData/Local/Microsoft/WinGet/Packages')
    if (fs.existsSync(root)) {
      for (const pkg of fs.readdirSync(root).filter((d) => /ffmpeg/i.test(d))) {
        const stack = [path.join(root, pkg)]
        while (stack.length) {
          const d = stack.pop()
          for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const f = path.join(d, e.name)
            if (e.isDirectory()) stack.push(f)
            else if (e.name.toLowerCase() === 'ffmpeg.exe') return f
          }
        }
      }
    }
  }
  return null
}

function hasKoreanFont() {
  if (OS !== 'linux') return true // Windows 맑은 고딕 · macOS Apple SD Gothic Neo 는 기본으로 있다
  try { return /Noto Sans CJK|NanumGothic|Noto Sans KR/i.test(execFileSync('fc-list', [':lang=ko'], { encoding: 'utf8' })) } catch { return false }
}

const nodeMajor = Number(process.versions.node.split('.')[0])
const ff = findFfmpeg()
const pwF = findPlaywright({ pwRoot: opt['pw-root'] })
const pw = pwF ? pwF.path : null
const browser = pw ? browserReady(pw) : null
const font = hasKoreanFont()

const items = [
  { name: 'Node.js 18+', ok: nodeMajor >= 18, found: process.version, need: '스크립트 실행', fix: nodeMajor >= 18 ? undefined : pick(FIX.node) },
  { name: 'ffmpeg', ok: !!ff, found: ff || undefined, need: '영상 조립 (없으면 검사만 함)', fix: ff ? undefined : pick(FIX.ffmpeg) },
  { name: 'Playwright', ok: !!pw, found: pw ? `${pwF.from === 'project' ? '프로젝트' : pwF.from === 'runtime' ? '전용 설치' : '빌려 씀'} · ${pw}` : undefined, need: '검사 · 녹화 (없으면 MCP 로만 녹화)', fix: pw ? undefined : FIX.playwrightTest },
  ...(pw ? [{ name: 'Chromium', ok: !!browser, found: browser || undefined, need: '검사 · 녹화용 브라우저', fix: browser ? undefined : FIX.browser }] : []),
  ...(OS === 'linux' ? [{ name: '한글 글꼴', ok: font, need: '영상 자막 (없으면 네모로 깨짐)', fix: font ? undefined : pick(FIX.font) }] : []),
  { name: 'Playwright MCP', ok: null, need: '(선택) 화면을 직접 눌러 보며 장면 선택자 찾기 · Playwright 가 없을 때 녹화 — Claude 가 도구 목록(browser_run_code_unsafe)으로 확인', fix: FIX.mcp },
]

console.log(JSON.stringify({
  os: OS,
  items,
  canTest: !!pw && !!browser,
  canRecord: !!pw && !!browser,
  canBuild: !!ff && (OS !== 'linux' || font),
  nodeFix: pick(FIX.node),
}, null, 1))
