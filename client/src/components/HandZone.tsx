import type { CardInstance, PlayerState } from '../../../shared/types';
import { BADGE_STYLES, COLOR_STYLES } from './uiStyles';

interface HandZoneProps {
  player: PlayerState;
  isMyTurn: boolean;
  isMainPhase: boolean;
  mustDiscard: boolean;
  excessHand: number;
  selectedToDiscard: string[];
  selectedCardToPlay: string | null;
  onToggleDiscard: (instanceId: string) => void;
  onConfirmDiscard: () => Promise<void>;
  onCardClick: (card: CardInstance) => void;
  highlightCardId?: string;
}

export function HandZone({
  player,
  isMyTurn,
  isMainPhase,
  mustDiscard,
  excessHand,
  selectedToDiscard,
  selectedCardToPlay,
  onToggleDiscard,
  onConfirmDiscard,
  onCardClick,
  highlightCardId,
}: HandZoneProps) {
  const isDiscardMode = mustDiscard && isMyTurn;

  return (
    <div
      className={`rounded-xl border p-3 ${
        isDiscardMode
          ? 'border-rose-500/80 bg-rose-950/20'
          : 'border-slate-800 bg-slate-900'
      }`}
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <strong className="text-xs text-slate-100">
          {isDiscardMode ? (
            <span className="text-rose-400">
              END Phase ({player.id}): เลือกทิ้งให้เหลือ {player.maxHandSize} ใบ ({selectedToDiscard.length}/{excessHand})
            </span>
          ) : (
            <>
              มือของ {player.id} ({player.hand.length}/{player.maxHandSize})
            </>
          )}
        </strong>
        {isDiscardMode && (
          <button
            onClick={onConfirmDiscard}
            disabled={selectedToDiscard.length !== excessHand}
            className="cursor-pointer rounded bg-rose-600 px-2.5 py-0.5 text-[11px] font-semibold text-white disabled:bg-slate-700"
          >
            ยืนยันทิ้ง ({selectedToDiscard.length}/{excessHand})
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2.5">
        {player.hand.map((item) => {
          const isSelectedDiscard = selectedToDiscard.includes(item.instanceId);
          const isSelectedPlay = selectedCardToPlay === item.instanceId;
          const canInteract = isDiscardMode || (isMainPhase && isMyTurn);
          const isHighlighted =
            !isDiscardMode &&
            !isSelectedPlay &&
            Boolean(highlightCardId && item.card.id === highlightCardId);

          return (
            <button
              key={item.instanceId}
              disabled={!canInteract}
              onClick={() => (isDiscardMode ? onToggleDiscard(item.instanceId) : onCardClick(item))}
              className={`w-44 rounded-lg border-2 p-2.5 text-left transition ${
                !canInteract
                  ? 'cursor-not-allowed border-slate-800 bg-slate-900/70 opacity-75'
                  : isDiscardMode
                    ? isSelectedDiscard
                      ? '-translate-y-2 cursor-pointer border-rose-400 bg-rose-950/80 ring-2 ring-rose-500/80'
                      : 'cursor-pointer border-slate-700 bg-slate-900 hover:bg-slate-800'
                    : isSelectedPlay
                      ? '-translate-y-2 cursor-pointer border-emerald-400 bg-emerald-950/70 ring-2 ring-emerald-400/80'
                      : `cursor-pointer ${COLOR_STYLES[item.card.color]} bg-slate-800/90 hover:bg-slate-800`
              } ${
                isHighlighted
                  ? 'animate-pulse border-cyan-400 ring-2 ring-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.65)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-300">{item.card.type}</span>
                <span className={`rounded px-1 text-[9px] font-semibold ${BADGE_STYLES[item.card.color]}`}>
                  {item.card.color}
                </span>
              </div>
              <div className="mt-1 text-xs font-bold text-white">{item.card.name}</div>
              <div className="text-[10px] text-slate-400">Cost: {item.card.cost}</div>
              {item.card.attackElements?.length ? (
                <div className="text-[10px] text-emerald-300">
                  ตีได้: {item.card.attackElements.join(', ')}
                </div>
              ) : null}

              {item.card.weaknesses?.length ? (
                <div className="text-[10px] text-rose-300">
                  แพ้ทาง: {item.card.weaknesses.join(', ')}
                </div>
              ) : null}
              <p className="mt-1 text-[10px] leading-snug text-slate-200">{item.card.text}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}