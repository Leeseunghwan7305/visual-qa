// 장면 폴더(scene.json + clipN.body.js)를 녹화 코드 하나로 묶는다 — Playwright MCP browser_run_code_unsafe 의 filename 으로 넘겨 한 번에 실행.
//
//   node wrap.mjs <장면폴더> [--only clip2,clip3] [--work 작업폴더] [--run-dir 폴더] [--domcap on] [--base 주소] [--tag before|after] [--sharp on] [--layout warn|fail|off]
//
// - 클립을 순서대로 하나씩 녹화한다 (동시에 돌리지 않는다). 앞 클립의 브라우저 저장소 데이터(scene.json 의 keep 키)를 다음 클립에 넘긴다
// - --only 면 그 클립만 다시 찍는다. 앞 클립 데이터는 작업폴더에 남은 <앞 클립>.storage.json 에서 가져온다
// - 녹화 코드는 파일을 쓸 수 없어서, 결과(판정 · 자막 시각)를 브라우저 저장소에 넣고 storageState 로 <clip>.storage.json 에 내보낸다
//   (build.mjs 가 거기서 결과를 꺼낸다)
// - MCP 는 작업 디렉터리 밖 파일을 못 읽으므로 실행 파일은 --run-dir (기본: 지금 폴더/.playwright-mcp) 에 쓴다
// - --base 로 scene.json 의 주소 대신 다른 서버(예: 바뀌기 전 버전)를 찍는다. --tag 를 주면 작업폴더가 <기능>/<tag> 로 나뉜다 (compare.mjs 가 쓴다)
// - scene.json 의 mask 가 있으면 녹화 화면 · 실패 사진 · 자막에서 그 글자 · 요소를 가린다 (mask.mjs)
// - 자막은 화면에 띄우지 않고 시각만 남긴다 (build.mjs 가 조립 때 선명하게 입힌다). --domcap on 이면 화면에도 띄운다
// - 빠른 녹화(기본): 자막 · 판정 · 강조처럼 보는 사람을 위한 멈춤은 실제로 기다리지 않고 「멈춤 표시(holds)」만 남긴다 → build · compare 가
//   그 화면을 늘려 붙인다 (녹화 시간 약 절반). 예전처럼 실제로 기다리려면 --fast off 또는 scene.json "fast": false
// - 선명 모드(--sharp on 또는 scene.json "sharp": true): Playwright 녹화 대신 2배 해상도 스크린샷을 이어 찍는다 (<clip>.frames/).
//   글자 · 1px 선이 또렷하고 확대한 곳도 선명하다. 대신 초당 10~15장이라 빠른 애니메이션은 조금 끊겨 보인다 (frames.mjs 가 영상으로 만든다)
// - 화면 문제 자동 검사(layout.mjs): 판정(done) 순간마다 가로 넘침 · 글자 잘림 · 겹침 · 깨진 이미지를 찾아 빨간 점선 + ⚠ 자막으로 남긴다.
//   --layout fail 이면 그 장면을 ❌ 로, --layout off · scene.json "layout": false 면 끈다
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { maskConfig, maskInit, hideText } from './mask.mjs'
import { scanLayout, freshIssues } from './layout.mjs'
import { clipHash } from './changes.mjs'
import { loadAuth } from './login.mjs'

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
// 저장된 로그인 상태 (scene.json "auth", login.mjs) — 클립 설정 "auth": false 면 그 클립은 로그아웃 상태로
const auth = loadAuth(scene.auth)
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
  return `{ name: ${JSON.stringify(name)}, hash: ${JSON.stringify(clipHash(sceneDir, scene, name, opt))}, w: ${w}, h: ${h}, fresh: ${!!c.fresh}, auth: ${c.auth !== false && !!auth}, body: async ({ p, BASE, W, cap, rule, done, click, look }) => {\n${helpers}\n${body}\n} }`
})

const out = work.replace(/\\/g, '/') + '/'
const code = `async (page) => {
  const OUT = ${JSON.stringify(out)};
  const BASE = ${JSON.stringify(base)};
  const ORIGIN = ${JSON.stringify(new URL(base).origin)};
  const KEEP = ${JSON.stringify(keep)};
  const AUTH = ${JSON.stringify(auth)};
  const DOMCAP = ${opt.domcap === 'on'};
  const FAST = ${opt.fast !== 'off' && scene.fast !== false};
  const SHARP = ${opt.sharp ? opt.sharp === 'on' : scene.sharp === true};
  const LAYOUT = ${JSON.stringify(opt.layout || (scene.layout === false ? 'off' : 'warn'))};
  const LAYOUT_OPT = ${JSON.stringify({ ignore: scene.layoutIgnore || [] })};
  const scanLayout = ${scanLayout.toString()};
  const freshIssues = ${freshIssues.toString()};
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
    const ctx = await browser.newContext({ viewport: { width: clip.w, height: clip.h }, ...(clip.auth ? { storageState: AUTH } : {}), ...(SHARP ? { deviceScaleFactor: 2 } : { recordVideo: { dir: OUT + 'raw', size: { width: clip.w, height: clip.h } } }), locale:${JSON.stringify(scene.locale || 'ko-KR')} });
    await ctx.addInitScript((st) => {
      try { if (st && !sessionStorage.getItem('__restored')) { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); sessionStorage.setItem('__restored', '1'); } } catch {}
      const css = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483647;background:rgba(15,23,42,.9);color:#fff;padding:12px 22px;border-radius:14px;font:600 19px "Pretendard","Malgun Gothic",sans-serif;max-width:92vw;text-align:center;pointer-events:none;line-height:1.45';
      const show = () => { let t; try { t = sessionStorage.getItem('__cap'); } catch {} if (!t || !document.body) return; let d = document.getElementById('__cap'); if (!d) { d = document.createElement('div'); d.id = '__cap'; d.style.cssText = css; document.body.appendChild(d); } if (d.dataset.t !== t) { d.dataset.t = t; d.innerHTML = t; } };
      setInterval(show, 150);
      // 화면이 잠잠한지 재는 시계 — 앱 화면이 마지막으로 바뀐 때 (녹화용 덧그림: 커서 · 자막 · 강조 · 가림은 빼고)
      window.__vqaLast = performance.now();
      const ours = (n) => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return !!(e && e.closest && e.closest('#__cur,#__cap,#__vqa_mask,#__vqa_mask_css,[data-vqa]')); };
      new MutationObserver((ms) => {
        for (const m of ms) {
          if (ours(m.target)) continue;
          if (m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every(ours) && (m.addedNodes.length || m.removedNodes.length)) continue;
          window.__vqaLast = performance.now(); return;
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      for (const ev of ['input', 'keydown', 'scroll', 'transitionstart']) addEventListener(ev, () => { window.__vqaLast = performance.now(); }, true);
      // 화살표 커서 — 마우스가 옮겨 가면 미끄러지듯 따라간다 (Playwright 의 마우스는 순간이동이라 보는 사람이 어디로 가는지 모른다)
      const cursor = () => {
        if (!document.body || document.getElementById('__cur')) return;
        const c = document.createElement('div'); c.id = '__cur';
        let at = null; try { at = JSON.parse(sessionStorage.getItem('__cur') || 'null'); } catch {}
        const x = at ? at[0] : innerWidth / 2, y = at ? at[1] : innerHeight / 2;
        c.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:30px;z-index:2147483647;pointer-events:none;transition:transform .32s cubic-bezier(.3,.7,.3,1);transform:translate(' + x + 'px,' + y + 'px)';
        c.innerHTML = '<svg width="22" height="30" viewBox="0 0 22 30"><path d="M2 2 L2 24 L7.5 18.5 L11 27 L14.5 25.5 L11 17 L19 17 Z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
        document.body.appendChild(c);
      };
      document.addEventListener('DOMContentLoaded', cursor);
      setInterval(cursor, 300);
      document.addEventListener('mousemove', (e) => {
        cursor(); const c = document.getElementById('__cur');
        if (c) c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)';
        try { sessionStorage.setItem('__cur', JSON.stringify([e.clientX, e.clientY])); } catch {}
      }, true);
      document.addEventListener('mousedown', (e) => { const r = document.createElement('div'); r.dataset.vqa = '1'; r.style.cssText = 'position:fixed;left:' + (e.clientX - 18) + 'px;top:' + (e.clientY - 18) + 'px;width:36px;height:36px;border-radius:50%;border:3px solid #f59e0b;background:rgba(245,158,11,.25);z-index:2147483646;pointer-events:none;transition:transform .5s,opacity .5s'; document.body.appendChild(r); requestAnimationFrame(() => { r.style.transform = 'scale(1.8)'; r.style.opacity = '0'; }); setTimeout(() => r.remove(), 600); }, true);
    }, state);
    if (MASK.selectors.length || MASK.patterns.length) await ctx.addInitScript(${maskInit.toString()}, MASK);
    ctx.setDefaultTimeout(8000); // 없는 요소를 오래 기다리지 않는다 — MCP 호출 시간 한도를 넘으면 브라우저가 닫힌다
    const p = await ctx.newPage();
    // 이 클립이 지나간 페이지 (scenes.mjs 가 보여 준다 — 앱 코드가 바뀌면 어느 클립을 다시 찍을지 고르는 데 쓴다)
    const paths = [];
    p.on('framenavigated', (f) => { if (f === p.mainFrame()) { try { const u = new URL(f.url()); if (u.origin === ORIGIN && !paths.includes(u.pathname)) paths.push(u.pathname); } catch {} } });
    // 녹화 영상은 페이지가 처음 그려질 때 시작한다 (빈 about:blank 는 그려지지 않아, 첫 이동이 느리면 영상 시계가 늦게 출발한다).
    // 곧바로 어두운 빈 화면을 그려 영상 시작 = t0 으로 맞춘다 — 자막 · 멈춤 · 확대 시각이 화면과 어긋나지 않게
    const t0 = Date.now();
    await p.setContent('<html style="background:#0f172a;height:100%"></html>').catch(() => {});
    const seenLayout = new Set();
    const marks = []; const R = []; const caps = []; const shots = []; const zooms = []; const holds = [];
    const now = () => (Date.now() - t0) / 1000;
    // 선명 모드: 장면이 도는 동안 2배 해상도 사진을 쉬지 않고 찍는다 (찍기 시작한 시각을 남긴다 — frames.mjs 가 그 시각대로 붙인다)
    const frames = []; let shooting = SHARP, fend = 0;
    const shooter = SHARP ? (async () => {
      while (shooting) {
        const t = now();
        const ok = await p.screenshot({ path: OUT + clip.name + '.frames/' + String(frames.length + 1).padStart(6, '0') + '.jpg', type: 'jpeg', quality: 90, caret: 'initial', timeout: 500 }).then(() => true, () => false);
        if (ok) frames.push(t); else await new Promise((r) => setTimeout(r, 30));
      }
    })() : null;
    const stopShooting = async () => { if (!shooter) return; shooting = false; await shooter; fend = now(); };
    // 진행 중인 요청 (오래 걸리는 연결 — 실시간 알림 · 웹소켓 — 은 3초 지나면 세지 않는다)
    const inflight = new Map();
    p.on('request', (r) => { if (!['eventsource', 'websocket'].includes(r.resourceType())) inflight.set(r, Date.now()); });
    p.on('requestfinished', (r) => inflight.delete(r)); p.on('requestfailed', (r) => inflight.delete(r));
    const busy = () => { const t = Date.now(); for (const s of inflight.values()) if (t - s < 3000) return true; return false; };
    const sleep = (ms) => p.waitForTimeout(ms);
    // 장면의 W(ms) — 빠른 녹화면 「최대 ms」: 요청이 다 끝나고 화면이 QUIET 초 동안 안 바뀌면 바로 넘어간다
    // (입력 뒤 검색처럼 잠깐 쉬었다 바뀌는 화면도 놓치지 않게 0.4초는 지켜본다). 끝없는 애니메이션(로딩 점 등)은 보지 않는다
    const QUIET = 400;
    const W = async (ms = 700) => {
      if (!FAST || ms <= QUIET + 100) return sleep(ms);
      const end = Date.now() + ms;
      await sleep(QUIET); // 기다리기 시작한 뒤 적어도 QUIET 동안은 지켜본다 (입력 뒤 0.25초 쉬었다 검색하는 화면 등)
      while (Date.now() < end - 60) {
        const idle = await p.evaluate(() => {
          const anim = document.getAnimations ? document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity && !(a.effect.target && a.effect.target.closest && a.effect.target.closest('#__cur,[data-vqa]'))) : false;
          return anim ? 0 : performance.now() - (window.__vqaLast || 0);
        }).catch(() => 0);
        if (idle >= QUIET && !busy()) return;
        await sleep(60);
      }
      const left = end - Date.now(); if (left > 0) await sleep(left);
    };
    // 보는 사람을 위한 멈춤 — 실제로 기다리지 않고 「여기서 ms 만큼 화면을 멈춤」만 남긴다 (build.mjs 가 그 화면을 늘려 붙인다).
    // 화면에 바뀐 것이 녹화에 담기도록 잠깐(0.15초) 실제로 기다린 뒤의 화면을 멈춘다.
    // 페이지가 반응할 시간이 필요한 곳(클릭 뒤 · 이동 뒤)은 W 로 실제로 기다린다. FAST 가 꺼지면 예전처럼 실제로 기다린다
    const H = async (ms) => {
      if (!FAST) return W(ms);
      const real = Math.min(ms, 150);
      await W(real);
      holds.push({ at: now(), ms: ms - real });
    };
    const cap = async (html) => { if (p.url() === 'about:blank') await p.goto(BASE); html = hide(html); caps.push({ at: now(), text: html }); if (DOMCAP) await p.evaluate((h) => sessionStorage.setItem('__cap', h), html).catch(() => {}); await H(250); };
    const rule = async (id, text) => { marks.push({ id, text, at: now() }); await cap('<b style="color:#fbbf24">' + id + '</b> · ' + text); await H(900); };
    const done = async (id, pass, detail = '') => {
      // 화면 문제 자동 검사 — 판정 순간의 화면 (앞 장면에서 알린 것은 빼고)
      const issues = LAYOUT === 'off' ? [] : freshIssues(seenLayout, await p.evaluate(scanLayout, LAYOUT_OPT).catch(() => []));
      if (LAYOUT === 'fail' && issues.length) { pass = false; detail = (detail ? detail + ' · ' : '') + '화면 문제 ' + issues.length + '개'; }
      detail = hide(detail); R.push({ id, pass: !!pass, detail: String(detail), ...(issues.length ? { layout: issues.map((x) => ({ kind: x.kind, where: hide(x.where), detail: hide(x.detail) })) } : {}) });
      if (!pass) { const f = clip.name + '-' + id + '-fail.png'; await p.screenshot({ path: OUT + f }).catch(() => {}); shots.push(f); }
      await cap((pass ? '✅' : '❌') + ' <b>' + id + '</b> ' + (pass ? '통과' : '실패') + (detail ? ' · ' + detail : '')); await H(1400);
      if (issues.length) {
        // 문제 자리에 빨간 점선 — 보는 사람이 어디인지 알게
        await p.evaluate(([bs, ms]) => { for (const b of bs) { if (!b) continue; const d = document.createElement('div'); d.dataset.vqa = '1'; d.style.cssText = 'position:fixed;left:' + (b.x - 4) + 'px;top:' + (b.y - 4) + 'px;width:' + (b.w + 8) + 'px;height:' + (b.h + 8) + 'px;border:3px dashed #ef4444;border-radius:6px;background:rgba(239,68,68,.08);z-index:2147483645;pointer-events:none'; document.body.appendChild(d); setTimeout(() => d.remove(), ms); } }, [issues.map((x) => x.box), FAST ? 700 : 2000]).catch(() => {});
        await W(120);
        await cap('⚠ <b>' + id + '</b> 화면 문제 · ' + issues.map((x) => x.kind).filter((k, i, a) => a.indexOf(k) === i).join(' · ')); await H(1600);
      }
    };
    // 커서가 누를 곳으로 미끄러져 간 뒤(0.35초, 실제로 보여야 하는 움직임) 누른다. 누른 뒤 화면이 반응하는 시간은 실제로 기다린다
    const click = async (loc) => {
      await loc.scrollIntoViewIfNeeded();
      const b = await loc.boundingBox().catch(() => null);
      if (b) await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await W(350);
      await loc.click();
      await W(FAST ? 450 : 600);
    };
    // 확인하는 곳을 주황 테두리로 강조 — 그 자리 · 시각을 남겨 build.mjs 가 영상에서 확대한다 (look(loc, ms, { zoom: false }) 면 확대 안 함)
    const look = async (loc, ms = 1300, o = {}) => {
      await loc.scrollIntoViewIfNeeded().catch(() => {});
      const b = await loc.boundingBox().catch(() => null);
      const keep = FAST ? 700 : ms; // 테두리가 실제로 남아 있는 시간 — 뒤따르는 판정(✅/❌)의 멈춘 화면에도 보이게
      if (b) await p.evaluate(([x, y, w, h, ms]) => { const d = document.createElement('div'); d.dataset.vqa = '1'; d.style.cssText = 'position:fixed;left:' + (x - 6) + 'px;top:' + (y - 6) + 'px;width:' + (w + 12) + 'px;height:' + (h + 12) + 'px;border:3px solid #f59e0b;border-radius:10px;box-shadow:0 0 0 4px rgba(245,158,11,.25);z-index:2147483645;pointer-events:none;transition:opacity .3s'; document.body.appendChild(d); setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 300); }, ms); }, [b.x, b.y, b.width, b.height, keep]);
      if (b) await W(120); // 테두리가 녹화 화면에 그려질 때까지
      if (b && o.zoom !== false) zooms.push({ at: now(), ms, x: b.x, y: b.y, w: b.width, h: b.height });
      await H(ms);
    };
    let error = null;
    try { await clip.body({ p, BASE, W, cap, rule, done, click, look }); }
    catch (e) {
      error = String((e && e.message) || e).slice(0, 400);
      const f = clip.name + '-error.png'; await p.screenshot({ path: OUT + f }).catch(() => {}); shots.push(f);
      await cap('❌ 장면 도중 멈춤 · ' + error.slice(0, 80)).catch(() => {}); await W(1500);
    }
    await stopShooting();
    // 결과를 저장소에 넣고 storageState 로 파일에 내보낸다 (녹화 코드는 파일을 직접 쓸 수 없다)
    const visited = [...paths]; // 결과를 저장하려고 앱 주소로 돌아가는 것은 빼고
    if (!p.url().startsWith(ORIGIN)) await p.goto(BASE).catch(() => {});
    await p.evaluate((r) => localStorage.setItem('__e2e_result', JSON.stringify(r)), { R, marks, caps, error, shots, zooms, holds, hash: clip.hash, paths: visited, vw: clip.w, vh: clip.h, dpr: SHARP ? 2 : 1, frames: SHARP ? frames : undefined, fend: SHARP ? fend : undefined }).catch(() => {});
    // 내보내는 파일에는 결과 · 넘길 데이터만 — 로그인 쿠키 · 토큰은 남기지 않는다
    await ctx.clearCookies().catch(() => {});
    await p.evaluate((keep) => { for (const k of Object.keys(localStorage)) if (k !== '__e2e_result' && !keep.includes(k)) localStorage.removeItem(k); }, KEEP).catch(() => {});
    const st = await ctx.storageState({ path: OUT + clip.name + '.storage.json' });
    const ls = (st.origins.find((o) => o.origin === ORIGIN) || { localStorage: [] }).localStorage;
    state = Object.fromEntries(ls.filter((x) => KEEP.includes(x.name)).map((x) => [x.name, x.value]));
    await ctx.close();
    if (!SHARP) await p.video().saveAs(OUT + clip.name + '.webm');
    summary.push({ clip: clip.name, scenes: R.map((r) => r.id + (r.pass ? ' ✅' : ' ❌') + (r.layout ? ' ⚠' : '')).join(' '), error, layout: R.flatMap((r) => (r.layout || []).map((x) => r.id + ': ' + x.kind + ' · ' + x.where)), ...(SHARP ? { frames: frames.length, fps: +(frames.length / Math.max(fend, 0.1)).toFixed(1) } : {}) });
  }
  return summary;
}
`
const runDir = path.resolve(opt['run-dir'] || path.join(process.cwd(), '.playwright-mcp'))
fs.mkdirSync(runDir, { recursive: true })
const file = path.join(runDir, `visual-qa-${feature}${tag ? '-' + tag : ''}.run.js`)
fs.writeFileSync(file, code, 'utf8')
console.log(JSON.stringify({ run: file, work, clips: picked, mask: mask.selectors.length + mask.patterns.length ? mask : undefined }, null, 1))
