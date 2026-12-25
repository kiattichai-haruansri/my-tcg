import { useEffect, useRef, useState } from 'react';

interface TriggerBannerProps {
  logs: string[];
  durationMs?: number;
}

type TriggerKind = 'START_TURN' | 'MID_TURN' | 'CLEAR_BOARD';

function classifyTrigger(line: string): {
  kind: TriggerKind;
  badge: string;
  subtext: string;
} {
  if (/ล้าง Command|CMD_TRIG_02/i.test(line)) {
    return {
      kind: 'CLEAR_BOARD',
      badge: 'TRIGGER · WIPE COMMANDS',
      subtext: 'ถอด Command ฝั่งตรงข้ามทั้งหมด แล้วจบเทิร์นตามจังหวะที่กำหนด',
    };
  }
  if (/เริ่มเทิร์น|เปิดได้ Trigger ตอนเริ่มเทิร์น/i.test(line)) {
    return {
      kind: 'START_TURN',
      badge: 'TRIGGER · START OF TURN',
      subtext: 'ได้แต้มทันที • รันครบทุกช่องก่อนแล้วค่อยตัดจบเทิร์น',
    };
  }
  return {
    kind: 'MID_TURN',
    badge: 'TRIGGER ACTIVATED',
    subtext: 'ได้แต้มทันที • หลุดลง Command Drop และตัดจบเทิร์น',
  };
}

export function TriggerBanner({ logs, durationMs = 1500 }: TriggerBannerProps) {
  const prevLenRef = useRef<number>(logs.length);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [message, setMessage] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ badge: string; subtext: string }>({
    badge: 'TRIGGER ACTIVATED',
    subtext: 'ได้แต้มทันที • ตัดจบเทิร์น',
  });
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const prevLen = prevLenRef.current;
    prevLenRef.current = logs.length;

    if (logs.length <= prevLen) return;

    const newLogs = logs.slice(prevLen);
    const triggerLog = [...newLogs]
      .reverse()
      .find((line) => /trigger|ทริกเกอร์/i.test(line));

    if (!triggerLog) return;

    if (showTimerRef.current) clearTimeout(showTimerRef.current);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    if (cleanupTimerRef.current) clearTimeout(cleanupTimerRef.current);

    setMessage(triggerLog);
    setMeta(classifyTrigger(triggerLog));
    setVisible(false);

    showTimerRef.current = setTimeout(() => {
      setVisible(true);
    }, 20);

    hideTimerRef.current = setTimeout(() => {
      setVisible(false);
      cleanupTimerRef.current = setTimeout(() => {
        setMessage(null);
        cleanupTimerRef.current = null;
      }, 250);
    }, durationMs);
  }, [logs, durationMs]);

  useEffect(() => {
    return () => {
      if (showTimerRef.current) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (cleanupTimerRef.current) clearTimeout(cleanupTimerRef.current);
    };
  }, []);

  if (!message) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center px-4">
      <div
        className={`w-full max-w-md rounded-2xl border-2 border-amber-400/90 bg-slate-950/90 px-6 py-4 text-center shadow-[0_0_40px_rgba(251,191,36,0.45)] backdrop-blur-sm transition-all duration-200 ease-out ${
          visible
            ? 'translate-y-0 scale-100 opacity-100'
            : 'translate-y-2 scale-90 opacity-0'
        }`}
      >
        <div className="text-xs font-extrabold tracking-[0.22em] text-amber-400">
          {meta.badge}
        </div>
        <div className="mt-1.5 text-base font-bold text-white">
          {message}
        </div>
        <div className="mt-1.5 text-[11px] text-amber-200/85">
          {meta.subtext}
        </div>
      </div>
    </div>
  );
}