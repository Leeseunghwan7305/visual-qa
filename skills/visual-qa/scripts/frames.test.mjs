import { test } from 'node:test'
import assert from 'node:assert/strict'
import { concatList, frameName } from './frames.mjs'

test('frameName 은 6자리', () => {
  assert.equal(frameName(7), '000007.jpg')
})

test('concatList: 첫 사진은 0초부터, 각 사진은 다음 사진까지, 마지막은 end 까지', () => {
  const s = concatList([0.1, 0.2, 0.5], 1.0, 'c.frames')
  const durs = [...s.matchAll(/duration ([\d.]+)/g)].map((m) => +m[1])
  assert.deepEqual(durs, [0.2, 0.3, 0.5])
  assert.ok(Math.abs(durs.reduce((a, b) => a + b) - 1.0) < 1e-9) // 영상 길이 = 녹화 길이 (시각이 어긋나지 않음)
  assert.match(s.trim().split('\n').pop(), /000003\.jpg'$/) // 마지막 사진을 한 번 더
})

test('concatList: end 가 마지막 사진보다 앞이어도 길이는 0 이 아님', () => {
  const s = concatList([0.1], 0.05, 'd')
  assert.ok(+s.match(/duration ([\d.]+)/)[1] > 0)
})
