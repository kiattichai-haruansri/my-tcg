import type { GameState, UnitOnField } from '../../../shared/types';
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
  onSelectSlot: (slotIndex: number) => void;
  onAttackSlot: (slotIndex: number) => void;
  onToggleRestSlot: (slotIndex: number) => void;
  onActivateCmdSlot: (slotIndex: number) => void;
  onOpenReplaceCmd: (slotIndex: number) => void;
  onInspectCard: (info: InspectedCardInfo | null) => void;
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
              className={`h-2.5 w-2.5 rounded-full border ${
                PIP_COLORS[key] ?? PIP_COLORS.COLORLESS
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
  oppUnit,
  canAttack,
  canActMain,
  isSelected,
  onSelect,
  onAttack,
  onToggleRest,
  onActivateCmd,
  onOpenReplaceCmd,
  onInspect,
}: {
  unit: UnitOnField | null;
  slotIndex: number;
  isMine: boolean;
  oppUnit: UnitOnField | null;
  canAttack: boolean;
  canActMain: boolean;
  isSelected: boolean;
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
      sourceLabel: `${isMine ? 'สนามเรา' : 'สนามคู่แข่ง'} · ช่อง ${slotIndex + 1}`,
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
        className={`flex h-28 flex-col items-center justify-center rounded-lg border border-dashed text-xs transition ${
          isSelected
            ? 'border-cyan-400 bg-cyan-950/30 text-cyan-200'
            : 'border-slate-700/80 bg-slate-900/40 text-slate-500 hover:border-slate-500'
        }`}
      >
        <span>ช่อง {slotIndex + 1}</span>
        <span className="text-[11px]">ว่าง</span>
      </button>
    );
  }

  const charCard = unit.character.card;
  const cmdCard = unit.attachedCommand?.card;
  const canActivateCmd = Boolean(
    cmdCard &&
      !unit.usedCmdThisTurn &&
      (ACTIVATABLE_IDS.has(cmdCard.id) ||
        Boolean((cmdCard as { isActivatable?: boolean }).isActivatable))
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
      )} ${unit.isRest ? 'bg-slate-900/80 opacity-75' : 'bg-slate-800/95'} ${
        isSelected ? 'ring-2 ring-cyan-300' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0">
          <div className="truncate text-xs font-bold text-white">{charCard.name}</div>
          <div className="truncate text-[11px] text-amber-300">
            {cmdCard ? `CMD: ${cmdCard.name} (+${cmdCard.points ?? 1})` : 'ไม่มี CMD'}
          </div>
        </div>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
            unit.isRest ? 'bg-amber-900/80 text-amber-200' : 'bg-emerald-900/80 text-emerald-200'
          }`}
        >
          {unit.isRest ? 'REST' : 'STAND'}
        </span>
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
              <button
                type="button"
                onClick={onToggleRest}
                className="rounded bg-slate-700 px-1.5 py-0.5 text-[11px] text-slate-100 hover:bg-slate-600"
              >
                {unit.isRest ? 'Stand' : 'Rest'}
              </button>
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
                  onClick={onActivateCmd}
                  className="rounded bg-cyan-700/80 px-1.5 py-0.5 text-[11px] text-cyan-100 hover:bg-cyan-600"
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
  onSelectSlot,
  onAttackSlot,
  onToggleRestSlot,
  onActivateCmdSlot,
  onOpenReplaceCmd,
  onInspectCard,
}: FieldZoneProps) {
  const oppId = viewerId === 'P1' ? 'P2' : 'P1';
  const me = state.players[viewerId];
  const opp = state.players[oppId];
  if (!me || !opp) return null;

  const isMyTurn = state.activePlayerId === viewerId && !state.winnerId && !state.pendingAction;
  const canAttack = isMyTurn && state.phase === 'ATTACK';
  const canActMain = isMyTurn && state.phase === 'MAIN';

  return (
    <section className="flex min-h-0 flex-1 flex-col justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
      <div>
        <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
          <span>
            {oppId} · {opp.score}/{opp.targetScore} แต้ม · มือ {opp.hand.length}
          </span>
          <span>
            กองหลัก {opp.mainDeck.length} / CMD {opp.commandDeck.length}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {opp.slots.map((unit, idx) => (
            <UnitSlotCard
              key={`opp_${idx}`}
              unit={unit}
              slotIndex={idx}
              isMine={false}
              oppUnit={me.slots[idx] ?? null}
              canAttack={false}
              canActMain={false}
              isSelected={false}
              onSelect={() => {}}
              onAttack={() => {}}
              onToggleRest={() => {}}
              onActivateCmd={() => {}}
              onOpenReplaceCmd={() => {}}
              onInspect={onInspectCard}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-slate-900/80 px-3 py-1 text-xs">
        <span className="font-semibold text-cyan-300">
          Turn {state.turnNumber} · {state.phase}
        </span>
        <span className="truncate text-slate-300">{state.logs[state.logs.length - 1] ?? ''}</span>
        <span className="font-semibold text-amber-300">
          {viewerId}: {me.score}/{me.targetScore}
        </span>
      </div>

      <div>
        <div className="grid grid-cols-3 gap-2">
          {me.slots.map((unit, idx) => (
            <UnitSlotCard
              key={`me_${idx}`}
              unit={unit}
              slotIndex={idx}
              isMine={true}
              oppUnit={opp.slots[idx] ?? null}
              canAttack={canAttack}
              canActMain={canActMain}
              isSelected={selectedSlot === idx}
              onSelect={() => onSelectSlot(idx)}
              onAttack={() => onAttackSlot(idx)}
              onToggleRest={() => onToggleRestSlot(idx)}
              onActivateCmd={() => onActivateCmdSlot(idx)}
              onOpenReplaceCmd={() => onOpenReplaceCmd(idx)}
              onInspect={onInspectCard}
            />
          ))}
        </div>
      </div>
    </section>
  );
}