// node --test skills/visual-qa/scripts/diff.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { diffBoxes } from './diff.mjs'
import { timeMap, holdFilter } from './holds.mjs'

const W = 320, H = 200
const blank = () => new Uint8Array(W * H).fill(240)
const rect = (img, x, y, w, h, v = 20) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) img[j * W + i] = v; return img }

test('같은 화면이면 상자 없음', () => {
  const r = diffBoxes(blank(), blank(), W, H)
  assert.deepEqual(r.boxes, []); assert.equal(r.whole, false)
})

test('달라진 곳 두 군데 → 상자 두 개, 자리가 맞다', () => {
  const a = rect(rect(blank(), 20, 20, 60, 20), 200, 140, 80, 30)
  const b = rect(blank(), 20, 20, 60, 20) // 아래 상자만 사라짐
  rect(b, 40, 80, 50, 18) // 가운데에 새로 생김
  const r = diffBoxes(a, b, W, H)
  assert.equal(r.boxes.length, 2)
  const hit = (x, y) => r.boxes.some((q) => q.x <= x && x <= q.x + q.w && q.y <= y && y <= q.y + q.h)
  assert.ok(hit(240, 155)); assert.ok(hit(65, 89))
  assert.ok(!hit(50, 30)) // 그대로인 곳은 상자 밖
})

test('작은 깜빡임(점 하나)은 버린다 · 화면 대부분이 다르면 whole', () => {
  assert.deepEqual(diffBoxes(blank(), rect(blank(), 100, 100, 3, 3), W, H).boxes, [])
  assert.equal(diffBoxes(blank(), rect(blank(), 0, 0, W, 150), W, H).whole, true)
})

test('멈춤: 녹화 시각 → 늘린 시각, 필터는 앞에서 늘린 만큼 뒤로 민다', () => {
  const holds = [{ at: 1, ms: 1000 }, { at: 3, ms: 400 }]
  const m = timeMap(holds)
  assert.equal(m(0.5), 0.5)
  assert.equal(m(0.99), 0.99)
  assert.equal(m(1.005), 2.005) // 멈춤과 같은 순간에 찍힌 일은 멈춤 뒤에 온다 (멈춤은 잠깐 기다린 뒤 찍힌다)
  assert.equal(m(2), 3)
  assert.equal(m(4), 5.4)
  assert.equal(holdFilter(holds), 'fps=25,loop=loop=25:size=1:start=25,loop=loop=10:size=1:start=100,setpts=N/25/TB')
  assert.equal(holdFilter([]), 'fps=25')
})
