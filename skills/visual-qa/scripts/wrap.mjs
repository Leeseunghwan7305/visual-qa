// 장면 폴더(scene.json + clipN.body.js)를 녹화 코드 하나로 묶는다 — Playwright MCP browser_run_code_unsafe 의 filename 으로 넘겨 한 번에 실행.
//
//   node wrap.mjs <장면폴더> [--only clip2,clip3] [--work 작업폴더] [--run-dir 폴더] [--domcap on] [--base 주소] [--tag before|after]
//
// - 클립을 순서대로 하나씩 녹화한다 (동시에 돌리지 않는다). 앞 클립의 브라우저 저장소 데이터(scene.json 의 keep 키)를 다음 클립에 넘긴다
// - --only 면 그 클립만 다시 찍는다. 앞 클립 데이터는 작업폴더에 남은 <앞 클립>.storage.json 에서 가져온다
// - 녹화 코드는 파일을 쓸 수 없어서, 결과(판정 · 자막 시각)를 브라우저 저장소에 넣고 storageState 로 <clip>.storage.json 에 내보낸다
//   (build.mjs 가 거기서 결과를 꺼낸다)
// - MCP 는 작업 디렉터리 밖 파일을 못 읽으므로 실행 파일은 --run-dir (기본: 지금 폴더/.playwright-mcp) 에 쓴다
// - --base 로 scene.json 의 주소 대신 다른 서버(예: 바뀌기 전 버전)를 찍는다. --tag 를 주면 작업폴더가 <기능>/<tag> 로 나뉜다 (compare.mjs 가 쓴다)
// - scene.json 의 mask 가 있으면 녹화 화면 · 실패 사진 · 자막에서 그 글자 · 요소를 가린다 (mask.mjs)
// - 자막은 화면에 띄우지 않고 시각만 남긴다 (build.mjs 가 조립 때 선명하게 입힌다). --domcap on 이면 화면에도 띄운다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { maskConfig, maskInit, hideText } from './mask.mjs'

const [dir, ...rest] = process.argv.slice(2)
if (!dir) throw new Error('사용법: node wrap.mjs <장면폴더> [--only clip2] [--work 작업폴더] [--run-dir 폴더]')
const opt = {}
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1]

const sceneDir = path.resolve(dir)
const scene = JSON.parse(fs.readFileSync(path.join(sceneDir, 'scene.json'), 'utf8'))
const feature = path.basename(sceneDir)
const tag = opt.tag || ''
const work = path.resolve(opt.work || path.join(os.tmpdir(), 'visual-qa', feature, tag))
fs.mkdirSync(work, { recursive: true })
const base = opt.base || scene.base
if (!base) throw new Error('앱 주소가 없습니다 — scene.json 의 base 또는 --base 로 주세요 (예: http://localhost:3000)')
// 장면 폴더의 helpers.js (선택) — 로그인처럼 프로젝트마다 다른 도우미를 장면마다 앞에 넣는다
const helpers = fs.existsSync(path.join(sceneDir, 'helpers.js')) ? fs.readFileSync(path.join(sceneDir, 'helpers.js'), 'utf8') : ''
const keep = scene.keep || []
const mask = maskConfig(scene.mask)
const only = opt.only ? opt.only.split(',') : null
const all = scene.clips.map((c) => c.name)
const picked = only ? all.filter((n) => only.includes(n)) : all
if (!picked.length) throw new Error('찍을 클립이 없습니다: ' + opt.only)

// 첫 클립이 이어받을 데이터 — 바로 앞 클립의 storage.json
function stateBefore(name) {
  const i = all.indexOf(name)
  if (i <= 0) return null
  const f = path.join(work, all[i - 1] + '.storage.json')
  if (!fs.existsSync(f)) throw new Error(`${name} 를 따로 찍으려면 앞 클립(${all[i - 1]})을 먼저 찍어야 합니다`)
  const st = JSON.parse(fs.readFileSync(f, 'utf8'))
  const ls = (st.origins || []).find((o) => o.origin === new URL(base).origin)?.localStorage || []
  return Object.fromEntries(ls.filter((x) => keep.includes(x.name)).map((x) => [x.name, x.value]))
}

const clips = picked.map((name) => {
  const c = scene.clips.find((x) => x.name === name)
  const [w, h] = (c.size || '1280x800').split('x').map(Number)
  const body = fs.readFileSync(path.join(sceneDir, name + '.body.js'), 'utf8')
  return `{ name: ${JSON.stringify(name)}, w: ${w}, h: ${h}, fresh: ${!!c.fresh}, body: async ({ p, BASE, W, cap, rule, done, click, look }) => {\n${helpers}\n${body}\n} }`
})

const out = work.replace(/\\/g, '/') + '/'
const code = `async (page) => {
  const OUT = ${JSON.stringify(out)};
  const BASE = ${JSON.stringify(base)};
  const ORIGIN = ${JSON.stringify(new URL(base).origin)};
  const KEEP = ${JSON.stringify(keep)};
  const DOMCAP = ${opt.domcap === 'on'};
  const MASK = ${JSON.stringify(mask)};
  const hide = (s) => (${hideText.toString()})(s, MASK.patterns);
  const CLIPS = [
${clips.join(',\n')}
  ];
  const browser = page.context().browser();
  let state = ${JSON.stringify(stateBefore(picked[0]))};
  const summary = [];
  for (const clip of CLIPS) {
    if (clip.fresh) state = null; // scene.json 에서 fresh: true 면 앞 클립 데이터를 이어받지 않는다
    const ctx = await browser.newContext({ viewport: { width: clip.w, height: clip.h }, recordVideo: { dir: OUT + 'raw', size: { width: clip.w, height: clip.h } }, locale: ${JSON.stringify(scene.locale || 'ko-KR')} });
    await ctx.addInitScript((st) => {
      try { if (st && !sessionStorage.getItem('__restored')) { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); sessionStorage.setItem('__restored', '1'); } } catch {}
      const css = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483647;background:rgba(15,23,42,.9);color:#fff;padding:12px 22px;border-radius:14px;font:600 19px "Pretendard","Malgun Gothic",sans-serif;max-width:92vw;text-align:center;pointer-events:none;line-height:1.45';
      const show = () => { let t; try { t = sessionStorage.getItem('__cap'); } catch {} if (!t || !document.body) return; let d = document.getElementById('__cap'); if (!d) { d = document.createElement('div'); d.id = '__cap'; d.style.cssText = css; document.body.appendChild(d); } if (d.dataset.t !== t) { d.dataset.t = t; d.innerHTML = t; } };
      setInterval(show, 150);
      document.addEventListener('mousedown', (e) => { const r = document.createElement('div'); r.style.cssText = 'position:fixed;left:' + (e.clientX - 18) + 'px;top:' + (e.clientY - 18) + 'px;width:36px;height:36px;border-radius:50%;border:3px solid #f59e0b;background:rgba(245,158,11,.25);z-index:2147483646;pointer-events:none;transition:transform .5s,opacity .5s'; document.body.appendChild(r); requestAnimationFrame(() => { r.style.transform = 'scale(1.8)'; r.style.opacity = '0'; }); setTimeout(() => r.remove(), 600); }, true);
    }, state);
    if (MASK.selectors.length || MASK.patterns.length) await ctx.addInitScript(${maskInit.toString()}, MASK);
    ctx.setDefaultTimeout(8000); // 없는 요소를 오래 기다리지 않는다 — MCP 호출 시간 한도를 넘으면 브라우저가 닫힌다
    const p = await ctx.newPage();
    const t0 = Date.now(); const marks = []; const R = []; const caps = []; const shots = []; const zooms = [];
    const W = (ms = 700) => p.waitForTimeout(ms);
    const cap = async (html) => { if (p.url() === 'about:blank') await p.goto(BASE); html = hide(html); caps.push({ at: (Date.now() - t0) / 1000, text: html }); if (DOMCAP) await p.evaluate((h) => sessionStorage.setItem('__cap', h), html).catch(() => {}); await W(250); };
    const rule = async (id, text) => { marks.push({ id, text, at: (Date.now() - t0) / 1000 }); await cap('<b style="color:#fbbf24">' + id + '</b> · ' + text); await W(900); };
    const done = async (id, pass, detail = '') => {
      detail = hide(detail); R.push({ id, pass: !!pass, detail: String(detail) });
      if (!pass) { const f = clip.name + '-' + id + '-fail.png'; await p.screenshot({ path: OUT + f }).catch(() => {}); shots.push(f); }
      await cap((pass ? '✅' : '❌') + ' <b>' + id + '</b> ' + (pass ? '통과' : '실패') + (detail ? ' · ' + detail : '')); await W(1400);
    };
    const click = async (loc) => { await loc.scrollIntoViewIfNeeded(); await loc.hover(); await W(350); await loc.click(); await W(600); };
    // 확인하는 곳을 주황 테두리로 잠깐 강조 — 그 자리 · 시각을 남겨 build.mjs 가 영상에서 확대한다 (look(loc, ms, { zoom: false }) 면 확대 안 함)
    const look = async (loc, ms = 1300, o = {}) => {
      await loc.scrollIntoViewIfNeeded().catch(() => {});
      const b = await loc.boundingBox().catch(() => null);
      if (b && o.zoom !== false) zooms.push({ at: (Date.now() - t0) / 1000, ms, x: b.x, y: b.y, w: b.width, h: b.height });
      if (b) await p.evaluate(([x, y, w, h, ms]) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:' + (x - 6) + 'px;top:' + (y - 6) + 'px;width:' + (w + 12) + 'px;height:' + (h + 12) + 'px;border:3px solid #f59e0b;border-radius:10px;box-shadow:0 0 0 4px rgba(245,158,11,.25);z-index:2147483645;pointer-events:none;transition:opacity .3s'; document.body.appendChild(d); setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 300); }, ms); }, [b.x, b.y, b.width, b.height, ms]);
      await W(ms);
    };
    let error = null;
    try { await clip.body({ p, BASE, W, cap, rule, done, click, look }); }
    catch (e) {
      error = String((e && e.message) || e).slice(0, 400);
      const f = clip.name + '-error.png'; await p.screenshot({ path: OUT + f }).catch(() => {}); shots.push(f);
      await cap('❌ 장면 도중 멈춤 · ' + error.slice(0, 80)).catch(() => {}); await W(1500);
    }
    // 결과를 저장소에 넣고 storageState 로 파일에 내보낸다 (녹화 코드는 파일을 직접 쓸 수 없다)
    if (!p.url().startsWith(ORIGIN)) await p.goto(BASE).catch(() => {});
    await p.evaluate((r) => localStorage.setItem('__e2e_result', JSON.stringify(r)), { R, marks, caps, error, shots, zooms, vw: clip.w, vh: clip.h }).catch(() => {});
    const st = await ctx.storageState({ path: OUT + clip.name + '.storage.json' });
    const ls = (st.origins.find((o) => o.origin === ORIGIN) || { localStorage: [] }).localStorage;
    state = Object.fromEntries(ls.filter((x) => KEEP.includes(x.name)).map((x) => [x.name, x.value]));
    await ctx.close();
    await p.video().saveAs(OUT + clip.name + '.webm');
    summary.push({ clip: clip.name, scenes: R.map((r) => r.id + (r.pass ? ' ✅' : ' ❌')).join(' '), error });
  }
  return summary;
}
`
const runDir = path.resolve(opt['run-dir'] || path.join(process.cwd(), '.playwright-mcp'))
fs.mkdirSync(runDir, { recursive: true })
const file = path.join(runDir, `visual-qa-${feature}${tag ? '-' + tag : ''}.run.js`)
fs.writeFileSync(file, code, 'utf8')
console.log(JSON.stringify({ run: file, work, clips: picked, mask: mask.selectors.length + mask.patterns.length ? mask : undefined }, null, 1))
