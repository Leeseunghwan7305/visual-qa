import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emojiToDot, introLines, outroLines } from './cards.mjs'

test('emojiToDot: ✅ ❌ → 색 점 (이모지가 남지 않음)', () => {
  const s = emojiToDot('✅ S1 통과 · ❌ S2 실패')
  assert.ok(!/[✅❌]/.test(s))
  assert.equal((s.match(/●/g) || []).length, 2)
})

test('introLines: 제목의 { } 는 지워 ASS 를 깨지 않는다', () => {
  const lines = introLines(1920, 1080, { kicker: 'k', title: '제목 {x}', sub: 's' })
  assert.ok(lines.some((l) => l.includes('제목 x')))
})

test('outroLines: 8개까지 보이고 나머지는 「외 N개」', () => {
  const items = Array.from({ length: 11 }, (_, i) => ({ pass: i !== 3, id: 'S' + (i + 1), text: '장면' }))
  const lines = outroLines(1920, 1080, { head: '10 / 11 통과', ok: false, sub: '', items })
  assert.equal(lines.filter((l) => l.includes('장면')).length, 8)
  assert.ok(lines.some((l) => l.includes('외 3개')))
})

test('emojiFont: Windows 는 기호 글꼴로 바꿔 그리고, 다른 곳은 뺀다 (✅ 처리된 색 점은 그대로)', async () => {
  const { emojiFont } = await import('./cards.mjs')
  assert.equal(emojiFont('☕ 버튼', 'Malgun Gothic', 'win32'), String.raw`{\fnSegoe UI Symbol}☕{\fnMalgun Gothic} 버튼`)
  assert.equal(emojiFont('📱 토스', 'X', 'darwin'), ' 토스')
  assert.equal(emojiFont('● 통과', 'X', 'win32'), '● 통과')
})
