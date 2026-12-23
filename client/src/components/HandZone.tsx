import type { CardInstance } from '../../../shared/types';
import type { InspectedCardInfo } from './FieldZone';
import { COLOR_STYLES } from './uiStyles';

interface HandZoneProps {
  hand: CardInstance[];
  canPlay: boolean;
  selectedSlot: number | null;
  selectedCardIds?: string[];
  selectionMode?: 'NONE' | 'MULLIGAN' | 'DISCARD';
  onPlayCard: (instanceId: string, slotIndex?: number) => void;
  onInspectCard: (info: InspectedCardInfo | null) => void;
}

export function HandZone({
  hand,
  canPlay,
  selectedSlot,
  selectedCardIds = [],
  selectionMode = 'NONE',
  onPlayCard,
  onInspectCard,
}: HandZoneProps) {
  const overlapClass = hand.length > 6 ? '-ml-6 first:ml-0' : '';
  const selectedSet = new Set(selectedCardIds);

  const modeHint =
    selectionMode === 'MULLIGAN'
      ? 'คลิกการ์ดเพื่อเลือกเปลี่ยนมือ (Mulligan)'
      : selectionMode === 'DISCARD'
        ? 'คลิกการ์ดเพื่อเลือกทิ้งตอนจบเทิร์น'
        : selectedSlot !== null
          ? `เป้าหมาย: ช่อง ${selectedSlot + 1}`
          : 'ชี้การ์ดเพื่อดูเอฟเฟกต์เต็ม';

  return (
    <section className="shrink-0 rounded-xl border border-slate-800 bg-slate-900/80 p-2">
      <div className="mb-1.5 flex items-center justify-between text-xs text-slate-300">
        <span className="font-semibold">มือของเรา ({hand.length} ใบ)</span>
        <span className="text-slate-400">{modeHint}</span>
      </div>

      <div className="flex h-32 items-end overflow-x-auto pb-1">
        {hand.length === 0 ? (
          <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">
            ไม่มีการ์ดบนมือ
          </div>
        ) : (
          hand.map((item) => {
            const c = item.card;
            const isSelected = selectedSet.has(item.instanceId);
            const selectedRing =
              selectionMode === 'DISCARD'
                ? 'ring-2 ring-rose-400 -translate-y-2 border-rose-400'
                : 'ring-2 ring-amber-400 -translate-y-2 border-amber-300';

            const inspect = () =>
              onInspectCard({
                card: {
                  id: c.id,
                  name: c.name,
                  type: c.type,
                  color: c.color,
                  cost: c.cost,
                  points: c.points,
                  text: c.text,
                  isTrigger: c.isTrigger,
                  attackElements: c.attackElements,
                  weaknesses: c.weaknesses,
                },
                sourceLabel: 'บนมือ',
                attachedCommand: null,
              });

            return (
              <button
                key={item.instanceId}
                type="button"
                aria-disabled={!canPlay}
                onMouseEnter={inspect}
                onFocus={inspect}
                onClick={() => {
                  if (!canPlay) {
                    inspect();
                    return;
                  }
                  onPlayCard(item.instanceId, selectedSlot ?? undefined);
                }}
                className={`relative flex h-28 w-32 shrink-0 flex-col justify-between rounded-lg border-2 bg-slate-800 p-2 text-left transition hover:z-20 hover:-translate-y-2 ${
                  canPlay ? 'cursor-pointer' : 'cursor-default opacity-60'
                } ${COLOR_STYLES[c.color] ?? 'border-slate-600'} ${
                  isSelected ? `${selectedRing} z-10` : ''
                } ${overlapClass}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-300">
                    <span>{c.type}</span>
                    <span>C:{c.cost ?? 0}</span>
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-xs font-bold text-white">
                    {c.name}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-cyan-200">
                  <span>{c.color}</span>
                  {isSelected ? (
                    <span
                      className={`rounded px-1 font-bold ${
                        selectionMode === 'DISCARD'
                          ? 'bg-rose-600 text-white'
                          : 'bg-amber-500 text-slate-950'
                      }`}
                    >
                      {selectionMode === 'DISCARD' ? 'ทิ้ง' : 'เปลี่ยน'}
                    </span>
                  ) : (
                    c.isTrigger && (
                      <span className="rounded bg-amber-600/80 px-1 font-bold">TRIG</span>
                    )
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}