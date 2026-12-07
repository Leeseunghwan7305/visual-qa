// 바뀐 클립만 다시 찍기 — 클립마다 「찍을 때의 장면 코드 지문」을 녹화 결과에 남기고, 지금 장면과 비교한다.
//
// 지문에 들어가는 것: 그 클립의 본문 · helpers.js · scene.json 의 클립 설정 · 앱 주소 · 화면 언어 · 가림(mask) · 넘길 데이터(keep)
//                    · 녹화 방식(선명 · 빠른 녹화 · 화면 문제 검사)
// - 녹화가 없거나, 도중에 멈췄거나(error), 지문이 다르면 다시 찍는다
// - 앞 클립을 다시 찍으면 그 데이터를 이어받는 뒤 클립(fresh 가 아니고 keep 이 있을 때)도 같이 다시 찍는다
// - 앱 코드만 바뀐 경우는 지문으로 알 수 없다 — 클립이 지나간 페이지(paths, scenes.mjs 가 보여 줌)를 git diff 와 맞춰 --only 로 고른다
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/** 녹화 방식 — wrap.mjs 와 같은 규칙으로 정한다 */
export function recordMode(scene, opt = {}) {
  return {
    base: opt.base || scene.base,
    sharp: opt.sharp ? opt.sharp === 'on' : scene.sharp === true,
    fast: opt.fast !== 'off' && scene.fast !== false,
    layout: opt.layout || (scene.layout === false ? 'off' : 'warn'),
  }
}

export function clipHash(sceneDir, scene, name, opt = {}) {
  const c = scene.clips.find((x) => x.name === name)
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : '')
  const src = JSON.stringify({
    clip: c, body: read(path.join(sceneDir, name + '.body.js')), helpers: read(path.join(sceneDir, 'helpers.js')),
    locale: scene.locale || 'ko-KR', mask: scene.mask || null, keep: scene.keep || [], ignore: scene.layoutIgnore || [], auth: scene.auth || null,
    mode: recordMode(scene, opt),
  })
  return crypto.createHash('sha1').update(src).digest('hex').slice(0, 12)
}

/** 녹화 결과(<clip>.storage.json 안의 __e2e_result) — 없으면 null */
export function lastResult(work, name) {
  const f = path.join(work, name + '.storage.json')
  if (!fs.existsSync(f)) return null
  try {
    const st = JSON.parse(fs.readFileSync(f, 'utf8'))
    const raw = (st.origins || []).flatMap((o) => o.localStorage || []).find((x) => x.name === '__e2e_result')?.value
    return raw ? { ...JSON.parse(raw), at: fs.statSync(f).mtime } : null
  } catch { return null }
}

/**
 * 다시 찍을 클립 — [{ name, why }]
 * @param {{ hasVideo: (name: string) => boolean }} o
 */
export function changedClips(sceneDir, scene, work, opt = {}, o = {}) {
  const out = []
  let carry = false // 앞 클립을 다시 찍어 이어받는 데이터가 바뀔 수 있음
  const keep = (scene.keep || []).length > 0
  for (const c of scene.clips) {
    const r = lastResult(work, c.name)
    const has = o.hasVideo ? o.hasVideo(c.name) : true
    let why = null
    if (!r || !has) why = '녹화 없음'
    else if (r.error) why = '지난번에 도중 멈춤'
    else if (r.hash !== clipHash(sceneDir, scene, c.name, opt)) why = r.hash ? '장면 코드 바뀜' : '지문 없음 (예전 녹화)'
    else if (carry && !c.fresh && keep) why = '앞 클립을 다시 찍음 (이어받는 데이터)'
    if (why) { out.push({ name: c.name, why }); carry = true }
    else if (c.fresh) carry = false
  }
  return out
}
