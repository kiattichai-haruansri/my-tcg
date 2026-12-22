// shared/types.ts
export type ElementColor = 'Red' | 'Blue' | 'Green' | 'Yellow' | 'Purple' | 'White';
export type CardType = 'Character' | 'Skill' | 'Command';
export type SetupPhase = 'WAITING_P2' | 'COIN_FLIP' | 'CHOOSE_ORDER' | 'MULLIGAN' | 'DONE';
export type GamePhase = 'START' | 'MAIN' | 'ATTACK' | 'END';

export interface BaseCard {
    id: string;
    name: string;
    type: CardType;
    color: ElementColor;
    cost: number;
    text: string;
    points?: number;
    isTrigger?: boolean;
    attackElements?: ElementColor[];
    weaknesses?: ElementColor[];
    activatable?: boolean;
}

export interface CardInstance {
    instanceId: string;
    card: BaseCard;
}

export interface UnitOnField {
    instanceId: string;
    character: CardInstance;
    attachedCommand: CardInstance | null;
    isRest: boolean;
    usedCmdThisTurn?: boolean;
    overwrittenThisTurn?: boolean;
    summonedTurn?: number;
}

export interface PlayerState {
    id: string;
    score: number;
    targetScore: number;
    maxHandSize: number;
    turnCount: number;
    mainDeck: CardInstance[];
    commandDeck: CardInstance[];
    hand: CardInstance[];
    slots: (UnitOnField | null)[];
    discard: CardInstance[];
    commandDiscard: CardInstance[];
    endTurnScorePenalty?: number;
}

export interface StackItem {
    stackId: string;
    playerId: string;
    effectText: string;
}

// ===== Generic Prompt (จบทุกเอฟเฟกต์ด้วยแค่ 3 รูปแบบ) =====
export interface CardOption {
    instanceId: string;
    name: string;
    subtitle: string;
    text: string;
    color?: ElementColor;
}

export interface SlotOption {
    ownerId: string;
    slotIndex: number;
    label: string;
    sublabel?: string;
}

export type PendingPrompt =
    | {
        id: string;
        type: 'SELECT_CARD';
        playerId: string;
        reason: string;
        options: CardOption[];
        minSelect: number;
        maxSelect: number;
        optional?: boolean;
    }
    | {
        id: string;
        type: 'SELECT_SLOTS';
        playerId: string;
        reason: string;
        options: SlotOption[];
        selectCount: 1 | 2;
        optional?: boolean;
    }
    | {
        id: string;
        type: 'INFO_VIEW';
        playerId: string;
        reason: string;
        card: CardOption;
    };

export interface PendingAnswer {
    cardInstanceIds?: string[];
    slots?: { ownerId: string; slotIndex: number }[];
    skip?: boolean;
}

export interface GameState {
    players: Record<string, PlayerState>;
    stack: StackItem[];
    logs: string[];
    turnNumber: number;
    activePlayerId: string;
    phase: GamePhase;
    winnerId: string | null;
    pendingAction: PendingPrompt | null;
    setupPhase?: 'WAITING_P2' | 'CHOOSE_ORDER' | 'MULLIGAN' | 'DONE',
    firstPlayerId?: 'P1' | 'P2';       // ใครได้เริ่มก่อน (อาจเป็น P1 หรือ P2)
    coinWinnerId?: 'P1' | 'P2';        // คนที่ชนะสุ่มเหรียญ/เป่ายิ้งฉุบ เพื่อเลือกเริ่มก่อน/หลัง
    mulliganDone?: { P1?: boolean; P2?: boolean };
}

export type PendingAction =
    | {
        type: 'MULLIGAN';
        playerId: 'P1' | 'P2';
        handSize: number;
        submitted?: { P1?: boolean; P2?: boolean };
    }