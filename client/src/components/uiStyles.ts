import type { CardInstance, ElementColor } from '../../../shared/types';

export const COLOR_STYLES: Record<ElementColor, string> = {
  Red: 'border-red-500/80 shadow-red-950/30',
  Blue: 'border-blue-500/80 shadow-blue-950/30',
  Green: 'border-emerald-500/80 shadow-emerald-950/30',
  Yellow: 'border-amber-400/80 shadow-amber-950/30',
  Purple: 'border-purple-500/80 shadow-purple-950/30',
  White: 'border-slate-300/80 shadow-slate-500/20',
};

export const BADGE_STYLES: Record<ElementColor, string> = {
  Red: 'bg-red-500/20 text-red-300',
  Blue: 'bg-blue-500/20 text-blue-300',
  Green: 'bg-emerald-500/20 text-emerald-300',
  Yellow: 'bg-amber-400/20 text-amber-200',
  Purple: 'bg-purple-500/20 text-purple-300',
  White: 'bg-slate-200/20 text-slate-100',
};

export const ACTIVATABLE_IDS = new Set(['CMD_08', 'CMD_09', 'CMD_10']);

export type ViewingPile = {
  title: string;
  cards: CardInstance[];
} | null;