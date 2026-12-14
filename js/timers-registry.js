import { HourglassScene } from './hourglass.js';
import { CandleScene } from './candle.js';
import { FuseScene } from './fuse.js';
import { IceCubeScene } from './icecube.js';
import { CassetteScene } from './cassette.js';
import { FlowerScene } from './flower.js';
import { WaterTankScene } from './watertank.js';

/**
 * Zentrale, erweiterbare Timer-Registry.
 * Alle 7 visuellen Timer erscheinen automatisch mit eigener Vorschau auf dem Startbildschirm.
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
  {
    id: 'fuse',
    name: 'Zündschnur',
    subtitle: 'Funkenflug · Comic-Bombe',
    actionLabel: 'Neu entzünden',
    actionAria: 'Zündschnur neu entzünden',
    actionIcon: 'relight',
    audioMode: 'fuse',
    usesOrientation: false,
    accent: 'orange',
    createScene: () => new FuseScene(),
    previewSvg: `
      <svg viewBox="0 0 120 140" class="card-preview-svg" aria-hidden="true">
        <defs>
          <radialGradient id="fsGlow" cx="38%" cy="28%" r="48%">
            <stop offset="0%" stop-color="#ffbe4a" stop-opacity="0.45"/>
            <stop offset="55%" stop-color="#eb5e1a" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#050507" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="fsBomb" cx="36%" cy="34%" r="68%">
            <stop offset="0%" stop-color="#606472"/>
            <stop offset="35%" stop-color="#272932"/>
            <stop offset="100%" stop-color="#0d0e13"/>
          </radialGradient>
        </defs>
        <circle cx="44" cy="36" r="46" fill="url(#fsGlow)"/>
        <path d="M40 34 C54 24 76 32 70 46 C64 58 46 56 58 72" fill="none" stroke="#c89e66" stroke-width="4.5" stroke-linecap="round"/>
        <rect x="49" y="68" width="22" height="12" rx="3.5" fill="#3b3e48" stroke="#d8ad62" stroke-width="1.2"/>
        <circle cx="60" cy="100" r="26" fill="url(#fsBomb)" stroke="rgba(220,230,255,0.18)" stroke-width="1.3"/>
        <ellipse cx="50" cy="90" rx="5" ry="9" transform="rotate(-32 50 90)" fill="rgba(255,255,255,0.28)"/>
        <circle cx="40" cy="34" r="6" fill="#fff3be"/>
        <circle cx="40" cy="34" r="10" fill="#ff9824" opacity="0.45"/>
        <path d="M40 19 L40 25 M26 30 L32 32 M31 46 L35 41 M48 25 L44 29 M29 21 L34 27" stroke="#ffd466" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `,
  },
  {
    id: 'icecube',
    name: 'Eiswürfel',
    subtitle: 'Schmilzt langsam · Wasserpfütze',
    actionLabel: 'Neuer Würfel',
    actionAria: 'Neuen Eiswürfel starten',
    actionIcon: 'reset',
    audioMode: 'ice',
    usesOrientation: false,
    accent: 'cyan',
    createScene: () => new IceCubeScene(),
    previewSvg: `
      <svg viewBox="0 0 120 140" class="card-preview-svg" aria-hidden="true">
        <defs>
          <radialGradient id="icGlow" cx="50%" cy="55%" r="52%">
            <stop offset="0%" stop-color="#7cdbff" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#050507" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="icBody" x1="15%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stop-color="#e4faff" stop-opacity="0.86"/>
            <stop offset="40%" stop-color="#86d6f6" stop-opacity="0.62"/>
            <stop offset="100%" stop-color="#226e9e" stop-opacity="0.78"/>
          </linearGradient>
        </defs>
        <circle cx="60" cy="76" r="54" fill="url(#icGlow)"/>
        <ellipse cx="60" cy="111" rx="45" ry="13" fill="rgba(88,196,238,0.28)" stroke="rgba(186,238,255,0.45)" stroke-width="1.2"/>
        <ellipse cx="60" cy="111" rx="28" ry="7.5" fill="none" stroke="rgba(225,250,255,0.4)" stroke-width="1"/>
        <path d="M35 107 C28 103 26 72 33 50 C44 43 74 44 86 54 C93 74 91 102 84 107 Q60 113 35 107 Z" fill="url(#icBody)" stroke="rgba(236,252,255,0.74)" stroke-width="1.4"/>
        <ellipse cx="58" cy="59" rx="22" ry="9" fill="rgba(255,255,255,0.34)"/>
        <ellipse cx="58" cy="79" rx="14" ry="11" fill="rgba(242,253,255,0.34)"/>
        <circle cx="52" cy="76" r="2.3" fill="rgba(255,255,255,0.65)"/>
        <circle cx="63" cy="83" r="1.7" fill="rgba(255,255,255,0.52)"/>
        <ellipse cx="43" cy="60" rx="5.5" ry="2.6" transform="rotate(-22 43 60)" fill="rgba(255,255,255,0.72)"/>
      </svg>
    `,
  },
  {
    id: 'cassette',
    name: 'Kassette',
    subtitle: 'Retro-Magnetband · Spulenlauf',
    actionLabel: 'Zurückspulen',
    actionAria: 'Kassette zurückspulen und neu starten',
    actionIcon: 'reset',
    audioMode: 'cassette',
    usesOrientation: false,
    accent: 'copper',
    createScene: () => new CassetteScene(),
    previewSvg: `
      <svg viewBox="0 0 120 140" class="card-preview-svg" aria-hidden="true">
        <defs>
          <radialGradient id="csGlow" cx="50%" cy="50%" r="54%">
            <stop offset="0%" stop-color="#e59e4c" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#050507" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <circle cx="60" cy="70" r="56" fill="url(#csGlow)"/>
        <rect x="24" y="14" width="72" height="112" rx="8" fill="#1e1c24" stroke="rgba(255,240,215,0.22)" stroke-width="1.4"/>
        <rect x="44" y="22" width="44" height="96" rx="4" fill="#ecd9b8"/>
        <rect x="68" y="22" width="5" height="96" fill="#cf7432"/>
        <rect x="64" y="22" width="4" height="96" fill="#e6ab4c"/>
        <rect x="44" y="22" width="20" height="96" fill="#25222c"/>
        <rect x="42" y="26" width="38" height="88" rx="18" fill="#322f3c" stroke="rgba(255,240,215,0.28)" stroke-width="1.2"/>
        <circle cx="61" cy="48" r="15" fill="#7a4422" stroke="#c8824c" stroke-width="1.1"/>
        <circle cx="61" cy="48" r="6" fill="#f5efe4"/>
        <circle cx="61" cy="48" r="3" fill="#121118"/>
        <circle cx="61" cy="92" r="10" fill="#7a4422" stroke="#c8824c" stroke-width="1.1"/>
        <circle cx="61" cy="92" r="6" fill="#f5efe4"/>
        <circle cx="61" cy="92" r="3" fill="#121118"/>
        <path d="M24 38 L37 44 L37 96 L24 102 Z" fill="#17161d" stroke="rgba(255,240,215,0.16)" stroke-width="1"/>
      </svg>
    `,
  },
  {
    id: 'flower',
    name: 'Sonnenblume',
    subtitle: 'Keimling wächst · Blüht bei 00:00',
    actionLabel: 'Neu säen',
    actionAria: 'Sonnenblume neu säen und neu starten',
    actionIcon: 'reset',
    audioMode: 'flower',
    usesOrientation: true,
    accent: 'gold',
    createScene: () => new FlowerScene(),
    previewSvg: `
      <svg viewBox="0 0 120 140" class="card-preview-svg" aria-hidden="true">
        <defs>
          <radialGradient id="flGlow" cx="50%" cy="34%" r="52%">
            <stop offset="0%" stop-color="#ffd55a" stop-opacity="0.34"/>
            <stop offset="60%" stop-color="#60a854" stop-opacity="0.1"/>
            <stop offset="100%" stop-color="#050507" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <circle cx="60" cy="52" r="54" fill="url(#flGlow)"/>
        <path d="M60 100 Q55 76 60 48" fill="none" stroke="#4f9440" stroke-width="4" stroke-linecap="round"/>
        <path d="M58 84 C41 80 32 72 30 64 C43 65 53 73 58 84 Z" fill="#5da846"/>
        <path d="M60 72 C77 68 85 60 88 52 C75 53 66 61 60 72 Z" fill="#73bc56"/>
        <g transform="translate(60 44)">
          <g fill="#e49b12">
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(30)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(60)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(90)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(120)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(150)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(180)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(210)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(240)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(270)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(300)"/>
            <ellipse cx="0" cy="-16" rx="4.2" ry="10.5" transform="rotate(330)"/>
          </g>
          <g fill="#ffd438">
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(15)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(45)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(75)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(105)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(135)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(165)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(195)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(225)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(255)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(285)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(315)"/>
            <ellipse cx="0" cy="-15" rx="3.8" ry="9.5" transform="rotate(345)"/>
          </g>
          <circle cx="0" cy="0" r="10.5" fill="#3a1c0b"/>
          <circle cx="0" cy="0" r="7.5" fill="none" stroke="#e5a224" stroke-width="2" stroke-dasharray="1.8 1.6"/>
          <circle cx="0" cy="0" r="4.5" fill="#231006"/>
        </g>
        <path d="M40 98 L45 122 Q60 126 75 122 L80 98 Z" fill="#7d412d"/>
        <ellipse cx="60" cy="96" rx="23" ry="5.5" fill="#a85d42"/>
      </svg>
    `,
  },
  {
    id: 'watertank',
    name: 'Papierboot',
    subtitle: 'Wassertank · Ablassventil',
    actionLabel: 'Neu füllen',
    actionAria: 'Wassertank neu füllen und starten',
    actionIcon: 'reset',
    audioMode: 'watertank',
    usesOrientation: true,
    accent: 'teal',
    createScene: () => new WaterTankScene(),
    previewSvg: `
      <svg viewBox="0 0 120 140" class="card-preview-svg" aria-hidden="true">
        <defs>
          <radialGradient id="wtGlow" cx="50%" cy="55%" r="54%">
            <stop offset="0%" stop-color="#48c4dc" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#050507" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="wtWater" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#5ed2e8" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="#115376" stop-opacity="0.88"/>
          </linearGradient>
        </defs>
        <circle cx="60" cy="70" r="54" fill="url(#wtGlow)"/>
        <rect x="28" y="20" width="64" height="92" rx="9" fill="rgba(16,32,44,0.35)" stroke="rgba(218,246,255,0.45)" stroke-width="1.6"/>
        <path d="M31 64 Q45 60 60 64 Q75 68 89 64 L89 107 Q89 109 86 109 L34 109 Q31 109 31 107 Z" fill="url(#wtWater)"/>
        <path d="M31 64 Q45 60 60 64 Q75 68 89 64" fill="none" stroke="rgba(224,252,255,0.82)" stroke-width="1.6"/>
        <g transform="translate(60 61) rotate(-4)">
          <polygon points="0,-16 -9,-4 0,-4" fill="#fbf6ec"/>
          <polygon points="0,-16 9,-4 0,-4" fill="#d8cfc0"/>
          <polygon points="-18,-6 0,-1 0,4 -11,4" fill="#f4eee2"/>
          <polygon points="18,-6 0,-1 0,4 11,4" fill="#dfd6c5"/>
        </g>
        <rect x="25" y="17" width="70" height="5.5" rx="2.7" fill="#c89a52"/>
        <rect x="25" y="109" width="70" height="5.5" rx="2.7" fill="#c89a52"/>
        <rect x="56" y="114" width="8" height="9" rx="2" fill="#d8ad62"/>
        <line x1="60" y1="123" x2="60" y2="134" stroke="#8de4f5" stroke-width="2.2" stroke-linecap="round"/>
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
