import { useEffect, useState } from 'react';
import type { CardInstance, GameState, PendingAnswer } from '../../../shared/types';
import { COLOR_STYLES, type ViewingPile } from './uiStyles';
import cardsJson from '../../../shared/cards.json';

export type CardMeta = {
  id: string;
  name?: string;
  type?: string;
  color?: string;
  cost?: number;
  points?: number;
  text?: string;
  effect?: string;
  strongAgainst?: string[];
  weakAgainst?: string[];
};

type PendingOptionWithMeta = {
  instanceId: string;
  name: string;
  subtitle?: string;
  text?: string;
  color?: string;
  ownerId?: string;
  slotIndex?: number;
};

type CommandLocationInfo = {
  ownerId: string;
  slotIndex: number;
  characterName: string;
  commandName: string;
  points?: number;
};

function getColorStyle(color?: string): string {
  if (color && Object.prototype.hasOwnProperty.call(COLOR_STYLES, color)) {
    return COLOR_STYLES[color as keyof typeof COLOR_STYLES];
  }
  return 'border-slate-600';
}

function findCommandLocation(
  state: GameState,
  instanceId: string
): CommandLocationInfo | null {
  for (const [ownerId, player] of Object.entries(state.players)) {
    if (!player?.slots) continue;
    for (let slotIndex = 0; slotIndex < player.slots.length; slotIndex++) {
      const unit = player.slots[slotIndex];
      if (!unit) continue;
      if (unit.attachedCommand?.instanceId === instanceId) {
        return {
          ownerId,
          slotIndex,
          characterName: unit.character.card.name,
          commandName: unit.attachedCommand.card.name,
          points: unit.attachedCommand.card.points,
        };
      }
    }
  }
  return null;
}

const CARD_LIST = Array.isArray(cardsJson)
  ? (cardsJson as CardMeta[])
  : (Object.values(cardsJson as Record<string, CardMeta>));

export const CARD_BY_ID: Record<string, CardMeta> = Object.fromEntries(
  CARD_LIST.filter((c) => c && c.id).map((c) => [c.id, c])
);

export function resolveCardMeta(cardId?: string): CardMeta | undefined {
  if (!cardId) return undefined;
  return CARD_BY_ID[cardId] ?? CARD_BY_ID[cardId.split('_')[0]];
}

interface GameModalsProps {
  state: GameState;
  showLog: boolean;
  viewingPile: ViewingPile;
  replacingCmdSlot: number | null;
  confirmSkillCard: CardInstance | null;
  onCloseLog: () => void;
  onClosePile: () => void;
  onCloseReplaceCmd: () => void;
  onCloseConfirmSkill: () => void;
  onConfirmSkillPlay: (instanceId: string) => Promise<void>;
  onReplaceCommand: (slotIndex: number, discardInstanceId: string) => Promise<void>;
  onSubmitPending: (answer: PendingAnswer) => Promise<void>;
}

export function GameModals({
  state,
  showLog,
  viewingPile,
  replacingCmdSlot,
  confirmSkillCard,
  onCloseLog,
  onClosePile,
  onCloseReplaceCmd,
  onCloseConfirmSkill,
  onConfirmSkillPlay,
  onReplaceCommand,
  onSubmitPending,
}: GameModalsProps) {
  const [pickedSlots, setPickedSlots] = useState<{ ownerId: string; slotIndex: number }[]>([]);
  const [pickedCardIds, setPickedCardIds] = useState<string[]>([]);
  const [submittingSkill, setSubmittingSkill] = useState(false);

  const me = state.players[state.activePlayerId];
  const pending = state.pendingAction;

  const handlePendingResolve = async (answer: PendingAnswer) => {
    setPickedSlots([]);
    setPickedCardIds([]);
    await onSubmitPending(answer);
  };

  useEffect(() => {
    setPickedSlots([]);
    setPickedCardIds([]);
  }, [state.pendingAction?.id, state.pendingAction?.type, state.pendingAction?.reason, state.pendingAction?.playerId]);

  const pendingObj = pending as {
    cardId?: string;
    revealedCardId?: string;
    card?: { id?: string; name?: string; type?: string; color?: string; points?: number; text?: string; effect?: string };
    cards?: CardInstance[];
  } | null;

  const matchedId =
    pendingObj?.cardId ??
    pendingObj?.revealedCardId ??
    pendingObj?.card?.id ??
    pending?.reason?.match(/\b(CMD_\d+|CHAR_\d+|SKL_\d+)\b/i)?.[1]?.toUpperCase();

  const catalogCard = resolveCardMeta(matchedId);
  const previewCard = pendingObj?.card
    ? { ...catalogCard, ...pendingObj.card }
    : catalogCard;

  return (
    <>
      {viewingPile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClosePile}>
          <div className="max-h-[80vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">{viewingPile.title}</h2>
              <button onClick={onClosePile} className="cursor-pointer rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-300">ปิด</button>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {viewingPile.cards.map((item) => (
                <div key={item.instanceId} className={`w-40 rounded-lg border-2 bg-slate-800/90 p-2.5 ${getColorStyle(item.card.color)}`}>
                  <div className="text-[10px] text-slate-300">{item.card.type}</div>
                  <div className="mt-1 text-xs font-bold text-white">{item.card.name}</div>
                  <p className="mt-1 text-[10px] text-slate-200">{item.card.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showLog && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={onCloseLog}>
          <aside className="flex h-full w-full max-w-sm flex-col border-l border-slate-700 bg-slate-900 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <strong className="text-sm text-white">Game Log ({state.logs.length})</strong>
              <button onClick={onCloseLog} className="cursor-pointer rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-300">ปิด</button>
            </div>
            <ul className="flex-1 list-disc space-y-1.5 overflow-y-auto pl-4 text-xs text-slate-300">
              {[...state.logs].reverse().map((log, i) => <li key={i}>{log}</li>)}
            </ul>
          </aside>
        </div>
      )}

      {replacingCmdSlot !== null && me && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onCloseReplaceCmd}>
          <div className="max-h-[80vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-amber-500/60 bg-slate-900 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-amber-300">เปลี่ยน Command — ช่องที่ {replacingCmdSlot + 1}</h2>
              <button onClick={onCloseReplaceCmd} className="cursor-pointer rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-300">ยกเลิก</button>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {me.hand.map((item) => (
                <button
                  key={item.instanceId}
                  onClick={async () => {
                    await onReplaceCommand(replacingCmdSlot, item.instanceId);
                    onCloseReplaceCmd();
                  }}
                  className={`w-40 cursor-pointer rounded-lg border-2 bg-slate-800/90 p-2.5 text-left hover:border-amber-400 ${getColorStyle(item.card.color)}`}
                >
                  <div className="text-[10px] text-slate-300">{item.card.type}</div>
                  <div className="mt-1 text-xs font-bold text-white">{item.card.name}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {confirmSkillCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onCloseConfirmSkill}>
          <div className="w-full max-w-sm rounded-xl border border-indigo-500/60 bg-slate-900 p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-xs font-semibold text-indigo-300">ยืนยันการใช้ Skill</div>
            <div className="mt-1 text-lg font-bold text-white">{confirmSkillCard.card.name}</div>
            <p className="mt-3 rounded-lg bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-200">{confirmSkillCard.card.text}</p>
            <div className="mt-4 flex gap-2">
              <button onClick={onCloseConfirmSkill} className="flex-1 cursor-pointer rounded-lg bg-slate-800 py-2 text-xs text-slate-200">
                ยกเลิก
              </button>
              <button
                disabled={submittingSkill}
                onClick={async () => {
                  setSubmittingSkill(true);
                  try {
                    await onConfirmSkillPlay(confirmSkillCard.instanceId);
                    onCloseConfirmSkill();
                  } finally {
                    setSubmittingSkill(false);
                  }
                }}
                className="flex-1 cursor-pointer rounded-lg bg-indigo-600 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:bg-slate-700"
              >
                ยืนยันใช้สกิล
              </button>
            </div>
          </div>
        </div>
      )}

      {state.pendingAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[80vh] w-full max-w-3xl overflow-y-auto rounded-xl border-2 border-cyan-400/80 bg-slate-900 p-4">
            <h2 className="text-sm font-bold text-cyan-300">เอฟเฟกต์กำลังทำงาน ({state.pendingAction.playerId})</h2>
            <p className="mb-3 text-xs text-slate-300">{state.pendingAction.reason}</p>
            {pendingObj?.cards?.length ? (
              <div className="mb-3 flex flex-wrap gap-2.5">
                {pendingObj.cards.map((item) => (
                  <div
                    key={item.instanceId}
                    className={`w-44 rounded-lg border-2 bg-slate-800 p-2.5 text-left ${getColorStyle(item.card.color)}`}
                  >
                    <div className="text-[10px] text-slate-300">{item.card.type}</div>
                    <div className="mt-0.5 text-xs font-bold text-white">{item.card.name}</div>
                    <p className="mt-1 whitespace-pre-line text-[10px] text-slate-200">{item.card.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              previewCard && (
                <div className="mb-3 rounded-lg border border-slate-700 bg-slate-800/90 p-3 text-left text-xs">
                  <div className="flex items-center justify-between gap-2 font-bold text-white">
                    <span>{previewCard.name ?? previewCard.id}</span>
                    <span className="text-[11px] font-normal text-slate-400">
                      {[
                        previewCard.type,
                        previewCard.color,
                        previewCard.points != null ? `+${previewCard.points} แต้ม` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-slate-200">
                    {previewCard.text ?? previewCard.effect ?? 'ไม่มีข้อความความสามารถ'}
                  </p>
                </div>
              )
            )}

            {state.pendingAction.type === 'SELECT_CARD' && (() => {
              const action = state.pendingAction;
              const minSelect = action.minSelect ?? 1;
              const maxSelect = action.maxSelect ?? 1;
              const isMulti = maxSelect > 1;
              const canConfirm =
                pickedCardIds.length >= minSelect && pickedCardIds.length <= maxSelect;

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2.5">
                    {action.options.map((rawOpt) => {
                      const opt = rawOpt as PendingOptionWithMeta;
                      const selected = pickedCardIds.includes(opt.instanceId);
                      const cmdLoc = findCommandLocation(state, opt.instanceId);
                      const ownerId = opt.ownerId ?? cmdLoc?.ownerId;
                      const slotIndex = opt.slotIndex ?? cmdLoc?.slotIndex;
                      const isMine = ownerId ? ownerId === action.playerId : false;

                      const badgeText = ownerId
                        ? `${isMine ? 'เรา' : 'ศัตรู'} (${ownerId})${slotIndex != null ? ` · ช่อง ${slotIndex + 1}` : ''}`
                        : null;

                      const attachedText = cmdLoc
                        ? `ติดกับ: ${cmdLoc.characterName}${cmdLoc.points != null ? ` · ${cmdLoc.points} แต้ม` : ''}`
                        : opt.subtitle ?? null;

                      const colorStyle = getColorStyle(opt.color);

                      return (
                        <button
                          key={opt.instanceId}
                          type="button"
                          onClick={() => {
                            if (!isMulti) {
                              void handlePendingResolve({ cardInstanceIds: [opt.instanceId] });
                              return;
                            }
                            setPickedCardIds((prev) => {
                              if (prev.includes(opt.instanceId)) {
                                return prev.filter((id) => id !== opt.instanceId);
                              }
                              if (prev.length >= maxSelect) return prev;
                              return [...prev, opt.instanceId];
                            });
                          }}
                          className={`w-48 cursor-pointer rounded-lg border-2 p-2.5 text-left transition ${selected
                            ? 'border-cyan-400 bg-cyan-950/60 ring-2 ring-cyan-400/70'
                            : `${colorStyle} bg-slate-800`
                            }`}
                        >
                          {badgeText && (
                            <div
                              className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${isMine
                                ? 'bg-emerald-500/25 text-emerald-200'
                                : 'bg-rose-500/25 text-rose-200'
                                }`}
                            >
                              {badgeText}
                            </div>
                          )}
                          <div className="text-xs font-bold text-white">{opt.name}</div>
                          {attachedText && (
                            <div className="mt-0.5 text-[10px] font-medium text-amber-300">
                              {attachedText}
                            </div>
                          )}
                          <p className="mt-1 text-[10px] text-slate-200">{opt.text}</p>
                        </button>
                      );
                    })}
                  </div>

                  {isMulti && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!canConfirm}
                        onClick={() =>
                          void handlePendingResolve({ cardInstanceIds: pickedCardIds })
                        }
                        className="cursor-pointer rounded bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                      >
                        ยืนยัน (เลือกแล้ว {pickedCardIds.length}/{maxSelect} ใบ)
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {state.pendingAction.type === 'SELECT_SLOTS' && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {state.pendingAction.options.map((opt) => {
                  const selected = pickedSlots.some((s) => s.ownerId === opt.ownerId && s.slotIndex === opt.slotIndex);
                  const ownerPlayer = state.players[opt.ownerId];
                  const unit = ownerPlayer?.slots?.[opt.slotIndex];
                  const isMine = opt.ownerId === state.pendingAction?.playerId;
                  const cmdName = unit?.attachedCommand?.card.name;
                  const charName = unit?.character?.card.name;

                  return (
                    <button
                      key={`${opt.ownerId}_${opt.slotIndex}`}
                      onClick={() => {
                        if (state.pendingAction?.type !== 'SELECT_SLOTS') return;
                        if (state.pendingAction.selectCount === 1) {
                          handlePendingResolve({ slots: [{ ownerId: opt.ownerId, slotIndex: opt.slotIndex }] });
                          return;
                        }
                        const next = selected
                          ? pickedSlots.filter((s) => !(s.ownerId === opt.ownerId && s.slotIndex === opt.slotIndex))
                          : [...pickedSlots, { ownerId: opt.ownerId, slotIndex: opt.slotIndex }];
                        if (next.length === 2) handlePendingResolve({ slots: next });
                        else setPickedSlots(next);
                      }}
                      className={`cursor-pointer rounded-lg border-2 p-3 text-left ${selected ? 'border-cyan-400 bg-cyan-950/50' : 'border-slate-600 bg-slate-800'}`}
                    >
                      <div
                        className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${isMine
                          ? 'bg-emerald-500/25 text-emerald-200'
                          : 'bg-rose-500/25 text-rose-200'
                          }`}
                      >
                        {isMine ? 'เรา' : 'ศัตรู'} ({opt.ownerId}) · ช่อง {opt.slotIndex + 1}
                      </div>
                      <div className="text-xs font-bold text-white">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="mt-0.5 text-[10px] text-slate-300">{opt.sublabel}</div>
                      )}
                      {(charName || cmdName) && (
                        <div className="mt-1 text-[10px] text-amber-300">
                          {charName ? `ตัวละคร: ${charName}` : ''}
                          {cmdName ? `${charName ? ' · ' : ''}Cmd: ${cmdName}` : ''}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {state.pendingAction.type === 'INFO_VIEW' && (
              <button
                onClick={() => handlePendingResolve({ skip: false })}
                className="cursor-pointer rounded bg-cyan-600 px-3 py-1 text-xs font-bold text-white"
              >
                ตกลง (ปิด)
              </button>
            )}

            {state.pendingAction.type !== 'INFO_VIEW' && state.pendingAction.optional && (
              <button
                onClick={() => handlePendingResolve({ skip: true })}
                className="mt-3 cursor-pointer rounded bg-slate-700 px-3 py-1 text-xs text-slate-200"
              >
                ข้าม
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}