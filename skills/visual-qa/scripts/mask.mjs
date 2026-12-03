// 회사 화면 가리기 — 녹화할 때 개인정보 · 지정한 곳을 가린다. 영상을 밖(기획자 · 외부 디자이너)에 보낼 수 있게.
//
// scene.json 에  "mask": ["개인정보", ".user-name", { "word": "홍길동" }, { "pattern": "ORD-\\d+" }]
//   - "개인정보"           = 이메일 · 전화번호 · 주민번호 · 카드번호 (따로 "이메일" 처럼 하나만도 된다)
//   - ".user-name" 같은 글 = CSS 선택자 — 그 요소를 흐리게 (사진 · 이름 칸 · 표 열 등)
//   - { "word": "…" }      = 이 글자가 나오는 곳을 가린다
//   - { "pattern": "…" }   = 정규식에 맞는 글자를 가린다
//
// - 글자는 화면 위에 덮개를 얹어 가린다 (회색 상자 — 흐림은 짧은 글자면 읽혀서 안 쓴다). 앱의 DOM 은 바꾸지 않는다
//   (글자를 span 으로 감싸면 React 같은 화면이 깨진다)
// - 덮개 위치는 매 프레임 다시 맞춘다 (스크롤 · 애니메이션 중에도) · 글자가 바뀌면 그 순간 다시 찾는다 → 영상에 맨얼굴이 새지 않게
// - 입력칸 값이 맞으면 칸 전체를 가린다. 자막(판정 · 읽은 값)에서도 같은 글자를 ●●● 로 바꾼다
// - 실패 사진(❌)도 같은 화면이라 같이 가려진다

export const PRESETS = {
  이메일: { source: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.source, flags: 'g' },
  // 숫자는 앞뒤가 숫자가 아닐 때만 (주민번호 가운데를 전화번호로 잘못 잡지 않게)
  주민번호: { source: /(?<!\d)\d{6}[-\s]?[1-4]\d{6}(?!\d)/.source, flags: 'g' },
  카드번호: { source: /(?<!\d)\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}(?!\d)/.source, flags: 'g' },
  전화번호: { source: /(?<!\d)(?:01[016789]|0\d{1,2})[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/.source, flags: 'g' },
}
const GROUPS = { 개인정보: ['이메일', '주민번호', '카드번호', '전화번호'] }
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// scene.mask → { selectors, patterns }  (모르는 이름은 오류 — 가렸다고 믿었는데 안 가려지는 일이 없게)
export function maskConfig(list) {
  const selectors = []
  const patterns = []
  for (const m of [].concat(list || [])) {
    if (typeof m === 'string') {
      if (GROUPS[m]) GROUPS[m].forEach((k) => patterns.push(PRESETS[k]))
      else if (PRESETS[m]) patterns.push(PRESETS[m])
      else if (/^[.#[a-z*]/i.test(m)) selectors.push(m)
      else throw new Error(`mask 에 모르는 이름: "${m}" — 개인정보 · 이메일 · 전화번호 · 주민번호 · 카드번호, CSS 선택자(.이름), { "word": "…" }, { "pattern": "…" } 중 하나`)
    } else if (m && typeof m.word === 'string' && m.word) patterns.push({ source: escapeRe(m.word), flags: 'g' })
    else if (m && typeof m.pattern === 'string') { new RegExp(m.pattern); patterns.push({ source: m.pattern, flags: 'g' + (m.flags || '').replace(/g/g, '') }) }
    else throw new Error('mask 항목을 읽지 못했습니다: ' + JSON.stringify(m))
  }
  return { selectors, patterns }
}

// 자막 · 판정 글에서 가릴 글자를 ●●● 로 (브라우저 · Node 양쪽에서 쓴다)
export function hideText(s, patterns) {
  let out = String(s ?? '')
  for (const p of patterns) out = out.replace(new RegExp(p.source, p.flags), '●●●')
  return out
}

// 브라우저에 넣는 스크립트 (context.addInitScript(maskInit, cfg)) — 바깥 변수를 쓰지 않는다
export function maskInit(cfg) {
  if (!cfg || (!cfg.selectors.length && !cfg.patterns.length)) return
  const res = cfg.patterns.map((p) => new RegExp(p.source, p.flags))
  const SKIP = '#__vqa_mask,#__cap,script,style,noscript'
  let layer = null
  let ranges = []
  let inputs = []
  const css = () => {
    if (!cfg.selectors.length || !document.head || document.getElementById('__vqa_mask_css')) return
    const st = document.createElement('style')
    st.id = '__vqa_mask_css'
    st.textContent = cfg.selectors.join(',') + '{filter:blur(14px)!important}'
    document.head.appendChild(st)
  }
  const scan = () => {
    ranges = []; inputs = []
    if (!res.length || !document.body) return
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const t = n.nodeValue
      if (!t || !t.trim()) continue
      for (const re of res) {
        re.lastIndex = 0
        for (let m = re.exec(t); m; m = re.exec(t)) {
          if (!m[0]) { re.lastIndex++; continue }
          const r = document.createRange()
          r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length)
          ranges.push(r)
        }
      }
    }
    for (const el of document.querySelectorAll('input,textarea')) {
      const v = el.value || ''
      if (v && res.some((re) => { re.lastIndex = 0; return re.test(v) })) inputs.push(el)
    }
  }
  const draw = () => {
    if (!res.length || !document.body) return
    if (!layer || !layer.isConnected) {
      layer = document.createElement('div')
      layer.id = '__vqa_mask'
      layer.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483644'
      document.documentElement.appendChild(layer)
    }
    const rects = []
    for (const r of ranges) for (const b of r.getClientRects()) if (b.width && b.height) rects.push(b)
    for (const el of inputs) { const b = el.getBoundingClientRect(); if (b.width && b.height) rects.push(b) }
    while (layer.children.length < rects.length) {
      const d = document.createElement('div')
      d.style.cssText = 'position:fixed;background:#94a3b8;border-radius:4px'
      layer.appendChild(d)
    }
    Array.from(layer.children).forEach((d, i) => {
      const b = rects[i]
      if (!b) { d.style.display = 'none'; return }
      d.style.display = ''
      d.style.left = b.left - 2 + 'px'; d.style.top = b.top - 1 + 'px'
      d.style.width = b.width + 4 + 'px'; d.style.height = b.height + 2 + 'px'
    })
  }
  const update = () => { css(); scan(); draw() }
  // 글자가 바뀌면 그리기 전에 바로 (MutationObserver 는 화면을 그리기 전에 돈다). 덮개 자체의 변화는 무시
  new MutationObserver((ms) => {
    if (ms.every((m) => layer && (m.target === layer || layer.contains(m.target)))) return
    update()
  }).observe(document, { subtree: true, childList: true, characterData: true })
  document.addEventListener('input', update, true)
  document.addEventListener('DOMContentLoaded', update)
  // 위치는 매 프레임 (스크롤 · 애니메이션 · 크기 변화)
  const loop = () => { draw(); requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
  update()
}
