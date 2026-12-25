import type { Gradient } from '@mywallpaper/sdk'
import { gradientToCss, sampleLutCss } from './gradient.ts'

/**
 * Generates an inline SVG geometric studio sleeve when no SMTC thumbnail is available
 * (e.g., Linux MPRIS or tracks without embedded cover art), harmonizing with the user's accentGradient.
 */
export function buildFallbackCoverUri(gradient: Gradient, lut: Uint8Array): string {
  const c0 = sampleLutCss(lut, 0.08, 1)
  const c1 = sampleLutCss(lut, 0.52, 1)
  const c2 = sampleLutCss(lut, 0.94, 1)
  const angleRad = ((gradient.angle - 90) * Math.PI) / 180
  const x1 = (50 - Math.cos(angleRad) * 50).toFixed(1)
  const y1 = (50 - Math.sin(angleRad) * 50).toFixed(1)
  const x2 = (50 + Math.cos(angleRad) * 50).toFixed(1)
  const y2 = (50 + Math.sin(angleRad) * 50).toFixed(1)

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
    <defs>
      <linearGradient id="g" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">
        <stop offset="0%" stop-color="${c0}"/>
        <stop offset="52%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
      <radialGradient id="v" cx="50%" cy="46%" r="65%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.16"/>
        <stop offset="55%" stop-color="#0b0d14" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#07090f" stop-opacity="0.72"/>
      </radialGradient>
    </defs>
    <rect width="240" height="240" fill="url(#g)"/>
    <rect width="240" height="240" fill="url(#v)"/>
    <circle cx="120" cy="120" r="76" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.2"/>
    <circle cx="120" cy="120" r="56" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="1"/>
    <circle cx="120" cy="120" r="34" fill="#0b0d14" fill-opacity="0.58" stroke="#ffffff" stroke-opacity="0.32" stroke-width="1.2"/>
    <circle cx="120" cy="120" r="8" fill="#fff7e8" fill-opacity="0.88"/>
  </svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export interface EditorialElements {
  root: HTMLElement
  artHalo: HTMLElement
  artImage: HTMLImageElement
  artReflect: HTMLImageElement
  eqBars: [HTMLElement, HTMLElement, HTMLElement]
  eqBadge: HTMLElement
}

export function applyEditorialVisuals(
  els: EditorialElements,
  coverUrl: string,
  coverKey: string,
  gradient: Gradient,
  glowIntensity: number,
  eqEnergy: number,
  timeSec: number,
): void {
  if (els.artImage.dataset.coverKey !== coverKey) {
    els.artImage.dataset.coverKey = coverKey
    els.artImage.src = coverUrl
    els.artReflect.src = coverUrl
  }

  const clampedGlow = Math.max(0, Math.min(1.5, glowIntensity))
  els.artHalo.style.background = gradientToCss(gradient)
  els.artHalo.style.opacity = (0.34 * clampedGlow).toFixed(3)
  els.artReflect.style.opacity = (0.42 * Math.min(1.25, clampedGlow)).toFixed(3)

  if (eqEnergy <= 0.01) {
    els.eqBadge.style.opacity = '0'
  } else {
    els.eqBadge.style.opacity = Math.min(1, eqEnergy).toFixed(3)
    const h0 = 0.25 + 0.72 * (0.5 + 0.5 * Math.sin(timeSec * 6.4)) * eqEnergy
    const h1 = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(timeSec * 8.1 + 1.4)) * eqEnergy
    const h2 = 0.22 + 0.72 * (0.5 + 0.5 * Math.sin(timeSec * 5.7 + 2.7)) * eqEnergy
    els.eqBars[0].style.transform = `scaleY(${h0.toFixed(3)})`
    els.eqBars[1].style.transform = `scaleY(${h1.toFixed(3)})`
    els.eqBars[2].style.transform = `scaleY(${h2.toFixed(3)})`
  }
}
