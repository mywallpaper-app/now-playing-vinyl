import type { Gradient } from '@mywallpaper/sdk'
import { createCanvasGradient, gradientKey, sampleLutCss } from './gradient.ts'

export interface TurntableDrawState {
  angle: number
  progress: number
  tonearmEnabled: boolean
  tonearmPos: number // 0 = parked on rest, 1 = seated on groove
  grooveSheen: number
  glowIntensity: number
  isPlaying: boolean
  rpm: number
  gradient: Gradient
  lut: Uint8Array
  artwork: HTMLImageElement | null
  prevArtwork: HTMLImageElement | null
  artFade: number
}

// Logical dimensions of the turntable stage (CSS px at scale 1.0)
export const TURNTABLE_W = 248
export const TURNTABLE_H = 224

const CX = 110
const CY = 112
const DISC_R = 85
const PLATTER_R = 90.5
const RING_R = 97.5
const LABEL_R = 31.5

const PIVOT_X = 219
const PIVOT_Y = 40
const ARM_LEN = 130
const REST_ANGLE = 1.61
const OUTER_GROOVE_ANGLE = 2.005
const INNER_GROOVE_ANGLE = 2.235

export class TurntableRenderer {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D | null
  private dpr = 0

  // Pre-baked offscreen caches (rebuilt ONLY on dpr / theme / sheen / glow changes)
  private platterBaseCache: HTMLCanvasElement | null = null
  private platterBaseDpr = 0
  private discCache: HTMLCanvasElement | null = null
  private discCacheDpr = 0
  private labelOverlayCache: HTMLCanvasElement | null = null
  private labelOverlayDpr = 0
  private tonearmBaseCache: HTMLCanvasElement | null = null
  private tonearmBaseDpr = 0
  private sheenCache: HTMLCanvasElement | null = null
  private sheenCacheKey = ''
  private haloCache: HTMLCanvasElement | null = null
  private haloCacheKey = ''
  private labelCacheKey = ''
  private proceduralLabel: HTMLCanvasElement | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    // Lazy allocation: canvas backing store is sized only when turntable form actually draws.
  }

  private invalidateDprCaches(): void {
    this.platterBaseCache = null
    this.platterBaseDpr = 0
    this.discCache = null
    this.discCacheDpr = 0
    this.labelOverlayCache = null
    this.labelOverlayDpr = 0
    this.tonearmBaseCache = null
    this.tonearmBaseDpr = 0
    this.sheenCache = null
    this.sheenCacheKey = ''
    this.haloCache = null
    this.haloCacheKey = ''
    this.proceduralLabel = null
    this.labelCacheKey = ''
  }

  release(): void {
    if (this.canvas.width !== 0 || this.canvas.height !== 0) {
      this.canvas.width = 0
      this.canvas.height = 0
    }
    this.dpr = 0
    this.invalidateDprCaches()
  }

  configureCanvas(): void {
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(TURNTABLE_W * nextDpr)
    const targetH = Math.round(TURNTABLE_H * nextDpr)
    if (this.canvas.width !== targetW || this.canvas.height !== targetH || this.dpr !== nextDpr) {
      this.dpr = nextDpr
      this.canvas.width = targetW
      this.canvas.height = targetH
      this.invalidateDprCaches()
    }
  }

  /** Pre-bakes ambient optical halo radial gradient behind the platter. */
  private ensureHaloCache(gradient: Gradient, lut: Uint8Array, glowIntensity: number): HTMLCanvasElement {
    const glowScale = Math.min(1.5, Math.max(0, glowIntensity))
    const key = `${this.dpr}:${gradientKey(gradient)}:${glowScale.toFixed(2)}`
    if (this.haloCache && this.haloCacheKey === key) return this.haloCache

    const baseR = RING_R + 22
    const size = Math.ceil(baseR * 2 + 4)
    const off = document.createElement('canvas')
    off.width = Math.round(size * this.dpr)
    off.height = Math.round(size * this.dpr)
    const ctx = off.getContext('2d')
    if (ctx) {
      ctx.scale(this.dpr, this.dpr)
      const c = size * 0.5
      const halo = ctx.createRadialGradient(c, c, DISC_R * 0.52, c, c, baseR)
      halo.addColorStop(0, sampleLutCss(lut, 0.18, 0.24 * glowScale))
      halo.addColorStop(0.55, sampleLutCss(lut, 0.55, 0.14 * glowScale))
      halo.addColorStop(1, sampleLutCss(lut, 0.9, 0))
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(c, c, baseR, 0, Math.PI * 2)
      ctx.fill()
    }

    this.haloCache = off
    this.haloCacheKey = key
    return off
  }

  /**
   * Pre-bakes the machined dark-titanium platter base INCLUDING its soft drop shadow (`shadowBlur = 16`),
   * eliminating per-frame Gaussian blur work completely during playback.
   */
  private ensurePlatterBaseCache(): HTMLCanvasElement {
    if (this.platterBaseCache && this.platterBaseDpr === this.dpr) return this.platterBaseCache

    const off = document.createElement('canvas')
    off.width = Math.round(TURNTABLE_W * this.dpr)
    off.height = Math.round(TURNTABLE_H * this.dpr)
    const ctx = off.getContext('2d')
    if (ctx) {
      ctx.scale(this.dpr, this.dpr)
      ctx.save()
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)'
      ctx.shadowBlur = 16
      ctx.shadowOffsetY = 6
      const platterGrad = ctx.createLinearGradient(
        CX - PLATTER_R,
        CY - PLATTER_R,
        CX + PLATTER_R,
        CY + PLATTER_R,
      )
      platterGrad.addColorStop(0, '#363b48')
      platterGrad.addColorStop(0.32, '#1a1d26')
      platterGrad.addColorStop(0.68, '#101219')
      platterGrad.addColorStop(1, '#2d3340')
      ctx.fillStyle = platterGrad
      ctx.beginPath()
      ctx.arc(CX, CY, PLATTER_R, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    this.platterBaseCache = off
    this.platterBaseDpr = this.dpr
    return off
  }

  /**
   * Pre-bakes BOTH the 48 chamfered Technics strobe speed dots AND the micro-groove lacquer vinyl disc
   * into a single rotating offscreen surface (1 `drawImage` per frame instead of 48 arcs + disc blit).
   */
  private ensureDiscCache(): HTMLCanvasElement {
    if (this.discCache && this.discCacheDpr === this.dpr) return this.discCache
    const pad = 4
    const size = Math.ceil((PLATTER_R + pad) * 2)
    const off = document.createElement('canvas')
    off.width = Math.round(size * this.dpr)
    off.height = Math.round(size * this.dpr)
    const ctx = off.getContext('2d')
    if (!ctx) return off

    ctx.scale(this.dpr, this.dpr)
    const c = size * 0.5

    // 48 strobe speed dots along the chamfered platter edge (baked into rotating platter surface!)
    const dotCount = 48
    const dotR = PLATTER_R - 2.6
    ctx.fillStyle = 'rgba(220, 230, 248, 0.24)'
    for (let i = 0; i < dotCount; i++) {
      const a = (i / dotCount) * Math.PI * 2
      ctx.beginPath()
      ctx.arc(c + Math.cos(a) * dotR, c + Math.sin(a) * dotR, i % 4 === 0 ? 1.15 : 0.65, 0, Math.PI * 2)
      ctx.fill()
    }

    // Deep lacquer vinyl body with subtle radial sheen
    const base = ctx.createRadialGradient(c, c, LABEL_R, c, c, DISC_R)
    base.addColorStop(0, '#0d0f14')
    base.addColorStop(0.12, '#141720')
    base.addColorStop(0.55, '#0b0d12')
    base.addColorStop(0.92, '#13161f')
    base.addColorStop(1, '#080a0e')
    ctx.fillStyle = base
    ctx.beginPath()
    ctx.arc(c, c, DISC_R, 0, Math.PI * 2)
    ctx.fill()

    // 58 fine concentric micro-grooves with 3 realistic quiet LP track breaks
    const grooveStart = LABEL_R + 4.5
    const grooveEnd = DISC_R - 2.4
    const grooveCount = 58
    for (let i = 0; i < grooveCount; i++) {
      const t = i / (grooveCount - 1)
      const r = grooveStart + t * (grooveEnd - grooveStart)
      // Authentic silent track-break bands between songs on an LP
      const isTrackBreak =
        (i >= 14 && i <= 15) ||
        (i >= 30 && i <= 31) ||
        (i >= 45 && i <= 46)
      if (isTrackBreak) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.015)'
        ctx.lineWidth = 0.45
      } else {
        const mod = 0.5 + 0.5 * Math.sin(i * 1.9 + Math.cos(i * 0.65) * 1.4)
        const alpha = 0.032 + mod * 0.055
        ctx.strokeStyle = i % 2 === 0
          ? `rgba(218, 228, 255, ${alpha.toFixed(3)})`
          : `rgba(0, 0, 0, ${(0.22 + mod * 0.25).toFixed(3)})`
        ctx.lineWidth = 0.55
      }
      ctx.beginPath()
      ctx.arc(c, c, r, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Subtle dead-wax inner run-out zone + fine spiral accent
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)'
    ctx.lineWidth = 0.6
    ctx.beginPath()
    ctx.arc(c, c, LABEL_R + 3.2, 0, Math.PI * 2)
    ctx.stroke()

    // Subtle etched vinyl surface grain (rotates with record so spin is perceptible)
    ctx.save()
    ctx.beginPath()
    ctx.arc(c, c, grooveEnd, 0, Math.PI * 2)
    ctx.arc(c, c, grooveStart, 0, Math.PI * 2, true)
    ctx.clip()
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3) + 0.3
      const sx = c + Math.cos(a) * (DISC_R * 0.65)
      const sy = c + Math.sin(a) * (DISC_R * 0.65)
      const spot = ctx.createRadialGradient(sx, sy, 0, sx, sy, 28)
      spot.addColorStop(0, 'rgba(255, 255, 255, 0.028)')
      spot.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = spot
      ctx.fillRect(0, 0, size, size)
    }
    ctx.restore()

    // Raised outer lead-in rim lip highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.lineWidth = 1.1
    ctx.beginPath()
    ctx.arc(c, c, DISC_R - 0.6, 0, Math.PI * 2)
    ctx.stroke()

    this.discCache = off
    this.discCacheDpr = this.dpr
    return off
  }

  /** Pre-bakes pressed-paper label vignette, embossed ring groove, and outer dark separator rim. */
  private ensureLabelOverlayCache(): HTMLCanvasElement {
    if (this.labelOverlayCache && this.labelOverlayDpr === this.dpr) return this.labelOverlayCache
    const size = Math.ceil((LABEL_R + 3) * 2)
    const off = document.createElement('canvas')
    off.width = Math.round(size * this.dpr)
    off.height = Math.round(size * this.dpr)
    const ctx = off.getContext('2d')
    if (ctx) {
      ctx.scale(this.dpr, this.dpr)
      const c = size * 0.5

      ctx.save()
      ctx.beginPath()
      ctx.arc(c, c, LABEL_R, 0, Math.PI * 2)
      ctx.clip()

      const labelShade = ctx.createRadialGradient(c, c, 5, c, c, LABEL_R)
      labelShade.addColorStop(0, 'rgba(0, 0, 0, 0.26)')
      labelShade.addColorStop(0.28, 'rgba(0, 0, 0, 0)')
      labelShade.addColorStop(0.88, 'rgba(0, 0, 0, 0.08)')
      labelShade.addColorStop(1, 'rgba(0, 0, 0, 0.44)')
      ctx.fillStyle = labelShade
      ctx.fillRect(0, 0, size, size)

      // Fine embossed groove at r = 13.5 like real pressed records
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)'
      ctx.lineWidth = 0.7
      ctx.beginPath()
      ctx.arc(c, c, 13.5, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()

      // Crisp dark rim separating paper label from dead-wax
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.62)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(c, c, LABEL_R, 0, Math.PI * 2)
      ctx.stroke()
    }

    this.labelOverlayCache = off
    this.labelOverlayDpr = this.dpr
    return off
  }

  /**
   * Pre-bakes all 180 radial-gradient slices of the 5 anisotropic vinyl sheen wedges
   * into a single offscreen canvas (rebuilt ONLY on dpr / theme / grooveSheen / glowIntensity change!).
   */
  private ensureSheenCache(state: TurntableDrawState): HTMLCanvasElement {
    const sheen = Math.max(0, Math.min(1, state.grooveSheen))
    const glow = Math.max(0, Math.min(1.5, state.glowIntensity))
    const key = `${this.dpr}:${gradientKey(state.gradient)}:${sheen.toFixed(2)}:${glow.toFixed(2)}`
    if (this.sheenCache && this.sheenCacheKey === key) return this.sheenCache

    const size = Math.ceil((DISC_R + 2) * 2)
    const off = document.createElement('canvas')
    off.width = Math.round(size * this.dpr)
    off.height = Math.round(size * this.dpr)
    const ctx = off.getContext('2d')
    if (ctx) {
      ctx.scale(this.dpr, this.dpr)
      const c = size * 0.5
      ctx.translate(c, c)

      // Clip strictly to grooved vinyl annulus
      ctx.beginPath()
      ctx.arc(0, 0, DISC_R - 0.8, 0, Math.PI * 2)
      ctx.arc(0, 0, LABEL_R + 1.5, 0, Math.PI * 2, true)
      ctx.clip()

      const drawWedge = (
        centerAngle: number,
        halfSpread: number,
        peakColor: string,
        edgeColor: string,
        composite: GlobalCompositeOperation,
      ) => {
        ctx.save()
        ctx.globalCompositeOperation = composite
        const slices = 36
        const step = (halfSpread * 2) / slices
        const g = ctx.createRadialGradient(0, 0, LABEL_R + 2, 0, 0, DISC_R)
        g.addColorStop(0, edgeColor)
        g.addColorStop(0.26, peakColor)
        g.addColorStop(0.76, peakColor)
        g.addColorStop(1, edgeColor)
        ctx.fillStyle = g
        for (let i = 0; i < slices; i++) {
          const u = ((i + 0.5) / slices) * 2 - 1
          const falloff = Math.exp(-u * u * 3.8)
          const a0 = centerAngle + u * halfSpread - step * 0.62
          const a1 = centerAngle + u * halfSpread + step * 0.62
          ctx.globalAlpha = falloff
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.arc(0, 0, DISC_R, a0, a1)
          ctx.closePath()
          ctx.fill()
        }
        ctx.restore()
      }

      // Primary top-left studio softbox twin reflection
      drawWedge(
        -Math.PI * 0.68,
        0.42,
        `rgba(244, 248, 255, ${(0.21 * sheen).toFixed(3)})`,
        'rgba(244, 248, 255, 0)',
        'screen',
      )
      // Crisp narrow specular core along primary axis
      drawWedge(
        -Math.PI * 0.68,
        0.13,
        `rgba(255, 255, 255, ${(0.24 * sheen).toFixed(3)})`,
        'rgba(255, 255, 255, 0)',
        'lighter',
      )

      // Opposed bottom-right warm accent-tinted reflection
      drawWedge(
        Math.PI * 0.32,
        0.44,
        sampleLutCss(state.lut, 0.45, 0.2 * sheen * (0.55 + glow * 0.35)),
        sampleLutCss(state.lut, 0.45, 0),
        'screen',
      )
      drawWedge(
        Math.PI * 0.32,
        0.14,
        `rgba(255, 246, 232, ${(0.18 * sheen).toFixed(3)})`,
        'rgba(255, 246, 232, 0)',
        'lighter',
      )

      // Subtle secondary cross-iridescence glint on opposite diagonal
      drawWedge(
        -Math.PI * 0.16,
        0.24,
        sampleLutCss(state.lut, 0.82, 0.085 * sheen),
        sampleLutCss(state.lut, 0.82, 0),
        'screen',
      )
    }

    this.sheenCache = off
    this.sheenCacheKey = key
    return off
  }

  /** Pre-bakes stationary tonearm rest post + gimbal mounting plate with drop shadow + anti-skate dial. */
  private ensureTonearmBaseCache(): HTMLCanvasElement {
    if (this.tonearmBaseCache && this.tonearmBaseDpr === this.dpr) return this.tonearmBaseCache

    const off = document.createElement('canvas')
    off.width = Math.round(TURNTABLE_W * this.dpr)
    off.height = Math.round(TURNTABLE_H * this.dpr)
    const ctx = off.getContext('2d')
    if (ctx) {
      ctx.scale(this.dpr, this.dpr)

      // Subtle machined brushed-aluminum tonearm cradle rest post off the right edge of the platter
      const restX = PIVOT_X + Math.cos(REST_ANGLE) * 96
      const restY = PIVOT_Y + Math.sin(REST_ANGLE) * 96
      ctx.save()
      const restGrad = ctx.createRadialGradient(restX - 1.5, restY - 1.5, 0.5, restX, restY, 5.5)
      restGrad.addColorStop(0, '#5a6275')
      restGrad.addColorStop(0.6, '#232836')
      restGrad.addColorStop(1, '#11141d')
      ctx.fillStyle = restGrad
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)'
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.arc(restX, restY, 5.0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.strokeStyle = 'rgba(215, 224, 240, 0.5)'
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.arc(restX, restY, 2.4, -Math.PI * 0.25, Math.PI * 0.75)
      ctx.stroke()
      ctx.restore()

      // Gimbal circular mounting plate with pre-baked drop shadow
      ctx.save()
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
      ctx.shadowBlur = 10
      ctx.shadowOffsetY = 3
      const baseGrad = ctx.createRadialGradient(PIVOT_X - 5, PIVOT_Y - 5, 2, PIVOT_X, PIVOT_Y, 19)
      baseGrad.addColorStop(0, '#444b5c')
      baseGrad.addColorStop(0.5, '#20242f')
      baseGrad.addColorStop(1, '#101219')
      ctx.fillStyle = baseGrad
      ctx.beginPath()
      ctx.arc(PIVOT_X, PIVOT_Y, 18.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(PIVOT_X, PIVOT_Y, 18.2, 0, Math.PI * 2)
      ctx.stroke()

      // Anti-skate micro dial next to gimbal
      ctx.fillStyle = '#2c3240'
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
      ctx.lineWidth = 0.75
      ctx.beginPath()
      ctx.arc(PIVOT_X + 12.5, PIVOT_Y + 13, 3.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }

    this.tonearmBaseCache = off
    this.tonearmBaseDpr = this.dpr
    return off
  }

  private ensureProceduralLabel(gradient: Gradient): HTMLCanvasElement {
    const key = `${this.dpr}:${gradientKey(gradient)}`
    if (this.proceduralLabel && this.labelCacheKey === key) return this.proceduralLabel

    const size = Math.ceil(LABEL_R * 2 + 4)
    const off = document.createElement('canvas')
    off.width = Math.round(size * this.dpr)
    off.height = Math.round(size * this.dpr)
    const ctx = off.getContext('2d')
    if (!ctx) return off

    ctx.scale(this.dpr, this.dpr)
    const c = size * 0.5

    ctx.save()
    ctx.beginPath()
    ctx.arc(c, c, LABEL_R, 0, Math.PI * 2)
    ctx.clip()

    // Gradient studio paper base
    ctx.fillStyle = createCanvasGradient(ctx, gradient, c - LABEL_R, c - LABEL_R, LABEL_R * 2, LABEL_R * 2)
    ctx.fillRect(0, 0, size, size)

    // Subtle matte vinyl-label dark top/bottom band contrast
    const veil = ctx.createRadialGradient(c, c - 6, 4, c, c, LABEL_R)
    veil.addColorStop(0, 'rgba(255, 255, 255, 0.14)')
    veil.addColorStop(0.6, 'rgba(10, 12, 18, 0.22)')
    veil.addColorStop(1, 'rgba(8, 10, 16, 0.52)')
    ctx.fillStyle = veil
    ctx.fillRect(0, 0, size, size)

    // Classic studio center stripe + hairline foil ring
    ctx.fillStyle = 'rgba(10, 12, 18, 0.42)'
    ctx.fillRect(0, c - 6.5, size, 13)

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
    ctx.lineWidth = 0.75
    ctx.beginPath()
    ctx.arc(c, c, LABEL_R - 3.5, 0, Math.PI * 2)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 0.55
    ctx.beginPath()
    ctx.arc(c, c, LABEL_R - 7.5, 0, Math.PI * 2)
    ctx.stroke()

    // Crisp audiophile micro-typography baked into rotating label
    ctx.fillStyle = 'rgba(255, 252, 244, 0.92)'
    ctx.font = '700 4.8px "Segoe UI", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('HI-FI STEREO', c, c - 13.5)
    ctx.font = '600 4.2px "Segoe UI", system-ui, sans-serif'
    ctx.fillStyle = 'rgba(255, 252, 244, 0.78)'
    ctx.fillText('DIRECT DRIVE', c, c + 14)

    ctx.restore()
    this.proceduralLabel = off
    this.labelCacheKey = key
    return off
  }

  private drawCoverInLabel(ctx: CanvasRenderingContext2D, img: HTMLImageElement, alpha: number): void {
    if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0 || alpha <= 0.005) return
    ctx.save()
    ctx.globalAlpha = alpha
    if (img.src.startsWith('data:image/svg+xml')) {
      ctx.drawImage(img, -LABEL_R, -LABEL_R, LABEL_R * 2, LABEL_R * 2)
    } else {
      const side = Math.min(img.naturalWidth, img.naturalHeight)
      const sx = (img.naturalWidth - side) * 0.5
      const sy = (img.naturalHeight - side) * 0.5
      ctx.drawImage(img, sx, sy, side, side, -LABEL_R, -LABEL_R, LABEL_R * 2, LABEL_R * 2)
    }
    ctx.restore()
  }

  draw(state: TurntableDrawState): void {
    this.configureCanvas()
    const ctx = this.ctx
    if (!ctx) return

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, TURNTABLE_W, TURNTABLE_H)

    // 1. Pre-baked ambient optical halo behind the platter (1 drawImage, scaled by pulse)
    if (state.glowIntensity > 0.01) {
      const pulse = state.isPlaying ? 1 + 0.04 * Math.sin(state.angle * 1.5) : 0.78
      const halo = this.ensureHaloCache(state.gradient, state.lut, state.glowIntensity)
      const drawSize = (halo.width / this.dpr) * pulse
      ctx.drawImage(halo, CX - drawSize * 0.5, CY - drawSize * 0.5, drawSize, drawSize)
    }

    // 2. Silky glowing progress ring around the platter (zero shadowBlur!)
    this.drawProgressRing(ctx, state)

    // 3. Pre-baked machined titanium platter base + soft drop shadow (1 drawImage, zero shadowBlur!)
    const platterBase = this.ensurePlatterBaseCache()
    ctx.drawImage(platterBase, 0, 0, TURNTABLE_W, TURNTABLE_H)

    // 4. Rotating platter: pre-baked 48 strobe ring dots + micro-groove vinyl disc (1 drawImage!)
    ctx.save()
    ctx.translate(CX, CY)
    ctx.rotate(state.angle)

    const disc = this.ensureDiscCache()
    const discSize = disc.width / this.dpr
    ctx.drawImage(disc, -discSize * 0.5, -discSize * 0.5, discSize, discSize)

    // 5. Rotating circular center label (SMTC album art or procedural audiophile label)
    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, LABEL_R, 0, Math.PI * 2)
    ctx.clip()

    const fallback = this.ensureProceduralLabel(state.gradient)
    const labelSize = fallback.width / this.dpr
    ctx.drawImage(fallback, -labelSize * 0.5, -labelSize * 0.5, labelSize, labelSize)

    if (state.prevArtwork && state.artFade < 0.995) {
      this.drawCoverInLabel(ctx, state.prevArtwork, 1 - state.artFade)
    }
    if (state.artwork) {
      this.drawCoverInLabel(ctx, state.artwork, state.artFade)
    }
    ctx.restore() // end label clip

    // Pre-baked label shading, embossed groove & dark separator rim (1 drawImage!)
    const labelOverlay = this.ensureLabelOverlayCache()
    const overlaySize = labelOverlay.width / this.dpr
    ctx.drawImage(labelOverlay, -overlaySize * 0.5, -overlaySize * 0.5, overlaySize, overlaySize)

    ctx.restore() // end rotating platter transform

    // 6. Pre-baked Physical Anisotropic Twin Specular Wedges (1 rotated drawImage instead of 180 gradients!)
    if (state.grooveSheen > 0.01) {
      const wobble = Math.sin(state.angle * 2.0) * 0.045
      const sheen = this.ensureSheenCache(state)
      const sheenSize = sheen.width / this.dpr
      ctx.save()
      ctx.translate(CX, CY)
      ctx.rotate(wobble)
      ctx.globalCompositeOperation = 'screen'
      ctx.drawImage(sheen, -sheenSize * 0.5, -sheenSize * 0.5, sheenSize, sheenSize)
      ctx.restore()
    }

    // 7. Center machined stainless-steel spindle pin (stationary studio lighting!)
    this.drawSpindle(ctx)

    // 8. Brushed-aluminum S-curved tonearm with spring-eased pivot & glowing stylus LED
    if (state.tonearmEnabled) {
      this.drawTonearm(ctx, state)
    }
  }

  private drawProgressRing(ctx: CanvasRenderingContext2D, state: TurntableDrawState): void {
    const startAngle = -Math.PI * 0.5
    const clampedProgress = Math.max(0, Math.min(1, state.progress))

    // Recessed circular track
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.085)'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.arc(CX, CY, RING_R, 0, Math.PI * 2)
    ctx.stroke()

    if (clampedProgress <= 0.002) return

    const endAngle = startAngle + clampedProgress * Math.PI * 2
    const ringGrad = createCanvasGradient(
      ctx,
      state.gradient,
      CX - RING_R,
      CY - RING_R,
      RING_R * 2,
      RING_R * 2,
    )

    ctx.save()
    ctx.lineCap = 'round'

    // Fast multi-pass glow (replaces expensive per-frame ctx.shadowBlur!)
    const glow = Math.min(1.5, Math.max(0, state.glowIntensity))
    if (glow > 0.02) {
      ctx.strokeStyle = sampleLutCss(state.lut, 0.45, Math.min(0.24, 0.14 * glow))
      ctx.lineWidth = 2.8 + 5.2 * glow
      ctx.beginPath()
      ctx.arc(CX, CY, RING_R, startAngle, endAngle)
      ctx.stroke()

      ctx.strokeStyle = sampleLutCss(state.lut, 0.45, Math.min(0.36, 0.22 * glow))
      ctx.lineWidth = 2.8 + 2.2 * glow
      ctx.beginPath()
      ctx.arc(CX, CY, RING_R, startAngle, endAngle)
      ctx.stroke()
    }

    ctx.strokeStyle = ringGrad
    ctx.lineWidth = 2.8
    ctx.beginPath()
    ctx.arc(CX, CY, RING_R, startAngle, endAngle)
    ctx.stroke()

    // Bright glowing playhead bead at arc tip
    const headX = CX + Math.cos(endAngle) * RING_R
    const headY = CY + Math.sin(endAngle) * RING_R
    if (glow > 0.02) {
      const beadGlow = ctx.createRadialGradient(headX, headY, 0.5, headX, headY, 6 + 3 * glow)
      beadGlow.addColorStop(0, sampleLutCss(state.lut, 0.45, Math.min(0.8, 0.55 * glow)))
      beadGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = beadGlow
      ctx.beginPath()
      ctx.arc(headX, headY, 6 + 3 * glow, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#fff9ee'
    ctx.beginPath()
    ctx.arc(headX, headY, 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  private drawSpindle(ctx: CanvasRenderingContext2D): void {
    // Dark spindle hole recess
    ctx.fillStyle = '#07080b'
    ctx.beginPath()
    ctx.arc(CX, CY, 5.5, 0, Math.PI * 2)
    ctx.fill()

    // Machined brushed-steel spindle cap
    const pin = ctx.createRadialGradient(CX - 1.4, CY - 1.6, 0.5, CX, CY, 4.1)
    pin.addColorStop(0, '#ffffff')
    pin.addColorStop(0.35, '#d1d7e4')
    pin.addColorStop(0.75, '#687182')
    pin.addColorStop(1, '#262b36')
    ctx.fillStyle = pin
    ctx.beginPath()
    ctx.arc(CX, CY, 3.8, 0, Math.PI * 2)
    ctx.fill()
  }

  private drawTonearm(ctx: CanvasRenderingContext2D, state: TurntableDrawState): void {
    const t = Math.max(0, Math.min(1, state.tonearmPos))
    const playTargetAngle =
      OUTER_GROOVE_ANGLE + Math.max(0, Math.min(1, state.progress)) * (INNER_GROOVE_ANGLE - OUTER_GROOVE_ANGLE)
    const armAngle = REST_ANGLE + t * (playTargetAngle - REST_ANGLE)

    // Pre-baked rest post + gimbal base with drop shadow + anti-skate dial (1 drawImage, zero shadowBlur!)
    const tonearmBase = this.ensureTonearmBaseCache()
    ctx.drawImage(tonearmBase, 0, 0, TURNTABLE_W, TURNTABLE_H)

    // Rotating tonearm assembly in local pivot coordinates
    ctx.save()
    ctx.translate(PIVOT_X, PIVOT_Y)
    ctx.rotate(armAngle)

    // Helper for the iconic Technics S-curved arm path (0 -> ARM_LEN - 18)
    const traceArmPath = (offsetY = 0) => {
      ctx.beginPath()
      ctx.moveTo(-22, offsetY)
      ctx.lineTo(18, offsetY)
      ctx.bezierCurveTo(56, offsetY, 64, -14 + offsetY, 96, -10 + offsetY)
      ctx.quadraticCurveTo(108, -8 + offsetY, ARM_LEN - 16, -2 + offsetY)
    }

    // Dynamic soft cast shadow onto the vinyl platter beneath the tonearm
    ctx.save()
    ctx.translate(2.5, 6.5)
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.44)'
    ctx.lineWidth = 5.4
    ctx.lineCap = 'round'
    traceArmPath(0)
    ctx.stroke()
    ctx.restore()

    // Counterweight cylinder behind pivot (knurled dark steel + brushed silver index collar)
    const cwGrad = ctx.createLinearGradient(-26, -7, -26, 7)
    cwGrad.addColorStop(0, '#50586b')
    cwGrad.addColorStop(0.35, '#252a36')
    cwGrad.addColorStop(0.75, '#12151d')
    cwGrad.addColorStop(1, '#313746')
    ctx.fillStyle = cwGrad
    ctx.beginPath()
    ctx.roundRect(-25.5, -6.4, 15.5, 12.8, 2.4)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 0.8
    ctx.stroke()

    // Silver counterweight tracking-force ring
    ctx.fillStyle = '#c5cedd'
    ctx.fillRect(-13.2, -5.8, 2.1, 11.6)

    // Brushed-aluminum S-curved arm tube (3-pass cylindrical metallic shading)
    ctx.lineCap = 'round'
    // Dark underside edge
    ctx.strokeStyle = '#3a4150'
    ctx.lineWidth = 4.6
    traceArmPath(0.6)
    ctx.stroke()

    // Brushed aluminum body
    const armBodyGrad = ctx.createLinearGradient(0, -14, ARM_LEN, 8)
    armBodyGrad.addColorStop(0, '#9aa4b6')
    armBodyGrad.addColorStop(0.45, '#e8eef8')
    armBodyGrad.addColorStop(0.8, '#a6b0c2')
    armBodyGrad.addColorStop(1, '#d4dce9')
    ctx.strokeStyle = armBodyGrad
    ctx.lineWidth = 3.6
    traceArmPath(0)
    ctx.stroke()

    // Razor-crisp top specular ridge highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
    ctx.lineWidth = 1.05
    traceArmPath(-0.9)
    ctx.stroke()

    // Locking collar between S-tube and headshell
    ctx.fillStyle = '#252a36'
    ctx.fillRect(ARM_LEN - 20, -4.6, 5.2, 5.4)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)'
    ctx.fillRect(ARM_LEN - 18.5, -4.2, 1.4, 4.6)

    // Angled anodized black headshell + cartridge + finger lift
    ctx.save()
    ctx.translate(ARM_LEN - 14, -1.6)
    ctx.rotate(0.24)

    // Finger lift curved bar
    ctx.strokeStyle = '#cfd7e6'
    ctx.lineWidth = 1.25
    ctx.beginPath()
    ctx.moveTo(4, -5.2)
    ctx.quadraticCurveTo(10, -10.5, 16, -9.2)
    ctx.stroke()

    // Anodized headshell body
    const headGrad = ctx.createLinearGradient(0, -5.5, 0, 5.5)
    headGrad.addColorStop(0, '#383f4f')
    headGrad.addColorStop(0.45, '#191d27')
    headGrad.addColorStop(1, '#0d1016')
    ctx.fillStyle = headGrad
    ctx.beginPath()
    ctx.roundRect(0, -5.2, 18.5, 10.4, 2.2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)'
    ctx.lineWidth = 0.75
    ctx.stroke()

    // Twin stainless cartridge mounting screws
    ctx.fillStyle = 'rgba(215, 224, 240, 0.75)'
    ctx.beginPath()
    ctx.arc(8.5, -2.3, 1.05, 0, Math.PI * 2)
    ctx.arc(8.5, 2.3, 1.05, 0, Math.PI * 2)
    ctx.fill()

    // Glowing cartridge stylus jewel LED (illuminates warmly when seated & playing!)
    const stylusEnergy = t * (state.isPlaying ? 1 : 0.25)
    if (stylusEnergy > 0.05) {
      const jewelR = 6.5 * Math.max(0.5, state.glowIntensity)
      const jewelGlow = ctx.createRadialGradient(16.2, 0, 0.4, 16.2, 0, jewelR)
      jewelGlow.addColorStop(0, '#fff9ee')
      jewelGlow.addColorStop(0.32, sampleLutCss(state.lut, 0.3, 0.85 * stylusEnergy))
      jewelGlow.addColorStop(1, sampleLutCss(state.lut, 0.3, 0))
      ctx.fillStyle = jewelGlow
      ctx.beginPath()
      ctx.arc(16.2, 0, jewelR, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = stylusEnergy > 0.3 ? '#fff7e6' : '#6c7588'
    ctx.beginPath()
    ctx.arc(16.2, 0, 1.55, 0, Math.PI * 2)
    ctx.fill()

    ctx.restore() // end headshell

    // Top gimbal bearing cap over pivot
    const capGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, 11)
    capGrad.addColorStop(0, '#eef3fb')
    capGrad.addColorStop(0.45, '#8c96aa')
    capGrad.addColorStop(0.85, '#2b303e')
    capGrad.addColorStop(1, '#161a24')
    ctx.fillStyle = capGrad
    ctx.beginPath()
    ctx.arc(0, 0, 10.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
    ctx.lineWidth = 0.8
    ctx.stroke()

    ctx.fillStyle = '#1b1f2a'
    ctx.beginPath()
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2)
    ctx.fill()

    ctx.restore() // end tonearm
  }
}
