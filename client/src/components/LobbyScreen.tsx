import { useEffect, useMemo, useState } from 'react';
import {
    createRoom,
    createRoomWithDeck,
    joinRoomWithDeck,
    type RoomJoinResponse,
} from '../lib/roomApi';
import {
    getActiveDeckId,
    loadDecks,
    setActiveDeckId,
    type DeckDefinition,
} from '../lib/deckStorage';
import { DeckBuilderModal } from './DeckBuilderModal';

interface LobbyScreenProps {
    onEnteredRoom: (res: RoomJoinResponse) => void;
    onStartTutorial: (res: RoomJoinResponse) => void;
}

export function LobbyScreen({ onEnteredRoom, onStartTutorial }: LobbyScreenProps) {
    const initialCode =
        new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';
    const [joinCode, setJoinCode] = useState(initialCode);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const [decks, setDecks] = useState<DeckDefinition[]>([]);
    const [activeDeckId, setActiveIdState] = useState<string | null>(null);
    const [showDeckBuilder, setShowDeckBuilder] = useState(false);

    const refreshDecks = () => {
        const saved = loadDecks();
        const current = getActiveDeckId();
        setDecks(saved);
        const resolvedId = saved.some((d) => d.id === current) ? current : saved[0]?.id ?? null;
        setActiveIdState(resolvedId);
        if (resolvedId && resolvedId !== current) {
            setActiveDeckId(resolvedId);
        }
    };

    useEffect(() => {
        refreshDecks();
    }, []);

    const activeDeck = useMemo(
        () => decks.find((d) => d.id === activeDeckId) ?? null,
        [decks, activeDeckId]
    );

    const toDeckPayload = (deck: DeckDefinition | null) =>
        deck
            ? {
                  id: deck.id,
                  name: deck.name,
                  mainDeckIds: deck.mainDeckIds,
                  commandDeckIds: deck.commandDeckIds,
              }
            : undefined;

    const handleCreate = async () => {
        setError('');
        setLoading(true);
        try {
            const data = await createRoomWithDeck({
                mode: 'normal',
                deck: toDeckPayload(activeDeck),
            });
            onEnteredRoom(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'สร้างห้องไม่สำเร็จ');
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
            const { ok, data } = await joinRoomWithDeck(code, {
                deck: toDeckPayload(activeDeck),
            });
            if (!ok) {
                setError(data.error ?? 'เข้าห้องไม่สำเร็จ');
                return;
            }
            onEnteredRoom(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'เข้าห้องไม่สำเร็จ');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
            <div className="w-full max-w-sm space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6">
                <h1 className="text-lg font-bold text-white">TCG Test Bench (2 Players)</h1>

                {/* แถบเลือก/แก้เด็ค */}
                <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-300">เด็คที่ใช้งาน</span>
                        <button
                            type="button"
                            onClick={() => setShowDeckBuilder(true)}
                            className="cursor-pointer rounded bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/30"
                        >
                            เปิด Deckbuilder
                        </button>
                    </div>

                    {decks.length > 0 ? (
                        <select
                            value={activeDeckId ?? ''}
                            onChange={(e) => {
                                const id = e.target.value || null;
                                setActiveIdState(id);
                                setActiveDeckId(id);
                            }}
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
                        >
                            {decks.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.name} ({d.mainDeckIds.length}M / {d.commandDeckIds.length}C)
                                </option>
                            ))}
                        </select>
                    ) : (
                        <p className="text-[11px] text-slate-400">
                            ยังไม่มีเด็คที่เซฟไว้ — ระบบจะใช้กองเริ่มต้นของ Server (หรือกดเปิด Deckbuilder เพื่อจัดเอง)
                        </p>
                    )}
                </div>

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

                <button
                    type="button"
                    onClick={async () => {
                        setError('');
                        setLoading(true);
                        try {
                            const res = await createRoom('tutorial');
                            onStartTutorial(res);
                        } catch (err) {
                            setError(err instanceof Error ? err.message : 'สร้างห้อง Tutorial ไม่สำเร็จ');
                        } finally {
                            setLoading(false);
                        }
                    }}
                    className="w-full cursor-pointer rounded-lg border border-cyan-500/60 bg-cyan-950/60 px-4 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-900/70"
                >
                    เริ่ม Tutorial (เรียนรู้กติกา) (ขอร้อง อย่าเพิ่งเข้า 555)
                </button>

                {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>

            <DeckBuilderModal
                open={showDeckBuilder}
                onClose={() => {
                    setShowDeckBuilder(false);
                    refreshDecks();
                }}
                onSelectActiveDeck={(deck) => {
                    refreshDecks();
                    setActiveIdState(deck.id);
                    setActiveDeckId(deck.id);
                }}
            />
        </div>
    );
}