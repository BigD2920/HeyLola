export interface LolaTheme {
  id: string;
  name: string;
  group: 'style' | 'color';
  description: string;
  isLight: boolean;
  flowStyle: 'standard' | 'nature' | 'hud' | 'deco';
  vars: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    textMuted: string;
    accent: string;
    accentContrast: string;
    secondary: string;
    radius: string;
    pattern: string;
  };
}

const dotPattern = (color: string) =>
  `radial-gradient(${color} 1px, transparent 1px)`;

const subtleGrid = (color: string) =>
  `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`;

export const LOLA_THEMES: LolaTheme[] = [
  // ── 11 Stijlthema's (Lola standaard + 10 bord 2 stijlen) ──
  {
    id: 'lola',
    name: 'Lola',
    group: 'style',
    description: 'Standaard donkerblauw met teal en zacht violet',
    isLight: false,
    flowStyle: 'standard',
    vars: {
      bg: '#0B1220',
      surface: '#16213A',
      surfaceAlt: '#1D2B4B',
      border: 'rgba(148, 163, 184, 0.18)',
      text: '#F1F5F9',
      textMuted: '#94A3B8',
      accent: '#2DD4BF',
      accentContrast: '#042F2E',
      secondary: '#8B7CF6',
      radius: '14px',
      pattern: 'none',
    },
  },
  {
    id: 'kalmthoutse-natuur',
    name: 'Kalmthoutse Natuur',
    group: 'style',
    description: 'Diep heide- en bosgroen met natuurlijk pad in Stroom',
    isLight: false,
    flowStyle: 'nature',
    vars: {
      bg: '#0D1913',
      surface: '#15271E',
      surfaceAlt: '#1C3428',
      border: 'rgba(134, 239, 172, 0.16)',
      text: '#ECFDF5',
      textMuted: '#9AC0AE',
      accent: '#4ADE80',
      accentContrast: '#052E16',
      secondary: '#A3E635',
      radius: '18px',
      pattern: dotPattern('rgba(74, 222, 128, 0.06)'),
    },
  },
  {
    id: 'cosmic-nebula',
    name: 'Cosmic Nebula',
    group: 'style',
    description: 'Diepe nachtruimte met sterrennevel en helder lila',
    isLight: false,
    flowStyle: 'standard',
    vars: {
      bg: '#090A1A',
      surface: '#141733',
      surfaceAlt: '#1C2047',
      border: 'rgba(167, 139, 250, 0.2)',
      text: '#F5F3FF',
      textMuted: '#A5A3C7',
      accent: '#A78BFA',
      accentContrast: '#1E103D',
      secondary: '#38BDF8',
      radius: '16px',
      pattern: dotPattern('rgba(196, 181, 253, 0.08)'),
    },
  },
  {
    id: 'premium-obsidian',
    name: 'Premium Obsidian',
    group: 'style',
    description: 'Diepzwart obsidiaan met warm geborsteld goud',
    isLight: false,
    flowStyle: 'deco',
    vars: {
      bg: '#0A0A0C',
      surface: '#151518',
      surfaceAlt: '#1E1E22',
      border: 'rgba(234, 179, 8, 0.2)',
      text: '#FAFAFA',
      textMuted: '#A1A1AA',
      accent: '#EAB308',
      accentContrast: '#1C1402',
      secondary: '#FDE047',
      radius: '10px',
      pattern: 'none',
    },
  },
  {
    id: 'frosted-glass',
    name: 'Frosted Glass',
    group: 'style',
    description: 'Helder matglas met hoog contrast en koele tint',
    isLight: true,
    flowStyle: 'standard',
    vars: {
      bg: '#EDF2F7',
      surface: '#FFFFFF',
      surfaceAlt: '#E2E8F0',
      border: 'rgba(15, 23, 42, 0.12)',
      text: '#0F172A',
      textMuted: '#475569',
      accent: '#0369A1',
      accentContrast: '#FFFFFF',
      secondary: '#0EA5E9',
      radius: '16px',
      pattern: 'none',
    },
  },
  {
    id: 'cyberpunk-hud',
    name: 'Cyberpunk HUD',
    group: 'style',
    description: 'Strakke nachtinterface met helder HUD-cyaan',
    isLight: false,
    flowStyle: 'hud',
    vars: {
      bg: '#080B12',
      surface: '#111827',
      surfaceAlt: '#192236',
      border: 'rgba(34, 211, 238, 0.24)',
      text: '#ECFEFF',
      textMuted: '#8FB2BE',
      accent: '#22D3EE',
      accentContrast: '#042F38',
      secondary: '#F472B6',
      radius: '6px',
      pattern: subtleGrid('rgba(34, 211, 238, 0.04)'),
    },
  },
  {
    id: 'nordic-minimalist',
    name: 'Nordic Minimalist',
    group: 'style',
    description: 'Zacht licht hout en papier met rustige lijnen',
    isLight: true,
    flowStyle: 'standard',
    vars: {
      bg: '#F6F3EC',
      surface: '#FFFFFF',
      surfaceAlt: '#ECE7DC',
      border: 'rgba(68, 64, 60, 0.14)',
      text: '#1C1917',
      textMuted: '#57534E',
      accent: '#0F766E',
      accentContrast: '#FFFFFF',
      secondary: '#B45309',
      radius: '12px',
      pattern: 'none',
    },
  },
  {
    id: 'eco-tech',
    name: 'Eco-Tech',
    group: 'style',
    description: 'Donker leisteen met energiezuinig smaragdgroen',
    isLight: false,
    flowStyle: 'nature',
    vars: {
      bg: '#0C1615',
      surface: '#142422',
      surfaceAlt: '#1B312E',
      border: 'rgba(16, 185, 129, 0.2)',
      text: '#F0FDF9',
      textMuted: '#92B8B0',
      accent: '#10B981',
      accentContrast: '#032419',
      secondary: '#2DD4BF',
      radius: '14px',
      pattern: 'none',
    },
  },
  {
    id: 'retro-futuristisch',
    name: 'Retro-Futuristisch',
    group: 'style',
    description: 'Warm analoog donkerbruin met klassiek amber',
    isLight: false,
    flowStyle: 'hud',
    vars: {
      bg: '#1A1512',
      surface: '#261F1A',
      surfaceAlt: '#332922',
      border: 'rgba(245, 158, 11, 0.22)',
      text: '#FEF3C7',
      textMuted: '#C7B299',
      accent: '#F59E0B',
      accentContrast: '#241402',
      secondary: '#FB7185',
      radius: '8px',
      pattern: 'none',
    },
  },
  {
    id: 'sci-fi-operator',
    name: 'Sci-Fi Operator',
    group: 'style',
    description: 'Commandocentrum met koel instrumentenblauw',
    isLight: false,
    flowStyle: 'hud',
    vars: {
      bg: '#07111A',
      surface: '#0F2130',
      surfaceAlt: '#163046',
      border: 'rgba(56, 189, 248, 0.22)',
      text: '#E0F2FE',
      textMuted: '#89AFC9',
      accent: '#38BDF8',
      accentContrast: '#042233',
      secondary: '#818CF8',
      radius: '8px',
      pattern: subtleGrid('rgba(56, 189, 248, 0.04)'),
    },
  },
  {
    id: 'art-deco',
    name: 'Art Deco',
    group: 'style',
    description: 'Diep smaragdgroen met geometrisch messing',
    isLight: false,
    flowStyle: 'deco',
    vars: {
      bg: '#091A16',
      surface: '#112A24',
      surfaceAlt: '#183A32',
      border: 'rgba(212, 175, 55, 0.26)',
      text: '#F7F5EE',
      textMuted: '#A7BEB7',
      accent: '#D4AF37',
      accentContrast: '#1A1403',
      secondary: '#34D399',
      radius: '6px',
      pattern: 'none',
    },
  },

  // ── 7 Kleurthema's ──
  {
    id: 'nacht',
    name: 'Nacht',
    group: 'color',
    description: 'Rustig middernachtblauw met helder hemelblauw',
    isLight: false,
    flowStyle: 'standard',
    vars: {
      bg: '#0A0F1D',
      surface: '#151E32',
      surfaceAlt: '#1E2942',
      border: 'rgba(148, 163, 184, 0.16)',
      text: '#F1F5F9',
      textMuted: '#94A3B8',
      accent: '#60A5FA',
      accentContrast: '#081B38',
      secondary: '#818CF8',
      radius: '14px',
      pattern: 'none',
    },
  },
  {
    id: 'papier',
    name: 'Papier',
    group: 'color',
    description: 'Warm leesbaar papier met diepe inkt en zeegroen',
    isLight: true,
    flowStyle: 'standard',
    vars: {
      bg: '#FAF8F4',
      surface: '#FFFFFF',
      surfaceAlt: '#F0ECE4',
      border: 'rgba(28, 25, 23, 0.12)',
      text: '#1C1917',
      textMuted: '#57534E',
      accent: '#0F766E',
      accentContrast: '#FFFFFF',
      secondary: '#6D28D9',
      radius: '12px',
      pattern: 'none',
    },
  },
  {
    id: 'oceaan',
    name: 'Oceaan',
    group: 'color',
    description: 'Diepzeeblauw met helder turquoise accent',
    isLight: false,
    flowStyle: 'standard',
    vars: {
      bg: '#071926',
      surface: '#0E283B',
      surfaceAlt: '#153750',
      border: 'rgba(125, 211, 252, 0.18)',
      text: '#F0F9FF',
      textMuted: '#93B9D1',
      accent: '#38BDF8',
      accentContrast: '#032436',
      secondary: '#2DD4BF',
      radius: '14px',
      pattern: 'none',
    },
  },
  {
    id: 'bos',
    name: 'Bos',
    group: 'color',
    description: 'Dennenbos met zacht mosgroen accent',
    isLight: false,
    flowStyle: 'nature',
    vars: {
      bg: '#0D1B13',
      surface: '#152B1E',
      surfaceAlt: '#1E3A29',
      border: 'rgba(110, 231, 183, 0.16)',
      text: '#ECFDF5',
      textMuted: '#95B8A4',
      accent: '#34D399',
      accentContrast: '#04291A',
      secondary: '#86EFAC',
      radius: '14px',
      pattern: 'none',
    },
  },
  {
    id: 'kust',
    name: 'Kust',
    group: 'color',
    description: 'Lichte kustlucht met helder zeeblauw',
    isLight: true,
    flowStyle: 'standard',
    vars: {
      bg: '#F1F6F9',
      surface: '#FFFFFF',
      surfaceAlt: '#E3EDF3',
      border: 'rgba(15, 23, 42, 0.12)',
      text: '#0F172A',
      textMuted: '#475569',
      accent: '#0369A1',
      accentContrast: '#FFFFFF',
      secondary: '#0D9488',
      radius: '14px',
      pattern: 'none',
    },
  },
  {
    id: 'retro',
    name: 'Retro',
    group: 'color',
    description: 'Warm grafiet met zacht koraal-oranje',
    isLight: false,
    flowStyle: 'standard',
    vars: {
      bg: '#191716',
      surface: '#262320',
      surfaceAlt: '#332F2B',
      border: 'rgba(251, 146, 60, 0.2)',
      text: '#FAF5F0',
      textMuted: '#B8ACA3',
      accent: '#FB923C',
      accentContrast: '#2B1103',
      secondary: '#FBBF24',
      radius: '10px',
      pattern: 'none',
    },
  },
  {
    id: 'matrix',
    name: 'Matrix',
    group: 'color',
    description: 'Terminalzwart met helder groen hoog contrast',
    isLight: false,
    flowStyle: 'hud',
    vars: {
      bg: '#060D08',
      surface: '#0D1C11',
      surfaceAlt: '#13291A',
      border: 'rgba(34, 197, 94, 0.24)',
      text: '#E6FCEB',
      textMuted: '#86B894',
      accent: '#22C55E',
      accentContrast: '#04240F',
      secondary: '#4ADE80',
      radius: '6px',
      pattern: subtleGrid('rgba(34, 197, 94, 0.04)'),
    },
  },
];

export function getThemeById(id: string): LolaTheme {
  return LOLA_THEMES.find((t) => t.id === id) || LOLA_THEMES[0];
}

export function applyThemeToDocument(themeId: string, reducedMotion: boolean) {
  const theme = getThemeById(themeId);
  const root = document.documentElement;
  root.style.setProperty('--lola-bg', theme.vars.bg);
  root.style.setProperty('--lola-surface', theme.vars.surface);
  root.style.setProperty('--lola-surface-alt', theme.vars.surfaceAlt);
  root.style.setProperty('--lola-border', theme.vars.border);
  root.style.setProperty('--lola-text', theme.vars.text);
  root.style.setProperty('--lola-text-muted', theme.vars.textMuted);
  root.style.setProperty('--lola-accent', theme.vars.accent);
  root.style.setProperty('--lola-accent-contrast', theme.vars.accentContrast);
  root.style.setProperty('--lola-secondary', theme.vars.secondary);
  root.style.setProperty('--lola-radius', theme.vars.radius);
  root.style.setProperty('--lola-pattern', theme.vars.pattern);
  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-flow-style', theme.flowStyle);
  root.setAttribute('data-reduced-motion', reducedMotion ? 'true' : 'false');

  if (theme.isLight) {
    root.classList.remove('dark');
  } else {
    root.classList.add('dark');
  }
}
