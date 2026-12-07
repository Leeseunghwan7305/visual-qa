// 장면 고치기 — 화면 문구 · 버튼 이름이 바뀌어 장면이 요소를 못 찾을 때, 바뀐 이름을 찾아 장면 고침을 제안한다.
//
//   node repair.mjs <장면폴더>                 ← 마지막 check.mjs 결과로 제안만
//   node repair.mjs <장면폴더> --run on        ← check.mjs 를 먼저 돌리고 제안
//   node repair.mjs <장면폴더> --apply on      ← 제안대로 clipN.body.js 를 고친다 (사용자가 제안을 보고 승인한 뒤에만)
//
// - check.mjs 가 실패한 장면마다 남긴 「못 찾은 요소」(getByText('기간 줄여서 빨리 끝내기') …)와 그 순간 화면 구조(접근성 트리)를
//   비교해, 같은 종류(버튼은 버튼, 입력칸은 입력칸) 중 글자가 가장 닮은 것을 고른다 → getByText('기간 줄이기')
// - 고치는 건 장면 파일 속 따옴표 안 글자만 (선택 방법 · 동작은 그대로)
// - 요소는 찾았는데 판정(done)이 실패한 장면은 고치지 않는다 — 값이 달라진 것(진짜 버그일 수도)이라 사람이 본다
// - 결과: { fixes: [{ clip, scene, file, line, old, new, score, also }], skipped: [{ scene, why }] }
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const MIN = 0.4 // 이보다 덜 닮으면 제안하지 않는다

// ── 글자 닮은 정도 (0~1) — 띄어쓰기 · 기호는 빼고, 공통 글자 순서(LCS) + 두 글자 묶음(bigram) ──
const norm = (s) => String(s).toLowerCase().replace(/[\s·.,:;!?'"()[\]{}<>~\-_/|…]+/g, '')
function lcs(a, b) {
  const dp = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    let prev = 0
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1])
      prev = tmp
    }
  }
  return dp[b.length]
}
const grams = (s) => { const g = []; for (let i = 0; i < s.length - 1; i++) g.push(s.slice(i, i + 2)); return g }
export function similar(x, y) {
  const a = norm(x); const b = norm(y)
  if (!a || !b) return 0
  if (a === b) return 1
  if (Math.min(a.length, b.length) < 2) return 0
  const ga = grams(a); const gb = grams(b); const pool = [...gb]
  let common = 0
  for (const g of ga) { const i = pool.indexOf(g); if (i >= 0) { common++; pool.splice(i, 1) } }
  const dice = ga.length + gb.length ? (2 * common) / (ga.length + gb.length) : 0
  // 옛 글이 얼마나 남았나(cov) · 새 글이 얼마나 옛 글인가(prec) — 둘 다 봐야 「키워드」가 긴 문장의 짝이 되지 않는다
  const l = lcs(a, b); const cov = l / a.length; const prec = l / b.length
  const f = cov + prec ? (2 * cov * prec) / (cov + prec) : 0
  return 0.4 * dice + 0.6 * f
}

// ── 못 찾은 요소 설명 → { method, role, name } ──  getByRole('button', { name: '저장' }) · getByText('x').first()
const unq = (s) => s.replace(/\\(.)/g, '$1')
export function parseLocator(desc) {
  const all = [...String(desc).matchAll(/getBy(Role|Text|Label|Placeholder|TestId|Title|AltText)\(\s*'((?:[^'\\]|\\.)*)'\s*(?:,\s*\{([^}]*)\})?\s*\)/g)]
  const m = all.pop()
  if (!m) return null
  const method = 'getBy' + m[1]
  if (m[1] === 'Role') {
    const name = (m[3] || '').match(/name:\s*'((?:[^'\\]|\\.)*)'/)
    if (name) return { method, role: unq(m[2]), name: unq(name[1]) }
    // 정규식 이름 — getByRole('heading', { name: /어디까지 왔는지/ })
    const re = (m[3] || '').match(/name:\s*(\/(?:[^/\\\n]|\\.)+\/[a-z]*)/)
    return re ? { method, role: unq(m[2]), name: re[1].replace(/^\/|\/[a-z]*$/g, ''), literal: re[1] } : null
  }
  return { method, name: unq(m[2]) }
}

// ── 접근성 트리(ariaSnapshot) → [{ role, label }] ──  - button "기간 줄이기" · - paragraph: 찾은 글 5 · - text: 키워드
export function parseSnapshot(snap) {
  const out = []
  for (const line of String(snap || '').split('\n')) {
    const m = line.match(/^\s*-\s+([a-z]+)(?:\s+"((?:[^"\\]|\\.)*)")?(?:\s*\[[^\]]*\])*\s*(?::\s*(.*))?$/)
    if (!m) continue
    const [, role, name, text] = m
    const t = text && !/^\s*$/.test(text) ? text.replace(/^"(.*)"$/, '$1') : ''
    if (name) out.push({ role, label: unq(name) })
    if (t) out.push({ role: name ? role + '-text' : role, label: unq(t) })
  }
  return out
}

const FIELD = ['textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'spinbutton', 'slider', 'switch', 'listbox']
// 이 선택 방법으로 고를 수 있는 후보만, 닮은 순서로
export function rank(loc, cands) {
  const pool = cands.filter((c) => {
    if (loc.method === 'getByRole') return true
    if (loc.method === 'getByLabel' || loc.method === 'getByPlaceholder') return FIELD.includes(c.role)
    return true // getByText · getByTitle · getByAltText: 보이는 글이면 무엇이든
  })
  const seen = new Set()
  return pool
    .map((c) => {
      let score = similar(loc.name, c.label)
      if (loc.method === 'getByRole' && c.role !== loc.role) score -= 0.15 // 종류가 다르면 덜 믿는다 (버튼 → 링크 등)
      return { ...c, score: Math.round(score * 100) / 100 }
    })
    .filter((c) => c.score >= MIN && norm(c.label) !== norm(loc.name) && !seen.has(c.label) && seen.add(c.label))
    .sort((a, b) => b.score - a.score)
}

// 장면 파일 속 따옴표 글자 '…' / "…" 의 줄 번호들
const quoted = (s) => [`'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`, `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`]
function linesOf(body, name) {
  const [a, b] = quoted(name)
  return body.split('\n').flatMap((l, i) => (l.includes(a) || l.includes(b) ? [i + 1] : []))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, ...rest] = process.argv.slice(2)
  if (!dir) throw new Error('사용법: node repair.mjs <장면폴더> [--run on] [--apply on]')
  const opt = {}
  for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]
  const sceneDir = path.resolve(dir)
  const feature = path.basename(sceneDir)
  const here = path.dirname(fileURLToPath(import.meta.url))
  if (opt.run === 'on') {
    const pass = ['base', 'only', 'pw-root'].flatMap((k) => (opt[k] ? ['--' + k, opt[k]] : []))
    spawnSync(process.execPath, [path.join(here, 'check.mjs'), dir, ...pass], { stdio: ['ignore', 'ignore', 'inherit'] })
  }
  const resultsFile = path.join(os.tmpdir(), 'visual-qa', feature, 'test', 'results.json')
  if (!fs.existsSync(resultsFile)) { console.error('검사 결과가 없습니다 — 먼저 node check.mjs ' + dir + ' (또는 --run on)'); process.exit(1) }
  const results = JSON.parse(fs.readFileSync(resultsFile, 'utf8'))

  const fixes = []
  const skipped = []
  for (const c of results) {
    const file = path.join(sceneDir, c.clip + '.body.js')
    const body = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    for (const s of c.scenes) {
      if (s.pass) continue
      if (!s.missing || !s.missing.length) { skipped.push({ scene: s.id, why: `요소는 찾았는데 판정이 실패 — 값이 달라졌거나 진짜 버그 (${s.detail})` }); continue }
      const cands = parseSnapshot(s.snap)
      for (const desc of s.missing) {
        const loc = parseLocator(desc)
        if (!loc) { skipped.push({ scene: s.id, why: `이 선택 방법은 고칠 수 없음: ${desc}` }); continue }
        if (loc.method === 'getByTestId') { skipped.push({ scene: s.id, why: `test id 는 화면 구조에 안 보여 고칠 수 없음: ${desc}` }); continue }
        const lines = loc.literal ? body.split('\n').flatMap((l, i) => (l.includes(loc.literal) ? [i + 1] : [])) : linesOf(body, loc.name)
        if (!lines.length) { skipped.push({ scene: s.id, why: `장면 파일에서 '${loc.name}' 을 찾지 못함 (helpers.js 쪽일 수 있음)` }); continue }
        let ranked = rank(loc, cands)
        // 닮은 글이 없어도 화면에 그 종류(heading 등)가 딱 하나면 낮은 점수로 제안한다 — 문구를 통째로 바꾼 제목
        if (!ranked.length && loc.role) {
          const same = cands.filter((x) => x.role === loc.role)
          if (same.length === 1) ranked = [{ ...same[0], score: 0.3, guess: `화면의 유일한 ${loc.role}` }]
        }
        if (!ranked.length) { skipped.push({ scene: s.id, why: `화면에 닮은 ${loc.role || '글'}이 없음: ${desc} — 요소가 없어졌거나 다른 화면` }); continue }
        const best = ranked[0]
        if (fixes.some((f) => f.file === file && f.old === (loc.literal || loc.name))) continue
        fixes.push({ clip: c.clip, scene: s.id, file, line: lines, method: loc.method, role: loc.role, old: loc.literal || loc.name, new: best.label, score: best.score, ...(best.guess ? { guess: best.guess } : {}), literal: !!loc.literal,
          also: ranked.slice(1, 3).map((r) => `${r.label} (${r.score})`) })
      }
    }
  }

  if (opt.apply === 'on') {
    for (const f of fixes) {
      let body = fs.readFileSync(f.file, 'utf8')
      const [na, nb] = quoted(f.new)
      if (f.literal) body = body.split(f.old).join(na) // 정규식 → 글자 그대로
      else { const [a, b] = quoted(f.old); body = body.split(a).join(na).split(b).join(nb) }
      fs.writeFileSync(f.file, body, 'utf8')
      f.applied = true
    }
  }
  console.log(JSON.stringify({
    fixes: fixes.map((f) => ({ ...f, file: path.relative(process.cwd(), f.file) })),
    skipped,
    next: fixes.length ? (opt.apply === 'on' ? `고쳤습니다 — node check.mjs ${dir} 로 다시 확인` : `맞으면 node repair.mjs ${dir} --apply on`) : undefined,
  }, null, 1))
}
