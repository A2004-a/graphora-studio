import type { LengthUnit } from './editorEngine';

export interface ColorPaletteSpec {
  id: string;
  name: string;
  accessible: boolean;
  colors: string[];
}

export interface FigureDimensionPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  unit: LengthUnit;
  dpi: number;
}

export const SCIENTIFIC_PALETTES: ColorPaletteSpec[] = [
  {
    id: 'okabe_ito',
    name: 'Okabe-Ito (Colorblind Safe)',
    accessible: true,
    colors: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#000000'],
  },
  {
    id: 'nature_pub',
    name: 'Nature / Journal Standard',
    accessible: true,
    colors: ['#1d4ed8', '#dc2626', '#059669', '#7c3aed', '#d97706', '#0891b2'],
  },
  {
    id: 'ieee_trans',
    name: 'IEEE High-Contrast Print',
    accessible: true,
    colors: ['#0f172a', '#b91c1c', '#0369a1', '#047857', '#6d28d9', '#b45309'],
  },
  {
    id: 'viridis_discrete',
    name: 'Perceptual Viridis Discrete',
    accessible: true,
    colors: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
  },
  {
    id: 'grayscale_print',
    name: 'Monochrome Print',
    accessible: true,
    colors: ['#0f172a', '#334155', '#64748b', '#94a3b8', '#cbd5e1'],
  },
];

export const FIGURE_DIMENSION_PRESETS: FigureDimensionPreset[] = [
  { id: 'nature_single', label: 'Journal Single Column (89 × 70 mm)', width: 89, height: 70, unit: 'mm', dpi: 300 },
  { id: 'nature_double', label: 'Journal Double Column (183 × 115 mm)', width: 183, height: 115, unit: 'mm', dpi: 300 },
  { id: 'ieee_single', label: 'IEEE Single Col (3.5 × 2.6 in)', width: 3.5, height: 2.6, unit: 'in', dpi: 300 },
  { id: 'ieee_double', label: 'IEEE Double Col (7.16 × 4.6 in)', width: 7.16, height: 4.6, unit: 'in', dpi: 300 },
  { id: 'a4_portrait', label: 'A4 Portrait (21.0 × 29.7 cm)', width: 21.0, height: 29.7, unit: 'cm', dpi: 150 },
  { id: 'a4_landscape', label: 'A4 Landscape (29.7 × 21.0 cm)', width: 29.7, height: 21.0, unit: 'cm', dpi: 150 },
  { id: 'us_letter', label: 'US Letter Landscape (11 × 8.5 in)', width: 11, height: 8.5, unit: 'in', dpi: 150 },
  { id: 'slide_16_9', label: 'Presentation 16:9 (1280 × 720 px)', width: 1280, height: 720, unit: 'px', dpi: 96 },
  { id: 'square_6in', label: 'Square 6 × 6 in', width: 6, height: 6, unit: 'in', dpi: 300 },
];

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Compute WCAG 2.1 contrast ratio between foreground & background hex colors. */
export function computeContrastRatio(fgHex: string, bgHex: string): { ratio: number; rating: 'AAA' | 'AA' | 'Low' } {
  const fg = hexToRgb(fgHex) ?? [0, 0, 0];
  const bg = hexToRgb(bgHex) ?? [255, 255, 255];
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  const rounded = Number(ratio.toFixed(2));
  return {
    ratio: rounded,
    rating: rounded >= 7 ? 'AAA' : rounded >= 4.5 ? 'AA' : 'Low',
  };
}

export function hexToHslString(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '';
  const [r, g, b] = rgb.map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return `hsl(0, 0%, ${Math.round(l * 100)}%)`;
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return `hsl(${Math.round(h * 60)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}
