import type { Gradient } from '@mywallpaper/sdk'

export type PlayerForm = 'turntable' | 'cassette' | 'editorial'
export type PlaybackStatus = 'playing' | 'paused' | 'stopped' | 'unknown'
export type MusicControlAction = 'play' | 'pause' | 'next' | 'previous'

export interface PlayerOptions {
  form: PlayerForm
  scale: number
  rpm: number
  tonearm: boolean
  grooveSheen: number
  accentGradient: Gradient
  surfaceOpacity: number
  cornerRadius: number
  glowIntensity: number
  showControls: boolean
  showAlbum: boolean
  floatingMotes: boolean
  demoPreview: boolean
  opacity: number
}

export interface TrackControls {
  play: boolean
  pause: boolean
  next: boolean
  previous: boolean
}

export interface RawMusicPayload {
  status?: unknown
  title?: unknown
  artist?: unknown
  album?: unknown
  playback?: unknown
  controls?: unknown
  thumbnail?: unknown
  thumbnailHash?: unknown
  position?: unknown
  duration?: unknown
  positionMs?: unknown
  durationMs?: unknown
  progress?: unknown
}

export interface TrackSnapshot {
  key: string
  title: string
  artist: string
  album: string
  playback: PlaybackStatus
  controls: TrackControls
  thumbnail: string | null
  thumbnailHash: string | null
  hasExactTimeline: boolean
  positionSec: number
  durationSec: number
  isDemo: boolean
  isIdle: boolean
}

export interface UiTexts {
  nowPlaying: string
  paused: string
  standby: string
  demoPreview: string
  idleTitle: string
  idleArtist: string
  idleAlbum: string
  prev: string
  play: string
  pause: string
  next: string
  rpmUnit: string
  sideA: string
}

export const UI_TEXTS: { en: UiTexts } & Record<string, UiTexts> = {
  en: {
    nowPlaying: 'NOW PLAYING',
    paused: 'PAUSED',
    standby: 'STANDBY',
    demoPreview: 'DEMO PREVIEW',
    idleTitle: 'Ready for Vinyl',
    idleArtist: 'Open any media player',
    idleAlbum: 'Waiting for system audio',
    prev: 'Previous track',
    play: 'Play',
    pause: 'Pause',
    next: 'Next track',
    rpmUnit: 'RPM',
    sideA: 'SIDE A · CrO₂ 70µs',
  },
  fr: {
    nowPlaying: 'EN LECTURE',
    paused: 'EN PAUSE',
    standby: 'EN VEILLE',
    demoPreview: 'APERÇU DÉMO',
    idleTitle: 'Platine en veille',
    idleArtist: 'Lancez un lecteur média',
    idleAlbum: 'En attente de musique',
    prev: 'Piste précédente',
    play: 'Lecture',
    pause: 'Pause',
    next: 'Piste suivante',
    rpmUnit: 'TR/MIN',
    sideA: 'FACE A · CrO₂ 70µs',
  },
  'zh-Hans': {
    nowPlaying: '正在播放',
    paused: '已暂停',
    standby: '待机',
    demoPreview: '演示预览',
    idleTitle: '黑胶待命',
    idleArtist: '打开任意媒体播放器',
    idleAlbum: '等待系统音频',
    prev: '上一曲',
    play: '播放',
    pause: '暂停',
    next: '下一曲',
    rpmUnit: 'RPM',
    sideA: 'A 面 · CrO₂ 70µs',
  },
  ru: {
    nowPlaying: 'СЕЙЧАС ИГРАЕТ',
    paused: 'ПАУЗА',
    standby: 'ОЖИДАНИЕ',
    demoPreview: 'ДЕМО-ПРОСМОТР',
    idleTitle: 'Проигрыватель готов',
    idleArtist: 'Откройте любой медиаплеер',
    idleAlbum: 'Ожидание системного аудио',
    prev: 'Предыдущий трек',
    play: 'Воспроизвести',
    pause: 'Пауза',
    next: 'Следующий трек',
    rpmUnit: 'ОБ/МИН',
    sideA: 'СТОРОНА A · CrO₂ 70µs',
  },
  es: {
    nowPlaying: 'REPRODUCIENDO',
    paused: 'EN PAUSA',
    standby: 'EN ESPERA',
    demoPreview: 'VISTA DEMO',
    idleTitle: 'Listo para el vinilo',
    idleArtist: 'Abre cualquier reproductor',
    idleAlbum: 'Esperando audio del sistema',
    prev: 'Pista anterior',
    play: 'Reproducir',
    pause: 'Pausar',
    next: 'Pista siguiente',
    rpmUnit: 'RPM',
    sideA: 'CARA A · CrO₂ 70µs',
  },
  'pt-BR': {
    nowPlaying: 'TOCANDO AGORA',
    paused: 'PAUSADO',
    standby: 'EM ESPERA',
    demoPreview: 'PRÉVIA DEMO',
    idleTitle: 'Vitrola pronta',
    idleArtist: 'Abra qualquer player de mídia',
    idleAlbum: 'Aguardando áudio do sistema',
    prev: 'Faixa anterior',
    play: 'Reproduzir',
    pause: 'Pausar',
    next: 'Próxima faixa',
    rpmUnit: 'RPM',
    sideA: 'LADO A · CrO₂ 70µs',
  },
  de: {
    nowPlaying: 'AKTUELLER TITEL',
    paused: 'PAUSIERT',
    standby: 'BEREITSCHAFT',
    demoPreview: 'DEMO-VORSCHAU',
    idleTitle: 'Bereit für Vinyl',
    idleArtist: 'Beliebigen Mediaplayer öffnen',
    idleAlbum: 'Warte auf Systemaudio',
    prev: 'Vorheriger Titel',
    play: 'Wiedergabe',
    pause: 'Pause',
    next: 'Nächster Titel',
    rpmUnit: 'U/MIN',
    sideA: 'SEITE A · CrO₂ 70µs',
  },
  ja: {
    nowPlaying: '再生中',
    paused: '一時停止',
    standby: '待機中',
    demoPreview: 'デモプレビュー',
    idleTitle: 'レコード待機中',
    idleArtist: 'メディアプレーヤーを起動',
    idleAlbum: 'システム音声を待機中',
    prev: '前の曲',
    play: '再生',
    pause: '一時停止',
    next: '次の曲',
    rpmUnit: 'RPM',
    sideA: 'A面 · CrO₂ 70µs',
  },
}

function encodeSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const DEMO_ART_1 = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#191326"/>
        <stop offset="52%" stop-color="#3c1b36"/>
        <stop offset="100%" stop-color="#0f1526"/>
      </linearGradient>
      <radialGradient id="sun" cx="50%" cy="44%" r="36%">
        <stop offset="0%" stop-color="#fff4cc"/>
        <stop offset="38%" stop-color="#ff9b54"/>
        <stop offset="72%" stop-color="#e14b76" stop-opacity="0.88"/>
        <stop offset="100%" stop-color="#e14b76" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#2c1733" stop-opacity="0.95"/>
        <stop offset="100%" stop-color="#0a0d17"/>
      </linearGradient>
    </defs>
    <rect width="400" height="400" fill="url(#bg)"/>
    <circle cx="200" cy="176" r="142" fill="url(#sun)"/>
    <circle cx="200" cy="176" r="78" fill="#ffd9a0" opacity="0.92"/>
    <path d="M0 240 Q100 226 200 240 T400 236 L400 400 L0 400 Z" fill="url(#sea)"/>
    <g stroke="#ffd199" stroke-opacity="0.34" stroke-width="2" fill="none">
      <line x1="112" y1="258" x2="288" y2="258"/>
      <line x1="138" y1="276" x2="262" y2="276"/>
      <line x1="160" y1="294" x2="240" y2="294"/>
      <line x1="176" y1="312" x2="224" y2="312"/>
    </g>
    <circle cx="200" cy="176" r="118" fill="none" stroke="#fff3d6" stroke-opacity="0.22" stroke-width="1.2"/>
    <circle cx="200" cy="176" r="158" fill="none" stroke="#fff3d6" stroke-opacity="0.1" stroke-width="1"/>
  </svg>`,
)

const DEMO_ART_2 = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="g2" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0b1d2c"/>
        <stop offset="55%" stop-color="#15374a"/>
        <stop offset="100%" stop-color="#08101c"/>
      </linearGradient>
      <radialGradient id="orb" cx="62%" cy="36%" r="48%">
        <stop offset="0%" stop-color="#a5f3fc"/>
        <stop offset="45%" stop-color="#38bdf8" stop-opacity="0.72"/>
        <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="400" height="400" fill="url(#g2)"/>
    <circle cx="242" cy="148" r="160" fill="url(#orb)"/>
    <path d="M-20 315 C90 250 180 340 280 265 C330 228 375 245 420 220 L420 420 L-20 420 Z" fill="#07111d" opacity="0.82"/>
    <circle cx="152" cy="212" r="64" fill="none" stroke="#e0f2fe" stroke-opacity="0.5" stroke-width="2.5"/>
    <circle cx="242" cy="148" r="46" fill="#e0f2fe" opacity="0.88"/>
    <line x1="68" y1="84" x2="332" y2="316" stroke="#bae6fd" stroke-opacity="0.24" stroke-width="1.5"/>
  </svg>`,
)

const DEMO_ART_3 = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="g3" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1d1814"/>
        <stop offset="60%" stop-color="#33261d"/>
        <stop offset="100%" stop-color="#120f0d"/>
      </linearGradient>
      <linearGradient id="arch" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#f6d5a8"/>
        <stop offset="100%" stop-color="#c97d42"/>
      </linearGradient>
    </defs>
    <rect width="400" height="400" fill="url(#g3)"/>
    <rect x="64" y="64" width="272" height="272" rx="18" fill="none" stroke="#f5d5a7" stroke-opacity="0.22" stroke-width="1.5"/>
    <path d="M116 300 L116 184 A84 84 0 0 1 284 184 L284 300 Z" fill="url(#arch)" opacity="0.92"/>
    <circle cx="200" cy="184" r="40" fill="#1e1712"/>
    <circle cx="200" cy="184" r="14" fill="#f6d5a8"/>
  </svg>`,
)

export interface DemoTrack {
  title: string
  artist: string
  album: string
  durationSec: number
  initialPositionSec: number
  thumbnail: string
}

export const DEMO_TRACKS: readonly DemoTrack[] = [
  {
    title: 'Velvet Horizon (Analog Cut)',
    artist: 'Sora & The Tape Quartet',
    album: 'Midnight Pressing · Vol. IV',
    durationSec: 228,
    initialPositionSec: 94,
    thumbnail: DEMO_ART_1,
  },
  {
    title: 'Rain Over Shimokitazawa',
    artist: 'Kaito Watanabe',
    album: 'Blue Hour Direct-Drive',
    durationSec: 254,
    initialPositionSec: 112,
    thumbnail: DEMO_ART_2,
  },
  {
    title: 'Warm Tube Reverie',
    artist: 'Atelier Nord',
    album: 'Hi-Fi Study No. 7',
    durationSec: 206,
    initialPositionSec: 78,
    thumbnail: DEMO_ART_3,
  },
]

export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`
}
