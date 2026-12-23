import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastItem = { id: number; text: string };

export function useLogToasts(logs: string[] | undefined) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const lastLogCountRef = useRef(0);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const clearToasts = useCallback(() => {
    for (const timer of toastTimersRef.current) clearTimeout(timer);
    toastTimersRef.current.clear();
    setToasts([]);
  }, []);

  const scheduleToast = useCallback((text: string, delayMs = 0, durationMs = 2400) => {
    const id = ++toastIdRef.current;
    const showTimer = setTimeout(() => {
      toastTimersRef.current.delete(showTimer);
      setToasts((prev) => [...prev.slice(-2), { id, text }]);

      const hideTimer = setTimeout(() => {
        toastTimersRef.current.delete(hideTimer);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      toastTimersRef.current.add(hideTimer);
    }, delayMs);
    toastTimersRef.current.add(showTimer);
  }, []);

  const resetLogCursor = useCallback(() => {
    lastLogCountRef.current = 0;
    clearToasts();
  }, [clearToasts]);

  useEffect(() => () => clearToasts(), [clearToasts]);

  useEffect(() => {
    const list = logs ?? [];
    if (list.length === 0 || list.length < lastLogCountRef.current) {
      lastLogCountRef.current = list.length;
      clearToasts();
      return;
    }

    if (lastLogCountRef.current === 0) {
      lastLogCountRef.current = list.length;
      return;
    }

    if (list.length > lastLogCountRef.current) {
      const newLogs = list.slice(lastLogCountRef.current);
      lastLogCountRef.current = list.length;
      newLogs.forEach((text, index) => scheduleToast(text, index * 550, 2200));
    }
  }, [logs, clearToasts, scheduleToast]);

  return { toasts, scheduleToast, clearToasts, resetLogCursor };
}