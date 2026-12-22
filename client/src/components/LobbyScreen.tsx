import { useState } from 'react';
import { createRoom, joinRoom, type RoomJoinResponse } from '../lib/roomApi';

interface LobbyScreenProps {
    onEnteredRoom: (res: RoomJoinResponse) => void;
}

export function LobbyScreen({ onEnteredRoom }: LobbyScreenProps) {
    const initialCode =
        new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';
    const [joinCode, setJoinCode] = useState(initialCode);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const handleCreate = async () => {
        setError('');
        setLoading(true);
        try {
            const data = await createRoom();
            onEnteredRoom(data);
        } finally {
            setLoading(false);
        }
    };

    const handleJoin = async () => {
        const code = joinCode.trim().toUpperCase();
        if (!code) return;
        setError('');
        setLoading(true);
        try {
            const { ok, data } = await joinRoom(code);
            if (!ok) {
                setError(data.error ?? 'เข้าห้องไม่สำเร็จ');
                return;
            }
            onEnteredRoom(data);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
            <div className="w-full max-w-sm space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6">
                <h1 className="text-lg font-bold text-white">TCG Test Bench (2 Players)</h1>

                <button
                    disabled={loading}
                    onClick={handleCreate}
                    className="w-full cursor-pointer rounded-lg bg-indigo-600 py-2.5 text-sm font-bold text-white hover:bg-indigo-500 disabled:bg-slate-700"
                >
                    สร้างห้องใหม่ (นั่ง P1)
                </button>

                <div className="flex items-center gap-2 text-xs text-slate-500">
                    <div className="h-px flex-1 bg-slate-800" />
                    <span>หรือ</span>
                    <div className="h-px flex-1 bg-slate-800" />
                </div>

                <div className="flex gap-2">
                    <input
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="รหัสห้อง เช่น A1B2"
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white uppercase outline-none focus:border-emerald-500"
                    />
                    <button
                        disabled={loading}
                        onClick={handleJoin}
                        className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:bg-slate-700"
                    >
                        เข้าห้อง
                    </button>
                </div>

                {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>
        </div>
    );
}