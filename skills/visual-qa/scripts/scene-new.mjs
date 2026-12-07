// 장면 초안 만들기 — 화면을 직접 눌러 보면(Playwright codegen) 그 동작을 장면 코드로 바꾼다. 선택자를 몰라도 된다.
//
//   node scene-new.mjs <장면폴더> --base <앱 주소> [--title 제목] [--size 1280x800] [--who 역할] [--codegen on]
//   node scene-new.mjs <장면폴더> --from <codegen 결과.js>      ← 이미 녹화해 둔 codegen 파일을 바꾸기만
//
// - --codegen on: 브라우저와 Playwright 녹화 창이 뜬다. 앱을 눌러 보고, 확인할 곳은 녹화 창의 「확인(assert)」 버튼
//   (보이는지 · 글자 · 값)으로 찍은 뒤 브라우저를 닫는다
// - 확인 하나 = 장면 하나: 확인(expect) 앞까지의 동작이 그 장면이 되고, 확인이 done() 판정으로 바뀐다
//   (toBeVisible · toContainText · toHaveText · toHaveValue · toBeChecked). 확인을 안 찍었으면 끝에 TODO 판정을 남긴다
// - 장면 이름은 「TODO」로 둔다 — Claude 나 사람이 한 줄로 고친다. 초안은 check.mjs 로 바로 돌려 볼 수 있다
// - 폴더가 없으면 scene.json 까지 만들고, 있으면 다음 번호 클립(clipN)으로 더한다. 있는 파일은 덮어쓰지 않는다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { findPlaywright, cliOf, NOT_FOUND } from './runtime.mjs'

const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

// codegen(javascript) 결과 → 장면 본문
export function toBody(src, base, firstId = 1) {
  const lines = src.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter((l) => /^await (page|expect)\b/.test(l))
  const out = []
  let n = firstId - 1
  let open = false
  const start = () => { if (!open) { n++; out.push('', `await rule('S${n}', 'TODO: 이 장면에서 확인하는 것 한 줄');`); open = true } }
  const loc = (expr) => expr.replace(/^page\./, 'p.')
  for (const l of lines) {
    let m
    if ((m = l.match(/^await page\.goto\((['"`])(.*)\1\);?$/))) {
      const url = m[2]
      const rel = base && url.startsWith(base) ? url.slice(base.length) : null
      out.push(rel !== null ? `await p.goto(BASE${rel ? ' + ' + q(rel) : ''}); await W(1000);` : `await p.goto(${q(url)}); await W(1000);`)
      continue
    }
    if (/^await page\.close\(\)/.test(l)) continue
    if ((m = l.match(/^await expect\((page\..+)\)\.(not\.)?(toBeVisible|toContainText|toHaveText|toHaveValue|toBeChecked)\((.*)\);?$/))) {
      start()
      const [, target, not, kind, arg] = m
      const t = `t${n}`
      const cond = {
        toBeVisible: `await ${t}.isVisible()`,
        toBeChecked: `await ${t}.isChecked()`,
        toContainText: `(await ${t}.innerText()).includes(${arg})`,
        toHaveText: `(await ${t}.innerText()).trim() === ${arg}`,
        toHaveValue: `(await ${t}.inputValue()) === ${arg}`,
      }[kind]
      const read = kind === 'toHaveValue' ? `await ${t}.inputValue()` : kind === 'toBeChecked' ? `(await ${t}.isChecked()) ? '체크됨' : '체크 안 됨'`
        : kind === 'toBeVisible' ? `(await ${t}.isVisible()) ? '보임' : '안 보임'` : `(await ${t}.innerText()).trim().slice(0, 40)`
      out.push(`const ${t} = ${loc(target)};`, `await look(${t});`, `await done('S${n}', ${not ? '!(' + cond + ')' : cond}, ${read});`)
      open = false
      continue
    }
    if (/^await expect\(/.test(l)) { start(); out.push(`// TODO: 이 확인을 done() 으로 바꾸기 — ${l}`); continue }
    start()
    if ((m = l.match(/^await (page\..+)\.click\(\);?$/))) out.push(`await click(${loc(m[1])});`)
    else out.push(l.replace(/^await page\./, 'await p.').replace(/;?$/, ';') + ' await W(400);')
  }
  if (open) out.push(`// TODO: 확인할 곳을 정해 판정 — 예) const t = p.getByText('…'); await look(t); await done('S${n}', await t.isVisible(), '읽은 값');`)
  return { body: `// scene-new.mjs 로 만든 초안 — 장면 이름(TODO)을 고치고 check.mjs 로 돌려 본다\n${out.join('\n').trim()}\n`, last: n }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, ...rest] = process.argv.slice(2)
  if (!dir) throw new Error('사용법: node scene-new.mjs <장면폴더> --base <앱 주소> [--codegen on] [--from codegen.js] [--title 제목] [--size 1280x800] [--who 역할]')
  const opt = {}
  for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]
  const sceneDir = path.resolve(dir)
  const sceneFile = path.join(sceneDir, 'scene.json')
  const scene = fs.existsSync(sceneFile) ? JSON.parse(fs.readFileSync(sceneFile, 'utf8')) : null
  const base = (opt.base || scene?.base || '').replace(/\/$/, '')
  if (!base) throw new Error('--base <앱 주소> 가 필요합니다 (예: http://127.0.0.1:5173)')
  const size = opt.size || '1280x800'

  let src
  if (opt.from) src = fs.readFileSync(path.resolve(opt.from), 'utf8')
  else if (opt.codegen === 'on') {
    const found = findPlaywright({ pwRoot: opt['pw-root'] })
    if (!found) { console.error(NOT_FOUND); process.exit(1) }
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'visual-qa-codegen-')), 'codegen.js')
    const [w, h] = size.split('x')
    console.error('브라우저가 열립니다 — 앱을 눌러 보고, 확인할 곳은 녹화 창의 확인(assert) 버튼으로 찍은 뒤 브라우저를 닫으세요.')
    spawnSync(process.execPath, [cliOf(found.path), 'codegen', '--target', 'javascript', '-o', tmp, '--viewport-size', `${w},${h}`, base], { stdio: 'inherit' })
    if (!fs.existsSync(tmp)) { console.error('codegen 결과가 없습니다 — 아무것도 누르지 않고 닫았거나 실행에 실패했습니다'); process.exit(1) }
    src = fs.readFileSync(tmp, 'utf8')
  } else src = ''

  fs.mkdirSync(sceneDir, { recursive: true })
  const next = scene ? scene.clips.length + 1 : 1
  let clipNo = next
  while (fs.existsSync(path.join(sceneDir, `clip${clipNo}.body.js`))) clipNo++
  const name = `clip${clipNo}`
  // 이미 있는 장면 번호 다음부터 (S 번호는 기능 전체에서 이어진다)
  const used = scene ? scene.clips.flatMap((c) => {
    const f = path.join(sceneDir, c.name + '.body.js')
    return fs.existsSync(f) ? [...fs.readFileSync(f, 'utf8').matchAll(/rule\('S(\d+)'/g)].map((m) => +m[1]) : []
  }) : []
  const firstId = used.length ? Math.max(...used) + 1 : 1
  const { body, last } = src ? toBody(src, base, firstId)
    : { body: `// 장면 초안 — 동작과 판정을 채운다\nawait p.goto(BASE); await W(1000);\n\nawait rule('S${firstId}', 'TODO: 이 장면에서 확인하는 것 한 줄');\n// await click(p.getByRole('button', { name: '…' }));\n// const t = p.getByText('…'); await look(t);\n// await done('S${firstId}', await t.isVisible(), '읽은 값');\n`, last: firstId }
  fs.writeFileSync(path.join(sceneDir, name + '.body.js'), body, 'utf8')
  const clip = { name, size, who: opt.who || '사용자', scenes: last > firstId ? `S${firstId} ~ S${last}` : `S${firstId}` }
  const next2 = scene ? { ...scene, clips: [...scene.clips, clip] } : { title: opt.title || path.basename(sceneDir), base, keep: [], clips: [clip] }
  fs.writeFileSync(sceneFile, JSON.stringify(next2, null, 2) + '\n', 'utf8')
  console.log(JSON.stringify({ scene: sceneFile, clip: path.join(sceneDir, name + '.body.js'), scenes: clip.scenes, todo: (body.match(/TODO/g) || []).length }, null, 1))
}
