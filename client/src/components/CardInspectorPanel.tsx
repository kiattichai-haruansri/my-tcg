import { getElementDotStyle, type InspectTarget } from './uiStyles';

export function CardInspectorPanel({
  inspectedTarget,
  inspectTab,
  onClear,
}: {
  inspectedTarget: InspectTarget | null;
  inspectTab: 'char' | 'cmd';
  onClear: () => void;
}) {
  return (
    <aside className="flex min-h-0 flex-col gap-2.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/90 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-cyan-300">
          Card Inspector
        </span>
        {inspectedTarget && (
          <button
            type="button"
            onClick={onClear}
            className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200"
          >
            ล้าง
          </button>
        )}
      </div>

      {inspectedTarget ? (
        <div className="space-y-2.5 text-xs">
          {inspectedTarget.sourceLabel && (
            <div className="text-[11px] text-slate-400">{inspectedTarget.sourceLabel}</div>
          )}

          {inspectTab === 'cmd' && inspectedTarget.attachedCommand ? (
            <div className="space-y-2">
              <div className="text-sm font-bold text-amber-300">
                {inspectedTarget.attachedCommand.name}
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                <span className="rounded bg-slate-800 px-2 py-0.5">
                  +{inspectedTarget.attachedCommand.points ?? 1} แต้ม
                </span>
                {inspectedTarget.attachedCommand.isTrigger && (
                  <span className="rounded bg-amber-600/30 px-2 py-0.5 text-amber-200">
                    TRIGGER
                  </span>
                )}
                <span className="rounded bg-slate-800 px-2 py-0.5">
                  {inspectedTarget.attachedCommand.usedThisTurn ? 'ใช้แล้วเทิร์นนี้' : 'พร้อมใช้'}
                </span>
              </div>
              <p className="whitespace-pre-line rounded-lg bg-slate-950/80 p-2.5 leading-relaxed text-slate-200">
                {inspectedTarget.attachedCommand.text || 'ไม่มีข้อความความสามารถ Command'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-sm font-bold text-white">{inspectedTarget.card.name}</div>
              <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                {inspectedTarget.card.type && (
                  <span className="rounded bg-slate-800 px-2 py-0.5">
                    {inspectedTarget.card.type}
                  </span>
                )}
                {inspectedTarget.card.color && (
                  <span className="rounded bg-slate-800 px-2 py-0.5">
                    {inspectedTarget.card.color}
                  </span>
                )}
                {inspectedTarget.card.cost != null && (
                  <span className="rounded bg-slate-800 px-2 py-0.5">
                    Cost {inspectedTarget.card.cost}
                  </span>
                )}
                {inspectedTarget.card.points != null && (
                  <span className="rounded bg-slate-800 px-2 py-0.5">
                    +{inspectedTarget.card.points} แต้ม
                  </span>
                )}
              </div>

              {(inspectedTarget.card.attackElements?.length ||
                inspectedTarget.card.weaknesses?.length) ? (
                <div className="space-y-1.5 rounded bg-slate-950/70 p-2 text-[11px] text-slate-300">
                  {inspectedTarget.card.attackElements?.length ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-400">ธาตุโจมตี:</span>
                      {inspectedTarget.card.attackElements.map((el, i) => (
                        <span key={`atk_${el}_${i}`} className="inline-flex items-center gap-1">
                          <span className={`h-2.5 w-2.5 rounded-full border ${getElementDotStyle(el)}`} />
                          <span>{el}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {inspectedTarget.card.weaknesses?.length ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-400">จุดอ่อน:</span>
                      {inspectedTarget.card.weaknesses.map((el, i) => (
                        <span key={`weak_${el}_${i}`} className="inline-flex items-center gap-1">
                          <span className={`h-2.5 w-2.5 rounded-full border ${getElementDotStyle(el)}`} />
                          <span>{el}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <p className="whitespace-pre-line rounded-lg bg-slate-950/80 p-2.5 leading-relaxed text-slate-200">
                {inspectedTarget.card.text || 'ไม่มีข้อความเอฟเฟกต์'}
              </p>

              {inspectedTarget.attachedCommand && (
                <div className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-950/20 p-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2 font-semibold text-amber-300">
                    <span className="truncate">CMD: {inspectedTarget.attachedCommand.name}</span>
                    <span className="shrink-0">+{inspectedTarget.attachedCommand.points ?? 1}</span>
                  </div>
                  <p className="whitespace-pre-line leading-relaxed text-slate-200">
                    {inspectedTarget.attachedCommand.text || 'ไม่มีข้อความความสามารถ Command'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-slate-400">
          ชี้หรือคลิกการ์ดบนมือ / สนามเรา / สนามคู่แข่งได้ตลอดเวลา (ไม่จำกัดเจ้าของเทิร์น)
        </p>
      )}
    </aside>
  );
}