// 같은 장면을 「바뀌기 전」과 「지금」 두 번 녹화한 것을 장면별로 맞춰 좌우로 붙인다 — 기획자가 "뭐가 달라졌는지" 한눈에 본다.
//
//   1) 전 버전 서버를 따로 띄운다 (예: git worktree 로 develop 을 꺼내 다른 포트로)
//   2) node wrap.mjs <장면폴더> --tag before --base <전 주소>   → 실행 파일을 MCP 로 돌림
//      node wrap.mjs <장면폴더> --tag after  [--base <지금 주소>] → 실행 파일을 MCP 로 돌림
//   3) node compare.mjs <장면폴더> [--labels "develop,지금"] [--out 폴더] [--small on]
//
// - 장면은 「지금」 녹화의 순서를 따른다. 전 버전에 없는 장면은 왼쪽에 「이전엔 없던 장면」 판을 띄운다
// - 장면마다 두 쪽 길이를 맞춘다 (짧은 쪽은 마지막 화면을 멈춰 둔다). 전 버전이 멈춰서 오래 기다린 장면은 잘라낸다
// - 자막: 장면 이름 + 「전 ✅/❌ → 후 ✅/❌」. 끝 화면에 달라진 장면 목록
// - 달라진 곳: 장면 판정 순간의 두 화면을 픽셀로 비교해(diff.mjs) 달라진 자리에 분홍 테두리 (--diff off 로 끔). 판정이 같아도 화면이 다르면 「달라진 장면」
// - 빠른 녹화의 멈춤 표시(holds)는 그 화면을 늘려 붙인다 (holds.mjs)
// - 출력: --out (기본 바탕화면\qa) 에 <제목>_전후비교_<날짜>.mp4 하나
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { writePage } from './page.mjs'
import { heldFile, timeMap } from './holds.mjs'
import { diffBoxes, grayFrame } from './diff.mjs'
import { clipVideo, hasClip } from './frames.mjs'
import { cardFile as makeCard, introLines, outroLines, dot, emojiFont } from './cards.mjs'

const [dir, ...rest] = process.argv.slice(2)
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]
if (!dir) throw new Error('사용법: node compare.mjs <장면폴더> [--before 작업폴더] [--after 작업폴더] [--labels "전,후"] [--out 폴더] [--small on]')
const sceneDir = path.resolve(dir)
const scene = JSON.parse(fs.readFileSync(path.join(sceneDir, 'scene.json'), 'utf8'))
const feature = path.basename(sceneDir)
const root = path.join(os.tmpdir(), 'visual-qa', feature)
const B = path.resolve(opt.before || path.join(root, 'before'))
const A = path.resolve(opt.after || path.join(root, 'after'))
const work = path.join(root, 'compare')
fs.rmSync(work, { recursive: true, force: true })
fs.mkdirSync(work, { recursive: true })
// 결과 폴더: --out > 환경변수 VISUAL_QA_OUT > 실제 바탕화면\qa (OneDrive 로 옮겨진 바탕화면도 찾음) > ~/visual-qa
function desktopDir() {
  const home = os.homedir()
  const cands = []
  for (const od of [process.env.OneDrive, process.env.OneDriveCommercial, process.env.OneDriveConsumer].filter(Boolean)) {
    cands.push(path.join(od, 'Desktop'), path.join(od, '바탕 화면'))
  }
  cands.push(path.join(home, 'Desktop'), path.join(home, '바탕 화면'), path.join(home, '바탕화면'))
  // OneDrive 바탕화면이 있고 그쪽이 실제로 쓰이는 경우가 많아 먼저 본다
  return cands.find((d) => fs.existsSync(d)) || null
}
const outDir = path.resolve(opt.out || process.env.VISUAL_QA_OUT || (desktopDir() ? path.join(desktopDir(), 'qa') : path.join(os.homedir(), 'visual-qa')))
// 자막 글꼴 — scene.json 의 font 또는 --font, 없으면 운영체제 기본 한글 글꼴
const FONT = opt.font || scene.font || (process.platform === 'win32' ? 'Malgun Gothic' : process.platform === 'darwin' ? 'Apple SD Gothic Neo' : 'Noto Sans CJK KR')
const ASS_FILTER = process.platform === 'win32' ? "ass=burn.ass:fontsdir='C\\:/Windows/Fonts'" : 'ass=burn.ass'
const small = opt.small === 'on'
const title = scene.title || feature
const DIFF = opt.diff !== 'off' && scene.diff !== false
const [LB, LA] = (opt.labels || '바뀌기 전,지금').split(',').map((s) => s.trim())

const FFMPEG_FIX = process.platform === 'win32' ? 'winget install Gyan.FFmpeg (설치 후 터미널 다시 열기)' : process.platform === 'darwin' ? 'brew install ffmpeg (Homebrew 가 없으면 https://brew.sh)' : 'sudo apt install -y ffmpeg (또는 dnf · pacman)'
function findBin(name) {
  try { execFileSync(name, ['-version'], { stdio: 'ignore' }); return name } catch {}
  // macOS Homebrew · Linux 흔한 위치 (PATH 에 없을 때)
  for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/snap/bin']) { const f = path.join(d, name); if (process.platform !== 'win32' && fs.existsSync(f)) return f }
  const r = path.join(os.homedir(), 'AppData/Local/Microsoft/WinGet/Packages')
  if (fs.existsSync(r)) {
    for (const pkg of fs.readdirSync(r).filter((d) => /ffmpeg/i.test(d))) {
      const stack = [path.join(r, pkg)]
      while (stack.length) {
        const d = stack.pop()
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const f = path.join(d, e.name)
          if (e.isDirectory()) stack.push(f)
          else if (e.name.toLowerCase() === name + '.exe') return f
        }
      }
    }
  }
  throw new Error(`${name} 를 찾지 못했습니다 — ${FFMPEG_FIX}  (준비물 확인: node doctor.mjs)`)
}
const FF = findBin('ffmpeg')
const FP = findBin('ffprobe')
const run = (args) => execFileSync(FF, ['-y', '-loglevel', 'error', ...args], { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] })
const dur = (f) => parseFloat(execFileSync(FP, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim())
const strip = (s) => String(s).replace(/<[^>]+>/g, '')
const assTime = (t) => {
  const cs = Math.max(0, Math.round(t * 100)); const p = (n) => String(n).padStart(2, '0')
  return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`
}
const assEsc = (s) => strip(s).replace(/[{}]/g, '').replace(/\r?\n/g, ' ')

// 녹화 결과 읽기 — 클립별 영상 · 장면 시각 · 판정
function load(w) {
  const out = {}
  for (const c of scene.clips) {
    const st = path.join(w, c.name + '.storage.json')
    if (!hasClip(w, c.name) || !fs.existsSync(st)) continue
    const ls = (JSON.parse(fs.readFileSync(st, 'utf8')).origins || []).flatMap((o) => o.localStorage || [])
    const raw = ls.find((x) => x.name === '__e2e_result')?.value
    const m = raw ? JSON.parse(raw) : { R: [], marks: [], error: '결과를 찾지 못함' }
    // 빠른 녹화의 멈춤을 입힌 파일 · 늘린 시각 (holds.mjs)
    // 선명 모드면 사진 묶음으로 만든 영상 (frames.mjs)
    const video = heldFile(FF, clipVideo(FF, w, c.name, m), m.holds)
    const hm = timeMap(m.holds)
    const d = dur(video)
    const byId = Object.fromEntries((m.R || []).map((r) => [r.id, r]))
    const marks = m.marks || []
    // 판정 순간 (✅/❌ 자막이 뜬 때) — 그 화면으로 전 ↔ 후 차이를 잰다
    const verdicts = (m.caps || []).filter((x) => /^[✅❌]/.test(x.text)).map((x) => hm(x.at))
    const scenes = marks.map((x, i) => {
      const start = hm(x.at); const end = i + 1 < marks.length ? hm(marks[i + 1].at) : d
      const v = verdicts.find((t) => t >= start && t < end)
      return {
        id: x.id, text: strip(x.text), start, end, verdict: v === undefined ? null : v,
        pass: !!byId[x.id]?.pass, detail: strip(byId[x.id]?.detail || (m.error && !byId[x.id] ? '도중 멈춤' : '')),
      }
    })
    out[c.name] = { webm: video, d, scenes, error: m.error, vw: m.vw, vh: m.vh, dpr: m.dpr || 1 }
  }
  return out
}
const before = load(B)
const after = load(A)
if (!Object.keys(after).length) throw new Error('「지금」 녹화가 없습니다 — wrap.mjs --tag after 로 찍어 주세요: ' + A)
if (!Object.keys(before).length) throw new Error('「바뀌기 전」 녹화가 없습니다 — wrap.mjs --tag before --base <전 주소> 로 찍어 주세요: ' + B)

// 화면: 1920x1080 (작게: 1280x720) — 위 이름표, 가운데 두 화면, 아래 자막
const FW = small ? 1280 : 1920
const FH = small ? 720 : 1080
const HEAD = Math.round(FH * 0.09)
const FOOT = Math.round(FH * 0.14)
const PW = FW / 2
const PH = FH - HEAD - FOOT
const GAP = Math.round(FW * 0.008)
const BG = '0x0f172a'
const CRF = small ? '28' : '20'
const enc = ['-r', '25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', CRF, '-an']
const CARD = 3
// 달라진 곳 테두리 (분홍 — 확인 강조의 주황과 구분) — 판정 순간(from 초)부터 장면 끝까지
// 테두리는 원본 영상에 그린다 — 좌표는 화면(CSS px) 기준이라 선명 모드(2배 해상도) 영상이면 k 배
const boxF = (boxes, from, th, k = 1) => boxes.map((q) => `drawbox=x=${q.x * k}:y=${q.y * k}:w=${q.w * k}:h=${q.h * k}:color=0xec4899@0.95:t=${th}:enable='gte(t,${Math.max(0, from).toFixed(2)})',`).join('')
const panel = (inp, L, out, pre = '') =>
  `[${inp}:v]${pre}fps=25,scale=${PW - GAP * 2}:${PH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${PW}:${PH}:(ow-iw)/2:(oh-ih)/2:color=${BG},setsar=1,tpad=stop_mode=clone:stop_duration=${L.toFixed(2)},trim=duration=${L.toFixed(2)},setpts=PTS-STARTPTS[${out}]`

const parts = []; const rows = []; const ass = []
const cardFile = (f) => makeCard(FF, run, enc, f, FW, FH, CARD) // 시작 · 끝 화면 배경 (cards.mjs)
parts.push(cardFile('intro.mp4'))
let t = CARD
let n = 0
for (const c of scene.clips) {
  const a = after[c.name]
  if (!a) continue
  const b = before[c.name]
  for (const s of a.scenes) {
    const bs = b?.scenes.find((x) => x.id === s.id)
    const la = s.end - s.start
    // 전 버전이 요소를 못 찾아 오래 기다렸으면(❌) 그 부분은 잘라낸다
    const lb = bs ? (bs.pass ? bs.end - bs.start : Math.min(bs.end - bs.start, la + 2)) : 0
    const L = Math.max(la, lb, 2)
    const f = `seg${++n}.mp4`
    // 판정 순간의 두 화면을 비교해 달라진 곳을 찾는다 (크기 · 화질이 같은 녹화끼리만 — 휴대폰 ↔ 데스크톱, 보통 ↔ 선명 모드는 글자 테두리까지 달라 보여 비교하지 않음)
    let diff = null
    if (bs && DIFF && a.vw && a.vw === b.vw && a.vh === b.vh && a.dpr === b.dpr) {
      const ta = s.verdict ?? s.end - 0.2, tb = bs.verdict ?? bs.end - 0.2
      const dw = Math.round(a.vw / 2), dh = Math.round(a.vh / 2) // 반 크기로 재고, 좌표는 두 배
      try {
        const r = diffBoxes(grayFrame(FF, a.webm, ta, dw, dh), grayFrame(FF, b.webm, tb, dw, dh), dw, dh)
        diff = { ...r, boxes: r.boxes.map((q) => ({ x: q.x * 2, y: q.y * 2, w: q.w * 2, h: q.h * 2 })), ta: ta - s.start, tb: tb - bs.start }
      } catch { diff = null }
    }
    const th = Math.max(3, Math.round((a.vw || 1280) / 300))
    const preA = diff?.boxes.length ? boxF(diff.boxes, diff.ta, th * a.dpr, a.dpr) : ''
    const preB = diff?.boxes.length ? boxF(diff.boxes, diff.tb, th * b.dpr, b.dpr) : ''
    const args = ['-ss', s.start.toFixed(2), '-t', la.toFixed(2), '-i', a.webm]
    if (bs) args.push('-ss', bs.start.toFixed(2), '-t', lb.toFixed(2), '-i', b.webm)
    else args.push('-f', 'lavfi', '-t', L.toFixed(2), '-i', `color=c=0x1e293b:s=${PW}x${PH}:r=25`)
    const fc = [panel(0, L, 'a', preA), panel(1, L, 'b', bs ? preB : ''), `[b][a]hstack=inputs=2,pad=${FW}:${FH}:0:${HEAD}:color=${BG}[v]`].join(';')
    run([...args, '-filter_complex', fc, '-map', '[v]', ...enc, f])
    parts.push(f)
    rows.push({ id: s.id, text: s.text, start: t, end: t + L, after: s, before: bs || null, spots: diff ? (diff.whole ? 'whole' : diff.boxes.length) : null })
    t += L
  }
}
parts.push(cardFile('outro.mp4'))
const total = t + CARD
fs.writeFileSync(path.join(work, 'list.txt'), parts.map((p) => `file '${p}'\n`).join(''), 'utf8')
run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'joined.mp4'])

// 글자 (ASS) — 색은 &HBBGGRR&
const C = { white: '&HFFFFFF&', dim: '&HCBD5E1&', yellow: '&H24BFFB&', green: '&H8BE0A6&', red: '&H6B6BF8&', blue: '&HF5A57C&' }
// 판정 표시 — 이모지(✅ ❌)는 글꼴에 따라 빈 네모로 나와서 색 점 + 글자로 (cards.mjs)
const mark = (x) => (x === null ? `{\\c${C.dim}}없음` : `${dot(x.pass)} ${x.pass ? '통과' : '실패'}`)
const spotText = (r) => (r.spots === 'whole' ? '화면 전체가 다름' : r.spots ? `화면 ${r.spots}곳 다름` : '')
const changed = rows.filter((r) => !r.before || r.before.pass !== r.after.pass || r.spots)
const fs1 = Math.round(FH * 0.034)
const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
const dlg = (st, en, style, text) => ass.push(`Dialogue: 0,${assTime(st)},${assTime(en)},${style},,0,0,0,,${emojiFont(text, FONT)}`)
for (const text of introLines(FW, FH, { kicker: `전후 비교 · ${LB} ↔ ${LA}`, title, sub: `${day}  ·  장면 ${rows.length}개` })) dlg(0, CARD, 'Title', text)
for (const r of rows) {
  dlg(r.start, r.end, 'LabelL', `${assEsc(LB)}  ${mark(r.before)}`)
  dlg(r.start, r.end, 'LabelR', `${assEsc(LA)}  ${mark(r.after)}`)
  if (!r.before) dlg(r.start, r.end, 'Empty', '이전엔 없던 장면')
  const diff = !r.before ? `{\\c${C.blue}}새 장면` : r.before.pass !== r.after.pass ? `{\\c${C.yellow}}판정 달라짐${r.spots ? ' · ' + spotText(r) : ''}` : r.spots ? `{\\c${C.yellow}}${spotText(r)}` : `{\\c${C.dim}}같음`
  const det = r.after.detail ? `{\\c${C.dim}} · ${assEsc(r.after.detail)}` : ''
  dlg(r.start, r.end, 'Cap', `{\\c${C.yellow}}${r.id}{\\c${C.white}} · ${assEsc(r.text)}\\N{\\fs${Math.round(fs1 * 0.8)}}${diff}${det}`)
}
const nowFail = rows.filter((r) => !r.after.pass)
// 끝 화면: 달라진 장면 수 + 장면별 「전 → 지금」 (달라진 게 없으면 모든 장면을 「같음」으로)
const pt = (x) => (x ? (x.pass ? '통과' : '실패') : '없음')
for (const text of outroLines(FW, FH, {
  head: changed.length ? `달라진 장면 ${changed.length}개` : '달라진 장면 없음', ok: !nowFail.length,
  sub: `지금 ${rows.length - nowFail.length} / ${rows.length} 통과${changed.length ? '' : ' · 판정도 화면도 같음'}`,
  items: (changed.length ? changed : rows).map((r) => ({ pass: r.after.pass, id: r.id, text: r.text,
    note: changed.length ? [r.before ? `${pt(r.before)} → ${pt(r.after)}` : '새 장면', spotText(r)].filter(Boolean).join(' · ') : '같음' })),
})) dlg(t, total, 'Title', text)

const head = [
  '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${FW}`, `PlayResY: ${FH}`, 'WrapStyle: 0', '',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  `Style: Title,${FONT},${Math.round(FH * 0.06)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,5,80,80,0,1`,
  `Style: Outro,${FONT},${Math.round(FH * 0.03)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,5,120,120,0,1`,
  // 이름표: 위 띠 왼쪽 반 · 오른쪽 반 가운데 (Alignment 8 = 위 가운데, 여백으로 반쪽에 놓는다)
  `Style: LabelL,${FONT},${Math.round(HEAD * 0.42)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,8,0,${PW},${Math.round(HEAD * 0.22)},1`,
  `Style: LabelR,${FONT},${Math.round(HEAD * 0.42)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,8,${PW},0,${Math.round(HEAD * 0.22)},1`,
  `Style: Empty,${FONT},${Math.round(FH * 0.035)},&H00CBD5E1,&H00CBD5E1,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,4,${Math.round(PW * 0.25)},0,0,1`,
  `Style: Cap,${FONT},${fs1},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,2,60,60,${Math.round(FOOT * 0.16)},1`,
  '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
]
fs.writeFileSync(path.join(work, 'burn.ass'), [...head, ...ass].join('\n') + '\n', 'utf8')
let chap = `;FFMETADATA1\ntitle=${title} 전후 비교\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=${CARD * 1000}\ntitle=시작\n`
for (const r of rows) chap += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(r.start * 1000)}\nEND=${Math.round(r.end * 1000)}\ntitle=${r.id} ${r.text}\n`
chap += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(t * 1000)}\nEND=${Math.round(total * 1000)}\ntitle=달라진 장면 ${changed.length}개\n`
fs.writeFileSync(path.join(work, 'chapters.txt'), chap, 'utf8')
run(['-i', 'joined.mp4', '-i', 'chapters.txt', '-map', '0:v', '-map_metadata', '1', '-map_chapters', '1',
  '-vf', ASS_FILTER, '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'compare.mp4'])

const name = `${title.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_')}_전후비교_${day}${small ? '_small' : ''}`
fs.mkdirSync(outDir, { recursive: true })
const out = path.join(outDir, name + '.mp4')
fs.copyFileSync(path.join(work, 'compare.mp4'), out)
// 보기 페이지(html)는 원할 때만 — --page on 또는 scene.json "page": true
const page = (opt.page ? opt.page === 'on' : scene.page === true) ? writePage({ dir: outDir, name, video: name + '.mp4', title, day, kind: 'compare', labels: [LB, LA], total,
  rows: rows.map((r) => ({ id: r.id, text: r.text, start: r.start, pass: r.after.pass, detail: [spotText(r), r.after.detail].filter(Boolean).join(' · '), before: r.before, isNew: !r.before, changedScreen: !!r.spots })) }) : undefined
console.log(JSON.stringify({
  mp4: out, page, mb: +(fs.statSync(out).size / 1e6).toFixed(1), seconds: Math.round(total), scenes: rows.length,
  changed: changed.map((r) => `${r.id} ${r.before ? (r.before.pass ? '✅' : '❌') : '없음'} → ${r.after.pass ? '✅' : '❌'}${r.spots ? ' · ' + spotText(r) : ''}`),
  nowFailed: nowFail.map((r) => r.id), chapters: path.join(work, 'chapters.txt'),
  ...(Object.keys(after).some((k) => before[k] && before[k].dpr !== after[k].dpr) ? { warning: '바뀌기 전 · 지금 중 한쪽만 선명 모드로 찍혀 「달라진 곳」 비교를 건너뜀 — 둘 다 같은 모드로 찍어 주세요' } : {}),
}, null, 1))
