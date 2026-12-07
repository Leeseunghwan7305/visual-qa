import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clipHash, changedClips } from './changes.mjs'

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vqa-changes-'))
  const sceneDir = path.join(root, 'feat'); const work = path.join(root, 'work')
  fs.mkdirSync(sceneDir); fs.mkdirSync(work)
  const scene = { base: 'http://x.test', keep: ['k'], clips: [{ name: 'clip1' }, { name: 'clip2' }, { name: 'clip3', fresh: true }] }
  fs.writeFileSync(path.join(sceneDir, 'scene.json'), JSON.stringify(scene))
  for (const c of scene.clips) fs.writeFileSync(path.join(sceneDir, c.name + '.body.js'), `await done('${c.name}', true)`)
  const record = (name, extra = {}) => fs.writeFileSync(path.join(work, name + '.storage.json'), JSON.stringify({ origins: [{ origin: 'http://x.test', localStorage: [{ name: '__e2e_result', value: JSON.stringify({ hash: clipHash(sceneDir, scene, name), ...extra }) }] }] }))
  return { sceneDir, work, scene, record }
}

test('changedClips: 녹화 없음 · 코드 바뀜 · 멈춤 · 뒤 클립 이어받기', () => {
  const { sceneDir, work, scene, record } = setup()
  assert.deepEqual(changedClips(sceneDir, scene, work).map((x) => x.why), ['녹화 없음', '녹화 없음', '녹화 없음'])

  for (const c of scene.clips) record(c.name)
  assert.deepEqual(changedClips(sceneDir, scene, work), [])

  // clip1 본문을 바꾸면 clip1 + (데이터를 이어받는) clip2. clip3 은 fresh 라 그대로
  fs.appendFileSync(path.join(sceneDir, 'clip1.body.js'), '\n// 바꿈')
  assert.deepEqual(changedClips(sceneDir, scene, work).map((x) => x.name), ['clip1', 'clip2'])
  record('clip1'); record('clip2')

  // 지난번에 멈춘 클립 · 녹화 방식이 바뀐 경우
  record('clip3', { error: '멈춤' })
  assert.deepEqual(changedClips(sceneDir, scene, work).map((x) => x.why), ['지난번에 도중 멈춤'])
  record('clip3')
  assert.equal(changedClips(sceneDir, scene, work, { sharp: 'on' }).length, 3)
  // 영상 파일이 없으면 다시 찍는다
  assert.deepEqual(changedClips(sceneDir, scene, work, {}, { hasVideo: (n) => n !== 'clip2' }).map((x) => x.name), ['clip2'])
})
