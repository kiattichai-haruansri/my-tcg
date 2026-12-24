import { useEffect, useRef, useState } from 'react';

interface TriggerBannerProps {
  logs: string[];
  durationMs?: number;
}

export function TriggerBanner({ logs, durationMs = 1500 }: TriggerBannerProps) {
  const prevLenRef = useRef<number>(logs.length);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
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

    if (timerRef.current) clearTimeout(timerRef.current);
    if (showTimerRef.current) clearTimeout(showTimerRef.current);

    setMessage(triggerLog);
    setVisible(false);

    showTimerRef.current = setTimeout(() => {
      setVisible(true);
    }, 20);

    timerRef.current = setTimeout(() => {
      setVisible(false);
      timerRef.current = setTimeout(() => {
        setMessage(null);
        timerRef.current = null;
      }, 250);
    }, durationMs);
  }, [logs, durationMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (showTimerRef.current) clearTimeout(showTimerRef.current);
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
        <div className="text-xs font-extrabold tracking-[0.25em] text-amber-400">
          TRIGGER ACTIVATED
        </div>
        <div className="mt-1.5 text-base font-bold text-white">
          {message}
        </div>
      </div>
    </div>
  );
}