import type { Gradient } from '@mywallpaper/sdk'

export const GRADIENT_LUT_SIZE = 256

export const DEFAULT_ACCENT_GRADIENT: Gradient = {
  kind: 'linear',
  angle: 135,
  stops: [
    { at: 0, color: '#f59e42' },
    { at: 0.52, color: '#e85d75' },
    { at: 1, color: '#ffd89b' },
  ],
}

export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

interface ParsedStop extends Rgba {
  at: number
}

function clamp(v: number, lo: number, hi: number): number {
  return v <= lo ? lo : v >= hi ? hi : v
}

export function parseHexRgba(value: unknown): Rgba | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  const raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed
  if (raw.length === 3 || raw.length === 4) {
    const r = parseInt(raw[0]!, 16)
    const g = parseInt(raw[1]!, 16)
    const b = parseInt(raw[2]!, 16)
    const a = raw.length === 4 ? parseInt(raw[3]!, 16) : 15
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)) return null
    return { r: (r * 17) / 255, g: (g * 17) / 255, b: (b * 17) / 255, a: (a * 17) / 255 }
  }
  if (raw.length === 6 || raw.length === 8) {
    const r = parseInt(raw.slice(0, 2), 16)
    const g = parseInt(raw.slice(2, 4), 16)
    const b = parseInt(raw.slice(4, 6), 16)
    const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) : 255
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)) return null
    return { r: r / 255, g: g / 255, b: b / 255, a: a / 255 }
  }
  return null
}

export function normalizeGradient(raw: unknown): Gradient {
  if (!raw || typeof raw !== 'object') return DEFAULT_ACCENT_GRADIENT
  const rec = raw as Record<string, unknown>
  const kind = rec.kind === 'radial' ? 'radial' : 'linear'
  const rawAngle = typeof rec.angle === 'number' && Number.isFinite(rec.angle) ? rec.angle : 135
  const angle = ((rawAngle % 360) + 360) % 360
  const rawStops = Array.isArray(rec.stops) ? rec.stops : []

  const stops: Array<{ at: number; color: string }> = []
  for (const item of rawStops) {
    if (!item || typeof item !== 'object') continue
    const s = item as Record<string, unknown>
    const at = typeof s.at === 'number' && Number.isFinite(s.at) ? clamp(s.at, 0, 1) : null
    const color = typeof s.color === 'string' && parseHexRgba(s.color) !== null ? s.color : null
    if (at !== null && color !== null) {
      stops.push({ at, color })
    }
  }
  if (stops.length < 2) return DEFAULT_ACCENT_GRADIENT
  stops.sort((a, b) => a.at - b.at)
  return { kind, angle, stops }
}

export function rasterizeGradientLut(gradient: Gradient, out: Uint8Array): void {
  const parsed: ParsedStop[] = []
  for (const stop of gradient.stops) {
    const rgba = parseHexRgba(stop.color)
    if (!rgba) continue
    parsed.push({ at: clamp(stop.at, 0, 1), ...rgba })
  }
  if (parsed.length === 0) {
    parsed.push(
      { at: 0, r: 0.96, g: 0.62, b: 0.26, a: 1 },
      { at: 1, r: 1, g: 0.85, b: 0.61, a: 1 },
    )
  } else if (parsed.length === 1) {
    parsed.push({ ...parsed[0]!, at: 1 })
  }
  parsed.sort((a, b) => a.at - b.at)

  const last = parsed.length - 1
  for (let i = 0; i < GRADIENT_LUT_SIZE; i++) {
    const t = i / (GRADIENT_LUT_SIZE - 1)
    let r: number
    let g: number
    let b: number
    let a: number

    if (t <= parsed[0]!.at) {
      const s = parsed[0]!
      r = s.r; g = s.g; b = s.b; a = s.a
    } else if (t >= parsed[last]!.at) {
      const s = parsed[last]!
      r = s.r; g = s.g; b = s.b; a = s.a
    } else {
      let k = 0
      while (k < last - 1 && parsed[k + 1]!.at < t) k++
      const s0 = parsed[k]!
      const s1 = parsed[k + 1]!
      const span = s1.at - s0.at
      const f = span > 1e-6 ? clamp((t - s0.at) / span, 0, 1) : 1
      r = s0.r + (s1.r - s0.r) * f
      g = s0.g + (s1.g - s0.g) * f
      b = s0.b + (s1.b - s0.b) * f
      a = s0.a + (s1.a - s0.a) * f
    }

    const o = i * 4
    out[o] = Math.round(clamp(r, 0, 1) * 255)
    out[o + 1] = Math.round(clamp(g, 0, 1) * 255)
    out[o + 2] = Math.round(clamp(b, 0, 1) * 255)
    out[o + 3] = Math.round(clamp(a, 0, 1) * 255)
  }
}

export function sampleLutCss(lut: Uint8Array, t: number, alphaScale = 1): string {
  const idx = Math.round(clamp(t, 0, 1) * (GRADIENT_LUT_SIZE - 1)) * 4
  const r = lut[idx]!
  const g = lut[idx + 1]!
  const b = lut[idx + 2]!
  const a = clamp((lut[idx + 3]! / 255) * alphaScale, 0, 1)
  return `rgba(${r},${g},${b},${a.toFixed(3)})`
}

export function gradientToCss(gradient: Gradient, angleOverride?: number): string {
  const stops = gradient.stops
    .map((s) => `${s.color} ${(clamp(s.at, 0, 1) * 100).toFixed(1)}%`)
    .join(', ')
  if (gradient.kind === 'radial') {
    return `radial-gradient(circle at 38% 35%, ${stops})`
  }
  const angle = angleOverride !== undefined ? angleOverride : gradient.angle
  return `linear-gradient(${angle.toFixed(1)}deg, ${stops})`
}

export function createCanvasGradient(
  ctx: CanvasRenderingContext2D,
  gradient: Gradient,
  x: number,
  y: number,
  w: number,
  h: number,
): CanvasGradient {
  const cx = x + w * 0.5
  const cy = y + h * 0.5
  let g: CanvasGradient
  if (gradient.kind === 'radial') {
    const r = Math.max(w, h) * 0.58
    g = ctx.createRadialGradient(cx, cy, r * 0.04, cx, cy, r)
  } else {
    // CSS angle: 0deg points up, 90deg points right
    const rad = ((gradient.angle - 90) * Math.PI) / 180
    const dx = Math.cos(rad)
    const dy = Math.sin(rad)
    const halfSpan = (Math.abs(dx) * w + Math.abs(dy) * h) * 0.5
    g = ctx.createLinearGradient(
      cx - dx * halfSpan,
      cy - dy * halfSpan,
      cx + dx * halfSpan,
      cy + dy * halfSpan,
    )
  }
  for (const stop of gradient.stops) {
    g.addColorStop(clamp(stop.at, 0, 1), stop.color)
  }
  return g
}

export function isLightGradient(lut: Uint8Array): boolean {
  let sum = 0
  const samples = 8
  for (let i = 0; i < samples; i++) {
    const idx = Math.round((i / (samples - 1)) * (GRADIENT_LUT_SIZE - 1)) * 4
    const r = lut[idx]! / 255
    const g = lut[idx + 1]! / 255
    const b = lut[idx + 2]! / 255
    sum += 0.299 * r + 0.587 * g + 0.114 * b
  }
  return sum / samples > 0.56
}

export function gradientKey(gradient: Gradient): string {
  return `${gradient.kind}:${gradient.angle.toFixed(1)}:${gradient.stops.map((s) => `${s.at.toFixed(3)}_${s.color}`).join(',')}`
}
