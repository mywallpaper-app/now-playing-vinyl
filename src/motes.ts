import { sampleLutCss } from './gradient.ts'

interface DustMote {
  x: number
  y: number
  radius: number
  speedY: number
  swayAmp: number
  swayFreq: number
  phase: number
  lutPos: number
  twinkleFreq: number
  baseAlpha: number
}

const MOTE_COUNT = 28

function seeded(index: number): number {
  const s = Math.sin(index * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

export class FloatingMotesRenderer {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D | null
  private readonly motes: DustMote[] = []
  private width = 0
  private height = 0
  private dpr = 0
  private cleared = true

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    for (let i = 0; i < MOTE_COUNT; i++) {
      this.motes.push({
        x: 0.1 + seeded(i * 3 + 1) * 0.8,
        y: 0.12 + seeded(i * 3 + 2) * 0.76,
        radius: 1.2 + seeded(i * 5 + 3) * 2.8,
        speedY: 0.011 + seeded(i * 7 + 4) * 0.022,
        swayAmp: 0.012 + seeded(i * 11 + 5) * 0.026,
        swayFreq: 0.35 + seeded(i * 13 + 6) * 0.65,
        phase: seeded(i * 17 + 7) * Math.PI * 2,
        lutPos: seeded(i * 19 + 8),
        twinkleFreq: 0.8 + seeded(i * 23 + 9) * 1.4,
        baseAlpha: 0.28 + seeded(i * 29 + 10) * 0.52,
      })
    }
  }

  resize(width: number, height: number): void {
    const safeW = Math.max(1, Math.round(width))
    const safeH = Math.max(1, Math.round(height))
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2)
    if (safeW === this.width && safeH === this.height && nextDpr === this.dpr) return
    this.width = safeW
    this.height = safeH
    this.dpr = nextDpr
    this.canvas.style.width = `${safeW}px`
    this.canvas.style.height = `${safeH}px`
    this.canvas.width = Math.round(safeW * nextDpr)
    this.canvas.height = Math.round(safeH * nextDpr)
    this.cleared = false
  }

  release(): void {
    if (this.canvas.width !== 0 || this.canvas.height !== 0) {
      this.canvas.width = 0
      this.canvas.height = 0
    }
    this.width = 0
    this.height = 0
    this.dpr = 0
    this.cleared = true
  }

  clear(): void {
    if (this.cleared || !this.ctx || this.canvas.width === 0 || this.canvas.height === 0) return
    this.ctx.setTransform(1, 0, 0, 1, 0, 0)
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.cleared = true
  }

  draw(
    dtSec: number,
    timeSec: number,
    masterAlpha: number,
    glowIntensity: number,
    lut: Uint8Array,
    auraW: number,
    auraH: number,
  ): void {
    if (!this.ctx) return
    if (masterAlpha <= 0.003) {
      this.clear()
      return
    }
    this.resize(auraW, auraH)
    this.cleared = false
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, this.width, this.height)
    ctx.globalCompositeOperation = 'lighter'

    const glowBoost = 0.45 + Math.min(1.5, glowIntensity) * 0.55
    const cx = this.width * 0.5
    const cy = this.height * 0.5
    const spreadX = Math.max(40, cx - 16)
    const spreadY = Math.max(40, cy - 16)

    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i]!
      if (dtSec > 0) {
        m.y -= m.speedY * dtSec
        if (m.y < -0.05) {
          m.y = 1.05
          m.x = 0.08 + seeded(i * 31 + Math.floor(timeSec * 3)) * 0.84
        }
      }

      const normX = (m.x - 0.5) * 2 + Math.sin(timeSec * m.swayFreq + m.phase) * m.swayAmp * 2
      const normY = (m.y - 0.5) * 2
      const px = cx + normX * spreadX
      const py = cy + normY * spreadY

      // Smooth fade near all 4 edges of the bounded aura envelope
      const edgeFadeY = Math.sin(Math.max(0, Math.min(1, m.y)) * Math.PI)
      const edgeFadeX = Math.sin(Math.max(0, Math.min(1, px / Math.max(1, this.width))) * Math.PI)
      const twinkle = 0.62 + 0.38 * Math.sin(timeSec * m.twinkleFreq + m.phase * 1.7)
      const alpha = Math.min(1, m.baseAlpha * edgeFadeY * edgeFadeX * twinkle * masterAlpha * glowBoost)
      if (alpha <= 0.01) continue

      const outerR = m.radius * (2.6 + glowBoost * 0.7)
      const g = ctx.createRadialGradient(px, py, 0, px, py, outerR)
      g.addColorStop(0, `rgba(255, 250, 238, ${(alpha * 0.92).toFixed(3)})`)
      g.addColorStop(0.32, sampleLutCss(lut, m.lutPos, alpha * 0.72))
      g.addColorStop(1, sampleLutCss(lut, m.lutPos, 0))

      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(px, py, outerR, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
  }
}
