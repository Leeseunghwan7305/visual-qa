// 확대 — 장면에서 look() 으로 확인한 곳을 영상에서 부드럽게 확대했다가 돌아온다 (화면 녹화 앱의 자동 확대처럼)
//  녹화 때는 위치 · 시각만 남기고(wrap.mjs), 조립할 때 ffmpeg zoompan 으로 입힌다 — 녹화 중 화면 배치는 그대로
//  zoompan 은 자른 자리를 정수 픽셀로 옮겨서 움직일 때 떨린다 → 2배로 키운 뒤 자른다

export const RAMP = 0.4 // 확대 · 축소에 걸리는 시간(초)
export const AFTER = 0.6 // look 이 끝난 뒤 조금 더 머문다 (✅/❌ 자막이 뜨는 동안)
export const MIN_ZOOM = 1.2 // 이보다 덜 키울 거면 확대하지 않는다 (이미 크게 보이는 곳)
export const UP = 2 // 떨림을 줄이려고 먼저 키우는 배율

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const n = (v) => Number(v.toFixed(3))

/**
 * look() 기록 → 확대 구간 (녹화 화면 좌표, 겹치지 않게 정리)
 * @param {{ at: number, ms: number, x: number, y: number, w: number, h: number }[]} zooms
 * @param {number} vw 녹화 화면 폭
 * @param {number} vh 녹화 화면 높이
 * @param {{ max?: number, pad?: number }} [o] max = 최대 배율 (기본 2.2), pad = 확인하는 곳 둘레 여백 배수 (기본 1.7)
 * @returns {{ s: number, e: number, z: number, cx: number, cy: number }[]} s = 확대 시작, e = 축소 시작(초)
 */
export function zoomPlan(zooms, vw, vh, { max = 2.2, pad = 1.7 } = {}) {
  const list = []
  for (const q of [...(zooms || [])].sort((a, b) => a.at - b.at)) {
    // 화면 밖으로 삐져나간 부분은 잘라서 본다
    const x0 = clamp(q.x, 0, vw), x1 = clamp(q.x + q.w, 0, vw)
    const y0 = clamp(q.y, 0, vh), y1 = clamp(q.y + q.h, 0, vh)
    if (x1 - x0 < 2 || y1 - y0 < 2) continue
    const z = clamp(Math.min(vw / ((x1 - x0) * pad), vh / ((y1 - y0) * pad)), 1, max)
    if (z < MIN_ZOOM) continue
    const hw = vw / (2 * z), hh = vh / (2 * z)
    list.push({ s: q.at, e: q.at + q.ms / 1000 + AFTER, z, cx: clamp((x0 + x1) / 2, hw, vw - hw), cy: clamp((y0 + y1) / 2, hh, vh - hh) })
  }
  // 앞 구간이 다 돌아오기 전에 다음 확대가 시작되면 앞 구간을 일찍 접는다
  for (let i = 0; i + 1 < list.length; i += 1) {
    const a = list[i], b = list[i + 1]
    if (b.s < a.e + RAMP) {
      a.e = Math.max(a.s + RAMP, b.s - RAMP)
      if (b.s < a.e + RAMP) b.s = a.e + RAMP
      if (b.e < b.s + RAMP) b.e = b.s + RAMP
    }
  }
  return list
}

/**
 * 확대 구간 → ffmpeg 필터 (fps → 2배 키움 → zoompan 으로 fw × fh). 확대할 곳이 없으면 null
 * @param {ReturnType<typeof zoomPlan>} plan
 * @param {number} vw 녹화 화면 폭
 * @param {number} vh 녹화 화면 높이
 * @param {number} fw 결과 폭 (짝수)
 * @param {number} fh 결과 높이 (짝수)
 */
export function zoomFilter(plan, vw, vh, fw, fh) {
  if (!plan.length) return null
  const iw = fw * UP, ih = fh * UP
  const kx = iw / vw, ky = ih / vh
  // 구간마다 0 → 1 → 0 으로 가는 값 (부드럽게: smoothstep). 구간이 겹치지 않아 한 번에 하나만 0 이 아니다
  const amt = plan.map(({ s, e }) => {
    const u = `min(clip((it-${n(s)})/${RAMP},0,1),clip((${n(e + RAMP)}-it)/${RAMP},0,1))`
    return `(${u})*(${u})*(3-2*(${u}))`
  })
  const z = `1+${plan.map((p, i) => `${n(p.z - 1)}*${amt[i]}`).join('+')}`
  const cx = `${iw / 2}+${plan.map((p, i) => `${n(p.cx * kx - iw / 2)}*${amt[i]}`).join('+')}`
  const cy = `${ih / 2}+${plan.map((p, i) => `${n(p.cy * ky - ih / 2)}*${amt[i]}`).join('+')}`
  return `fps=25,scale=${iw}:${ih}:flags=lanczos,zoompan=z='${z}':x='${cx}-iw/zoom/2':y='${cy}-ih/zoom/2':d=1:s=${fw}x${fh}:fps=25`
}
