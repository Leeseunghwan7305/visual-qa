// 영상의 시작 · 끝 화면과 판정 표시 — build.mjs · compare.mjs 가 같이 쓴다 (같은 모양)
//  배경: 남색 → 보라 비스듬한 그라데이션 (ffmpeg gradients, 없으면 단색)
//  글자: ASS 로 입힌다. 이모지(✅ ❌)는 글꼴마다 빈 네모로 나오기도 해서 색 점(●)으로 바꾼다
import { execFileSync } from 'node:child_process'

export const BG = '0x0f172a'
// ASS 색은 &HBBGGRR&
export const C = { white: '&HFFFFFF&', dim: '&HE1D5CB&', faint: '&HB8A394&', accent: '&HFCB4A5&', green: '&H80DE4A&', red: '&H7171F8&', yellow: '&H24BFFB&' }
export const dot = (pass) => `{\\c${pass ? C.green : C.red}}●{\\c${C.white}}`
/** 캡션 글 속 ✅ / ❌ → 색 점 */
export const emojiToDot = (s) => String(s).replace(/✅/g, dot(true)).replace(/❌/g, dot(false))
const assSafe = (s) => String(s).replace(/<[^>]+>/g, '').replace(/[{}]/g, '').replace(/\r?\n/g, ' ')
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

let gradOk = null
/** 시작 · 끝 화면 영상 (d 초). run = ffmpeg 실행 함수, enc = 인코딩 옵션 */
export function cardFile(ff, run, enc, file, w, h, d) {
  if (gradOk === null) { try { gradOk = /\bgradients\b/.test(execFileSync(ff, ['-hide_banner', '-filters'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()) } catch { gradOk = false } }
  const src = gradOk
    ? `gradients=s=${w}x${h}:c0=0x0b1120:c1=0x1e1b4b:x0=0:y0=0:x1=${w}:y1=${h}:nb_colors=2:speed=0:r=25:d=${d}`
    : `color=c=${BG}:s=${w}x${h}:d=${d}`
  run(['-f', 'lavfi', '-i', src, ...enc, file])
  return file
}

const at = (x, y) => `\\an5\\pos(${Math.round(x)},${Math.round(y)})`
const bar = (W, H, x, y, w) => `{${at(x, y)}\\p1\\c${C.accent}\\bord0\\shad0}m 0 0 l ${Math.round(w)} 0 ${Math.round(w)} ${Math.max(3, Math.round(H * 0.005))} 0 ${Math.max(3, Math.round(H * 0.005))}{\\p0}`

/** 시작 화면 글자 — [layer, text] 목록 (스타일은 Title) */
export function introLines(W, H, { kicker, title, sub }) {
  return [
    `{${at(W / 2, H * 0.37)}\\fs${Math.round(H * 0.026)}\\b1\\fsp${Math.round(H * 0.003)}\\c${C.accent}}${assSafe(kicker)}`,
    `{${at(W / 2, H * 0.47)}\\fs${Math.round(H * 0.068)}\\b1}${cut(assSafe(title), 30)}`,
    bar(W, H, W / 2, H * 0.555, H * 0.07),
    `{${at(W / 2, H * 0.61)}\\fs${Math.round(H * 0.028)}\\b0\\c${C.dim}}${assSafe(sub)}`,
  ]
}

/**
 * 끝 화면 글자 — 큰 결과 + 장면별 한 줄 (최대 8개)
 * @param {{ head: string, ok: boolean, sub: string, items: { pass: boolean | null, id: string, text: string, note?: string }[] }} o
 */
export function outroLines(W, H, { head, ok, sub, items }) {
  const fs = Math.round(H * 0.028)
  const shown = items.slice(0, 8)
  const lh = fs * 1.75
  const left = W >= H ? W * 0.3 : W * 0.08 // 세로 화면(휴대폰만 찍은 영상)은 왼쪽부터
  const top = H * 0.5 - ((shown.length - 1) * lh) / 2 + H * 0.06
  const out = [
    `{${at(W / 2, top - H * 0.2)}\\fs${Math.round(H * 0.07)}\\b1\\c${ok ? C.green : C.red}}${assSafe(head)}`,
    `{${at(W / 2, top - H * 0.12)}\\fs${Math.round(H * 0.026)}\\b0\\c${C.dim}}${assSafe(sub)}`,
  ]
  shown.forEach((it, i) => {
    const mark = it.pass === null ? `{\\c${C.faint}}○{\\c${C.white}}` : dot(it.pass)
    out.push(`{\\an4\\pos(${Math.round(left)},${Math.round(top + i * lh)})\\fs${fs}\\b0}${mark}  {\\b1\\c${C.yellow}}${assSafe(it.id)}{\\b0\\c${C.white}}  ${cut(assSafe(it.text), 34)}${it.note ? `{\\c${C.faint}}  ·  ${cut(assSafe(it.note), 24)}` : ''}`)
  })
  if (items.length > shown.length) out.push(`{\\an4\\pos(${Math.round(left)},${Math.round(top + shown.length * lh)})\\fs${Math.round(fs * 0.85)}\\c${C.faint}}… 외 ${items.length - shown.length}개`)
  return out
}
