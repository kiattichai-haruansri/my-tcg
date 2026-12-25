import type { CardInstance, GameState, UnitOnField } from '../../../shared/types';
import { ACTIVATABLE_IDS, getColorStyle, type InspectTarget } from './uiStyles';

const PIP_COLORS: Record<string, string> = {
    RED: 'bg-rose-500 border-rose-200',
    BLUE: 'bg-sky-500 border-sky-200',
    GREEN: 'bg-emerald-500 border-emerald-200',
    YELLOW: 'bg-amber-400 border-amber-100',
    PURPLE: 'bg-purple-500 border-purple-200',
    WHITE: 'bg-slate-200 border-slate-50',
    BLACK: 'bg-slate-900 border-slate-300',
    COLORLESS: 'bg-slate-400 border-slate-100',
};

export type InspectedCardInfo = InspectTarget;

interface FieldZoneProps {
    state: GameState;
    viewerId: 'P1' | 'P2';
    selectedSlot: number | null;
    isSelectingCardToPlay?: boolean;
    onSelectSlot: (slotIndex: number) => void;
    onAttackSlot: (slotIndex: number) => void;
    onToggleRestSlot: (slotIndex: number) => void;
    onActivateCmdSlot: (slotIndex: number) => void;
    onOpenReplaceCmd: (slotIndex: number) => void;
    onViewPile?: (pile: { title: string; cards: CardInstance[] }) => void;
    onInspectCard: (info: InspectedCardInfo | null) => void;
}

function getRecentShiftSlots(logs: string[], ownerId: string): Set<number> {
    const shifted = new Set<number>();
    const recent = logs.slice(-25);
    for (const line of recent) {
        if (line.includes('คืนธาตุ') || line.includes('cleanupExpiredColorShifts')) {
            shifted.clear();
            continue;
        }
        const match = line.match(new RegExp(`\\[${ownerId}\\]\\s*🔄.*?ช่อง\\s*(\\d+)`));
        if (match?.[1]) {
            shifted.add(Number(match[1]) - 1);
        }
    }
    return shifted;
}

function hasUsedBonusStandThisTurn(logs: string[], ownerId: string): boolean {
    const recent = logs.slice(-15);
    return recent.some(
        (line) => line.includes(`[${ownerId}]`) && line.includes('Stand กลับมาได้')
    );
}

function ElementDots({
    label,
    elements = [],
    matchAgainst = [],
    mode,
}: {
    label: string;
    elements?: string[];
    matchAgainst?: string[];
    mode: 'atk' | 'weak';
}) {
    if (!elements.length) return null;
    const targetSet = new Set(matchAgainst.map((x) => x.toUpperCase()));

    return (
        <div className="flex items-center gap-1 text-[11px] leading-none">
            <span className="w-9 shrink-0 font-semibold text-slate-400">{label}</span>
            <div className="flex items-center gap-1">
                {elements.map((el, idx) => {
                    const key = el.toUpperCase();
                    const hit = targetSet.has(key);
                    return (
                        <span
                            key={`${key}_${idx}`}
                            title={`${label}: ${key}`}
                            className={`h-2.5 w-2.5 rounded-full border ${PIP_COLORS[key] ?? PIP_COLORS.COLORLESS
                                } ${hit ? (mode === 'weak' ? 'ring-2 ring-rose-400' : 'ring-2 ring-cyan-300') : ''}`}
                        />
                    );
                })}
            </div>
        </div>
    );
}

function UnitSlotCard({
    unit,
    slotIndex,
    isMine,
    isShifted,
    oppUnit,
    canAttack,
    canActMain,
    isPlayTarget,
    onSelect,
    onAttack,
    onActivateCmd,
    onOpenReplaceCmd,
    onInspect,
}: {
    unit: UnitOnField | null;
    slotIndex: number;
    isMine: boolean;
    isShifted: boolean;
    oppUnit: UnitOnField | null;
    canAttack: boolean;
    canActMain: boolean;
    isPlayTarget: boolean;
    onSelect: () => void;
    onAttack: () => void;
    onToggleRest: () => void;
    onActivateCmd: () => void;
    onOpenReplaceCmd: () => void;
    onInspect: (info: InspectedCardInfo | null) => void;
}) {
    const inspectUnit = () => {
        if (!unit) {
            onInspect(null);
            return;
        }
        const c = unit.character.card;
        const cmd = unit.attachedCommand;
        onInspect({
            card: {
                id: c.id,
                name: c.name,
                type: c.type,
                color: c.color,
                cost: c.cost,
                points: cmd?.card.points,
                text: c.text,
                isTrigger: c.isTrigger,
                attackElements: c.attackElements,
                weaknesses: c.weaknesses,
            },
            sourceLabel: `${isMine ? 'สนามเรา' : 'สนามคู่แข่ง'} · ช่อง ${slotIndex + 1}${isShifted ? ' · ธาตุสลับชั่วคราว' : ''}`,
            attachedCommand: cmd
                ? {
                    id: cmd.card.id,
                    name: cmd.card.name,
                    points: cmd.card.points,
                    text: cmd.card.text,
                    isTrigger: cmd.card.isTrigger,
                    usedThisTurn: unit.usedCmdThisTurn,
                }
                : null,
        });
    };

    if (!unit) {
        return (
            <button
                type="button"
                onClick={onSelect}
                onMouseEnter={() => onInspect(null)}
                className={`flex h-28 flex-col items-center justify-center rounded-lg border border-dashed text-xs transition ${isPlayTarget
                    ? 'cursor-pointer border-cyan-400 bg-cyan-950/35 text-cyan-200 ring-2 ring-cyan-400/70'
                    : 'border-slate-700/80 bg-slate-900/40 text-slate-500 hover:border-slate-500'
                    }`}
            >
                <span>ช่อง {slotIndex + 1}</span>
                <span className="text-[11px]">{isPlayTarget ? 'คลิกเพื่อลง' : 'ว่าง'}</span>
            </button>
        );
    }

    const charCard = unit.character.card;
    const cmdCard = unit.attachedCommand?.card;
    const cmdId = cmdCard?.id?.trim().toUpperCase();
    const canActivateCmd = Boolean(
        cmdCard &&
        !unit.usedCmdThisTurn &&
        ((cmdId && ACTIVATABLE_IDS.has(cmdId)) ||
            (cmdCard as { isActivatable?: boolean }).isActivatable === true)
    );
    const atkList = charCard.attackElements ?? (charCard.color ? [charCard.color] : []);
    const weakList = charCard.weaknesses ?? [];
    const oppWeak = oppUnit?.character.card.weaknesses ?? [];
    const oppAtk = oppUnit?.character.card.attackElements ?? [];

    return (
        <div
            onClick={onSelect}
            onMouseEnter={inspectUnit}
            onFocus={inspectUnit}
            className={`flex h-28 cursor-pointer flex-col justify-between rounded-lg border-2 p-2 transition ${getColorStyle(
                charCard.color
            )} ${unit.isRest ? 'bg-slate-900/80 opacity-75' : 'bg-slate-800/95'} ${isPlayTarget ? 'ring-2 ring-cyan-300' : ''
                }`}
        >
            <div className="flex items-start justify-between gap-1">
                <div className="min-w-0">
                    <div className="flex items-center gap-1">
                        <span className="truncate text-xs font-bold text-white">{charCard.name}</span>
                        {isShifted && (
                            <span className="shrink-0 rounded bg-fuchsia-500/30 px-1 py-0.5 text-[9px] font-bold text-fuchsia-200">
                                SHIFT
                            </span>
                        )}
                        {unit.isRest && (
                            <span className="shrink-0 rounded bg-slate-700 px-1 py-0.5 text-[9px] font-semibold text-slate-300">
                                REST
                            </span>
                        )}
                    </div>
                    <div className="truncate text-[11px] text-amber-300">
                        {cmdCard ? `CMD: ${cmdCard.name} (+${cmdCard.points ?? 1})` : 'ไม่มี CMD'}
                    </div>
                </div>
            </div>

            <div className="space-y-1">
                <ElementDots label="ATK" elements={atkList} matchAgainst={oppWeak} mode="atk" />
                <ElementDots label="WEAK" elements={weakList} matchAgainst={oppAtk} mode="weak" />
            </div>

            {isMine && (
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    {canAttack && !unit.isRest && (
                        <button
                            type="button"
                            onClick={onAttack}
                            className="rounded bg-rose-600 px-1.5 py-0.5 text-[11px] font-bold text-white hover:bg-rose-500"
                        >
                            ตี
                        </button>
                    )}
                    {canActMain && (
                        <>
                            {!unit.isRest && (
                                <button
                                    type="button"
                                    onClick={onOpenReplaceCmd}
                                    className="rounded bg-amber-700/80 px-1.5 py-0.5 text-[11px] text-amber-100 hover:bg-amber-600"
                                >
                                    เปลี่ยน CMD
                                </button>
                            )}
                            {canActivateCmd && (
                                <button
                                    type="button"
                                    disabled={!canActMain}
                                    onClick={() => {
                                        onInspect(null);
                                        onActivateCmd();
                                    }}
                                    className="rounded bg-cyan-700/80 px-1.5 py-0.5 text-[11px] text-cyan-100 hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    ใช้ CMD
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

export function FieldZone({
    state,
    viewerId,
    selectedSlot,
    isSelectingCardToPlay = false,
    onSelectSlot,
    onAttackSlot,
    onToggleRestSlot,
    onActivateCmdSlot,
    onOpenReplaceCmd,
    onViewPile,
    onInspectCard,
}: FieldZoneProps) {
    const oppId = viewerId === 'P1' ? 'P2' : 'P1';
    const me = state.players[viewerId];
    const opp = state.players[oppId];
    if (!me || !opp) return null;

    const isMyTurn = state.activePlayerId === viewerId && !state.winnerId && !state.pendingAction;
    const canAttack = isMyTurn && state.phase === 'ATTACK';
    const canActMain = isMyTurn && state.phase === 'MAIN';

    const maxAllowedUnits = Math.min(3, Math.max(1, me.turnCount));
    const currentCount = me.slots.filter((s) => s !== null).length;

    const oppShiftedSlots = getRecentShiftSlots(state.logs, oppId);
    const myShiftedSlots = getRecentShiftSlots(state.logs, viewerId);
    const myUsedBonusStand = hasUsedBonusStandThisTurn(state.logs, viewerId);
    const oppPenalty = opp.endTurnScorePenalty ?? 0;
    const myPenalty = me.endTurnScorePenalty ?? 0;

    const canPlayIntoSlot = (unit: UnitOnField | null) => {
        if (!isSelectingCardToPlay || !canActMain) return false;
        if (!unit) return currentCount < maxAllowedUnits;
        return !unit.isRest && !unit.overwrittenThisTurn && unit.summonedTurn !== state.turnNumber;
    };

    return (
        <section className="flex min-h-0 flex-1 flex-col justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
            {/* ฝั่งคู่แข่ง */}
            <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span>
                            {oppId} · <strong className="text-amber-300">{opp.score}/{opp.targetScore} แต้ม</strong> · มือ {opp.hand.length}
                        </span>
                        {oppPenalty > 0 && (
                            <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                                SKL_04 -{oppPenalty}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <span>กองหลัก {opp.mainDeck.length} / CMD {opp.commandDeck.length}</span>
                        <button
                            type="button"
                            onClick={() => onViewPile?.({ title: `${oppId} · สุสาน (Discard)`, cards: opp.discard })}
                            className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-300 hover:border-slate-500"
                        >
                            กองทิ้ง {opp.discard.length}
                        </button>
                        <button
                            type="button"
                            onClick={() => onViewPile?.({ title: `${oppId} · CMD Drop`, cards: opp.commandDiscard })}
                            className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-amber-300/90 hover:border-amber-500/60"
                        >
                            กอง CMD ทิ้ง {opp.commandDiscard.length}
                        </button>
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                    {opp.slots.map((unit, idx) => (
                        <UnitSlotCard
                            key={`opp_${idx}`}
                            unit={unit}
                            slotIndex={idx}
                            isMine={false}
                            isShifted={oppShiftedSlots.has(idx)}
                            oppUnit={me.slots[idx] ?? null}
                            canAttack={false}
                            canActMain={false}
                            isPlayTarget={false}
                            onSelect={() => { }}
                            onAttack={() => { }}
                            onToggleRest={() => { }}
                            onActivateCmd={() => { }}
                            onOpenReplaceCmd={() => { }}
                            onInspect={onInspectCard}
                        />
                    ))}
                </div>
            </div>

            {/* แถบกลาง */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-900/80 px-3 py-1 text-xs">
                <div className="flex items-center gap-2">
                    <span className="font-semibold text-cyan-300">
                        Turn {state.turnNumber} · {state.phase}
                    </span>
                    <span className="text-[10px] text-slate-400">นับแต้มต้นเทิร์นถัดไป</span>
                    {myUsedBonusStand && (
                        <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                            Bonus Stand ใช้แล้ว
                        </span>
                    )}
                </div>
                <span className="min-w-0 flex-1 truncate text-center text-slate-300">
                    {state.logs[state.logs.length - 1] ?? ''}
                </span>
                <span className="font-semibold text-amber-300">
                    {viewerId}: {me.score}/{me.targetScore}
                </span>
            </div>

            {/* ฝั่งเรา */}
            <div>
                <div className="grid grid-cols-3 gap-2">
                    {me.slots.map((unit, idx) => (
                        <UnitSlotCard
                            key={`me_${idx}`}
                            unit={unit}
                            slotIndex={idx}
                            isMine={true}
                            isShifted={myShiftedSlots.has(idx)}
                            oppUnit={opp.slots[idx] ?? null}
                            canAttack={canAttack}
                            canActMain={canActMain}
                            isPlayTarget={isSelectingCardToPlay ? canPlayIntoSlot(unit) : selectedSlot === idx}
                            onSelect={() => onSelectSlot(idx)}
                            onAttack={() => onAttackSlot(idx)}
                            onToggleRest={() => onToggleRestSlot(idx)}
                            onActivateCmd={() => onActivateCmdSlot(idx)}
                            onOpenReplaceCmd={() => onOpenReplaceCmd(idx)}
                            onInspect={onInspectCard}
                        />
                    ))}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span>
                            {viewerId} (เรา) · <strong className="text-amber-300">{me.score}/{me.targetScore} แต้ม</strong> · มือ {me.hand.length}/{me.maxHandSize}
                        </span>
                        {myPenalty > 0 && (
                            <span className="rounded bg-rose-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                                SKL_04 -{myPenalty}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <span>กองหลัก {me.mainDeck.length} / CMD {me.commandDeck.length}</span>
                        <button
                            type="button"
                            onClick={() => onViewPile?.({ title: `${viewerId} · สุสาน (Discard)`, cards: me.discard })}
                            className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-200 hover:border-cyan-400"
                        >
                            กองทิ้ง {me.discard.length}
                        </button>
                        <button
                            type="button"
                            onClick={() => onViewPile?.({ title: `${viewerId} · CMD Drop`, cards: me.commandDiscard })}
                            className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-amber-300 hover:border-amber-400"
                        >
                            กอง CMD ทิ้ง {me.commandDiscard.length}
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
}