// node --test skills/visual-qa/scripts/scene-new.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { toBody } from './scene-new.mjs'

const CODEGEN = `
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:5173/login');
  await page.getByLabel('이메일').fill('demo@example.com');
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('heading')).toContainText('대시보드');
  await page.getByRole('link', { name: '설정' }).click();
  await expect(page.getByText('알림 받기')).toBeVisible();
  await page.getByRole('checkbox').uncheck();
  await page.close();
  await context.close();
  await browser.close();
})();
`

test('확인(expect) 하나가 장면 하나가 된다', () => {
  const { body, last } = toBody(CODEGEN, 'http://127.0.0.1:5173')
  assert.equal(last, 3)
  assert.equal((body.match(/await rule\('S\d'/g) || []).length, 3)
  assert.equal((body.match(/^await done\('S\d'/gm) || []).length, 2) // 마지막 장면은 확인이 없어 TODO (주석 속 예시는 세지 않음)
  assert.match(body, /TODO: 확인할 곳을 정해 판정/)
})

test('앱 주소는 BASE 로 바꾸고, 다른 주소는 그대로 둔다', () => {
  assert.match(toBody(CODEGEN, 'http://127.0.0.1:5173').body, /p\.goto\(BASE \+ '\/login'\)/)
  assert.match(toBody(CODEGEN, 'http://other.host').body, /p\.goto\('http:\/\/127\.0\.0\.1:5173\/login'\)/)
})

test('클릭은 click() 으로 (영상에서 동그라미), 나머지 동작은 p. 로', () => {
  const { body } = toBody(CODEGEN, 'http://127.0.0.1:5173')
  assert.match(body, /await click\(p\.getByRole\('button', \{ name: '로그인' \}\)\);/)
  assert.match(body, /await p\.getByLabel\('이메일'\)\.fill\('demo@example\.com'\); await W\(400\);/)
  assert.doesNotMatch(body, /\bpage\./)
  assert.doesNotMatch(body, /close\(\)/)
})

test('확인 종류마다 화면에서 읽은 값으로 판정한다', () => {
  const { body } = toBody(CODEGEN, 'http://127.0.0.1:5173')
  assert.match(body, /done\('S1', \(await t1\.innerText\(\)\)\.includes\('대시보드'\)/)
  assert.match(body, /done\('S2', await t2\.isVisible\(\)/)
  const not = toBody("await expect(page.getByText('x')).not.toBeVisible();", '').body
  assert.match(not, /done\('S1', !\(await t1\.isVisible\(\)\)/)
})

test('이어 붙일 때는 장면 번호를 이어서 쓴다', () => {
  const { body, last } = toBody("await page.getByText('a').click();\nawait expect(page.getByText('b')).toBeVisible();", '', 4)
  assert.match(body, /rule\('S4'/)
  assert.equal(last, 4)
})

test('모르는 확인은 지우지 않고 TODO 로 남긴다', () => {
  const { body } = toBody("await expect(page).toHaveURL('/done');", '')
  assert.match(body, /\/\/ TODO: 이 확인을 done\(\) 으로 바꾸기 — await expect\(page\)\.toHaveURL/)
})
