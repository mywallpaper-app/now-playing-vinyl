import type { Gradient } from '@mywallpaper/sdk'
import { createCanvasGradient, sampleLutCss } from './gradient.ts'

export interface CassetteDrawState {
  supplyAngle: number
  takeUpAngle: number
  progress: number
  isPlaying: boolean
  glowIntensity: number
  surfaceOpacity: number
  gradient: Gradient
  lut: Uint8Array
}

export const CASSETTE_W = 424
export const CASSETTE_H = 224

const LEFT_REEL_X = 138
const RIGHT_REEL_X = 286
const REEL_Y = 135
const HUB_R = 16.5
const TAPE_MIN_R = 20.5
const TAPE_MAX_R = 42.5

export function tapeRadiiForProgress(progress: number): { supplyR: number; takeUpR: number } {
  const p = Math.max(0.03, Math.min(0.97, progress))
  const span = TAPE_MAX_R * TAPE_MAX_R - TAPE_MIN_R * TAPE_MIN_R
  return {
    supplyR: Math.sqrt(TAPE_MIN_R * TAPE_MIN_R + (1 - p) * span),
    takeUpR: Math.sqrt(TAPE_MIN_R * TAPE_MIN_R + p * span),
  }
}

export class CassetteRenderer {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D | null
  private dpr = 0
  private shellShadowCache: HTMLCanvasElement | null = null
  private shellShadowDpr = 0

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    // Lazy allocation: canvas backing store is sized only when cassette form actually draws.
  }

  release(): void {
    if (this.canvas.width !== 0 || this.canvas.height !== 0) {
      this.canvas.width = 0
      this.canvas.height = 0
    }
    this.dpr = 0
    this.shellShadowCache = null
    this.shellShadowDpr = 0
  }

  configureCanvas(): void {
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(CASSETTE_W * nextDpr)
    const targetH = Math.round(CASSETTE_H * nextDpr)
    if (this.canvas.width !== targetW || this.canvas.height !== targetH || this.dpr !== nextDpr) {
      this.dpr = nextDpr
      this.canvas.width = targetW
      this.canvas.height = targetH
      this.shellShadowCache = null
      this.shellShadowDpr = 0
    }
  }

  private ensureShellShadowCache(): HTMLCanvasElement {
    if (this.shellShadowCache && this.shellShadowDpr === this.dpr) return this.shellShadowCache
    const padX = 8
    const padY = 8
    const shellW = CASSETTE_W - padX * 2
    const shellH = CASSETTE_H - padY * 2
    const off = document.createElement('canvas')
    off.width = Math.round(CASSETTE_W * this.dpr)
    off.height = Math.round(CASSETTE_H * this.dpr)
    const ctx = off.getContext('2d')
    if (ctx) {
      ctx.scale(this.dpr, this.dpr)
      ctx.save()
      ctx.shadowColor = 'rgba(0, 0, 0, 0.52)'
      ctx.shadowBlur = 16
      ctx.shadowOffsetY = 6
      const shellGrad = ctx.createLinearGradient(padX, padY, padX, padY + shellH)
      shellGrad.addColorStop(0, 'rgba(30, 35, 48, 0.88)')
      shellGrad.addColorStop(0.5, 'rgba(18, 21, 31, 0.84)')
      shellGrad.addColorStop(1, 'rgba(13, 16, 24, 0.92)')
      ctx.fillStyle = shellGrad
      ctx.beginPath()
      ctx.roundRect(padX, padY, shellW, shellH, 14)
      ctx.fill()
      ctx.restore()
    }
    this.shellShadowCache = off
    this.shellShadowDpr = this.dpr
    return off
  }

  draw(state: CassetteDrawState): void {
    this.configureCanvas()
    const ctx = this.ctx
    if (!ctx) return

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, CASSETTE_W, CASSETTE_H)

    const padX = 8
    const padY = 8
    const shellW = CASSETTE_W - padX * 2
    const shellH = CASSETTE_H - padY * 2
    const { supplyR, takeUpR } = tapeRadiiForProgress(state.progress)

    // 1. Subtle ambient backlight glow behind translucent cassette shell
    if (state.glowIntensity > 0.01) {
      const g = ctx.createRadialGradient(
        CASSETTE_W * 0.5,
        REEL_Y,
        30,
        CASSETTE_W * 0.5,
        REEL_Y,
        CASSETTE_W * 0.54,
      )
      const alpha = Math.min(0.24, 0.14 * state.glowIntensity)
      g.addColorStop(0, sampleLutCss(state.lut, 0.35, alpha))
      g.addColorStop(0.6, sampleLutCss(state.lut, 0.72, alpha * 0.45))
      g.addColorStop(1, sampleLutCss(state.lut, 0.9, 0))
      ctx.fillStyle = g
      ctx.fillRect(0, 0, CASSETTE_W, CASSETTE_H)
    }

    // 2. Pre-baked translucent smoked-polycarbonate outer cassette shell + drop shadow (zero per-frame shadowBlur!)
    ctx.save()
    ctx.drawImage(this.ensureShellShadowCache(), 0, 0, CASSETTE_W, CASSETTE_H)
    ctx.beginPath()
    ctx.roundRect(padX, padY, shellW, shellH, 14)
    // Clip interior details to shell silhouette
    ctx.clip()

    // Internal smoked polycarbonate structural ribs (visible subtly through housing!)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.roundRect(padX + 6, padY + 6, shellW - 12, shellH - 12, 10)
    ctx.stroke()

    // Subtle internal guide pillars on left & right flanks
    ctx.fillStyle = 'rgba(255, 255, 255, 0.032)'
    ctx.fillRect(padX + 18, padY + 96, 12, 68)
    ctx.fillRect(padX + shellW - 30, padY + 96, 12, 68)

    // 3. Visible magnetic tape spools subtly showing THROUGH the smoked polycarbonate!
    this.drawTapeSpool(ctx, LEFT_REEL_X, REEL_Y, supplyR, 0.46)
    this.drawTapeSpool(ctx, RIGHT_REEL_X, REEL_Y, takeUpR, 0.46)

    // 4. Upper laminated paper label bay frame
    const lblX = padX + 16
    const lblY = padY + 12
    const lblW = shellW - 32
    const lblH = 82

    const lblGrad = ctx.createLinearGradient(lblX, lblY, lblX, lblY + lblH)
    lblGrad.addColorStop(0, 'rgba(28, 31, 42, 0.94)')
    lblGrad.addColorStop(1, 'rgba(18, 20, 29, 0.95)')
    ctx.fillStyle = lblGrad
    ctx.beginPath()
    ctx.roundRect(lblX, lblY, lblW, lblH, 8)
    ctx.fill()

    // Precision horizontal audiophile accent stripe across the top of the cassette inlay
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(lblX, lblY, lblW, lblH, 8)
    ctx.clip()
    ctx.fillStyle = createCanvasGradient(ctx, state.gradient, lblX, lblY, lblW, 4)
    ctx.fillRect(lblX, lblY, lblW, 3.5)

    // Delicate studio index lines like classic TDK / Maxell inlay cards
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)'
    ctx.lineWidth = 0.7
    ctx.beginPath()
    ctx.moveTo(lblX + 74, lblY + 26)
    ctx.lineTo(lblX + lblW - 14, lblY + 26)
    ctx.moveTo(lblX + 74, lblY + 52)
    ctx.lineTo(lblX + lblW - 14, lblY + 52)
    ctx.stroke()
    ctx.restore()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)'
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.roundRect(lblX, lblY, lblW, lblH, 8)
    ctx.stroke()

    // 5. Recessed clear acrylic central tape window
    const winX = 88
    const winY = 104
    const winW = CASSETTE_W - 176
    const winH = 62

    // Dark recessed interior cavity
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(winX, winY, winW, winH, 9)
    ctx.fillStyle = '#090b10'
    ctx.fill()
    ctx.clip()

    // Warm subtle backlight inside tape chamber
    if (state.glowIntensity > 0.01) {
      const chamberGlow = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH)
      const ca = Math.min(0.18, 0.1 * state.glowIntensity)
      chamberGlow.addColorStop(0, sampleLutCss(state.lut, 0.15, ca))
      chamberGlow.addColorStop(0.5, 'rgba(10, 12, 18, 0.04)')
      chamberGlow.addColorStop(1, sampleLutCss(state.lut, 0.85, ca))
      ctx.fillStyle = chamberGlow
      ctx.fillRect(winX, winY, winW, winH)
    }

    // Crisp full-contrast ferric magnetic tape pancakes visible inside the window
    this.drawTapeSpool(ctx, LEFT_REEL_X, REEL_Y, supplyR, 1)
    this.drawTapeSpool(ctx, RIGHT_REEL_X, REEL_Y, takeUpR, 1)

    // Visible taut magnetic tape strip spanning the lower edge of the window
    ctx.strokeStyle = '#36241d'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(LEFT_REEL_X - supplyR * 0.72, REEL_Y + supplyR * 0.65)
    ctx.lineTo(LEFT_REEL_X - 18, winY + winH - 3)
    ctx.lineTo(RIGHT_REEL_X + 18, winY + winH - 3)
    ctx.lineTo(RIGHT_REEL_X + takeUpR * 0.72, REEL_Y + takeUpR * 0.65)
    ctx.stroke()

    // Dual 6-tooth cassette drive hubs spinning at physically accurate inverse-radius RPM!
    this.drawToothedHub(ctx, LEFT_REEL_X, REEL_Y, state.supplyAngle, state)
    this.drawToothedHub(ctx, RIGHT_REEL_X, REEL_Y, state.takeUpAngle, state)

    // Graduated tape-level meter printed on the clear acrylic window glass
    const meterX0 = CASSETTE_W * 0.5 - 32
    const meterX1 = CASSETTE_W * 0.5 + 32
    const meterY = REEL_Y + 3
    ctx.strokeStyle = 'rgba(235, 240, 250, 0.36)'
    ctx.lineWidth = 0.85
    for (let i = 0; i <= 10; i++) {
      const tx = meterX0 + (i / 10) * (meterX1 - meterX0)
      const tall = i % 5 === 0 ? 7.5 : 3.5
      ctx.beginPath()
      ctx.moveTo(tx, meterY - tall * 0.5)
      ctx.lineTo(tx, meterY + tall * 0.5)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(228, 234, 248, 0.38)'
    ctx.font = '600 5.5px "JetBrains Mono", Consolas, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillText('0', meterX0, meterY + 6.5)
    ctx.fillText('50', CASSETTE_W * 0.5, meterY + 6.5)
    ctx.fillText('100', meterX1, meterY + 6.5)

    // Subtle glowing progress indicator tick on the center tape window meter (zero shadowBlur!)
    const tickX = meterX0 + Math.max(0, Math.min(1, state.progress)) * (meterX1 - meterX0)
    ctx.save()
    if (state.glowIntensity > 0.05) {
      const tickHalo = ctx.createRadialGradient(tickX, meterY - 10, 0.5, tickX, meterY - 10, 6)
      tickHalo.addColorStop(0, sampleLutCss(state.lut, state.progress, 0.72))
      tickHalo.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = tickHalo
      ctx.beginPath()
      ctx.arc(tickX, meterY - 10, 6, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = sampleLutCss(state.lut, state.progress, 0.98)
    ctx.beginPath()
    ctx.arc(tickX, meterY - 10, 2.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Diagonal acrylic glass sheen streak across window
    const glassSheen = ctx.createLinearGradient(winX, winY, winX + winW * 0.7, winY + winH)
    glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)')
    glassSheen.addColorStop(0.35, 'rgba(255, 255, 255, 0.02)')
    glassSheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.06)')
    glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glassSheen
    ctx.fillRect(winX, winY, winW, winH)

    // Inner recessed window shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)'
    ctx.lineWidth = 2.4
    ctx.strokeRect(winX + 0.5, winY + 0.5, winW - 1, winH - 1)
    ctx.restore() // end window clip

    // Crisp outer chamfer border around window
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(winX, winY, winW, winH, 9)
    ctx.stroke()

    // 6. Iconic raised trapezoidal lower head-bridge housing
    const trapTopY = padY + shellH - 42
    const trapBotY = padY + shellH
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(76, trapBotY)
    ctx.lineTo(94, trapTopY)
    ctx.lineTo(CASSETTE_W - 94, trapTopY)
    ctx.lineTo(CASSETTE_W - 76, trapBotY)
    ctx.closePath()
    const trapGrad = ctx.createLinearGradient(0, trapTopY, 0, trapBotY)
    trapGrad.addColorStop(0, 'rgba(38, 44, 58, 0.92)')
    trapGrad.addColorStop(0.2, 'rgba(24, 28, 38, 0.95)')
    trapGrad.addColorStop(1, 'rgba(14, 17, 24, 0.98)')
    ctx.fillStyle = trapGrad
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.lineWidth = 1
    ctx.stroke()

    // Twin capstan drive holes + alignment guide pins + felt pressure pad
    const drawHole = (hx: number, hy: number, r: number) => {
      ctx.fillStyle = '#06080c'
      ctx.beginPath()
      ctx.arc(hx, hy, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
      ctx.lineWidth = 0.9
      ctx.stroke()
    }
    drawHole(134, trapBotY - 14, 5.4)
    drawHole(CASSETTE_W - 134, trapBotY - 14, 5.4)
    drawHole(164, trapBotY - 19, 3.3)
    drawHole(CASSETTE_W - 164, trapBotY - 19, 3.3)

    // Brushed copper leaf spring & dark felt head pressure pad at bottom center
    ctx.fillStyle = '#a87d4b'
    ctx.fillRect(CASSETTE_W * 0.5 - 16, trapBotY - 7, 32, 3.5)
    ctx.fillStyle = '#322d29'
    ctx.fillRect(CASSETTE_W * 0.5 - 7, trapBotY - 8.5, 14, 5)

    // Chrome tape guide rollers in bottom corners of shell
    this.drawGuideRoller(ctx, padX + 26, trapBotY - 16)
    this.drawGuideRoller(ctx, padX + shellW - 26, trapBotY - 16)
    ctx.restore()

    // 7. Five machined brushed-steel Phillips screws (4 corners + center head bridge)
    this.drawScrew(ctx, padX + 13, padY + 13, 0.35)
    this.drawScrew(ctx, padX + shellW - 13, padY + 13, 1.15)
    this.drawScrew(ctx, padX + 13, padY + shellH - 13, 0.8)
    this.drawScrew(ctx, padX + shellW - 13, padY + shellH - 13, 1.45)
    this.drawScrew(ctx, CASSETTE_W * 0.5, trapTopY + 13, 0.55)

    // Subtle smoked-acrylic outer rim specular edge
    ctx.restore() // end shell clip

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.17)'
    ctx.lineWidth = 1.1
    ctx.beginPath()
    ctx.roundRect(padX + 0.5, padY + 0.5, shellW - 1, shellH - 1, 14)
    ctx.stroke()

    // Delicate top horizontal light catch
    const topEdge = ctx.createLinearGradient(padX + 20, padY, padX + shellW - 20, padY)
    topEdge.addColorStop(0, 'rgba(255, 255, 255, 0)')
    topEdge.addColorStop(0.35, 'rgba(255, 255, 255, 0.28)')
    topEdge.addColorStop(0.65, 'rgba(255, 255, 255, 0.18)')
    topEdge.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.strokeStyle = topEdge
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(padX + 20, padY + 1)
    ctx.lineTo(padX + shellW - 20, padY + 1)
    ctx.stroke()
  }

  private drawTapeSpool(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    alpha: number,
  ): void {
    ctx.save()
    ctx.globalAlpha = alpha

    // Glossy chrome/ferric CrO2 magnetic tape pack
    const tapeGrad = ctx.createRadialGradient(cx, cy, HUB_R, cx, cy, radius)
    tapeGrad.addColorStop(0, '#140f0e')
    tapeGrad.addColorStop(0.45, '#2b1e1a')
    tapeGrad.addColorStop(0.85, '#1d1412')
    tapeGrad.addColorStop(1, '#3a2a24')
    ctx.fillStyle = tapeGrad
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.fill()

    // Fine concentric wound tape layers
    ctx.strokeStyle = 'rgba(255, 214, 185, 0.08)'
    ctx.lineWidth = 0.6
    for (let r = HUB_R + 2.5; r < radius - 1; r += 2.6) {
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Crisp outer ferric rim highlight + top-left specular arc glint
    ctx.strokeStyle = 'rgba(255, 228, 210, 0.2)'
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.arc(cx, cy, radius - 0.4, 0, Math.PI * 2)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255, 244, 232, 0.22)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(cx, cy, radius - 3.2, -Math.PI * 0.78, -Math.PI * 0.32)
    ctx.stroke()

    ctx.restore()
  }

  private drawToothedHub(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    angle: number,
    state: CassetteDrawState,
  ): void {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(angle)

    // White/ivory machined nylon cassette reel flange
    const flange = ctx.createRadialGradient(-3, -3, 2, 0, 0, HUB_R)
    flange.addColorStop(0, '#f4f6fb')
    flange.addColorStop(0.65, '#cfd6e3')
    flange.addColorStop(1, '#8c96a8')
    ctx.fillStyle = flange
    ctx.beginPath()
    ctx.arc(0, 0, HUB_R, 0, Math.PI * 2)
    ctx.fill()

    // Subtle machined radial notch lines on the flange
    ctx.strokeStyle = 'rgba(20, 24, 34, 0.35)'
    ctx.lineWidth = 1.2
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * 10.5, Math.sin(a) * 10.5)
      ctx.lineTo(Math.cos(a) * (HUB_R - 1.2), Math.sin(a) * (HUB_R - 1.2))
      ctx.stroke()
    }

    // Accent index dot on one spoke so rotation speed difference is immediately legible!
    ctx.fillStyle = sampleLutCss(state.lut, 0.25, 0.95)
    ctx.beginPath()
    ctx.arc(12.6, 0, 2.0, 0, Math.PI * 2)
    ctx.fill()

    // Inner dark spindle recess
    ctx.fillStyle = '#0c0e14'
    ctx.beginPath()
    ctx.arc(0, 0, 9.6, 0, Math.PI * 2)
    ctx.fill()

    // 6 precision inner spline drive teeth
    ctx.fillStyle = '#e7ecf5'
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      ctx.save()
      ctx.rotate(a)
      ctx.beginPath()
      ctx.roundRect(6.2, -1.5, 4.0, 3.0, 0.7)
      ctx.fill()
      ctx.restore()
    }

    // Center metallic spindle pin outline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2)
    ctx.stroke()

    ctx.restore()
  }

  private drawGuideRoller(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const g = ctx.createRadialGradient(x - 1.2, y - 1.2, 0.5, x, y, 5)
    g.addColorStop(0, '#eef3fc')
    g.addColorStop(0.55, '#8c95a6')
    g.addColorStop(1, '#262b38')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, 4.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#12151d'
    ctx.beginPath()
    ctx.arc(x, y, 1.8, 0, Math.PI * 2)
    ctx.fill()
  }

  private drawScrew(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number): void {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot)

    const head = ctx.createRadialGradient(-1, -1, 0.3, 0, 0, 3.8)
    head.addColorStop(0, '#dce3f0')
    head.addColorStop(0.55, '#7c8599')
    head.addColorStop(1, '#242936')
    ctx.fillStyle = head
    ctx.beginPath()
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2)
    ctx.fill()

    // Phillips cross recess
    ctx.strokeStyle = 'rgba(10, 12, 18, 0.82)'
    ctx.lineWidth = 1.05
    ctx.beginPath()
    ctx.moveTo(-2.1, 0)
    ctx.lineTo(2.1, 0)
    ctx.moveTo(0, -2.1)
    ctx.lineTo(0, 2.1)
    ctx.stroke()

    ctx.restore()
  }
}
