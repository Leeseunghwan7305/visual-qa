// node --test skills/visual-qa/scripts/zoom.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AFTER, RAMP, zoomPlan, zoomFilter } from './zoom.mjs'

const box = (at, x, y, w, h, ms = 1300) => ({ at, ms, x, y, w, h })

test('작은 곳은 키우고, 최대 배율을 넘지 않는다', () => {
  const [p] = zoomPlan([box(2, 600, 380, 80, 40)], 1280, 800)
  assert.equal(p.z, 2.2)
  assert.equal(p.s, 2)
  assert.equal(p.e, 2 + 1.3 + AFTER)
})

test('이미 화면 대부분인 곳은 확대하지 않는다', () => {
  assert.deepEqual(zoomPlan([box(1, 0, 0, 1200, 700)], 1280, 800), [])
})

test('가장자리 근처면 화면 밖을 보지 않게 가운데를 안쪽으로', () => {
  const [p] = zoomPlan([box(1, 0, 0, 100, 60)], 1280, 800)
  assert.equal(p.cx, 1280 / (2 * p.z))
  assert.equal(p.cy, 800 / (2 * p.z))
})

test('화면 밖으로 삐져나간 부분은 잘라서 본다 · 완전히 밖이면 뺀다', () => {
  const [p] = zoomPlan([box(1, 1200, 700, 400, 400)], 1280, 800) // 보이는 건 80 × 100
  assert.ok(p.z > 1)
  assert.deepEqual(zoomPlan([box(1, 1400, 900, 50, 50)], 1280, 800), [])
})

test('구간이 겹치면 앞 구간을 일찍 접는다 — 확대가 동시에 둘 걸리지 않는다', () => {
  const plan = zoomPlan([box(1, 100, 100, 80, 40), box(2, 900, 500, 80, 40)], 1280, 800)
  assert.equal(plan.length, 2)
  assert.ok(plan[0].e + RAMP <= plan[1].s + 1e-9)
  assert.ok(plan[0].e >= plan[0].s + RAMP)
})

test('look 이 없으면 필터 없음, 있으면 2배로 키워 zoompan', () => {
  assert.equal(zoomFilter([], 1280, 800, 1920, 1200), null)
  const f = zoomFilter(zoomPlan([box(2, 600, 380, 80, 40)], 1280, 800), 1280, 800, 1920, 1200)
  assert.match(f, /^fps=25,scale=3840:2400:flags=lanczos,zoompan=z='1\+1\.2\*/)
  assert.match(f, /:s=1920x1200:fps=25$/)
})
