import { useEffect, useState } from 'react';
import type { BoardData } from '@/domain/types';
import { allSprintAnalytics, sprintStartWorkitemSteps, type sprintStartWorkitems } from '@/domain/sprintAnalytics';
import { sprintExecutionSteps, type sprintExecution } from '@/domain/sprintExecution';
import { sprintBurndownSteps, type SprintBurndown } from '@/domain/sprintBurndown';
import { withWorkflowReadCache } from '@/domain/workflow';
import { formatErrorMessage } from '@/domain/util';

type Base = { scopes: ReturnType<typeof sprintStartWorkitems>; analytics: ReturnType<typeof allSprintAnalytics>; execution: ReturnType<typeof sprintExecution> };
type Prepared = Base & { burndown: SprintBurndown };
type Preparation = { data: BoardData; selected: string; today: string } & (
    { status: 'loading'; progress: number; stage: 'data' | 'history' | 'metrics' | 'charts' } |
    { status: 'ready'; result: Prepared } | { status: 'error'; message: string });
type PreparationCacheEntry = { base?: Base; burndowns: Map<string, SprintBurndown> };

const EMPTY_BURNDOWN: SprintBurndown = { points: [], added: null, removed: null, contexts: new Map<number, BoardData>() };
const MAX_BURNDOWN_ENTRIES_PER_BOARD = 24;
/** Keyed by immutable BoardData so alternating views/tabs reuses prepared Sprint data without leaking old snapshots. */
const preparationCache = new WeakMap<BoardData, PreparationCacheEntry>();
const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => { setTimeout(resolve, 0); }));

function getCachedEntry(data: BoardData): PreparationCacheEntry {
    let entry = preparationCache.get(data);
    if (!entry) {
        entry = { burndowns: new Map() };
        preparationCache.set(data, entry);
    }
    return entry;
}

function getCachedPreparation(data: BoardData, selected: string, today: string): Prepared | null {
    const entry = preparationCache.get(data);
    if (!entry?.base) return null;
    if (!selected) return { ...entry.base, burndown: EMPTY_BURNDOWN };
    const burndown = entry.burndowns.get(`${selected}\u0000${today}`);
    return burndown ? { ...entry.base, burndown } : null;
}

/** Yield between replay chunks so navigation and real completed-stage progress can paint. */
export function useSprintPreparation(data: BoardData, selected: string, today: string) {
    const [attempt, setAttempt] = useState(0);
    const [state, setState] = useState<Preparation | null>(null);
    const cached = getCachedPreparation(data, selected, today);
    useEffect(() => {
        if (cached) return;
        let cancelled = false;
        const request = { data, selected, today };
        const update = (progress: number, stage: 'data' | 'history' | 'metrics' | 'charts') => {
            if (!cancelled) setState({ ...request, status: 'loading', progress, stage });
        };
        const run = async <T,>(steps: Generator<number, T>) => {
            let deadline = performance.now() + 8;
            let step = withWorkflowReadCache(() => steps.next());
            while (!step.done) {
                if (cancelled) { throw new Error('Cancelled'); }
                if (performance.now() >= deadline) { await paint(); deadline = performance.now() + 8; }
                step = withWorkflowReadCache(() => steps.next());
            }
            return step.value;
        };
        void (async () => {
            try {
                update(0, 'data');
                await paint();
                if (cancelled) return;
                const entry = getCachedEntry(data);
                let base = entry.base || null;
                if (!base) {
                    const scopes = await run(sprintStartWorkitemSteps(data, new Map((data.extensions.sprintResults?.closures || []).map(closure => [closure.sprintId, closure.closedAt]))));
                    update(25, 'metrics'); await paint();
                    if (cancelled) return;
                    const analytics = allSprintAnalytics(data, scopes);
                    update(50, 'history'); await paint();
                    if (cancelled) return;
                    const execution = await run(sprintExecutionSteps(data));
                    base = { scopes, analytics, execution };
                    if (cancelled) return;
                }
                update(75, 'charts'); await paint();
                if (cancelled) return;
                const burndownKey = `${selected}\u0000${today}`;
                let burndown = EMPTY_BURNDOWN;
                let computedBurndown = false;
                if (selected) {
                    const cachedBurndown = entry.burndowns.get(burndownKey);
                    if (cachedBurndown) {
                        burndown = cachedBurndown;
                    } else {
                        burndown = await run(sprintBurndownSteps(data, selected, today));
                        if (cancelled) return;
                        computedBurndown = true;
                    }
                }
                update(100, 'charts'); await paint();
                if (!cancelled) {
                    if (!entry.base) entry.base = base;
                    if (computedBurndown) {
                        if (entry.burndowns.size >= MAX_BURNDOWN_ENTRIES_PER_BOARD) entry.burndowns.clear();
                        entry.burndowns.set(burndownKey, burndown);
                    }
                    setState({ ...request, status: 'ready', result: { ...base, burndown } });
                }
            } catch (error) {
                if (!cancelled) setState({ ...request, status: 'error', message: formatErrorMessage(error) });
            }
        })();
        return () => { cancelled = true; };
    }, [cached, data, selected, today, attempt]);
    const current: Preparation | null = cached
        ? { data, selected, today, status: 'ready', result: cached }
        : (state?.data === data && state.selected === selected && state.today === today ? state : null);
    return {
        state: current,
        retry: () => {
            preparationCache.delete(data);
            setAttempt(value => value + 1);
        }
    };
}
