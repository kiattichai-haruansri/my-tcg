import type { BaseCard } from '../../../shared/types';

export type CatalogCard = BaseCard & { count?: number };

export const REQUIRED_MAIN_DECK_SIZE = 30;    // Character + Skill (ปรับตามกติกาจริงได้)
export const REQUIRED_COMMAND_DECK_SIZE = 20; // Command (ปรับตามกติกาจริงได้)

export interface DeckDefinition {
  id: string;
  name: string;
  mainDeckIds: string[];
  commandDeckIds: string[];
  updatedAt: number;
}

const DECKS_KEY = 'tcg_saved_decks_v1';
const ACTIVE_DECK_KEY = 'tcg_active_deck_id_v1';

export const MAX_NON_WHITE_COLORS = 2; // เปลี่ยนเป็น 1 ได้ถ้าอยากล็อกสีเดียว
export const MAX_TRIGGER_CARDS = 2; // เพดานรวมการ์ด Trigger ทั้งเด็ค

export function loadDecks(): DeckDefinition[] {
  try {
    const raw = localStorage.getItem(DECKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDecks(decks: DeckDefinition[]) {
  localStorage.setItem(DECKS_KEY, JSON.stringify(decks));
}

export function upsertDeck(deck: DeckDefinition): DeckDefinition[] {
  const decks = loadDecks();
  const idx = decks.findIndex((d) => d.id === deck.id);
  const next = { ...deck, updatedAt: Date.now() };
  if (idx === -1) decks.push(next);
  else decks[idx] = next;
  saveDecks(decks);
  return decks;
}

export function deleteDeck(deckId: string): DeckDefinition[] {
  const decks = loadDecks().filter((d) => d.id !== deckId);
  saveDecks(decks);
  if (getActiveDeckId() === deckId) setActiveDeckId(null);
  return decks;
}

export function getActiveDeckId(): string | null {
  return localStorage.getItem(ACTIVE_DECK_KEY);
}

export function setActiveDeckId(deckId: string | null) {
  if (deckId) localStorage.setItem(ACTIVE_DECK_KEY, deckId);
  else localStorage.removeItem(ACTIVE_DECK_KEY);
}

export function countCopies(ids: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const id of ids) map[id] = (map[id] ?? 0) + 1;
  return map;
}

export function validateDeck(deck: DeckDefinition, catalog: CatalogCard[]): string[] {
  const errors: string[] = [];
  const byId = new Map(catalog.map((c) => [c.id, c]));
  let triggerCount = 0;

  const allDeckIds = [...deck.mainDeckIds, ...deck.commandDeckIds];
  const usedColors = new Set<string>();

  for (const id of allDeckIds) {
    const card = byId.get(id);
    if (!card) continue;
    const normalizedColor = card.color?.trim();
    if (normalizedColor && normalizedColor.toLowerCase() !== 'white') {
      usedColors.add(normalizedColor);
    }
  }

  for (const id of allDeckIds) {
    const card = byId.get(id);
    if (card?.isTrigger) triggerCount += 1;
  }
  if (triggerCount > MAX_TRIGGER_CARDS) {
    errors.push(`ใส่การ์ด Trigger ได้รวมกันไม่เกิน ${MAX_TRIGGER_CARDS} ใบ (ตอนนี้ ${triggerCount} ใบ)`);
  }

  if (usedColors.size > MAX_NON_WHITE_COLORS) {
    errors.push(
      `ใส่การ์ดได้ไม่เกิน ${MAX_NON_WHITE_COLORS} สี (ไม่นับสีขาว White) — ตอนนี้มี ${usedColors.size} สี: ${[...usedColors].join(', ')}`
    );
  }

  if (deck.mainDeckIds.length !== REQUIRED_MAIN_DECK_SIZE) {
    errors.push(
      `Main Deck ต้องมีพอดี ${REQUIRED_MAIN_DECK_SIZE} ใบ (ตอนนี้ ${deck.mainDeckIds.length} ใบ)`
    );
  }

  if (deck.commandDeckIds.length !== REQUIRED_COMMAND_DECK_SIZE) {
    errors.push(
      `Command Deck ต้องมีพอดี ${REQUIRED_COMMAND_DECK_SIZE} ใบ (ตอนนี้ ${deck.commandDeckIds.length} ใบ)`
    );
  }

  const mainCounts = countCopies(deck.mainDeckIds);
  for (const [id, qty] of Object.entries(mainCounts)) {
    const card = byId.get(id);
    if (!card) {
      errors.push(`ไม่พบการ์ด ${id} ใน Main Deck`);
      continue;
    }
    if (card.type === 'Command') {
      errors.push(`${card.name} เป็น Command ต้องอยู่ใน Command Deck`);
    }
    const max = card.count ?? 4;
    if (qty > max) {
      errors.push(`${card.name} เกินโควตา (${qty}/${max})`);
    }
  }

  const cmdCounts = countCopies(deck.commandDeckIds);
  for (const [id, qty] of Object.entries(cmdCounts)) {
    const card = byId.get(id);
    if (!card) {
      errors.push(`ไม่พบการ์ด ${id} ใน Command Deck`);
      continue;
    }
    if (card.type !== 'Command') {
      errors.push(`${card.name} ไม่ใช่ Command`);
    }
    const max = card.count ?? 4;
    if (qty > max) {
      errors.push(`${card.name} เกินโควตา (${qty}/${max})`);
    }
  }

  return errors;
}

export function isDeckValid(deck: DeckDefinition, catalog: CatalogCard[]): boolean {
  return validateDeck(deck, catalog).length === 0;
}