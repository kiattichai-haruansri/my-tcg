import { useEffect, useState } from 'react';
import type { GameState } from '../../../shared/types';
import { TUTORIAL_STEPS, type TutorialActionKind } from './script';

export function useTutorialRunner(
  enabled: boolean,
  resetKey: string | null,
  gameState: GameState | null,
  myId: 'P1' | 'P2' = 'P1'
) {
  const [stepIndex, setStepIndex] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setStepIndex(0);
    setNotice(null);
  }, [enabled, resetKey]);

  const step = enabled ? TUTORIAL_STEPS[Math.min(stepIndex, TUTORIAL_STEPS.length - 1)] : null;
  const isCompleted = enabled && stepIndex >= TUTORIAL_STEPS.length;
  const isLockedByAction = Boolean(
    enabled && step && !isCompleted && step.expect && step.expect !== 'TRIGGER_ACK'
  );

  const canPerform = (kind: TutorialActionKind): boolean => {
    if (!enabled || !step || isCompleted) return true;

    // อนุญาตให้ END_TURN ผ่านได้แม้ activePlayerId เพิ่งเปลี่ยนจาก auto-end / Trigger
    if (kind === 'END_TURN' && step.expect === 'END_TURN') {
      setNotice(null);
      return true;
    }

    if (step.requireTurn && gameState?.activePlayerId !== step.requireTurn) {
      setNotice(`รอ ${step.requireTurn} เล่นให้เสร็จก่อน (ตอนนี้ตา ${gameState?.activePlayerId})`);
      return false;
    }
    if (gameState?.activePlayerId !== myId) {
      setNotice('ตอนนี้ไม่ใช่เทิร์นของคุณ');
      return false;
    }
    if (step.freePlay) {
      setNotice(null);
      return true;
    }
    if (!step.expect) {
      setNotice('กด "ถัดไป" ในกล่อง Tutorial เพื่อไปต่อ');
      return false;
    }
    if (step.expect !== kind) {
      setNotice(`ขั้นนี้ต้องทำ: ${step.title}`);
      return false;
    }
    setNotice(null);
    return true;
  };

  const completeAction = (kind: TutorialActionKind) => {
    if (!enabled || !step || isCompleted) return;
    if (step.expect === kind) {
      setNotice(null);
      setStepIndex((i) => Math.min(TUTORIAL_STEPS.length, i + 1));
    }
  };

  const nextStep = () => {
    if (!step || isCompleted) return;
    if (step.expect && step.expect !== 'TRIGGER_ACK' && !step.freePlay) {
      setNotice(`ทำ "${step.title}" ในเกมให้เสร็จก่อน หรือกด "ข้ามขั้น" หากการ์ดไม่เอื้อ`);
      return;
    }
    setNotice(null);
    setStepIndex((i) => Math.min(TUTORIAL_STEPS.length, i + 1));
  };

  const skipStep = () => {
    setNotice(null);
    setStepIndex((i) => Math.min(TUTORIAL_STEPS.length, i + 1));
  };

  const prevStep = () => {
    setNotice(null);
    setStepIndex((i) => Math.max(0, i - 1));
  };

  return {
    step,
    stepIndex,
    totalSteps: TUTORIAL_STEPS.length,
    isCompleted,
    isLockedByAction,
    notice,
    canPerform,
    completeAction,
    nextStep,
    skipStep,
    prevStep,
  };
}