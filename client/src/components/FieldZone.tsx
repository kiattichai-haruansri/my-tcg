import type { GameState, PlayerState } from '../../../shared/types';
import { ACTIVATABLE_IDS, BADGE_STYLES, COLOR_STYLES, type ViewingPile } from './uiStyles';

interface FieldZoneProps {
    player: PlayerState;
    state: GameState;
    isBottom: boolean;
    selectedCardToPlay: string | null;
    onAction: (path: string, payload?: Record<string, unknown>) => Promise<void>;
    onSelectSlot: (slotIndex: number) => Promise<void>;
    onOpenReplaceCmd: (slotIndex: number) => void;
    onViewPile: (pile: ViewingPile) => void;
    highlightSlotIndex?: number;
    highlightReplaceCmdSlot?: number;
    showDebug?: boolean;
}

export function FieldZone({
    player,
    state,
    isBottom,
    selectedCardToPlay,
    onAction,
    onSelectSlot,
    onOpenReplaceCmd,
    onViewPile,
    highlightSlotIndex,
    highlightReplaceCmdSlot,
    showDebug = false,
}: FieldZoneProps) {
    const activeId = state.activePlayerId;
    const isActive = player.id === activeId;
    const opponentId = activeId === 'P1' ? 'P2' : 'P1';
    const maxAllowedUnits = Math.min(3, Math.max(1, player.turnCount));
    const currentCount = player.slots.filter((s) => s !== null).length;
    const isSelectingSlot = state.phase === 'MAIN' && isBottom && selectedCardToPlay !== null;
    const isQuotaFull = currentCount >= maxAllowedUnits;

    return (
        <div
            className={`rounded-xl border p-3 ${isActive ? 'border-indigo-500/70 bg-slate-900' : 'border-slate-800 bg-slate-900/60'
                }`}
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                    <span
                        className={`rounded px-2 py-0.5 font-bold ${isActive ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'
                            }`}
                    >
                        {player.id} {isActive ? '(Turn)' : ''}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                        My Turn: <strong className="text-white">{player.turnCount}</strong> ({currentCount}/{maxAllowedUnits} ตัว)
                    </span>
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                        Score: <strong className="text-emerald-400">{player.score}/{player.targetScore}</strong>
                    </span>
                    <span className="text-slate-400">
                        Hand: <strong className="text-slate-200">{player.hand.length}/{player.maxHandSize}</strong>
                    </span>
                </div>

                {showDebug && isActive && isBottom && (
                    <button
                        onClick={() => onAction('/game/draw')}
                        className="cursor-pointer rounded bg-blue-600/80 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
                    >
                        + จั่ว {player.id}
                    </button>
                )}
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_200px]">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {player.slots.map((unit, slotIndex) => {
                        const isSlotResting = unit?.isRest ?? false;
                        const isSlotOverwritten = unit?.overwrittenThisTurn ?? false;
                        const isSummonedThisTurn = unit?.summonedTurn === state.turnNumber;

                        const canDeployHere =
                            isSelectingSlot &&
                            (!unit || (!isSlotResting && !isSlotOverwritten && !isSummonedThisTurn)) &&
                            (unit !== null || !isQuotaFull);

                        const isSlotHighlighted =
                            isBottom && !canDeployHere && highlightSlotIndex === slotIndex;
                        const isReplaceCmdHighlighted =
                            isBottom && highlightReplaceCmdSlot === slotIndex;

                        const isActivatable = Boolean(
                            unit?.attachedCommand &&
                            (unit.attachedCommand.card.activatable ||
                                ACTIVATABLE_IDS.has(unit.attachedCommand.card.id))
                        );

                        return (
                            <div
                                key={slotIndex}
                                onClick={() => {
                                    if (canDeployHere) onSelectSlot(slotIndex);
                                }}
                                className={`flex min-h-[205px] flex-col justify-between rounded-lg border-2 border-dashed p-3 transition ${canDeployHere
                                    ? unit
                                        ? 'cursor-pointer border-amber-400 bg-amber-950/30 ring-2 ring-amber-400/60'
                                        : 'cursor-pointer border-emerald-400 bg-emerald-950/30 ring-2 ring-emerald-400/60'
                                    : unit
                                        ? unit.isRest
                                            ? 'border-slate-700 bg-slate-950/60'
                                            : `${COLOR_STYLES[unit.character.card.color]} bg-slate-950`
                                        : 'border-slate-800 bg-slate-950/40'
                                    } ${isSlotHighlighted
                                        ? 'animate-pulse border-cyan-400 ring-2 ring-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.55)]'
                                        : ''
                                    }`}
                            >
                                <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                                    <span>Slot {slotIndex + 1}</span>
                                    {canDeployHere ? (
                                        <span
                                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${unit ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                                                }`}
                                        >
                                            {unit ? 'คลิกเพื่อลงทับ (STAND)' : 'คลิกเพื่อลงที่นี่'}
                                        </span>
                                    ) : unit ? (
                                        <span
                                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${unit.isRest
                                                ? 'bg-slate-800 text-slate-400'
                                                : unit.overwrittenThisTurn
                                                    ? 'bg-amber-900/40 text-amber-300'
                                                    : 'bg-emerald-500/20 text-emerald-300'
                                                }`}
                                        >
                                            {unit.isRest ? 'REST' : unit.overwrittenThisTurn ? 'STAND (ทับแล้ว)' : 'STAND'}
                                        </span>
                                    ) : null}
                                </div>

                                {!unit ? (
                                    <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
                                        {canDeployHere ? '+ วางตัวละครตรงนี้' : isSelectingSlot && isQuotaFull ? 'โควตาเต็ม' : 'ช่องว่าง'}
                                    </div>
                                ) : (
                                    <div className="flex flex-1 flex-col justify-between gap-2">
                                        <div
                                            className={`rounded border p-2.5 ${unit.isRest
                                                ? 'rotate-1 border-slate-700 bg-slate-900/70 opacity-70'
                                                : 'border-slate-700/80 bg-slate-900'
                                                }`}
                                        >
                                            <div className="flex items-start justify-between gap-1">
                                                <div>
                                                    <div className="text-sm font-bold text-white">{unit.character.card.name}</div>
                                                    {unit.character.card.attackElements && (
                                                        <div className="mt-0.5 text-[11px] text-amber-300/90">
                                                            ตีได้: {unit.character.card.attackElements.join(', ')}
                                                        </div>
                                                    )}
                                                    {unit.character.card.weaknesses && (
                                                        <div className="text-[11px] text-rose-300/90">
                                                            แพ้ทาง: {unit.character.card.weaknesses.join(', ')}
                                                        </div>
                                                    )}
                                                </div>
                                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${BADGE_STYLES[unit.character.card.color]}`}>
                                                    {unit.character.card.color}
                                                </span>
                                            </div>
                                            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{unit.character.card.text}</p>
                                        </div>

                                        <div
                                            className={`rounded border p-2.5 text-xs ${unit.isRest ? 'border-slate-700 bg-slate-900/50 opacity-40' : 'border-amber-500/60 bg-amber-950/50'
                                                }`}
                                        >
                                            {unit.attachedCommand ? (
                                                <>
                                                    <div className="flex items-center justify-between gap-1">
                                                        <span className="font-semibold text-amber-300">{unit.attachedCommand.card.name}</span>
                                                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-200">
                                                            +{unit.attachedCommand.card.points ?? 1} แต้ม
                                                        </span>
                                                    </div>
                                                    <p className="mt-1 text-[11px] leading-snug text-amber-100/80">{unit.attachedCommand.card.text}</p>
                                                </>
                                            ) : (
                                                <span className="text-slate-500">ไม่มี Command</span>
                                            )}
                                        </div>

                                        {isBottom && (
                                            <div className="flex flex-wrap gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                                                {showDebug && (
                                                    <button
                                                        onClick={() => onAction('/unit/toggle-rest', { slotIndex })}
                                                        className="flex-1 cursor-pointer rounded bg-slate-800 py-1.5 text-xs font-medium text-slate-200 hover:bg-indigo-600"
                                                    >
                                                        {unit.isRest ? 'Stand' : 'Rest'}
                                                    </button>
                                                )}
                                                <button
                                                    disabled={state.phase !== 'MAIN' || !isActive || unit.isRest || player.hand.length === 0}
                                                    onClick={() => onOpenReplaceCmd(slotIndex)}
                                                    className={`flex-1 cursor-pointer rounded bg-amber-900/70 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 ${isReplaceCmdHighlighted
                                                            ? 'animate-pulse ring-2 ring-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.7)]'
                                                            : ''
                                                        }`}
                                                >
                                                    เปลี่ยน Cmd
                                                </button>
                                                {showDebug && (
                                                    <button
                                                        onClick={() => onAction('/unit/discard', { slotIndex })}
                                                        className="cursor-pointer rounded bg-slate-800 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-700 hover:text-white"
                                                    >
                                                        ทิ้ง
                                                    </button>
                                                )}
                                                {state.phase === 'ATTACK' && isActive && !unit.isRest && (
                                                    <button
                                                        disabled={!state.players[opponentId]?.slots[slotIndex]}
                                                        onClick={() => onAction('/unit/attack', { slotIndex })}
                                                        className="flex-1 cursor-pointer rounded bg-rose-600 py-1.5 text-xs font-bold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                                                    >
                                                        ⚔️ โจมตี
                                                    </button>
                                                )}
                                                {isActivatable && state.phase === 'MAIN' && isActive && (
                                                    <button
                                                        disabled={Boolean(unit.usedCmdThisTurn)}
                                                        onClick={() => onAction('/cmd/activate', { slotIndex })}
                                                        className={`rounded px-2.5 py-1.5 text-xs font-bold transition ${unit.usedCmdThisTurn
                                                                ? 'cursor-not-allowed bg-slate-800 text-slate-500'
                                                                : 'cursor-pointer bg-cyan-600 text-white hover:bg-cyan-500'
                                                            }`}
                                                    >
                                                        {unit.usedCmdThisTurn ? 'ใช้แล้ว' : 'ใช้ Cmd'}
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                <div className="grid grid-cols-2 gap-2">
                    {isActive && isBottom ? (
                        <button
                            onClick={() => onAction('/game/draw')}
                            className="flex min-h-[90px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-indigo-500/40 bg-indigo-950/30 p-2 text-center hover:border-indigo-400"
                        >
                            <span className="text-[11px] font-medium text-indigo-300">Main Deck</span>
                            <span className="mt-1 text-xl font-bold text-white">{player.mainDeck.length}</span>
                            <span className="text-[10px] text-slate-400">คลิกเพื่อจั่ว</span>
                        </button>
                    ) : (
                        <div className="flex min-h-[90px] flex-col items-center justify-center rounded-lg border-2 border-slate-800 bg-slate-950/40 p-2 text-center opacity-75">
                            <span className="text-[11px] font-medium text-slate-400">Main Deck</span>
                            <span className="mt-1 text-xl font-bold text-slate-300">{player.mainDeck.length}</span>
                            <span className="text-[10px] text-slate-500">{isBottom ? 'รอเทิร์น' : 'กองคู่แข่ง'}</span>
                        </div>
                    )}

                    <button
                        onClick={() =>
                            onViewPile({
                                title: `${player.id} — Main Discard (${player.discard.length} ใบ)`,
                                cards: [...player.discard].reverse(),
                            })
                        }
                        className="flex min-h-[90px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-slate-700 bg-slate-950/60 p-2 text-center hover:border-slate-500"
                    >
                        <span className="text-[11px] font-medium text-slate-300">Discard</span>
                        <span className="mt-1 text-xl font-bold text-slate-100">{player.discard.length}</span>
                        <span className="text-[10px] text-slate-400">คลิกดูสุสาน</span>
                    </button>

                    <div className="flex min-h-[90px] flex-col items-center justify-center rounded-lg border-2 border-amber-500/40 bg-amber-950/25 p-2 text-center">
                        <span className="text-[11px] font-medium text-amber-300">Cmd Deck</span>
                        <span className="mt-1 text-xl font-bold text-amber-200">{player.commandDeck.length}</span>
                        <span className="text-[10px] text-amber-200/60">กองคำสั่ง</span>
                    </div>

                    <button
                        onClick={() =>
                            onViewPile({
                                title: `${player.id} — Command Discard (${player.commandDiscard.length} ใบ)`,
                                cards: [...player.commandDiscard].reverse(),
                            })
                        }
                        className="flex min-h-[90px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-amber-800/60 bg-slate-950/60 p-2 text-center hover:border-amber-500"
                    >
                        <span className="text-[11px] font-medium text-amber-400/90">Cmd Drop</span>
                        <span className="mt-1 text-xl font-bold text-amber-300">{player.commandDiscard.length}</span>
                        <span className="text-[10px] text-slate-400">คลิกดูดรอป</span>
                    </button>
                </div>
            </div>
        </div>
    );
}