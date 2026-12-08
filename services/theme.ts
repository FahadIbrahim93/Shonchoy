import type { BrandAccent } from '../types';

export interface AccentTheme {
  id: BrandAccent;
  label: string;
  primaryBg: string;
  primaryHover: string;
  navActiveBg: string;
  navUnderline: string;
  ringFocus: string;
  softBg: string;
  softText: string;
  softBorder: string;
  swatchHex: string;
}

export const ACCENT_THEMES: Record<BrandAccent, AccentTheme> = {
  emerald: {
    id: 'emerald',
    label: 'Emerald',
    primaryBg: 'bg-emerald-700',
    primaryHover: 'hover:bg-emerald-800',
    navActiveBg: 'bg-emerald-700 text-white',
    navUnderline: 'decoration-emerald-600',
    ringFocus: 'focus:border-emerald-600',
    softBg: 'bg-emerald-50',
    softText: 'text-emerald-800',
    softBorder: 'border-emerald-600',
    swatchHex: '#059669',
  },
  blue: {
    id: 'blue',
    label: 'Ocean Blue',
    primaryBg: 'bg-blue-600',
    primaryHover: 'hover:bg-blue-700',
    navActiveBg: 'bg-blue-600 text-white',
    navUnderline: 'decoration-blue-600',
    ringFocus: 'focus:border-blue-600',
    softBg: 'bg-blue-50',
    softText: 'text-blue-800',
    softBorder: 'border-blue-600',
    swatchHex: '#2563eb',
  },
  indigo: {
    id: 'indigo',
    label: 'Indigo',
    primaryBg: 'bg-indigo-600',
    primaryHover: 'hover:bg-indigo-700',
    navActiveBg: 'bg-indigo-600 text-white',
    navUnderline: 'decoration-indigo-600',
    ringFocus: 'focus:border-indigo-600',
    softBg: 'bg-indigo-50',
    softText: 'text-indigo-800',
    softBorder: 'border-indigo-600',
    swatchHex: '#4f46e5',
  },
  slate: {
    id: 'slate',
    label: 'Charcoal Slate',
    primaryBg: 'bg-slate-900',
    primaryHover: 'hover:bg-slate-800',
    navActiveBg: 'bg-slate-700 text-white',
    navUnderline: 'decoration-slate-900',
    ringFocus: 'focus:border-slate-900',
    softBg: 'bg-slate-100',
    softText: 'text-slate-900',
    softBorder: 'border-slate-900',
    swatchHex: '#0f172a',
  },
  amber: {
    id: 'amber',
    label: 'Amber Gold',
    primaryBg: 'bg-amber-600',
    primaryHover: 'hover:bg-amber-700',
    navActiveBg: 'bg-amber-600 text-white',
    navUnderline: 'decoration-amber-600',
    ringFocus: 'focus:border-amber-600',
    softBg: 'bg-amber-50',
    softText: 'text-amber-800',
    softBorder: 'border-amber-600',
    swatchHex: '#d97706',
  },
};

export function getAccentTheme(accent?: BrandAccent): AccentTheme {
  return ACCENT_THEMES[accent || 'emerald'] || ACCENT_THEMES.emerald;
}
