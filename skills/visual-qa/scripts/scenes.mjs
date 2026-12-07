// 이 프로젝트에 저장된 장면 목록 — 새로 쓰기 전에 먼저 본다 (같은 흐름을 매번 새로 쓰지 않게).
//
//   node scenes.mjs                         → 지금 프로젝트(git 최상위 폴더)의 장면 목록 (JSON)
//   node scenes.mjs --project 이름           → 다른 프로젝트 이름으로 찾기
//   node scenes.mjs --to-repo <기능>        → 개인 폴더의 장면을 저장소 .visual-qa/<기능>/ 으로 옮긴다 (사용자가 원할 때만 — 저장소에 파일이 생긴다)
//
// 찾는 곳: ① 저장소 <프로젝트>/.visual-qa/<기능>/  (팀과 나눔)  ② 개인 ~/.visual-qa/scenes/<프로젝트>/<기능>/
// 장면마다: 제목 · 주소 · 클립(역할 · 크기 · 장면 범위) · 마지막 검사 결과 · 마지막 녹화 · 다시 찍어야 할 클립(changes.mjs) · 클립이 지나간 페이지
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { changedClips, lastResult } from './changes.mjs'
import { hasClip } from './frames.mjs'

const opt = {}
const args = process.argv.slice(2)
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1]

const root = (() => { try { return execFileSync('git', ['rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return process.cwd() } })()
const project = opt.project || path.basename(root)
const personal = path.join(os.homedir(), '.visual-qa', 'scenes', project)
const repo = path.join(root, '.visual-qa')

const ago = (d) => {
  const m = Math.round((Date.now() - d) / 60000)
  return m < 60 ? `${m}분 전` : m < 60 * 24 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`
}

function listIn(base, where) {
  if (!fs.existsSync(base)) return []
  return fs.readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(base, e.name, 'scene.json')))
    .map((e) => {
      const dir = path.join(base, e.name)
      let scene
      try { scene = JSON.parse(fs.readFileSync(path.join(dir, 'scene.json'), 'utf8')) } catch (err) { return { feature: e.name, where, dir, error: 'scene.json 을 읽지 못함: ' + err.message } }
      const work = path.join(os.tmpdir(), 'visual-qa', e.name)
      // 마지막 검사 (check.mjs)
      const rf = path.join(work, 'test', 'results.json')
      let check
      if (fs.existsSync(rf)) {
        try {
          const res = JSON.parse(fs.readFileSync(rf, 'utf8')); const flat = res.flatMap((c) => c.scenes || [])
          check = { at: ago(fs.statSync(rf).mtime), passed: flat.filter((s) => s.pass).length, total: flat.length, failed: flat.filter((s) => !s.pass).map((s) => s.id), layout: flat.filter((s) => (s.layout || []).length).map((s) => s.id) }
        } catch {}
      }
      // 마지막 녹화 · 다시 찍을 클립
      const clips = (scene.clips || []).map((c) => {
        const r = lastResult(work, c.name)
        return { name: c.name, who: c.who, size: c.size || '1280x800', scenes: c.scenes, recorded: r ? ago(r.at) : null, paths: r?.paths }
      })
      const redo = clips.some((c) => c.recorded) ? changedClips(dir, scene, work, {}, { hasVideo: (n) => hasClip(work, n) }) : null
      const auth = scene.auth ? authInfo(scene.auth) : undefined
      return { feature: e.name, where, dir, title: scene.title, base: scene.base, auth, clips, check, redo: redo && redo.map((x) => `${x.name}: ${x.why}`) }
    })
}

function authInfo(name) {
  const f = path.join(os.homedir(), '.visual-qa', 'auth', name + '.json')
  if (!fs.existsSync(f)) return { name, saved: false, fix: `node login.mjs --name ${name} --url <로그인 주소>` }
  return { name, saved: true, at: ago(fs.statSync(f).mtime) }
}

if (opt['to-repo']) {
  const from = path.join(personal, opt['to-repo'])
  const to = path.join(repo, opt['to-repo'])
  if (!fs.existsSync(path.join(from, 'scene.json'))) { console.error('개인 폴더에 그 장면이 없습니다: ' + from); process.exit(1) }
  if (fs.existsSync(to)) { console.error('저장소에 이미 있습니다: ' + to); process.exit(1) }
  fs.mkdirSync(repo, { recursive: true })
  fs.cpSync(from, to, { recursive: true })
  fs.rmSync(from, { recursive: true, force: true })
  console.log(JSON.stringify({ moved: to, note: '저장소에 새 파일이 생겼습니다 — 커밋은 사용자가 정합니다' }, null, 1))
  process.exit(0)
}

const scenes = [...listIn(repo, 'repo'), ...listIn(personal, 'personal')]
console.log(JSON.stringify({ project, root, places: { repo, personal }, scenes, note: scenes.length ? undefined : '저장된 장면이 없습니다 — 새로 쓴 장면은 개인 폴더에 둡니다' }, null, 1))
