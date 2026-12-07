// node --test skills/visual-qa/scripts/repair.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { similar, parseLocator, parseSnapshot, rank } from './repair.mjs'

const SNAP = `- heading "롤" [level=1]
- button "기간 줄이기"
- button "찾는 조건 바꾸기"
- text: 키워드
- textbox "키워드"
- paragraph: 욕설 같이 나온 줄 없음 · J 다음 글
- link "고소자료 보기 →":
  - /url: /watches/1/report`

test('못 찾은 요소 설명을 읽는다', () => {
  assert.deepEqual(parseLocator("getByRole('button', { name: '기간 줄여서 빨리 끝내기' })"), { method: 'getByRole', role: 'button', name: '기간 줄여서 빨리 끝내기' })
  assert.deepEqual(parseLocator("locator('.ws').getByText('찾은 글').first()"), { method: 'getByText', name: '찾은 글' })
  assert.deepEqual(parseLocator("getByLabel('수집 키워드', { exact: true })"), { method: 'getByLabel', name: '수집 키워드' })
  assert.equal(parseLocator("locator('#x')"), null)
  assert.deepEqual(parseLocator("getByRole('heading', { name: /어디까지 왔는지/i })"), { method: 'getByRole', role: 'heading', name: '어디까지 왔는지', literal: '/어디까지 왔는지/i' })
})

test('화면 구조에서 이름 · 글을 꺼낸다', () => {
  const c = parseSnapshot(SNAP)
  assert.ok(c.some((x) => x.role === 'button' && x.label === '기간 줄이기'))
  assert.ok(c.some((x) => x.role === 'paragraph' && x.label.startsWith('욕설 같이')))
  assert.ok(c.some((x) => x.role === 'link' && x.label === '고소자료 보기 →'))
  assert.ok(!c.some((x) => x.label.startsWith('/watches')))
})

test('줄인 문구를 같은 종류에서 찾는다', () => {
  const c = parseSnapshot(SNAP)
  assert.equal(rank({ method: 'getByRole', role: 'button', name: '기간 줄여서 빨리 끝내기' }, c)[0].label, '기간 줄이기')
  assert.equal(rank({ method: 'getByText', name: '키워드와 욕설이 같이 나온 줄은 없어요' }, c)[0].label, '욕설 같이 나온 줄 없음 · J 다음 글')
  assert.equal(rank({ method: 'getByLabel', name: '수집 키워드' }, c)[0].label, '키워드')
  assert.equal(rank({ method: 'getByRole', role: 'button', name: '고소자료 보기' }, c)[0].role, 'link') // 종류가 바뀐 것도 (점수는 덜)
})

test('닮지 않은 건 제안하지 않는다', () => {
  const c = parseSnapshot(SNAP)
  assert.deepEqual(rank({ method: 'getByRole', role: 'button', name: '회원 탈퇴' }, c), [])
  assert.ok(similar('저장', '저장하기') > similar('저장', '삭제하기'))
})
