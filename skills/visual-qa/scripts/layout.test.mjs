// node --test skills/visual-qa/scripts/layout.test.mjs   (Playwright 가 없으면 브라우저 시험은 건너뛴다)
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { scanLayout, freshIssues, issueLine } from './layout.mjs'
import { findPlaywright, findChrome } from './runtime.mjs'

test('freshIssues: 같은 문제는 한 번만', () => {
  const seen = new Set()
  const a = { kind: '가로 넘침', where: 'div.wrap', detail: 'x' }
  assert.equal(freshIssues(seen, [a]).length, 1)
  assert.equal(freshIssues(seen, [a, { ...a, where: 'table' }]).length, 1)
  assert.equal(issueLine(a), '⚠ 가로 넘침 · div.wrap · x')
})

const found = findPlaywright({ pwRoot: process.env.VISUAL_QA_PW_ROOT })
const page = (body) => `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px sans-serif}</style>${body}`
test('브라우저: 넘침 · 잘림 · 겹침 · 깨진 이미지를 찾고, 멀쩡한 화면 · 말줄임 · 고정 헤더는 그냥 둔다', { skip: !found && 'Playwright 없음' }, async () => {
  const { chromium } = createRequire(import.meta.url)(found.path)
  const browser = await chromium.launch({ executablePath: findChrome(found.path) })
  try {
    const p = await (await browser.newContext({ viewport: { width: 390, height: 700 } })).newPage()
    const scan = async (html, o) => { await p.setContent(page(html)); await p.waitForTimeout(50); return p.evaluate(scanLayout, o || {}) }

    // 멀쩡한 화면 — 아무것도 없어야 한다
    assert.deepEqual(await scan(`<header style="position:sticky;top:0;background:#fff">제목</header><p>본문 글</p>
      <div style="width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">아주 긴 글자는 말줄임으로 자른다 아주 긴 글자</div>
      <div style="position:relative;height:40px"><span>배지 아래 글</span><span style="position:fixed;top:0;left:0">고정 배지</span></div>`), [])

    const kinds = (r) => r.map((x) => x.kind).sort()
    const over = await scan('<div class="wide" style="width:600px">넓은 표</div>')
    assert.deepEqual(kinds(over), ['가로 넘침'])
    assert.match(over[0].where, /div\.wide/)

    const clip = await scan('<button style="width:60px;overflow:hidden;white-space:nowrap">지원 현황 저장하기</button>')
    assert.deepEqual(kinds(clip), ['글자 잘림'])
    assert.match(clip[0].where, /지원 현황/)

    const lap = await scan('<div style="position:relative;height:30px"><span style="position:absolute;left:0">첫번째 제목</span><span style="position:absolute;left:10px">두번째 제목</span></div>')
    assert.deepEqual(kinds(lap), ['글자 겹침'])

    const img = await scan('<img src="data:image/png;base64,AAAA" alt="로고" width="40" height="40">')
    assert.deepEqual(kinds(img), ['깨진 이미지'])

    // layoutIgnore 선택자 · 녹화 덧그림은 보지 않는다
    assert.deepEqual(await scan('<div class="ad" style="width:600px">광고</div>', { ignore: ['.ad'] }), [])
    assert.deepEqual(await scan('<div data-vqa="1" style="position:absolute;left:0;width:600px">강조</div>'), [])
  } finally { await browser.close() }
})
