import { HourglassScene } from './hourglass.js';
import { CandleScene } from './candle.js';

/**
 * Zentrale, erweiterbare Timer-Registry.
 * Neue Timer-Arten (z. B. Räucherstäbchen, Eiswürfel, Sonnenuntergang ...)
 * müssen später nur hier eingetragen werden und erscheinen automatisch
 * auf dem Start-Auswahlbildschirm.
 */
export const TIMERS_REGISTRY = [
  {
    id: 'hourglass',
    name: 'Sanduhr',
    subtitle: 'Feiner Goldsand · Glas & Messing',
    actionLabel: 'Neustart',
    actionAria: 'Sanduhr neu starten',
    actionIcon: 'reset',
    audioMode: 'hourglass',
    usesOrientation: false,
    accent: 'gold',
    createScene: () => new HourglassScene(),
    previewSvg: `
      <svg viewBox="0 0 120 140" class="card-preview-svg" aria-hidden="true">
        <defs>
          <radialGradient id="hgGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#e8b86a" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#050507" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="hgBrass" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#4e3418"/>
            <stop offset="38%" stop-color="#f2d294"/>
            <stop offset="68%" stop-color="#966c30"/>
            <stop offset="100%" stop-color="#2e1e0c"/>
          </linearGradient>
          <linearGradient id="hgSand" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f6dba2"/>
            <stop offset="55%" stop-color="#d29f58"/>
            <stop offset="100%" stop-color="#8f5d24"/>
          </linearGradient>
        </defs>
        <circle cx="60" cy="70" r="56" fill="url(#hgGlow)"/>
        <rect x="26" y="16" width="68" height="9" rx="4.5" fill="url(#hgBrass)"/>
        <rect x="26" y="115" width="68" height="9" rx="4.5" fill="url(#hgBrass)"/>
        <rect x="31" y="25" width="3.5" height="90" fill="url(#hgBrass)"/>
        <rect x="85.5" y="25" width="3.5" height="90" fill="url(#hgBrass)"/>
        <path d="M39 25 C39 50 57 60 57 70 C57 80 39 90 39 115 L81 115 C81 90 63 80 63 70 C63 60 81 50 81 25 Z" fill="rgba(255,248,236,0.05)" stroke="rgba(255,244,224,0.45)" stroke-width="1.6"/>
        <path d="M43 46 Q60 53 77 46 C75 56 62 63 60 69 C58 63 45 56 43 46 Z" fill="url(#hgSand)"/>
        <line x1="60" y1="69" x2="60" y2="101" stroke="#f4d697" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M42 114 Q60 93 78 114 Z" fill="url(#hgSand)"/>
        <path d="M44 33 C43 44 48 53 54 61" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2" stroke-linecap="round"/>
        <path d="M44 106 C43 96 48 87 54 79" fill="none" stroke="rgba(255,255,255,0.3)" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
    `,
  },
  {
    id: 'candle',
    name: 'Kerze',
    subtitle: 'Warmes Wachs · Flackernde Flamme',
    actionLabel: 'Neu entzünden',
    actionAria: 'Kerze neu entzünden und neu starten',
    actionIcon: 'relight',
    audioMode: 'candle',
    usesOrientation: true,
    accent: 'amber',
    createScene: () => new CandleScene(),
    previewSvg: `
      <svg viewBox="0 0 120 140" class="card-preview-svg" aria-hidden="true">
        <defs>
          <radialGradient id="cnGlow" cx="50%" cy="32%" r="54%">
            <stop offset="0%" stop-color="#ffb854" stop-opacity="0.4"/>
            <stop offset="55%" stop-color="#d8681e" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#050507" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="cnBody" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#5d4834"/>
            <stop offset="35%" stop-color="#f2dfb9"/>
            <stop offset="72%" stop-color="#c6a67c"/>
            <stop offset="100%" stop-color="#453323"/>
          </linearGradient>
          <linearGradient id="cnSss" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#ffba4a" stop-opacity="0.72"/>
            <stop offset="55%" stop-color="#e57a22" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="cnFlame" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stop-color="#ff8c1a"/>
            <stop offset="45%" stop-color="#fff4c4"/>
            <stop offset="100%" stop-color="#ff9922"/>
          </linearGradient>
        </defs>
        <circle cx="60" cy="48" r="56" fill="url(#cnGlow)"/>
        <ellipse cx="60" cy="119" rx="34" ry="8" fill="#2c2117" stroke="rgba(244,204,138,0.32)" stroke-width="1.2"/>
        <path d="M40 58 Q50 53 60 57 Q70 54 80 58 L80 116 A20 6 0 0 1 40 116 Z" fill="url(#cnBody)"/>
        <path d="M40 58 Q50 53 60 57 Q70 54 80 58 L80 92 L40 92 Z" fill="url(#cnSss)"/>
        <path d="M45 60 C45 70 43 76 46 80 C49 80 48 72 48 61 Z" fill="#efe0c2" opacity="0.9"/>
        <path d="M72 61 C72 72 75 81 71 86 C68 85 70 74 69 62 Z" fill="#d9be94" opacity="0.88"/>
        <path d="M60 57 Q59 52 61 48" fill="none" stroke="#241b16" stroke-width="2" stroke-linecap="round"/>
        <path d="M61 49 C53 45 53 33 60 22 C67 33 67 45 61 49 Z" fill="url(#cnFlame)"/>
        <ellipse cx="60.5" cy="44" rx="3.4" ry="4.5" fill="#3a7cff" opacity="0.72"/>
        <ellipse cx="60.5" cy="39" rx="2.6" ry="6.2" fill="#fffdf2"/>
      </svg>
    `,
  },
];

/**
 * Sucht einen Timer-Eintrag anhand der ID.
 * @param {string} id
 */
export function getTimerDefinition(id) {
  return TIMERS_REGISTRY.find((item) => item.id === id) || TIMERS_REGISTRY[0];
}
