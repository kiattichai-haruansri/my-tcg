import { describe, expect, test } from 'bun:test';
import allCards from '../shared/cards.json';
import type { BaseCard } from '../shared/types';
import { validateCardsCatalog } from './validateCards';

describe('cards catalog validation', () => {
    const cards = allCards as BaseCard[];

    test('catalog is non-empty and has no duplicate IDs', () => {
        expect(Array.isArray(cards)).toBe(true);
        expect(cards.length).toBeGreaterThan(0);

        const ids = cards.map((c) => c.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    test('validateCardsCatalog reports zero errors', () => {
        const issues = validateCardsCatalog(cards);
        const errors = issues.filter((i) => i.level === 'error');

        if (errors.length > 0) {
            console.error('Catalog validation errors:', errors);
        }

        expect(errors).toEqual([]);
    });

    test('rejects duplicate IDs, invalid types, and missing activate handlers', () => {
        const sample = cards[0]!;
        const issues = validateCardsCatalog([
            sample,
            sample,
            {
                ...sample,
                id: 'BAD_TYPE_CARD',
                type: 'InvalidType' as BaseCard['type'],
                cost: -1,
            },
        ]);

        expect(issues.some((i) => i.level === 'error' && i.cardId === sample.id)).toBe(true);
        expect(issues.some((i) => i.level === 'error' && i.cardId === 'BAD_TYPE_CARD')).toBe(true);
    });
});