import { connect, type SettingsOf } from '@mywallpaper/sdk'
import definition from '../addon.ts'
import { CassetteRenderer, tapeRadiiForProgress } from './cassette.ts'
import { applyEditorialVisuals, buildFallbackCoverUri, type EditorialElements } from './editorial.ts'
import {
  GRADIENT_LUT_SIZE,
  gradientKey,
  gradientToCss,
  isLightGradient,
  normalizeGradient,
  rasterizeGradientLut,
  sampleLutCss,
} from './gradient.ts'
import { FloatingMotesRenderer } from './motes.ts'
import { TurntableRenderer } from './turntable.ts'
import {
  DEMO_TRACKS,
  formatTime,
  UI_TEXTS,
  type MusicControlAction,
  type PlaybackStatus,
  type PlayerForm,
  type PlayerOptions,
  type RawMusicPayload,
  type TrackControls,
  type TrackSnapshot,
  type UiTexts,
} from './types.ts'

type Settings = SettingsOf<typeof definition>

const FORMS: readonly PlayerForm[] = ['turntable', 'cassette', 'editorial']
const FALLBACK_POLL_MS = 3000
const ESTIMATED_TRACK_DURATION_SEC = 222
const AURA_PAD = 60

const num = (v: unknown, fallback: number, lo: number, hi: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  return v <= lo ? lo : v >= hi ? hi : v
}
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback

function normalizeOptions(raw: Partial<Settings> | undefined): PlayerOptions {
  const s = raw ?? {}
  return {
    form: oneOf(s.form, FORMS, 'turntable'),
    scale: num(s.scale, 1.0, 0.6, 1.6),
    rpm: Math.round(num(s.rpm, 33, 16, 78)),
    tonearm: bool(s.tonearm, true),
    grooveSheen: num(s.grooveSheen, 0.75, 0, 1),
    accentGradient: normalizeGradient(s.accentGradient),
    surfaceOpacity: num(s.surfaceOpacity, 0.8, 0, 1),
    cornerRadius: Math.round(num(s.cornerRadius, 24, 0, 48)),
    glowIntensity: num(s.glowIntensity, 0.85, 0, 1.5),
    showControls: bool(s.showControls, true),
    showAlbum: bool(s.showAlbum, true),
    floatingMotes: bool(s.floatingMotes, true),
    demoPreview: bool(s.demoPreview, false),
    opacity: num(s.opacity, 1, 0.15, 1),
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function svgIcon(paths: string[], viewBox = '0 0 24 24'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('aria-hidden', 'true')
  for (const d of paths) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    p.setAttribute('d', d)
    svg.appendChild(p)
  }
  return svg
}

const ICON_PREV = ['M6 6h2.2v12H6V6zm3.8 6 8.2 6V6l-8.2 6z']
const ICON_NEXT = ['M15.8 6H18v12h-2.2V6zM6 18l8.2-6L6 6v12z']
const ICON_PLAY = ['M8 5.6v12.8c0 .8.9 1.3 1.5.9l10-6.4c.6-.4.6-1.4 0-1.8l-10-6.4C8.9 4.3 8 4.8 8 5.6z']
const ICON_PAUSE = ['M6.5 5.5h3.8v13H6.5v-13zm7.2 0h3.8v13h-3.8v-13z']

interface ControlGroup {
  row: HTMLElement
  prevBtn: HTMLButtonElement
  playBtn: HTMLButtonElement
  nextBtn: HTMLButtonElement
  playIcon: SVGSVGElement
  pauseIcon: SVGSVGElement
}

function buildControls(onAction: (action: MusicControlAction) => void): ControlGroup {
  const row = el('div', 'controls-row')

  const prevBtn = el('button', 'ctrl-btn')
  prevBtn.type = 'button'
  prevBtn.appendChild(svgIcon(ICON_PREV))
  prevBtn.addEventListener('click', () => onAction('previous'))

  const playBtn = el('button', 'ctrl-btn is-primary')
  playBtn.type = 'button'
  const playIcon = svgIcon(ICON_PLAY)
  const pauseIcon = svgIcon(ICON_PAUSE)
  pauseIcon.classList.add('is-hidden')
  playBtn.append(playIcon, pauseIcon)
  playBtn.addEventListener('click', () => {
    const isPlaying = playBtn.dataset.playing === '1'
    onAction(isPlaying ? 'pause' : 'play')
  })

  const nextBtn = el('button', 'ctrl-btn')
  nextBtn.type = 'button'
  nextBtn.appendChild(svgIcon(ICON_NEXT))
  nextBtn.addEventListener('click', () => onAction('next'))

  row.append(prevBtn, playBtn, nextBtn)
  return { row, prevBtn, playBtn, nextBtn, playIcon, pauseIcon }
}

interface TextTargets {
  statusDot: HTMLElement
  statusText: HTMLElement
  title: HTMLElement
  artist: HTMLElement
  album: HTMLElement
  progressFill: HTMLElement
  elapsed: HTMLElement
  duration: HTMLElement
  controls: ControlGroup
}

function safeThumbnailUri(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  // Cap raster cover data URIs at ~512 KB (base64 overhead ~700 KB) and reject SVG scripts/SMIL.
  if (trimmed.length === 0 || trimmed.length > 700_000) return null
  if (
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/webp;base64,')
  ) {
    return trimmed
  }
  return null
}

function parsePlayback(raw: unknown): PlaybackStatus {
  if (raw === 'playing' || raw === 'paused' || raw === 'stopped') return raw
  return 'unknown'
}

function parseControls(raw: unknown): TrackControls {
  if (!raw || typeof raw !== 'object') {
    return { play: true, pause: true, next: true, previous: true }
  }
  const c = raw as Record<string, unknown>
  return {
    play: typeof c.play === 'boolean' ? c.play : true,
    pause: typeof c.pause === 'boolean' ? c.pause : true,
    next: typeof c.next === 'boolean' ? c.next : true,
    previous: typeof c.previous === 'boolean' ? c.previous : true,
  }
}

function parseOptionalSeconds(rawSec: unknown, rawMs: unknown): number | null {
  if (typeof rawSec === 'number' && Number.isFinite(rawSec) && rawSec >= 0) return rawSec
  if (typeof rawMs === 'number' && Number.isFinite(rawMs) && rawMs >= 0) return rawMs / 1000
  return null
}

const mw = await connect(definition)

let options = normalizeOptions(mw.settings)
let texts: UiTexts = mw.texts(UI_TEXTS)

const gradientLut = new Uint8Array(GRADIENT_LUT_SIZE * 4)
let currentGradientKey = ''
let cachedFallbackCover = ''

// Build full DOM tree (motes canvas sits strictly inside stage aura behind shell)
const motesCanvas = el('canvas', 'motes-canvas')
const stage = el('div', 'stage')
const shell = el('section', 'player-shell')
shell.setAttribute('aria-label', 'Now Playing Vinyl')
stage.append(motesCanvas, shell)
document.body.append(stage)

const motesRenderer = new FloatingMotesRenderer(motesCanvas)

let handleTransport: (action: MusicControlAction) => void = () => {}

// --- FORM 1: TURNTABLE DOM ---
const ttView = el('div', 'form-view view-turntable')
const ttPlatterWrap = el('div', 'tt-platter-wrap')
const ttCanvas = el('canvas', 'tt-canvas')
ttCanvas.width = 0
ttCanvas.height = 0
ttPlatterWrap.appendChild(ttCanvas)

const ttConsole = el('div', 'tt-console')
const ttEyebrow = el('div', 'eyebrow-row')
const ttEyebrowStatus = el('div', 'eyebrow-status')
const ttStatusDot = el('span', 'status-dot')
const ttStatusText = el('span', 'eyebrow-text')
ttEyebrowStatus.append(ttStatusDot, ttStatusText)
const ttRpmBadge = el('span', 'rpm-badge')
ttEyebrow.append(ttEyebrowStatus, ttRpmBadge)

const ttMeta = el('div', 'meta-stack')
const ttTitle = el('div', 'track-title')
const ttArtist = el('div', 'track-artist')
const ttAlbum = el('div', 'track-album')
ttMeta.append(ttTitle, ttArtist, ttAlbum)

const ttProgressGroup = el('div', 'progress-group')
const ttProgressTrack = el('div', 'progress-track')
const ttProgressFill = el('div', 'progress-fill')
ttProgressTrack.appendChild(ttProgressFill)
const ttTimeRow = el('div', 'time-row')
const ttElapsed = el('span', 'time-readout')
const ttDuration = el('span', 'time-readout')
ttTimeRow.append(ttElapsed, ttDuration)
ttProgressGroup.append(ttProgressTrack, ttTimeRow)

const ttControls = buildControls((action) => handleTransport(action))
ttConsole.append(ttEyebrow, ttMeta, ttProgressGroup, ttControls.row)
ttView.append(ttPlatterWrap, ttConsole)

const turntableRenderer = new TurntableRenderer(ttCanvas)

// --- FORM 2: CASSETTE DECK DOM ---
const csView = el('div', 'form-view view-cassette')
const csDeckWrap = el('div', 'cs-deck-wrap')
const csCanvas = el('canvas', 'cs-canvas')
csCanvas.width = 0
csCanvas.height = 0

const csLabelOverlay = el('div', 'cs-label-overlay')
const csThumbWrap = el('div', 'cs-thumb-wrap')
const csThumbImg = el('img', 'cs-thumb-img')
csThumbImg.alt = ''
csThumbImg.onerror = () => {
  if (cachedFallbackCover && csThumbImg.src !== cachedFallbackCover) {
    csThumbImg.src = cachedFallbackCover
  }
}
csThumbWrap.appendChild(csThumbImg)

const csLabelMeta = el('div', 'cs-label-meta')
const csLabelTop = el('div', 'cs-label-top')
const csSideTag = el('span', 'cs-side-tag')
const csLedWrap = el('span', 'cs-led-wrap')
const csLedDot = el('span', 'cs-led-dot')
const csCounterText = el('span')
csLedWrap.append(csLedDot, csCounterText)
csLabelTop.append(csSideTag, csLedWrap)

const csTitle = el('div', 'cs-title')
const csArtist = el('div', 'cs-artist')
const csAlbum = el('div', 'cs-album')
csLabelMeta.append(csLabelTop, csTitle, csArtist, csAlbum)
csLabelOverlay.append(csThumbWrap, csLabelMeta)
csDeckWrap.append(csCanvas, csLabelOverlay)

const csDeckFooter = el('div', 'cs-deck-footer')
const csProgressTrack = el('div', 'progress-track')
const csProgressFill = el('div', 'progress-fill')
csProgressTrack.appendChild(csProgressFill)

const csControlsRow = el('div', 'cs-deck-controls-row')
const csStatusCluster = el('div', 'cs-status-cluster')
const csStatusDot = el('span', 'status-dot')
const csStatusText = el('span', 'eyebrow-text')
csStatusCluster.append(csStatusDot, csStatusText)
const csControls = buildControls((action) => handleTransport(action))
const csRpmChip = el('span', 'cs-rpm-chip')
csControlsRow.append(csStatusCluster, csControls.row, csRpmChip)
csDeckFooter.append(csProgressTrack, csControlsRow)
csView.append(csDeckWrap, csDeckFooter)

const cassetteRenderer = new CassetteRenderer(csCanvas)

// --- FORM 3: FLOATING EDITORIAL CARD DOM ---
const edView = el('div', 'form-view view-editorial')
const edArtCol = el('div', 'ed-art-column')
const edArtHalo = el('div', 'ed-art-halo')
const edArtReflect = el('img', 'ed-art-reflect')
edArtReflect.alt = ''
edArtReflect.onerror = () => {
  if (cachedFallbackCover && edArtReflect.src !== cachedFallbackCover) {
    edArtReflect.src = cachedFallbackCover
  }
}
const edArtFrame = el('div', 'ed-art-frame')
const edArtImg = el('img', 'ed-art-img')
edArtImg.alt = ''
edArtImg.onerror = () => {
  if (cachedFallbackCover && edArtImg.src !== cachedFallbackCover) {
    edArtImg.src = cachedFallbackCover
  }
}
const edArtSheen = el('div', 'ed-art-sheen')
const edEqBadge = el('div', 'ed-eq-badge')
const edEqBar0 = el('span', 'ed-eq-bar')
const edEqBar1 = el('span', 'ed-eq-bar')
const edEqBar2 = el('span', 'ed-eq-bar')
edEqBadge.append(edEqBar0, edEqBar1, edEqBar2)
edArtFrame.append(edArtImg, edArtSheen, edEqBadge)
edArtCol.append(edArtHalo, edArtReflect, edArtFrame)

const edInfoCol = el('div', 'ed-info-column')
const edEyebrow = el('div', 'eyebrow-row')
const edEyebrowStatus = el('div', 'eyebrow-status')
const edStatusDot = el('span', 'status-dot')
const edStatusText = el('span', 'eyebrow-text')
edEyebrowStatus.append(edStatusDot, edStatusText)
edEyebrow.appendChild(edEyebrowStatus)

const edMeta = el('div', 'meta-stack')
const edTitle = el('div', 'track-title')
const edArtist = el('div', 'track-artist')
const edAlbum = el('div', 'track-album')
edMeta.append(edTitle, edArtist, edAlbum)

const edProgressGroup = el('div', 'progress-group')
const edProgressTrack = el('div', 'progress-track')
const edProgressFill = el('div', 'progress-fill')
edProgressTrack.appendChild(edProgressFill)
const edTimeRow = el('div', 'time-row')
const edElapsed = el('span', 'time-readout')
const edDuration = el('span', 'time-readout')
edTimeRow.append(edElapsed, edDuration)
edProgressGroup.append(edProgressTrack, edTimeRow)

const edControls = buildControls((action) => handleTransport(action))
edInfoCol.append(edEyebrow, edMeta, edProgressGroup, edControls.row)
edView.append(edArtCol, edInfoCol)

const editorialElements: EditorialElements = {
  root: edView,
  artHalo: edArtHalo,
  artImage: edArtImg,
  artReflect: edArtReflect,
  eqBars: [edEqBar0, edEqBar1, edEqBar2],
  eqBadge: edEqBadge,
}

shell.append(ttView, csView, edView)

const sharedTargets: readonly TextTargets[] = [
  {
    statusDot: ttStatusDot,
    statusText: ttStatusText,
    title: ttTitle,
    artist: ttArtist,
    album: ttAlbum,
    progressFill: ttProgressFill,
    elapsed: ttElapsed,
    duration: ttDuration,
    controls: ttControls,
  },
  {
    statusDot: edStatusDot,
    statusText: edStatusText,
    title: edTitle,
    artist: edArtist,
    album: edAlbum,
    progressFill: edProgressFill,
    elapsed: edElapsed,
    duration: edDuration,
    controls: edControls,
  },
]

// --- PLAYBACK, ARTWORK & PHYSICS STATE ---
let disposed = false
let suspended = !mw.running()
let pollInFlight = false
let pollTimer: number | null = null
let pushEventsActive = false

let realTrack: TrackSnapshot | null = null
let realTrackEstKey = ''
let realTrackEstPos = 0
let cachedThumbnailHash: string | null = null
let cachedThumbnailUri: string | null = null

let demoIndex = 0
let demoPlaying = true
let demoPositionSec = DEMO_TRACKS[0]!.initialPositionSec

let currentArtworkHash: string | null = null
let currentArtworkUrl: string | null = null
let currentArtworkImg: HTMLImageElement | null = null
let prevArtworkImg: HTMLImageElement | null = null
let artFade = 1

let cachedShellRect = { left: 0, top: 0, width: 526, height: 248 }
let cachedAuraW = 526 + AURA_PAD * 2
let cachedAuraH = 248 + AURA_PAD * 2

let platterAngle = 0.42
let platterOmega = 0
let tonearmPos = 0
let tonearmVel = 0
let supplyAngle = 0.25
let takeUpAngle = 0.85
let reelBaseOmega = 0
let moteAlpha = 0
let eqEnergy = 0
let physicsInitialized = false

let stopFrame: (() => void) | null = null
let lastFrameMs: number | null = null
let animTimeSec = 0
let lastCatchRectKey = ''
let lastProgressUpdateSec = -1
let lastRenderedSecond = -1

function getActiveTrack(): TrackSnapshot {
  if (realTrack && !realTrack.isIdle) {
    return realTrack
  }
  if (options.demoPreview) {
    const d = DEMO_TRACKS[demoIndex % DEMO_TRACKS.length]!
    return {
      key: `demo:${demoIndex}`,
      title: d.title,
      artist: d.artist,
      album: d.album,
      playback: demoPlaying ? 'playing' : 'paused',
      controls: { play: true, pause: true, next: true, previous: true },
      thumbnail: d.thumbnail,
      thumbnailHash: `demo:${demoIndex}`,
      hasExactTimeline: true,
      positionSec: demoPositionSec,
      durationSec: d.durationSec,
      isDemo: true,
      isIdle: false,
    }
  }
  return {
    key: 'idle',
    title: texts.idleTitle,
    artist: texts.idleArtist,
    album: texts.idleAlbum,
    playback: 'stopped',
    controls: { play: false, pause: false, next: false, previous: false },
    thumbnail: null,
    thumbnailHash: null,
    hasExactTimeline: false,
    positionSec: 0,
    durationSec: 0,
    isDemo: false,
    isIdle: true,
  }
}

function loadArtwork(url: string | null, hash: string | null): void {
  if (hash !== null && hash === currentArtworkHash && (currentArtworkImg !== null || url === null)) {
    return
  }
  if (hash === null && url === currentArtworkUrl) return
  currentArtworkHash = hash
  currentArtworkUrl = url
  if (!url) {
    prevArtworkImg = currentArtworkImg
    currentArtworkImg = null
    artFade = prevArtworkImg ? 0 : 1
    syncFrameLoop()
    renderFrame(0)
    return
  }

  const img = new Image()
  img.decoding = 'async'
  img.onload = () => {
    if (disposed || currentArtworkUrl !== url || currentArtworkHash !== hash) return
    prevArtworkImg = currentArtworkImg
    currentArtworkImg = img
    artFade = prevArtworkImg ? 0 : 1
    syncFrameLoop()
    renderFrame(0)
  }
  img.onerror = () => {
    if (disposed || currentArtworkUrl !== url || currentArtworkHash !== hash) return
    prevArtworkImg = null
    currentArtworkImg = null
    artFade = 1
    renderFrame(0)
  }
  img.src = url
}

function unwrapMusicPayload(raw: unknown): unknown {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    if (
      'payload' in obj &&
      obj.payload &&
      typeof obj.payload === 'object' &&
      !('title' in obj) &&
      !('playback' in obj) &&
      !('status' in obj)
    ) {
      return obj.payload
    }
  }
  return raw
}

function ingestRealPayload(raw: unknown): void {
  const unwrapped = unwrapMusicPayload(raw)
  if (!unwrapped || typeof unwrapped !== 'object') {
    realTrack = null
    return
  }
  const p = unwrapped as RawMusicPayload
  const title = typeof p.title === 'string' ? p.title.trim() : ''
  const artist = typeof p.artist === 'string' ? p.artist.trim() : ''
  const album = typeof p.album === 'string' ? p.album.trim() : ''
  const playback = parsePlayback(p.playback)
  const controls = parseControls(p.controls)
  const rawHash =
    typeof p.thumbnailHash === 'string' && p.thumbnailHash.trim().length > 0 ? p.thumbnailHash.trim() : null
  const rawThumb = safeThumbnailUri(p.thumbnail)

  // Reuse cached cover URI when thumbnailHash matches previous hash (avoids re-decoding identical covers)
  let thumbnail: string | null
  if (rawHash !== null) {
    if (rawHash === cachedThumbnailHash && cachedThumbnailUri !== null) {
      thumbnail = cachedThumbnailUri
    } else if (rawThumb !== null) {
      cachedThumbnailHash = rawHash
      cachedThumbnailUri = rawThumb
      thumbnail = rawThumb
    } else {
      cachedThumbnailHash = rawHash
      cachedThumbnailUri = null
      thumbnail = null
    }
  } else {
    cachedThumbnailHash = null
    cachedThumbnailUri = rawThumb
    thumbnail = rawThumb
  }

  if (!title && !artist && playback === 'stopped') {
    realTrack = null
    return
  }

  const trackKey = `${title}\u0000${artist}\u0000${album}`
  const exactPos = parseOptionalSeconds(p.position, p.positionMs)
  const exactDur = parseOptionalSeconds(p.duration, p.durationMs)
  const rawProgress = typeof p.progress === 'number' && Number.isFinite(p.progress)
    ? Math.max(0, Math.min(1, p.progress))
    : null

  let hasExactTimeline = false
  let positionSec: number
  let durationSec: number

  if (exactPos !== null && exactDur !== null && exactDur > 0) {
    hasExactTimeline = true
    positionSec = Math.min(exactPos, exactDur)
    durationSec = exactDur
    realTrackEstKey = trackKey
    realTrackEstPos = positionSec
  } else if (rawProgress !== null) {
    hasExactTimeline = true
    durationSec = exactDur !== null && exactDur > 0 ? exactDur : ESTIMATED_TRACK_DURATION_SEC
    positionSec = rawProgress * durationSec
    realTrackEstKey = trackKey
    realTrackEstPos = positionSec
  } else {
    if (trackKey !== realTrackEstKey) {
      realTrackEstKey = trackKey
      realTrackEstPos = 0
    }
    durationSec = ESTIMATED_TRACK_DURATION_SEC
    positionSec = realTrackEstPos
  }

  realTrack = {
    key: trackKey,
    title: title || texts.idleTitle,
    artist: artist || texts.idleArtist,
    album,
    playback,
    controls,
    thumbnail,
    thumbnailHash: rawHash,
    hasExactTimeline,
    positionSec,
    durationSec,
    isDemo: false,
    isIdle: false,
  }
}

function updateGradientTokens(): void {
  const key = gradientKey(options.accentGradient)
  if (key !== currentGradientKey) {
    currentGradientKey = key
    rasterizeGradientLut(options.accentGradient, gradientLut)
    cachedFallbackCover = buildFallbackCoverUri(options.accentGradient, gradientLut)
  }

  const gradCss = gradientToCss(options.accentGradient)
  const glow = Math.max(0, Math.min(1.5, options.glowIntensity))
  const btnFg = isLightGradient(gradientLut) ? '#0b0e17' : '#fafbfe'

  shell.style.setProperty('--accent-gradient', gradCss)
  shell.style.setProperty('--accent-primary', sampleLutCss(gradientLut, 0.2, 1))
  shell.style.setProperty('--accent-secondary', sampleLutCss(gradientLut, 0.78, 1))
  shell.style.setProperty('--accent-glow', sampleLutCss(gradientLut, 0.36, Math.min(0.95, 0.65 * glow)))
  shell.style.setProperty('--accent-btn-shadow', sampleLutCss(gradientLut, 0.28, Math.min(0.75, 0.45 * glow)))
  shell.style.setProperty('--accent-rim-tint', sampleLutCss(gradientLut, 0.22, Math.min(0.28, 0.16 * glow)))
  shell.style.setProperty('--progress-blur', `${(10 * glow).toFixed(1)}px`)
  shell.style.setProperty('--btn-fg', btnFg)
}

function releaseInactiveRenderers(): void {
  if (options.form !== 'turntable') turntableRenderer.release()
  if (options.form !== 'cassette') cassetteRenderer.release()
  if (!options.floatingMotes) motesRenderer.release()
}

function updateShellSurfaceAndScale(): void {
  shell.dataset.form = options.form
  const surface = Math.max(0, Math.min(1, options.surfaceOpacity))
  const isFloating = surface < 0.01
  shell.classList.toggle('is-floating', isFloating)

  shell.style.setProperty('--corner-radius', `${options.cornerRadius}px`)
  shell.style.setProperty('--surface-bg-top', (surface * 0.9).toFixed(3))
  shell.style.setProperty('--surface-bg-mid', (surface * 0.93).toFixed(3))
  shell.style.setProperty('--surface-bg-bot', (surface * 0.96).toFixed(3))
  shell.style.setProperty('--surface-border', (surface * 0.15).toFixed(3))
  shell.style.setProperty('--surface-shadow', (surface * 0.54).toFixed(3))
  shell.style.setProperty('--surface-shadow-sm', (surface * 0.36).toFixed(3))
  shell.style.setProperty('--surface-highlight', (surface * 0.16).toFixed(3))
  shell.style.setProperty('--surface-inner-rim', (surface * 0.045).toFixed(3))
  shell.style.setProperty('--surface-rim-opacity', (surface * Math.min(1.2, options.glowIntensity)).toFixed(3))
  shell.style.opacity = options.opacity.toFixed(3)

  // Compute safe responsive scale so the player respects `scale` while never clipping in narrow slots
  const naturalW = options.form === 'turntable' ? 526 : options.form === 'cassette' ? 452 : 468
  const naturalH = options.form === 'turntable' ? 248 : options.form === 'cassette' ? (options.showControls ? 302 : 258) : 184
  const vw = Math.max(120, window.innerWidth)
  const vh = Math.max(100, window.innerHeight)
  const fitScale = Math.min((vw - 16) / naturalW, (vh - 16) / naturalH)
  const effectiveScale = Math.max(0.35, Math.min(options.scale, fitScale))
  shell.style.transform = `scale(${effectiveScale.toFixed(4)})`
}

function refreshShellMetrics(): void {
  if (disposed) return
  const rect = shell.getBoundingClientRect()
  if (rect.width >= 2 && rect.height >= 2) {
    cachedShellRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    const vw = Math.max(120, window.innerWidth)
    const vh = Math.max(100, window.innerHeight)
    cachedAuraW = Math.min(vw, Math.ceil(rect.width + AURA_PAD * 2))
    cachedAuraH = Math.min(vh, Math.ceil(rect.height + AURA_PAD * 2))
    if (options.floatingMotes && moteAlpha > 0.003) {
      motesRenderer.resize(cachedAuraW, cachedAuraH)
    }
  }
  syncCatchRegions()
}

function syncCatchRegions(): void {
  if (disposed) return
  if (cachedShellRect.width < 2 || cachedShellRect.height < 2) return
  const x = Math.floor(cachedShellRect.left)
  const y = Math.floor(cachedShellRect.top)
  const w = Math.ceil(cachedShellRect.width)
  const h = Math.ceil(cachedShellRect.height)
  const key = `${x},${y},${w},${h}`
  if (key === lastCatchRectKey) return
  lastCatchRectKey = key
  mw.catchRegions([{ x, y, w, h }])
}

function applyControlsState(group: ControlGroup, track: TrackSnapshot, show: boolean): void {
  group.row.classList.toggle('is-hidden', !show)
  const isPlaying = track.playback === 'playing'
  group.playBtn.dataset.playing = isPlaying ? '1' : '0'
  group.playIcon.classList.toggle('is-hidden', isPlaying)
  group.pauseIcon.classList.toggle('is-hidden', !isPlaying)

  group.prevBtn.setAttribute('aria-label', texts.prev)
  group.playBtn.setAttribute('aria-label', isPlaying ? texts.pause : texts.play)
  group.nextBtn.setAttribute('aria-label', texts.next)

  const canPrev = !track.isIdle && track.controls.previous
  const canNext = !track.isIdle && track.controls.next
  const canPlayPause = !track.isIdle && (isPlaying ? track.controls.pause : track.controls.play)

  group.prevBtn.classList.toggle('is-disabled', !canPrev)
  group.prevBtn.disabled = !canPrev
  group.nextBtn.classList.toggle('is-disabled', !canNext)
  group.nextBtn.disabled = !canNext
  group.playBtn.classList.toggle('is-disabled', !canPlayPause)
  group.playBtn.disabled = !canPlayPause
}

function syncDomWithTrack(track: TrackSnapshot): void {
  const isPlaying = track.playback === 'playing'
  const statusLabel = track.isIdle
    ? texts.standby
    : track.isDemo
      ? isPlaying ? texts.demoPreview : texts.paused
      : isPlaying ? texts.nowPlaying : texts.paused

  const rpmLabel = `${options.rpm} ${texts.rpmUnit}`
  ttRpmBadge.textContent = rpmLabel
  csRpmChip.textContent = rpmLabel
  csSideTag.textContent = texts.sideA

  const showAlbumLine = options.showAlbum && track.album.length > 0

  for (const t of sharedTargets) {
    t.statusDot.classList.toggle('is-playing', isPlaying)
    t.statusText.textContent = statusLabel
    t.title.textContent = track.title
    t.artist.textContent = track.artist
    t.album.textContent = track.album
    t.album.classList.toggle('is-hidden', !showAlbumLine)
    applyControlsState(t.controls, track, options.showControls)
  }

  // Cassette label overlay & footer
  csTitle.textContent = track.title
  csArtist.textContent = track.artist
  csAlbum.textContent = track.album
  csAlbum.classList.toggle('is-hidden', !showAlbumLine)
  csLedDot.classList.toggle('is-live', isPlaying)
  csStatusDot.classList.toggle('is-playing', isPlaying)
  csStatusText.textContent = statusLabel
  applyControlsState(csControls, track, options.showControls)
  csControlsRow.classList.toggle('is-hidden', !options.showControls)

  // Cover thumbnail for Cassette & Editorial (reuses hash key to avoid reassigning identical data URIs)
  const coverUrl = track.thumbnail ?? cachedFallbackCover
  const coverKey = track.thumbnail ? (track.thumbnailHash ?? coverUrl) : `fallback:${currentGradientKey}`
  if (csThumbImg.dataset.coverKey !== coverKey) {
    csThumbImg.dataset.coverKey = coverKey
    csThumbImg.src = coverUrl
  }
  loadArtwork(track.thumbnail, track.thumbnailHash)
  updateProgressDom(track, true)
}

function trackProgressRatio(track: TrackSnapshot): number {
  if (track.isIdle || track.durationSec <= 0) return 0
  return Math.max(0, Math.min(1, track.positionSec / track.durationSec))
}

function updateProgressDom(track: TrackSnapshot, force = false): void {
  const progress = trackProgressRatio(track)
  const pct = `${(progress * 100).toFixed(2)}%`
  const curSec = Math.floor(track.positionSec)
  const headOpacity = progress > 0.005 ? '0.95' : '0'

  if (force || Math.abs(track.positionSec - lastProgressUpdateSec) >= 0.08) {
    lastProgressUpdateSec = track.positionSec
    ttProgressFill.style.width = pct
    edProgressFill.style.width = pct
    csProgressFill.style.width = pct
    ttProgressFill.style.setProperty('--head-dot-opacity', headOpacity)
    edProgressFill.style.setProperty('--head-dot-opacity', headOpacity)
    csProgressFill.style.setProperty('--head-dot-opacity', headOpacity)
  }

  if (force || curSec !== lastRenderedSecond) {
    lastRenderedSecond = curSec
    const elapsedStr = track.isIdle ? '0:00' : formatTime(track.positionSec)
    const durStr = track.isIdle
      ? '—:—'
      : track.hasExactTimeline
        ? formatTime(track.durationSec)
        : 'LP'
    ttElapsed.textContent = elapsedStr
    ttDuration.textContent = durStr
    edElapsed.textContent = elapsedStr
    edDuration.textContent = durStr
    csCounterText.textContent = track.isIdle ? '0:00 · C-90' : `${elapsedStr} · C-90`
  }
}

function targetPlatterOmega(isPlaying: boolean): number {
  return isPlaying ? (options.rpm / 60) * Math.PI * 2 : 0
}

function targetReelBaseOmega(isPlaying: boolean): number {
  return isPlaying ? (options.rpm / 60) * Math.PI * 2 * 1.15 : 0
}

function hasPendingMotion(isPlaying: boolean): boolean {
  if (isPlaying) return true
  if (Math.abs(platterOmega) > 0.004) return true
  if (Math.abs(reelBaseOmega) > 0.004) return true
  if (Math.abs(tonearmPos) > 0.001 || Math.abs(tonearmVel) > 0.001) return true
  if (moteAlpha > 0.004) return true
  if (eqEnergy > 0.004) return true
  if (artFade < 0.998) return true
  return false
}

function renderFrame(dtSec: number): void {
  const track = getActiveTrack()
  const isPlaying = track.playback === 'playing'

  if (!physicsInitialized) {
    physicsInitialized = true
    platterOmega = targetPlatterOmega(isPlaying)
    reelBaseOmega = targetReelBaseOmega(isPlaying)
    tonearmPos = isPlaying ? 1 : 0
    tonearmVel = 0
    moteAlpha = isPlaying && options.floatingMotes ? 1 : 0
    eqEnergy = isPlaying ? 1 : 0
  }

  if (dtSec > 0) {
    animTimeSec += dtSec

    // Advance elapsed track time smoothly while playing
    if (isPlaying) {
      if (track.isDemo) {
        demoPositionSec += dtSec
        if (demoPositionSec >= track.durationSec) {
          demoIndex = (demoIndex + 1) % DEMO_TRACKS.length
          demoPositionSec = 0
          syncDomWithTrack(getActiveTrack())
        }
      } else if (realTrack) {
        realTrack.positionSec += dtSec
        if (!realTrack.hasExactTimeline) {
          if (realTrack.positionSec >= realTrack.durationSec) {
            realTrack.positionSec %= realTrack.durationSec
          }
          realTrackEstPos = realTrack.positionSec
        } else {
          realTrack.positionSec = Math.min(realTrack.positionSec, realTrack.durationSec)
        }
      }
    }

    // Direct-drive vinyl motor acceleration / magnetic braking (only active in turntable form)
    if (options.form === 'turntable') {
      const wTarget = targetPlatterOmega(isPlaying)
      const motorRate = isPlaying ? 5.2 : 3.6
      platterOmega += (wTarget - platterOmega) * (1 - Math.exp(-motorRate * dtSec))
      if (!isPlaying && Math.abs(platterOmega) < 0.004) platterOmega = 0
      platterAngle = (platterAngle + platterOmega * dtSec) % (Math.PI * 2)

      // Critically-damped spring physics for brushed-aluminum tonearm cueing
      const armTarget = isPlaying ? 1 : 0
      if (options.tonearm) {
        const stiffness = 44
        const damping = 13.4
        const acc = (armTarget - tonearmPos) * stiffness - tonearmVel * damping
        tonearmVel += acc * dtSec
        tonearmPos += tonearmVel * dtSec
        if (Math.abs(armTarget - tonearmPos) < 0.0008 && Math.abs(tonearmVel) < 0.0008) {
          tonearmPos = armTarget
          tonearmVel = 0
        }
      } else {
        tonearmPos = armTarget
        tonearmVel = 0
      }
    } else {
      platterOmega = 0
      tonearmPos = isPlaying ? 1 : 0
      tonearmVel = 0
    }

    // Cassette dual-reel inverse-radius mechanical physics (only active in cassette form)
    if (options.form === 'cassette') {
      const rTarget = targetReelBaseOmega(isPlaying)
      reelBaseOmega += (rTarget - reelBaseOmega) * (1 - Math.exp(-4.8 * dtSec))
      if (!isPlaying && Math.abs(reelBaseOmega) < 0.004) reelBaseOmega = 0
      const { supplyR, takeUpR } = tapeRadiiForProgress(trackProgressRatio(track))
      supplyAngle = (supplyAngle - reelBaseOmega * (28 / supplyR) * dtSec) % (Math.PI * 2)
      takeUpAngle = (takeUpAngle - reelBaseOmega * (28 / takeUpR) * dtSec) % (Math.PI * 2)
    } else {
      reelBaseOmega = 0
    }

    // Smooth fade for floating dust motes & editorial micro-EQ
    const targetMotes = isPlaying && options.floatingMotes ? 1 : 0
    if (options.floatingMotes) {
      moteAlpha += (targetMotes - moteAlpha) * (1 - Math.exp(-3.4 * dtSec))
      if (targetMotes === 0 && moteAlpha < 0.004) moteAlpha = 0
    } else {
      moteAlpha = 0
    }

    const targetEq = isPlaying && options.form === 'editorial' ? 1 : 0
    if (options.form === 'editorial') {
      eqEnergy += (targetEq - eqEnergy) * (1 - Math.exp(-6.2 * dtSec))
      if (targetEq === 0 && eqEnergy < 0.004) eqEnergy = 0
    } else {
      eqEnergy = 0
    }

    // Album art crossfade
    if (artFade < 1) {
      artFade = Math.min(1, artFade + dtSec * 3.6)
      if (artFade >= 0.998) {
        artFade = 1
        prevArtworkImg = null
      }
    }
  }

  const latestTrack = getActiveTrack()
  const progress = trackProgressRatio(latestTrack)
  updateProgressDom(latestTrack, dtSec === 0)

  // Draw active industrial form
  if (options.form === 'turntable') {
    turntableRenderer.draw({
      angle: platterAngle,
      progress,
      tonearmEnabled: options.tonearm,
      tonearmPos,
      grooveSheen: options.grooveSheen,
      glowIntensity: options.glowIntensity,
      isPlaying: latestTrack.playback === 'playing',
      rpm: options.rpm,
      gradient: options.accentGradient,
      lut: gradientLut,
      artwork: currentArtworkImg,
      prevArtwork: prevArtworkImg,
      artFade,
    })
  } else if (options.form === 'cassette') {
    cassetteRenderer.draw({
      supplyAngle,
      takeUpAngle,
      progress,
      isPlaying: latestTrack.playback === 'playing',
      glowIntensity: options.glowIntensity,
      surfaceOpacity: options.surfaceOpacity,
      gradient: options.accentGradient,
      lut: gradientLut,
    })
  } else {
    const coverUrl = latestTrack.thumbnail ?? cachedFallbackCover
    const coverKey = latestTrack.thumbnail
      ? (latestTrack.thumbnailHash ?? coverUrl)
      : `fallback:${currentGradientKey}`
    applyEditorialVisuals(
      editorialElements,
      coverUrl,
      coverKey,
      options.accentGradient,
      options.glowIntensity,
      eqEnergy,
      animTimeSec,
    )
  }

  // Draw floating ambient dust motes strictly inside the bounded card/turntable aura (ZERO per-frame layout reflow!)
  if (moteAlpha > 0.003 && options.floatingMotes) {
    motesRenderer.draw(
      dtSec,
      animTimeSec,
      moteAlpha * options.opacity,
      options.glowIntensity,
      gradientLut,
      cachedAuraW,
      cachedAuraH,
    )
  } else {
    motesRenderer.clear()
  }
}

function stopAnimationLoop(): void {
  if (stopFrame) {
    stopFrame()
    stopFrame = null
  }
  lastFrameMs = null
}

function syncFrameLoop(): void {
  if (disposed || suspended) {
    stopAnimationLoop()
    return
  }
  const active = hasPendingMotion(getActiveTrack().playback === 'playing')
  if (!active) {
    stopAnimationLoop()
    return
  }
  if (!stopFrame) {
    lastFrameMs = null
    stopFrame = mw.onFrame((nowMs) => {
      const dt = lastFrameMs === null ? 0 : Math.min(0.08, Math.max(0, (nowMs - lastFrameMs) / 1000))
      lastFrameMs = nowMs
      renderFrame(dt)
      // Zero-CPU idle sleep: unsubscribe the moment playback is paused and springs settle!
      if (!hasPendingMotion(getActiveTrack().playback === 'playing')) {
        stopAnimationLoop()
      }
    }, { maxFps: 30 })
  }
}

// --- TRANSPORT CONTROL HANDLER ---
handleTransport = (action: MusicControlAction) => {
  const track = getActiveTrack()
  if (track.isIdle) return

  if (track.isDemo) {
    if (action === 'play') {
      demoPlaying = true
    } else if (action === 'pause') {
      demoPlaying = false
    } else if (action === 'next') {
      demoIndex = (demoIndex + 1) % DEMO_TRACKS.length
      demoPositionSec = DEMO_TRACKS[demoIndex]!.initialPositionSec
    } else if (action === 'previous') {
      demoIndex = (demoIndex - 1 + DEMO_TRACKS.length) % DEMO_TRACKS.length
      demoPositionSec = DEMO_TRACKS[demoIndex]!.initialPositionSec
    }
    syncDomWithTrack(getActiveTrack())
    renderFrame(0)
    syncFrameLoop()
    return
  }

  // Optimistic local state for immediate tactile response
  if (realTrack) {
    if (action === 'play') realTrack.playback = 'playing'
    else if (action === 'pause') realTrack.playback = 'paused'
    syncDomWithTrack(getActiveTrack())
    renderFrame(0)
    syncFrameLoop()
  }

  void mw
    .call('mywallpaper/music@v1:control', { action })
    .then((res) => {
      if (disposed) return
      if (res && typeof res === 'object') {
        applyIncomingTrackPayload(res)
      } else if (!pushEventsActive) {
        clearPollTimer()
        scheduleNextPoll(240)
      }
    })
    .catch(() => {
      if (!disposed && !pushEventsActive) {
        clearPollTimer()
        scheduleNextPoll(600)
      }
    })
}

// --- EVENT-DRIVEN MUSIC UPDATES (+ 3s FALLBACK POLL ONLY IF NO PUSH EVENTS) ---
function applyIncomingTrackPayload(raw: unknown): void {
  const prev = getActiveTrack()
  const prevKey = prev.key
  const prevPlayback = prev.playback
  const prevThumbHash = prev.thumbnailHash
  const prevThumb = prev.thumbnail
  ingestRealPayload(raw)
  const next = getActiveTrack()
  const thumbChanged =
    next.thumbnailHash !== null || prevThumbHash !== null
      ? next.thumbnailHash !== prevThumbHash
      : next.thumbnail !== prevThumb
  if (
    next.key !== prevKey ||
    next.playback !== prevPlayback ||
    thumbChanged ||
    next.hasExactTimeline
  ) {
    syncDomWithTrack(next)
    renderFrame(0)
    syncFrameLoop()
  }
}

function clearPollTimer(): void {
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer)
    pollTimer = null
  }
}

function scheduleNextPoll(delayMs: number): void {
  if (disposed || suspended || pushEventsActive || pollInFlight || pollTimer !== null) return
  pollTimer = window.setTimeout(() => {
    pollTimer = null
    void pollMusic()
  }, delayMs)
}

async function pollMusic(): Promise<void> {
  if (disposed || suspended || pollInFlight) return
  pollInFlight = true
  try {
    const res = await mw.call('mywallpaper/music@v1:read', {})
    if (disposed) return
    applyIncomingTrackPayload(res)
  } catch {
    // Provider may be temporarily unavailable; fallback poll retries gently if push events aren't active.
  } finally {
    pollInFlight = false
    if (!disposed && !suspended && !pushEventsActive) {
      scheduleNextPoll(FALLBACK_POLL_MS)
    }
  }
}

function applyAll(): void {
  releaseInactiveRenderers()
  updateGradientTokens()
  updateShellSurfaceAndScale()
  syncDomWithTrack(getActiveTrack())
  refreshShellMetrics()
  renderFrame(0)
  syncFrameLoop()
}

function handleResize(): void {
  updateShellSurfaceAndScale()
  refreshShellMetrics()
  renderFrame(0)
}

const resizeObserver = new ResizeObserver(handleResize)
resizeObserver.observe(document.documentElement)
resizeObserver.observe(shell)

const stopMusicChanged = mw.on('mywallpaper/music@v1:changed', (payload) => {
  if (disposed) return
  pushEventsActive = true
  clearPollTimer()
  if (suspended) return
  applyIncomingTrackPayload(payload)
})

const stopLost = mw.onLost(() => {
  if (!disposed && !suspended) {
    void pollMusic()
  }
})

const stopSettings = mw.onSettings((nextSettings) => {
  options = normalizeOptions(nextSettings)
  applyAll()
})

const stopSurroundings = mw.onSurroundings(() => {
  texts = mw.texts(UI_TEXTS)
  syncDomWithTrack(getActiveTrack())
})

const stopSuspend = mw.onSuspend(() => {
  suspended = true
  clearPollTimer()
  stopAnimationLoop()
})

const stopResume = mw.onResume(() => {
  suspended = !mw.running()
  if (!suspended) {
    lastFrameMs = null
    renderFrame(0)
    syncFrameLoop()
    void pollMusic()
  }
})

// Initial draw + ready handshake + one initial music read
applyAll()
mw.ready()
if (!suspended) {
  void pollMusic()
}

mw.onDispose(() => {
  disposed = true
  clearPollTimer()
  stopAnimationLoop()
  stopMusicChanged()
  stopLost()
  stopSettings()
  stopSurroundings()
  stopSuspend()
  stopResume()
  resizeObserver.disconnect()
  turntableRenderer.release()
  cassetteRenderer.release()
  motesRenderer.release()
})
