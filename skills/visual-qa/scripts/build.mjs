// 녹화한 클립을 이어 붙여 MP4 하나를 만든다 — 시작 화면 · 장면 자막(글꼴로 선명하게) · 끝 요약 · 장(chapter).
//
//   node build.mjs <장면폴더> [--work 작업폴더] [--out 폴더] [--small on] [--zoom off] [--zoom-max 2.2] [--speed 1.5] [--page on]
//
// - 클립 순서 · 제목은 장면폴더의 scene.json 에서 읽는다
// - 결과(판정 · 자막 시각)는 wrap.mjs 가 남긴 <clip>.storage.json 에서 꺼낸다
// - 출력: --out (기본 바탕화면\qa) 에 <제목>_E2E_영상_<날짜>.mp4 하나. ❌ 장면이 있으면 그 순간 사진(png)도 같이 넣는다
// - --small on: 1280 폭 · 낮은 화질 (메신저용, 용량 약 1/3)
// - 배속: 기본 1.5배 (--speed · scene.json "speed", 1 이면 그대로). 자막 · 장 시각도 같이 맞춘다
// - 확대: 장면의 look() 자리로 부드럽게 키웠다가 돌아온다 (zoom.mjs). --zoom off · scene.json "zoom": false 로 끈다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { writePage } from './page.mjs'
import { zoomFilter, zoomPlan } from './zoom.mjs'
import { holdFilter, timeMap } from './holds.mjs'
import { clipVideo, hasClip } from './frames.mjs'
import { cardFile, introLines, outroLines, emojiToDot, emojiFont } from './cards.mjs'

const [dir, ...rest] = process.argv.slice(2)
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]
if (!dir) throw new Error('사용법: node build.mjs <장면폴더> [--work 작업폴더] [--out 폴더] [--small on]')
const sceneDir = path.resolve(dir)
const scene = JSON.parse(fs.readFileSync(path.join(sceneDir, 'scene.json'), 'utf8'))
const feature = path.basename(sceneDir)
const work = path.resolve(opt.work || path.join(os.tmpdir(), 'visual-qa', feature))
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
// 확대 — look() 한 곳을 영상에서 키운다. --zoom off 또는 scene.json "zoom": false 면 끈다, "zoomMax" 로 최대 배율 (기본 2.2)
const ZOOM = opt.zoom !== 'off' && scene.zoom !== false
const ZOOM_MAX = Number(opt['zoom-max'] || scene.zoomMax || 2.2)
// 배속 — 녹화는 보는 사람이 따라오게 일부러 느리게 찍으니 영상은 빠르게 (기본 1.5배). --speed 1 · scene.json "speed": 1 이면 그대로
const SPEED = Math.min(4, Math.max(0.5, Number(opt.speed || scene.speed || 1.5)))
const atS = (t) => t / SPEED // 녹화 시각 → 배속 영상 시각

const FFMPEG_FIX = process.platform === 'win32' ? 'winget install Gyan.FFmpeg (설치 후 터미널 다시 열기)' : process.platform === 'darwin' ? 'brew install ffmpeg (Homebrew 가 없으면 https://brew.sh)' : 'sudo apt install -y ffmpeg (또는 dnf · pacman)'
function findBin(name) {
  try { execFileSync(name, ['-version'], { stdio: 'ignore' }); return name } catch {}
  // macOS Homebrew · Linux 흔한 위치 (PATH 에 없을 때)
  for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/snap/bin']) { const f = path.join(d, name); if (process.platform !== 'win32' && fs.existsSync(f)) return f }
  const root = path.join(os.homedir(), 'AppData/Local/Microsoft/WinGet/Packages')
  if (fs.existsSync(root)) {
    for (const pkg of fs.readdirSync(root).filter((d) => /ffmpeg/i.test(d))) {
      const stack = [path.join(root, pkg)]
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
const probe = (args) => execFileSync(FP, ['-v', 'error', ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
const dur = (f) => parseFloat(probe(['-show_entries', 'format=duration', '-of', 'csv=p=0', f]))
const strip = (s) => String(s).replace(/<[^>]+>/g, '')
const srtTime = (t) => {
  const ms = Math.round(t * 1000); const p = (n, l = 2) => String(n).padStart(l, '0')
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`
}
const assTime = (t) => {
  const cs = Math.max(0, Math.round(t * 100)); const p = (n) => String(n).padStart(2, '0')
  return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`
}

// 1) 클립 결과 꺼내기 (storage.json → 판정 · 자막 시각)
const clips = scene.clips.map((c) => c.name).filter((n) => hasClip(work, n))
if (!clips.length) throw new Error('녹화된 클립이 없습니다 — wrap.mjs 로 만든 실행 파일을 먼저 돌려 주세요: ' + work)
const meta = {}
for (const c of clips) {
  const st = JSON.parse(fs.readFileSync(path.join(work, c + '.storage.json'), 'utf8'))
  const ls = (st.origins || []).flatMap((o) => o.localStorage || [])
  const raw = ls.find((x) => x.name === '__e2e_result')?.value
  meta[c] = raw ? JSON.parse(raw) : { R: [], marks: [], caps: [], error: '결과를 찾지 못함', shots: [] }
  fs.writeFileSync(path.join(work, c + '.json'), JSON.stringify(meta[c], null, 1), 'utf8')
}
// 클립 영상 — 보통은 <clip>.webm, 선명 모드면 2배 해상도 사진 묶음으로 만든 영상 (frames.mjs)
const video = Object.fromEntries(clips.map((c) => [c, clipVideo(FF, work, c, meta[c])]))

// 2) 크기 — 첫 클립 비율로 1920(작게: 1280) 폭. 다른 크기의 클립(휴대폰)은 가운데에 놓는다
const [W0, H0] = probe(['-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', video[clips[0]]]).split(',').map(Number)
const LONG = small ? 1280 : 1920
const even = (n) => Math.ceil(n / 2) * 2
const TW = W0 >= H0 ? LONG : even(W0 * LONG / H0)
const TH = W0 >= H0 ? even(H0 * LONG / W0) : LONG
const CRF = small ? '28' : '18'
const enc = ['-r', '25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', CRF, '-an']
const BG = '0x0f172a'
const CARD = 3 // 시작 · 끝 화면 길이(초)

// 3) 시작 화면 + 클립 + 끝 화면을 같은 형식으로
const parts = []; const scenes = []; const caps = []; const titles = []
const card = (file) => cardFile(FF, run, enc, file, TW, TH, CARD)
parts.push(card('intro.mp4'))
let offset = CARD
let zoomCount = 0
for (const c of clips) {
  const mp4 = c + '.mp4'
  const m = meta[c]
  // 이 클립 크기 → 결과 틀 안에 맞춘 크기 (휴대폰 클립은 가운데에, 둘레는 배경색)
  const [vw, vh] = m.vw && m.vh ? [m.vw, m.vh] : probe(['-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', video[c]]).split(',').map(Number)
  const sf = Math.min(TW / vw, TH / vh)
  const fw = Math.floor((vw * sf) / 2) * 2, fh = Math.floor((vh * sf) / 2) * 2
  // 빠른 녹화의 멈춤 표시 → 그 순간 화면을 늘린다 (holds.mjs). 모든 시각은 늘린 영상 기준(hm)으로 옮긴다
  const hm = timeMap(m.holds)
  const plan = ZOOM ? zoomPlan((m.zooms || []).map((z) => ({ ...z, at: hm(z.at) })), vw, vh, { max: ZOOM_MAX }) : []
  const fit = zoomFilter(plan, vw, vh, fw, fh) || `scale=${fw}:${fh}:flags=lanczos`
  zoomCount += plan.length
  // 멈춤 → 확대(늘린 시각 기준) → 배속 (setpts) — 자막 · 장 시각도 atS(hm()) 로 같이 옮긴다
  run(['-i', video[c], '-vf', `${holdFilter(m.holds)},${fit},pad=${TW}:${TH}:(ow-iw)/2:(oh-ih)/2:color=${BG},setsar=1${SPEED !== 1 ? `,setpts=PTS/${SPEED},fps=25` : ''}`, ...enc, mp4])
  const d = dur(path.join(work, mp4))
  const at = (t) => atS(hm(t))
  const cs = m.caps || []
  cs.forEach((x, i) => caps.push({ start: offset + at(x.at), end: offset + (i + 1 < cs.length ? at(cs[i + 1].at) : d), html: x.text }))
  const byId = Object.fromEntries((m.R || []).map((r) => [r.id, r]))
  const marks = m.marks || []
  marks.forEach((x, i) => {
    const r = byId[x.id] || { pass: false, detail: m.error ? '도중 멈춤: ' + m.error.slice(0, 60) : '판정 없음' }
    scenes.push({ id: x.id, text: strip(x.text), start: offset + at(x.at), end: offset + (i + 1 < marks.length ? at(marks[i + 1].at) : d), pass: !!r.pass, detail: strip(r.detail || ''), layout: r.layout || [] })
  })
  if (m.error && !marks.length) scenes.push({ id: c, text: '클립 도중 멈춤', start: offset, end: offset + d, pass: false, detail: m.error.slice(0, 80) })
  parts.push(mp4); offset += d
}
parts.push(card('outro.mp4'))
const total = offset + CARD
const passN = scenes.filter((s) => s.pass).length
const failed = scenes.filter((s) => !s.pass)
const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
// 시작 화면: 종류 · 제목 · 날짜 / 끝 화면: 큰 결과 + 장면별 한 줄 (cards.mjs)
for (const text of introLines(TW, TH, { kicker: '화면 검증 · E2E', title, sub: `${day}  ·  장면 ${scenes.length}개` })) titles.push({ start: 0, end: CARD, text })
for (const text of outroLines(TW, TH, {
  head: `${passN} / ${scenes.length} 통과`, ok: !failed.length,
  sub: failed.length ? `실패한 장면 ${failed.length}개 — ${failed.map((s) => s.id).join(' · ')}` : `${title} · 모든 장면 통과${scenes.some((s) => s.layout && s.layout.length) ? ` · 화면 문제 ${scenes.reduce((n, s) => n + (s.layout || []).length, 0)}곳` : ''}`,
  items: scenes.map((s) => ({ pass: s.pass, warn: !!(s.layout && s.layout.length), id: s.id, text: s.text, note: s.pass ? (s.layout && s.layout.length ? '화면 문제 · ' + [...new Set(s.layout.map((x) => x.kind))].join(' · ') : '') : s.detail })),
})) titles.push({ start: offset, end: total, text })

// 4) 이어 붙이기
fs.writeFileSync(path.join(work, 'list.txt'), parts.map((p) => `file '${p}'\n`).join(''), 'utf8')
run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'joined.mp4'])

// 5) 자막(ASS, 화면에 입힘) · 끌 수 있는 자막 트랙(SRT) · 장
const YELLOW = '{\\c&H24BFFB&}'; const WHITE = '{\\c&HFFFFFF&}'
const assText = (html) => String(html).replace(/<b style="color:#fbbf24">(.*?)<\/b>/g, (_, t) => YELLOW + t + WHITE).replace(/<[^>]+>/g, '').replace(/\r?\n/g, ' ')
const capText = (html) => emojiToDot(assText(html)) // ✅ ❌ 는 글꼴에 따라 빈 네모로 나와서 색 점으로
const fsz = Math.round(TH * 0.036)
const ass = [
  '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${TW}`, `PlayResY: ${TH}`, 'WrapStyle: 0', '',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  `Style: Cap,${FONT},${fsz},&H00FFFFFF,&H00FFFFFF,&H00271A12,&H00271A12,1,0,0,0,100,100,0,0,3,${Math.round(fsz * 0.45)},0,2,80,80,${Math.round(TH * 0.035)},1`,
  `Style: Title,${FONT},${Math.round(TH * 0.06)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,5,80,80,0,1`,
  '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ...titles.map((t) => `Dialogue: 0,${assTime(t.start)},${assTime(t.end)},Title,,0,0,0,,${emojiFont(t.text, FONT)}`),
  ...caps.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Cap,,0,0,0,,${emojiFont(capText(c.html), FONT)}`),
]
fs.writeFileSync(path.join(work, 'burn.ass'), ass.join('\n') + '\n', 'utf8')
fs.writeFileSync(path.join(work, 'demo.srt'), scenes.map((s, i) => `${i + 1}\n${srtTime(s.start)} --> ${srtTime(s.end)}\n${s.id} ${s.pass ? '✅' : '❌'} ${s.text}\n`).join('\n'), 'utf8')
let chap = `;FFMETADATA1\ntitle=${title} E2E\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=${Math.round((scenes[0]?.start ?? CARD) * 1000)}\ntitle=시작\n`
for (const s of scenes) chap += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(s.start * 1000)}\nEND=${Math.round(s.end * 1000)}\ntitle=${s.id} ${s.text}\n`
chap += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(offset * 1000)}\nEND=${Math.round(total * 1000)}\ntitle=결과 ${passN}/${scenes.length}\n`
fs.writeFileSync(path.join(work, 'chapters.txt'), chap, 'utf8')
run(['-i', 'joined.mp4', '-i', 'demo.srt', '-i', 'chapters.txt', '-map', '0:v', '-map', '1:s', '-map_metadata', '2', '-map_chapters', '2',
  '-vf', ASS_FILTER, '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-pix_fmt', 'yuv420p',
  '-c:s', 'mov_text', '-metadata:s:s:0', 'language=kor', '-movflags', '+faststart', 'demo.mp4'])

// 6) 내보내기 — mp4 하나 (+ ❌ 사진)
const name = `${title.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_')}_E2E_영상_${day}${small ? '_small' : ''}`
fs.mkdirSync(outDir, { recursive: true })
fs.copyFileSync(path.join(work, 'demo.mp4'), path.join(outDir, name + '.mp4'))
const shots = clips.flatMap((c) => meta[c].shots || []).filter((f) => fs.existsSync(path.join(work, f)))
for (const f of shots) fs.copyFileSync(path.join(work, f), path.join(outDir, `${name}_${f}`))
// 보기 페이지 — 영상 + 장면 목록(누르면 이동) + 판정 · 확인한 값 · ❌ 사진
// 보기 페이지(html)는 원할 때만 — --page on 또는 scene.json "page": true
const page = (opt.page ? opt.page === 'on' : scene.page === true) ? writePage({ dir: outDir, name, video: name + '.mp4', title, day, rows: scenes, total, shots: shots.map((f) => `${name}_${f}`) }) : undefined

console.log(JSON.stringify({
  mp4: path.join(outDir, name + '.mp4'), page, mb: +(fs.statSync(path.join(outDir, name + '.mp4')).size / 1e6).toFixed(1),
  seconds: Math.round(total), scenes: scenes.length, passed: passN, failed: failed.map((s) => s.id), zooms: zoomCount, speed: SPEED,
  short: scenes.filter((s) => s.end - s.start < 2).map((s) => s.id), failShots: shots.map((f) => `${name}_${f}`),
  layout: scenes.flatMap((s) => (s.layout || []).map((x) => `${s.id}: ${x.kind} · ${x.where} · ${x.detail}`)),
  errors: clips.filter((c) => meta[c].error).map((c) => `${c}: ${meta[c].error.slice(0, 120)}`),
}, null, 1))
