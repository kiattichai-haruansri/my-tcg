import { useEffect, useState } from 'react';
import type { TutorialStep } from './script';

interface TutorialOverlayProps {
  open: boolean;
  step: TutorialStep | null;
  stepIndex: number;
  totalSteps: number;
  isCompleted: boolean;
  locked?: boolean;
  notice: string | null;
  onPrev: () => void;
  onNext: () => void;
  onSkip?: () => void;
  onClose: () => void;
}

export function TutorialOverlay({
  open,
  step,
  stepIndex,
  totalSteps,
  isCompleted,
  locked = false,
  notice,
  onPrev,
  onNext,
  onSkip,
  onClose,
}: TutorialOverlayProps) {
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    if (!open) setMinimized(false);
  }, [open]);

  if (!open) return null;

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        className="fixed right-4 bottom-4 z-50 cursor-pointer rounded-full border-2 border-cyan-400/80 bg-slate-900/95 px-4 py-2 text-xs font-bold text-cyan-200 shadow-2xl hover:bg-slate-800"
      >
        Tutorial ({Math.min(stepIndex + 1, totalSteps)}/{totalSteps}) · กดเพื่อขยาย
      </button>
    );
  }

  return (
    <div className="fixed right-4 bottom-4 z-50 w-full max-w-sm rounded-xl border-2 border-cyan-400/80 bg-slate-900/95 p-4 shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold tracking-wide text-cyan-300">
            Tutorial · ขั้นที่ {Math.min(stepIndex + 1, totalSteps)}/{totalSteps}
          </span>
          {step && !isCompleted && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
              Turn {step.turnHint}
              {step.freePlay ? ' · อิสระ' : ''}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="cursor-pointer rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700"
          >
            ย่อ
          </button>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700"
          >
            ปิด
          </button>
        </div>
      </div>

      {isCompleted || !step ? (
        <div className="mt-2 space-y-2">
          <h3 className="text-sm font-bold text-emerald-300">จบบทเรียน Tutorial แล้ว</h3>
          <p className="text-xs leading-relaxed text-slate-200">
            คุณลองครบทั้งการนับแต้มต้นเทิร์น, ลง Character, ใช้ SKL_13 / SKL_04, เปลี่ยน Command,
            ตี Command หลุดเพื่อ Stand, และจังหวะ Trigger แล้ว
          </p>
        </div>
      ) : (
        <>
          <h3 className="mt-2 text-sm font-bold text-white">{step.title}</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-200">{step.description}</p>

          {step.tip && (
            <div className="mt-2.5 rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
              {step.tip}
            </div>
          )}
        </>
      )}

      {notice && (
        <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
          {notice}
        </div>
      )}

      <div className="mt-3.5 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={stepIndex === 0 || isCompleted}
          onClick={onPrev}
          className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          ย้อนกลับ
        </button>

        {isCompleted ? (
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
          >
            ออกจากห้อง Tutorial
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            {locked && onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className="cursor-pointer rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
              >
                ข้ามขั้น
              </button>
            )}
            <button
              type="button"
              disabled={locked}
              onClick={onNext}
              className="cursor-pointer rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
            >
              {locked ? 'รอทำให้เสร็จในเกม' : 'ถัดไป'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}