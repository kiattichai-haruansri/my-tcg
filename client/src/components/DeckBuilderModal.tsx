import { useEffect, useMemo, useState } from 'react';
import rawCardsJson from '../../../shared/cards.json';
import type { BaseCard, CardType } from '../../../shared/types';
import {
  countCopies,
  deleteDeck,
  getActiveDeckId,
  loadDecks,
  REQUIRED_COMMAND_DECK_SIZE,
  REQUIRED_MAIN_DECK_SIZE,
  setActiveDeckId,
  upsertDeck,
  validateDeck,
  type CatalogCard,
  type DeckDefinition,
  MAX_TRIGGER_CARDS,
} from '../lib/deckStorage';
import { BADGE_STYLES, COLOR_STYLES } from './uiStyles';

function normalizeCatalog(raw: unknown): CatalogCard[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { cards?: unknown }).cards)
      ? (raw as { cards: unknown[] }).cards
      : [];

  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      ...(item as unknown as CatalogCard),
      cost: typeof item.cost === 'number' ? item.cost : 0,
      count: typeof item.count === 'number' ? item.count : 4,
      text: typeof item.text === 'string' ? item.text : '',
    }));
}

export const DEFAULT_CARD_CATALOG: CatalogCard[] = normalizeCatalog(rawCardsJson);

interface DeckBuilderModalProps {
  open: boolean;
  catalog?: CatalogCard[];
  onClose: () => void;
  onSelectActiveDeck?: (deck: DeckDefinition) => void;
}

function createEmptyDeck(): DeckDefinition {
  return {
    id: `deck-${Date.now()}`,
    name: 'เด็คใหม่',
    mainDeckIds: [],
    commandDeckIds: [],
    updatedAt: Date.now(),
  };
}

export function DeckBuilderModal({
  open,
  catalog,
  onClose,
  onSelectActiveDeck,
}: DeckBuilderModalProps) {
  const resolvedCatalog = useMemo(
    () => (catalog ? normalizeCatalog(catalog) : DEFAULT_CARD_CATALOG),
    [catalog]
  );

  const [decks, setDecks] = useState<DeckDefinition[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DeckDefinition>(() => createEmptyDeck());
  const [filterType, setFilterType] = useState<'ALL' | CardType>('ALL');
  const [search, setSearch] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showJsonBox, setShowJsonBox] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [inspectedCardId, setInspectedCardId] = useState<string | null>(null);
  

  useEffect(() => {
    if (!open) return;
    const saved = loadDecks();
    const currentActive = getActiveDeckId();
    setDecks(saved);
    setActiveId(currentActive);
    const found = saved.find((d) => d.id === currentActive) ?? saved[0];
    setDraft(
      found
        ? { ...found, mainDeckIds: [...found.mainDeckIds], commandDeckIds: [...found.commandDeckIds] }
        : createEmptyDeck()
    );
    setInspectedCardId(resolvedCatalog[0]?.id ?? null);
    setStatusMsg(null);
  }, [open, resolvedCatalog]);

  const byId = useMemo(
    () => new Map(resolvedCatalog.map((c) => [c.id, c])),
    [resolvedCatalog]
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resolvedCatalog.filter((c) => {
      if (filterType !== 'ALL' && c.type !== filterType) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.text.toLowerCase().includes(q)
      );
    });
  }, [resolvedCatalog, filterType, search]);

  const mainCounts = useMemo(() => countCopies(draft.mainDeckIds), [draft.mainDeckIds]);
  const cmdCounts = useMemo(() => countCopies(draft.commandDeckIds), [draft.commandDeckIds]);
  const validationErrors = useMemo(
    () => validateDeck(draft, resolvedCatalog),
    [draft, resolvedCatalog]
  );
  const isValid = validationErrors.length === 0;
  const inspectedCard = inspectedCardId ? byId.get(inspectedCardId) ?? null : null;

  if (!open) return null;

  const getQtyInDeck = (card: BaseCard) =>
    card.type === 'Command' ? (cmdCounts[card.id] ?? 0) : (mainCounts[card.id] ?? 0);

  const addCard = (card: CatalogCard) => {
    const max = card.count ?? 4;
    const current = getQtyInDeck(card);
    const currentTriggerCount = [...draft.mainDeckIds, ...draft.commandDeckIds].filter(
      (id) => byId.get(id)?.isTrigger
    ).length;

    if (current >= max) return;
    if (card.type === 'Command' && draft.commandDeckIds.length >= REQUIRED_COMMAND_DECK_SIZE) return;
    if (card.type !== 'Command' && draft.mainDeckIds.length >= REQUIRED_MAIN_DECK_SIZE) return;
    if (card.isTrigger && currentTriggerCount >= MAX_TRIGGER_CARDS) return;

    setInspectedCardId(card.id);
    setDraft((prev) =>
      card.type === 'Command'
        ? { ...prev, commandDeckIds: [...prev.commandDeckIds, card.id] }
        : { ...prev, mainDeckIds: [...prev.mainDeckIds, card.id] }
    );
    setStatusMsg(null);
  };

  const removeOneCard = (cardId: string, bucket: 'main' | 'cmd') => {
    setDraft((prev) => {
      if (bucket === 'cmd') {
        const idx = prev.commandDeckIds.indexOf(cardId);
        if (idx === -1) return prev;
        const next = [...prev.commandDeckIds];
        next.splice(idx, 1);
        return { ...prev, commandDeckIds: next };
      }
      const idx = prev.mainDeckIds.indexOf(cardId);
      if (idx === -1) return prev;
      const next = [...prev.mainDeckIds];
      next.splice(idx, 1);
      return { ...prev, mainDeckIds: next };
    });
    setStatusMsg(null);
  };

  const handleAutoFill = () => {
    const nextMain = [...draft.mainDeckIds];
    const nextCmd = [...draft.commandDeckIds];

    const mainPool = resolvedCatalog.filter((c) => c.type !== 'Command');
    const cmdPool = resolvedCatalog.filter((c) => c.type === 'Command');

    // นับ Trigger ที่มีอยู่แล้วในทั้งสองกอง
    let triggerCount = [...nextMain, ...nextCmd].filter(
      (id) => byId.get(id)?.isTrigger
    ).length;

    const fillBucket = (target: string[], pool: CatalogCard[], requiredSize: number) => {
      if (target.length > requiredSize) {
        target.splice(requiredSize);
        return;
      }
      const counts = countCopies(target);
      let guard = 0;
      while (target.length < requiredSize && guard < 500) {
        let added = false;
        for (const card of pool) {
          if (target.length >= requiredSize) break;
          // ถ้าใบนี้เป็น Trigger และครบโควตาแล้ว ให้ข้ามไปใบถัดไป
          if (card.isTrigger && triggerCount >= MAX_TRIGGER_CARDS) continue;

          const max = card.count ?? 4;
          const cur = counts[card.id] ?? 0;
          if (cur < max) {
            target.push(card.id);
            counts[card.id] = cur + 1;
            if (card.isTrigger) triggerCount += 1; // อัปเดตยอด Trigger
            added = true;
          }
        }
        if (!added) break;
        guard++;
      }
    };

    fillBucket(nextMain, mainPool, REQUIRED_MAIN_DECK_SIZE);
    fillBucket(nextCmd, cmdPool, REQUIRED_COMMAND_DECK_SIZE);

    setDraft((prev) => ({
      ...prev,
      mainDeckIds: nextMain,
      commandDeckIds: nextCmd,
    }));
    setStatusMsg(
      `เติมเด็คอัตโนมัติแล้ว (${nextMain.length}/${REQUIRED_MAIN_DECK_SIZE} Main, ${nextCmd.length}/${REQUIRED_COMMAND_DECK_SIZE} Cmd)`
    );
  };

  const handleSave = () => {
    if (!isValid) {
      setStatusMsg('จำนวนหรือโควตาการ์ดยังไม่ครบตามกติกา บันทึกไม่ได้');
      return;
    }
    const trimmedName = draft.name.trim() || 'เด็คไม่มีชื่อ';
    const nextDeck = { ...draft, name: trimmedName };
    const nextList = upsertDeck(nextDeck);
    setDecks(nextList);
    setDraft(nextDeck);
    setActiveDeckId(nextDeck.id);
    setActiveId(nextDeck.id);
    onSelectActiveDeck?.(nextDeck);
    setStatusMsg(`บันทึกและใช้งาน "${trimmedName}" แล้ว`);
  };

  const handleDelete = (id: string) => {
    const nextList = deleteDeck(id);
    setDecks(nextList);
    const nextActive = getActiveDeckId();
    setActiveId(nextActive);
    if (draft.id === id) {
      setDraft(nextList[0] ?? createEmptyDeck());
    }
    setStatusMsg('ลบเด็คแล้ว');
  };

  const handleExportJson = () => {
    setJsonText(JSON.stringify(draft, null, 2));
    setShowJsonBox(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText) as Partial<DeckDefinition>;
      if (!Array.isArray(parsed.mainDeckIds) || !Array.isArray(parsed.commandDeckIds)) {
        setStatusMsg('JSON ไม่ถูกต้อง: ต้องมี mainDeckIds และ commandDeckIds');
        return;
      }
      setDraft({
        id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `deck-${Date.now()}`,
        name: typeof parsed.name === 'string' && parsed.name ? parsed.name : 'เด็คนำเข้า',
        mainDeckIds: parsed.mainDeckIds.filter((x): x is string => typeof x === 'string'),
        commandDeckIds: parsed.commandDeckIds.filter((x): x is string => typeof x === 'string'),
        updatedAt: Date.now(),
      });
      setStatusMsg('นำเข้า JSON สำเร็จ (ตรวจสอบจำนวนแล้วกดบันทึก)');
    } catch {
      setStatusMsg('แปลง JSON ไม่สำเร็จ');
    }
  };

  const groupEntries = (ids: string[]) => Object.entries(countCopies(ids));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold text-white">Deckbuilder (Local)</h2>
            <select
              value={decks.some((d) => d.id === draft.id) ? draft.id : ''}
              onChange={(e) => {
                const picked = decks.find((d) => d.id === e.target.value);
                if (picked) {
                  setDraft({
                    ...picked,
                    mainDeckIds: [...picked.mainDeckIds],
                    commandDeckIds: [...picked.commandDeckIds],
                  });
                  setStatusMsg(null);
                }
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-100"
            >
              <option value="">-- เลือกเด็คที่เซฟไว้ --</option>
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.mainDeckIds.length}/{REQUIRED_MAIN_DECK_SIZE}M • {d.commandDeckIds.length}/{REQUIRED_COMMAND_DECK_SIZE}C)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setDraft(createEmptyDeck());
                setStatusMsg(null);
              }}
              className="cursor-pointer rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-cyan-300 hover:bg-slate-700"
            >
              + สร้างใหม่
            </button>
            <button
              type="button"
              onClick={handleAutoFill}
              className="cursor-pointer rounded-lg border border-amber-500/40 bg-amber-950/40 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-900/50"
            >
              Auto-fill (เทส)
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1 text-xs text-slate-300 hover:bg-slate-700"
          >
            ปิด
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[1.35fr_1fr]">
          {/* ซ้าย: คลังการ์ด */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['ALL', 'Character', 'Skill', 'Command'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setFilterType(t)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium ${filterType === t
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                >
                  {t === 'ALL' ? 'ทั้งหมด' : t}
                </button>
              ))}
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาชื่อ / ID / เอฟเฟกต์..."
                className="ml-auto min-w-[180px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-100"
              />
            </div>

            <div className="grid max-h-[62vh] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredCatalog.map((card) => {
                const max = card.count ?? 4;
                const qty = getQtyInDeck(card);
                const bucketFull =
                  card.type === 'Command'
                    ? draft.commandDeckIds.length >= REQUIRED_COMMAND_DECK_SIZE
                    : draft.mainDeckIds.length >= REQUIRED_MAIN_DECK_SIZE;
                const disabled = qty >= max || bucketFull;
                const isSelected = inspectedCardId === card.id;

                return (
                  <div
                    key={card.id}
                    onClick={() => setInspectedCardId(card.id)}
                    className={`flex cursor-pointer flex-col justify-between rounded-xl border p-2.5 transition ${COLOR_STYLES[card.color]
                      } bg-slate-950/90 ${isSelected ? 'ring-2 ring-cyan-400' : 'hover:border-slate-500'}`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="font-mono text-slate-400">{card.id}</span>
                        <span className={`rounded px-1.5 py-0.5 font-semibold ${BADGE_STYLES[card.color]}`}>
                          {card.type}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-bold text-white">{card.name}</div>

                      <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
                          Cost {card.cost}
                        </span>
                        {card.type === 'Command' && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
                            {card.points ?? 1}pt{card.isTrigger ? ' • TRIGGER' : ''}
                          </span>
                        )}
                        {card.attackElements?.length ? (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">
                            ATK: {card.attackElements.join('/')}
                          </span>
                        ) : null}
                        {card.weaknesses?.length ? (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-200">
                            Weak: {card.weaknesses.join('/')}
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-1.5 text-[10px] leading-snug text-slate-300">{card.text}</p>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2">
                      <span className="text-[11px] text-slate-300">
                        ในเด็ค:{' '}
                        <strong className={qty >= max ? 'text-amber-300' : 'text-white'}>
                          {qty}/{max}
                        </strong>
                      </span>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          addCard(card);
                        }}
                        className="cursor-pointer rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                      >
                        + เพิ่ม
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ขวา: Inspector + รายการในเด็ค */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            {inspectedCard && (
              <div className="rounded-lg border border-cyan-500/30 bg-slate-900/90 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-cyan-200">
                    {inspectedCard.name}{' '}
                    <span className="font-mono text-[10px] text-slate-400">({inspectedCard.id})</span>
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200">
                    {inspectedCard.type} • Cost {inspectedCard.cost}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-2 text-[10px] text-slate-300">
                  <span>โควตา: {inspectedCard.count ?? 4} ใบ</span>
                  {inspectedCard.type === 'Command' && (
                    <span>
                      แต้ม: {inspectedCard.points ?? 1}pt
                      {inspectedCard.isTrigger ? ' (Trigger)' : ''}
                    </span>
                  )}
                  {inspectedCard.attackElements?.length ? (
                    <span>ATK: {inspectedCard.attackElements.join(', ')}</span>
                  ) : null}
                  {inspectedCard.weaknesses?.length ? (
                    <span>Weak: {inspectedCard.weaknesses.join(', ')}</span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-200">{inspectedCard.text}</p>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="ชื่อเด็ค"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white"
              />
              {decks.some((d) => d.id === draft.id) && (
                <button
                  type="button"
                  onClick={() => handleDelete(draft.id)}
                  className="cursor-pointer rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-900/60"
                >
                  ลบ
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <span
                className={`rounded px-2.5 py-1 ${draft.mainDeckIds.length === REQUIRED_MAIN_DECK_SIZE
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-indigo-500/20 text-indigo-300'
                  }`}
              >
                Main Deck:{' '}
                <strong>
                  {draft.mainDeckIds.length}/{REQUIRED_MAIN_DECK_SIZE}
                </strong>
              </span>
              <span
                className={`rounded px-2.5 py-1 ${draft.commandDeckIds.length === REQUIRED_COMMAND_DECK_SIZE
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
                  }`}
              >
                Command Deck:{' '}
                <strong>
                  {draft.commandDeckIds.length}/{REQUIRED_COMMAND_DECK_SIZE}
                </strong>
              </span>
              {activeId === draft.id && (
                <span className="rounded bg-cyan-500/20 px-2.5 py-1 text-cyan-300">กำลังใช้งาน</span>
              )}
            </div>

            {validationErrors.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-2 text-[11px] text-amber-200">
                {validationErrors.map((err) => (
                  <div key={err}>• {err}</div>
                ))}
              </div>
            )}

            {statusMsg && (
              <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/30 px-3 py-1.5 text-xs text-cyan-200">
                {statusMsg}
              </div>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto pr-1">
              <div>
                <div className="mb-1.5 text-xs font-semibold text-indigo-300">
                  Main Deck (Character / Skill)
                </div>
                <div className="space-y-1">
                  {groupEntries(draft.mainDeckIds).map(([id, qty]) => {
                    const card = byId.get(id);
                    return (
                      <div
                        key={id}
                        onClick={() => setInspectedCardId(id)}
                        className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs hover:border-slate-600"
                      >
                        <div className="truncate pr-2">
                          <span className="font-mono text-[10px] text-slate-400">{id}</span>{' '}
                          <span className="font-medium text-white">{card?.name ?? id}</span>
                          {card && (
                            <span className="ml-1.5 text-[10px] text-slate-400">
                              (C:{card.cost})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-300">x{qty}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeOneCard(id, 'main');
                            }}
                            className="cursor-pointer rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-rose-300 hover:bg-rose-700 hover:text-white"
                          >
                            -
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {draft.mainDeckIds.length === 0 && (
                    <div className="text-[11px] text-slate-500">ยังไม่มีการ์ดใน Main Deck</div>
                  )}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-semibold text-amber-300">Command Deck</div>
                <div className="space-y-1">
                  {groupEntries(draft.commandDeckIds).map(([id, qty]) => {
                    const card = byId.get(id);
                    return (
                      <div
                        key={id}
                        onClick={() => setInspectedCardId(id)}
                        className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs hover:border-slate-600"
                      >
                        <div className="truncate pr-2">
                          <span className="font-mono text-[10px] text-slate-400">{id}</span>{' '}
                          <span className="font-medium text-white">{card?.name ?? id}</span>
                          {card && (
                            <span className="ml-1.5 text-[10px] text-amber-300/80">
                              ({card.points ?? 1}pt{card.isTrigger ? ' • TRIG' : ''})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-300">x{qty}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeOneCard(id, 'cmd');
                            }}
                            className="cursor-pointer rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-rose-300 hover:bg-rose-700 hover:text-white"
                          >
                            -
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {draft.commandDeckIds.length === 0 && (
                    <div className="text-[11px] text-slate-500">ยังไม่มีการ์ดใน Command Deck</div>
                  )}
                </div>
              </div>
            </div>

            {showJsonBox && (
              <div className="space-y-1.5 border-t border-slate-800 pt-2">
                <textarea
                  rows={5}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 font-mono text-[11px] text-slate-200"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(jsonText)}
                    className="cursor-pointer rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    คัดลอก JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleImportJson}
                    className="cursor-pointer rounded bg-cyan-700 px-2.5 py-1 text-xs text-white hover:bg-cyan-600"
                  >
                    นำเข้า JSON นี้
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={handleExportJson}
                className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                Export / Import JSON
              </button>
              <button
                type="button"
                disabled={!isValid}
                onClick={handleSave}
                className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
              >
                บันทึกและใช้เด็คนี้
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}