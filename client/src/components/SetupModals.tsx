import type { GameState } from '../../../shared/types';
import type { RoomSession } from '../lib/roomApi';

export function SetupModals({
  state,
  session,
  myId,
  onChooseOrder,
  onLeaveRoom,
}: {
  state: GameState;
  session: RoomSession;
  myId: string;
  onChooseOrder: (choice: 'FIRST' | 'SECOND') => void;
  onLeaveRoom: () => void;
}) {
  if (state.setupPhase === 'WAITING_P2') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
        <div className="w-full max-w-sm space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6 text-center text-white">
          <div>
            <p className="text-lg font-bold">รอผู้เล่นคนที่ 2 เข้าห้อง...</p>
            <p className="mt-2 text-sm text-slate-400">รหัสห้อง: {session.roomId}</p>
          </div>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(session.roomId)}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-slate-700"
            >
              คัดลอกรหัส
            </button>
            <button
              type="button"
              onClick={onLeaveRoom}
              className="cursor-pointer rounded-lg border border-rose-500/50 bg-rose-950/60 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/70"
            >
              ออกจากห้อง
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.setupPhase === 'CHOOSE_ORDER') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
        <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-6 text-center text-white">
          {state.coinWinnerId === myId ? (
            <>
              <p className="text-lg font-bold text-amber-400">คุณชนะการสุ่มเหรียญ!</p>
              <p className="mt-1 text-sm text-slate-300">เลือกลำดับการเล่น</p>
              <div className="mt-4 flex gap-3">
                <button
                  type="button"
                  onClick={() => onChooseOrder('FIRST')}
                  className="flex-1 cursor-pointer rounded-lg bg-indigo-600 py-2.5 text-sm font-bold hover:bg-indigo-500"
                >
                  เริ่มก่อน (First)
                </button>
                <button
                  type="button"
                  onClick={() => onChooseOrder('SECOND')}
                  className="flex-1 cursor-pointer rounded-lg bg-emerald-600 py-2.5 text-sm font-bold hover:bg-emerald-500"
                >
                  เริ่มหลัง (Second)
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-lg font-bold">{state.coinWinnerId} ชนะการสุ่มเหรียญ</p>
              <p className="mt-2 text-sm text-slate-400">
                กำลังรออีกฝั่งเลือกว่าจะเริ่มก่อนหรือเริ่มหลัง...
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  return null;
}