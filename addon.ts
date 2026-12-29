import { defineAddon, section, setting } from '@mywallpaper/sdk'

const whenTurntable = { setting: 'form', equals: 'turntable' }

export default defineAddon({
  id: 'rayandu924/now-playing-vinyl',
  madeWithAi: true,
  systems: ['windows', 'linux'],
  places: ['layer', 'desktop', 'slot'],
  pointer: 'take',
  access: { switches: [] },
  services: {
    needs: [{ service: 'mywallpaper/music', major: 1 }],
  },
  surface: {
    kind: 'blitz',
    html: 'widget.html',
    css: 'widget.css',
    refreshMs: 1000,
  },
  settings: {
    design: section('design'),
    form: setting.list({
      label: 'form',
      description: 'form.about',
      options: ['turntable', 'cassette', 'editorial'],
      default: 'turntable',
    }),
    scale: setting.number({
      label: 'scale',
      description: 'scale.about',
      min: 0.6,
      max: 1.6,
      step: 0.05,
      default: 1.0,
    }),
    rpm: setting.number({
      label: 'rpm',
      description: 'rpm.about',
      min: 16,
      max: 78,
      step: 1,
      integer: true,
      default: 33,
    }),
    tonearm: setting.boolean({
      label: 'tonearm',
      description: 'tonearm.about',
      default: true,
      showIf: whenTurntable,
    }),
    grooveSheen: setting.number({
      label: 'grooveSheen',
      description: 'grooveSheen.about',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.75,
      showIf: whenTurntable,
    }),

    appearance: section('appearance'),
    accentGradient: setting.gradient({
      label: 'accentGradient',
      description: 'accentGradient.about',
      default: {
        kind: 'linear',
        angle: 135,
        stops: [
          { at: 0, color: '#f59e42' },
          { at: 0.52, color: '#e85d75' },
          { at: 1, color: '#ffd89b' },
        ],
      },
    }),
    surfaceOpacity: setting.number({
      label: 'surfaceOpacity',
      description: 'surfaceOpacity.about',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.8,
    }),
    cornerRadius: setting.number({
      label: 'cornerRadius',
      min: 0,
      max: 48,
      step: 2,
      integer: true,
      default: 24,
    }),
    glowIntensity: setting.number({
      label: 'glowIntensity',
      description: 'glowIntensity.about',
      min: 0,
      max: 1.5,
      step: 0.05,
      default: 0.85,
    }),
    opacity: setting.number({
      label: 'opacity',
      min: 0.15,
      max: 1,
      step: 0.05,
      default: 1,
    }),

    details: section('details'),
    showControls: setting.boolean({
      label: 'showControls',
      description: 'showControls.about',
      default: true,
    }),
    showAlbum: setting.boolean({
      label: 'showAlbum',
      description: 'showAlbum.about',
      default: true,
    }),
    floatingMotes: setting.boolean({
      label: 'floatingMotes',
      description: 'floatingMotes.about',
      default: true,
    }),
    demoPreview: setting.boolean({
      label: 'demoPreview',
      description: 'demoPreview.about',
      default: false,
    }),
  },
})
