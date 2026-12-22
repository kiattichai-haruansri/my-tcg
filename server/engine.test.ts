// server/engine.test.ts
import { describe, expect, it } from 'bun:test';
import type { BaseCard } from '../shared/types';
import {
  createInitialState,
  discardFromHand,
  nextPhase,
  playCard,
  replaceCommand,
  toggleRest,
} from './engine';

const MOCK_CARDS: BaseCard[] = [
  {
    id: 'CHR_01',
    name: 'Char Vanilla A',
    type: 'Character',
    color: 'White',
    cost: 0,
    text: 'Vanilla',
  },
  {
    id: 'CHR_02',
    name: 'Char Vanilla B',
    type: 'Character',
    color: 'Blue',
    cost: 0,
    text: 'Vanilla',
  },
  {
    id: 'CMD_01',
    name: 'Command 2pt',
    type: 'Command',
    color: 'White',
    cost: 0,
    points: 2,
    text: '+2',
  },
  {
    id: 'CMD_TRIG',
    name: 'Trigger +5pt',
    type: 'Command',
    color: 'Yellow',
    cost: 0,
    points: 5,
    isTrigger: true,
    text: 'Trigger +5 and end turn',
  },
  {
    id: 'SKL_01',
    name: 'Skill Test',
    type: 'Skill',
    color: 'Red',
    cost: 0,
    text: 'Test skill',
  },
];

function advanceToMain(state: ReturnType<typeof createInitialState>) {
  while (state.phase !== 'MAIN' && !state.winnerId) {
    nextPhase(state);
  }
}

describe('engine core rules', () => {
  it('enforces slot deployment limit and overwrite guards', () => {
    const state = createInitialState(MOCK_CARDS);
    const p1 = state.players.P1!;
    p1.hand = [
      { instanceId: 'c1', card: MOCK_CARDS[0]! },
      { instanceId: 'c2', card: MOCK_CARDS[1]! },
      { instanceId: 'c3', card: MOCK_CARDS[0]! },
    ];

    // Turn 1 ของ P1 ลงได้สูงสุด 1 ตัว
    playCard(state, 'P1', 'c1', 0);
    expect(p1.slots[0]).not.toBeNull();
    expect(p1.hand.length).toBe(2);

    playCard(state, 'P1', 'c2', 1);
    expect(p1.slots[1]).toBeNull();

    // ห้ามลงทับตัวที่เพิ่งลงในเทิร์นเดียวกัน (summonedTurn === turnNumber)
    playCard(state, 'P1', 'c2', 0);
    expect(p1.slots[0]?.character.instanceId).toBe('c1');

    // ข้ามไปเทิร์น P1 รอบถัดไป (P1 -> P2 -> P1)
    nextPhase(state); // ATTACK
    nextPhase(state); // END
    nextPhase(state); // switchTurn -> P2
    nextPhase(state); // ATTACK
    nextPhase(state); // END
    nextPhase(state); // switchTurn -> P1 (turnCount = 2)
    advanceToMain(state);

    // ตอนนี้ลงทับช่อง 0 ได้ 1 ครั้ง และช่องจะถูกมาร์ก overwrittenThisTurn = true
    playCard(state, 'P1', 'c2', 0);
    expect(p1.slots[0]?.character.instanceId).toBe('c2');
    expect(p1.slots[0]?.overwrittenThisTurn).toBe(true);

    // ห้ามลงทับซ้ำในเทิร์นเดียวกัน
    playCard(state, 'P1', 'c3', 0);
    expect(p1.slots[0]?.character.instanceId).toBe('c2');
  });

  it('drops Trigger Command on play, switches turn, and refills empty slot on next turn', () => {
    const state = createInitialState(MOCK_CARDS);
    const p1 = state.players.P1!;
    const p2 = state.players.P2!;

    p1.hand = [{ instanceId: 'chr_p1', card: MOCK_CARDS[0]! }];
    // บังคับใบถัดไปที่ popTopCommand จะดึงเป็น Trigger
    p1.commandDeck = [{ instanceId: 'cmd_trig_1', card: MOCK_CARDS[3]! }];
    // เตรียมใบสำรองไว้เติมตอนเริ่มเทิร์นถัดไป
    p1.commandDiscard = [{ instanceId: 'cmd_norm_1', card: MOCK_CARDS[2]! }];

    playCard(state, 'P1', 'chr_p1', 0);

    expect(p1.score).toBe(5);
    expect(state.activePlayerId).toBe('P2');
    expect(p1.slots[0]?.attachedCommand).toBeNull();
    expect(p1.commandDiscard.some((c) => c.instanceId === 'cmd_trig_1')).toBe(true);

    // จบเทิร์น P2 กลับมา P1 -> ช่องที่ว่าง Command ควรถูกเติมใบใหม่
    p2.hand = p2.hand.slice(0, p2.maxHandSize);
    nextPhase(state); // ATTACK
    nextPhase(state); // END
    nextPhase(state); // switchTurn -> P1
    advanceToMain(state);

    expect(state.activePlayerId).toBe('P1');
    expect(p1.slots[0]?.attachedCommand).not.toBeNull();
  });

  it('replaces command by resting slot and moving old command to commandDiscard', () => {
    const state = createInitialState(MOCK_CARDS);
    const p1 = state.players.P1!;

    p1.hand = [
      { instanceId: 'chr_1', card: MOCK_CARDS[0]! },
      { instanceId: 'discard_1', card: MOCK_CARDS[4]! },
    ];
    p1.commandDeck = [
      { instanceId: 'cmd_new', card: MOCK_CARDS[2]! },
      { instanceId: 'cmd_old', card: MOCK_CARDS[2]! },
    ];

    playCard(state, 'P1', 'chr_1', 0);
    const firstCmdId = p1.slots[0]?.attachedCommand?.instanceId;
    expect(firstCmdId).toBe('cmd_old');

    replaceCommand(state, 'P1', 0, 'discard_1');
    expect(p1.slots[0]?.isRest).toBe(true);
    expect(p1.slots[0]?.attachedCommand?.instanceId).toBe('cmd_new');
    expect(p1.commandDiscard.some((c) => c.instanceId === 'cmd_old')).toBe(true);
  });

  it('blocks turn end when hand exceeds maxHandSize and declares winner at targetScore', () => {
    const state = createInitialState(MOCK_CARDS);
    const p1 = state.players.P1!;

    p1.hand = Array.from({ length: p1.maxHandSize + 2 }, (_, i) => ({
      instanceId: `extra_${i}`,
      card: MOCK_CARDS[0]!,
    }));

    nextPhase(state); // ATTACK
    nextPhase(state); // END
    nextPhase(state); // พยายามจบเทิร์นแต่ติดเกินมือ
    expect(state.activePlayerId).toBe('P1');
    expect(state.phase).toBe('END');

    discardFromHand(state, 'P1', 'extra_0');
    discardFromHand(state, 'P1', 'extra_1');

    p1.score = p1.targetScore;
    nextPhase(state);
    expect(state.winnerId).toBe('P1');
  });
});