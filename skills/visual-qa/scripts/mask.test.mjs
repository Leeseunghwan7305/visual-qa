// node --test skills/visual-qa/scripts/mask.test.mjs   (Playwright 가 없으면 브라우저 시험은 건너뛴다)
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { maskConfig, maskInit, hideText } from './mask.mjs'
import { findPlaywright, findChrome } from './runtime.mjs'

test('이름 · 선택자 · 단어 · 정규식을 읽고, 모르는 이름은 오류', () => {
  const c = maskConfig(['개인정보', '.user-name', { word: '홍길동' }, { pattern: 'ORD-\d+' }])
  assert.deepEqual(c.selectors, ['.user-name'])
  assert.equal(c.patterns.length, 6)
  assert.throws(() => maskConfig(['이메일주소']), /모르는 이름/)
  assert.deepEqual(maskConfig(undefined), { selectors: [], patterns: [] })
})

test('자막 글자도 가린다', () => {
  const { patterns } = maskConfig(['개인정보', { word: '홍길동' }])
  assert.equal(hideText('홍길동 · kim@corp.co.kr · 010-1234-5678 · 900101-1234567', patterns), '●●● · ●●● · ●●● · ●●●')
  assert.equal(hideText('주문 3건 · 12,000원', patterns), '주문 3건 · 12,000원')
})

const found = findPlaywright({ pwRoot: process.env.VISUAL_QA_PW_ROOT })
test('브라우저: 처음 글자 · 나중에 생긴 글자 · 입력칸 · 스크롤 뒤에도 덮개가 덮는다', { skip: !found && 'Playwright 없음' }, async () => {
  const { chromium } = createRequire(import.meta.url)(found.path)
  const browser = await chromium.launch({ executablePath: findChrome(found.path) })
  try {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } })
    await ctx.addInitScript(maskInit, maskConfig(['개인정보', '.avatar', { word: '홍길동' }]))
    const p = await ctx.newPage()
    await p.route('http://vqa.test/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><meta charset="utf-8">
      <div style="height:900px"><p id="a">담당 홍길동 (kim@corp.co.kr)</p><img class="avatar" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">
      <input id="tel"><div id="later"></div><p id="ok">주문 3건</p></div><p id="low">끝 010-9876-5432</p>
      <script>setTimeout(() => { document.getElementById('later').textContent = '새 담당 lee@corp.co.kr' }, 200)</script>` }))
    await p.goto('http://vqa.test/')
    await p.locator('#tel').fill('010-1234-5678')
    await p.waitForTimeout(400)
    // 가릴 글자의 자리마다 덮개가 있는지 (글자 자리 ⊂ 덮개)
    const covered = (ids) => p.evaluate((ids) => {
      const boxes = [...document.querySelectorAll('#__vqa_mask > div')].filter((d) => d.style.display !== 'none').map((d) => d.getBoundingClientRect())
      const inside = (r) => boxes.some((b) => b.left <= r.left + 0.5 && b.top <= r.top + 0.5 && b.right >= r.right - 0.5 && b.bottom >= r.bottom - 0.5)
      const res = { boxes: boxes.length }
      for (const [id, word] of ids) {
        const el = document.getElementById(id)
        if (el.tagName === 'INPUT') { res[id] = inside(el.getBoundingClientRect()); continue }
        const n = el.firstChild; const i = n.nodeValue.indexOf(word)
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length)
        res[id + ':' + word] = [...r.getClientRects()].every(inside)
      }
      return res
    }, ids)
    // 덮개 5개: 홍길동 · kim · lee · 입력칸 · 화면 아래(아직 안 보이는) 전화번호
    const r1 = await covered([['a', '홍길동'], ['a', 'kim@corp.co.kr'], ['later', 'lee@corp.co.kr'], ['tel']])
    assert.deepEqual(r1, { boxes: 5, 'a:홍길동': true, 'a:kim@corp.co.kr': true, 'later:lee@corp.co.kr': true, tel: true })
    assert.equal(await p.locator('.avatar').evaluate((e) => getComputedStyle(e).filter), 'blur(14px)')
    await p.mouse.wheel(0, 500)
    await p.waitForTimeout(200)
    const r2 = await covered([['low', '010-9876-5432'], ['a', 'kim@corp.co.kr']])
    assert.equal(r2['low:010-9876-5432'], true)
    assert.equal(r2['a:kim@corp.co.kr'], true)
    // 가리지 않을 글자는 그대로 (#ok 자리에 덮개 없음)
    const okHidden = await p.evaluate(() => { const o = document.getElementById('ok').getBoundingClientRect(); return [...document.querySelectorAll('#__vqa_mask > div')].some((d) => { const b = d.getBoundingClientRect(); return d.style.display !== 'none' && b.top < o.bottom && b.bottom > o.top }) })
    assert.equal(okHidden, false)
    await p.screenshot({ path: process.env.MASK_SHOT || 'NUL' }).catch(() => {})
  } finally { await browser.close() }
})
