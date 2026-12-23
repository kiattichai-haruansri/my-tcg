import type { GameState, PendingAnswer } from '../../shared/types';
import { runtime } from '../runtime';
import { removeHandCardById } from './deck';

export interface PendingCostJob {
    playerId: string;
    instanceId: string;
    slotIndex?: number;
    cost: number;
}

export function resolveCostJob(
    state: GameState,
    pendingId: string,
    playerId: string,
    answer: PendingAnswer,
    onExecutePlayCard: (
        state: GameState,
        playerId: string,
        instanceId: string,
        slotIndex?: number
    ) => void
): boolean {
    const job = runtime(state).costJobs.get(pendingId);
    if (!job) return false;

    runtime(state).costJobs.delete(pendingId);
    state.pendingAction = null;

    if (answer.skip) {
        state.logs.push(`[${playerId}] ยกเลิกการจ่าย Cost`);
        return true;
    }

    const player = state.players[playerId];
    const selectedIds = Array.from(new Set(answer.cardInstanceIds ?? [])).filter(
        (id) => id !== job.instanceId
    );
    if (!player || selectedIds.length !== job.cost) {
        state.logs.push(`[${playerId}] จำนวนการ์ดที่เลือกทิ้งไม่ตรงกับ Cost (${job.cost} ใบ)`);
        return true;
    }

    const discardedNames: string[] = [];
    for (const id of selectedIds) {
        const removed = removeHandCardById(player, id);
        if (removed) {
            player.discard.push(removed);
            discardedNames.push(removed.card.name);
        }
    }

    if (discardedNames.length < job.cost) {
        state.logs.push(`[${playerId}] การ์ดที่เลือกไม่ถูกต้อง ยกเลิกการลง`);
        return true;
    }

    state.logs.push(`[${playerId}] จ่าย Cost ทิ้งมือ ${discardedNames.join(', ')}`);
    onExecutePlayCard(state, playerId, job.instanceId, job.slotIndex);
    return true;
}