import { projectNameKey } from '@/domain/projectData';
import type { ProjectMember } from '@/domain/types';
import type { BoardRecord } from '@/features/portfolio/types';

export type ProjectIdentityBinding =
    | { kind: 'member'; memberId: string }
    | { kind: 'reader' };

export type ProjectIdentityMap = Record<string, ProjectIdentityBinding>;

export type IdentityPrompt =
    | {
        kind: 'initial';
        boards: readonly BoardRecord[];
        memberNames: string[];
        canCreate: boolean;
        canConsultOnly: boolean;
    }
    | {
        kind: 'missingMember';
        board: BoardRecord;
        activeUserName: string;
    };

function boardMembers(board: BoardRecord): readonly ProjectMember[] {
    return board.data.extensions.project?.members || [];
}

function findMemberByName(members: readonly ProjectMember[], name: string): ProjectMember | undefined {
    const key = projectNameKey(name);
    if (!key) return undefined;
    return members.find((member) => projectNameKey(member.name) === key);
}

// Suggestions never participate in automatic matching. Only offer a single,
// unambiguous spelling or a longer form with the same complete leading words.
export function suggestedProjectMember(members: readonly ProjectMember[], name: string): ProjectMember | undefined {
    const key = (value: string) => projectNameKey(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ');
    const active = key(name);
    if (!active) return undefined;
    const candidates = members.filter((member) => {
        const local = key(member.name);
        return local === active || local.startsWith(`${active} `) || active.startsWith(`${local} `);
    });
    return candidates.length === 1 ? candidates[0] : undefined;
}

function sameBinding(left: ProjectIdentityBinding | undefined, right: ProjectIdentityBinding | undefined): boolean {
    if (left === right) return true;
    if (!left || !right || left.kind !== right.kind) return false;
    return left.kind === 'reader' || (right.kind === 'member' && left.memberId === right.memberId);
}

export function isProjectReaderBinding(bindings: Readonly<ProjectIdentityMap> | undefined, boardId: string): boolean {
    return bindings?.[boardId]?.kind === 'reader';
}

export function isBoardWritableForIdentity(
    board: { id: string; handle?: unknown } | null | undefined,
    bindings: Readonly<ProjectIdentityMap> | undefined
): boolean {
    return Boolean(board && board.handle && !isProjectReaderBinding(bindings, board.id));
}

export function resolveProjectActor(
    boards: readonly BoardRecord[],
    bindings: Readonly<ProjectIdentityMap> | undefined,
    boardId: string
): { id: string; name: string } | undefined {
    const binding = bindings?.[boardId];
    if (binding?.kind !== 'member') return undefined;
    const board = boards.find((record) => record.id === boardId);
    if (!board) return undefined;
    return boardMembers(board).find((member) => member.id === binding.memberId);
}

export function hasValidProjectBinding(board: BoardRecord, bindings: Readonly<ProjectIdentityMap> | undefined): boolean {
    const binding = bindings?.[board.id];
    if (!binding) return false;
    if (binding.kind === 'reader') return true;
    return boardMembers(board).some((member) => member.id === binding.memberId);
}

export function collectWorkspaceMemberNames(
    boards: readonly BoardRecord[],
    activeUserName?: string | null,
    { sort = false }: { sort?: boolean } = {}
): string[] {
    const byKey = new Map<string, string>();
    for (const board of boards) {
        for (const member of boardMembers(board)) {
            const name = member.name.trim();
            const key = projectNameKey(name);
            if (key && !byKey.has(key)) byKey.set(key, name);
        }
    }
    const active = activeUserName?.trim() || '';
    if (active) {
        const key = projectNameKey(active);
        if (key && !byKey.has(key)) byKey.set(key, active);
    }
    const names = [...byKey.values()];
    return sort ? names.sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' })) : names;
}

export function userInitials(name: string): string {
    const parts = name.trim().split(/\s+/u).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toLocaleUpperCase();
    return `${Array.from(parts[0])[0] || ''}${Array.from(parts[parts.length - 1])[0] || ''}`.toLocaleUpperCase();
}

/**
 * Reconciles per-project bindings against the loaded projects and the session's
 * Active User. Returns the original object when nothing changes.
 */
export function reconcileProjectIdentities(
    boards: readonly BoardRecord[],
    activeUserName: string | null,
    current: Readonly<ProjectIdentityMap>
): ProjectIdentityMap {
    const next: ProjectIdentityMap = {};
    const active = activeUserName?.trim() || null;

    for (const board of boards) {
        const members = boardMembers(board);
        const existing = current[board.id];

        if (existing?.kind === 'member' && members.some((member) => member.id === existing.memberId)) {
            next[board.id] = existing;
            continue;
        }
        if (existing?.kind === 'reader') {
            if (!board.handle && active) {
                const match = findMemberByName(members, active);
                if (match) {
                    next[board.id] = { kind: 'member', memberId: match.id };
                    continue;
                }
            }
            next[board.id] = existing;
            continue;
        }

        if (active) {
            const match = findMemberByName(members, active);
            if (match) {
                next[board.id] = { kind: 'member', memberId: match.id };
            } else if (!board.handle) {
                next[board.id] = { kind: 'reader' };
            }
        } else if (!board.handle && members.length === 0) {
            next[board.id] = { kind: 'reader' };
        }
    }

    const currentKeys = Object.keys(current);
    const nextKeys = Object.keys(next);
    if (currentKeys.length === nextKeys.length && nextKeys.every((key) => sameBinding(current[key], next[key]))) {
        return current as ProjectIdentityMap;
    }
    return next;
}

export function getIdentityPrompt(
    boards: readonly BoardRecord[],
    activeUserName: string | null,
    bindings: Readonly<ProjectIdentityMap>
): IdentityPrompt | null {
    const unbound = boards.filter((board) => !hasValidProjectBinding(board, bindings));
    if (unbound.length === 0) return null;
    const active = activeUserName?.trim() || null;
    if (!active) {
        const canCreate = unbound.some((board) => Boolean(board.handle));
        return {
            kind: 'initial',
            boards: unbound,
            memberNames: collectWorkspaceMemberNames(boards),
            canCreate,
            canConsultOnly: !canCreate
        };
    }
    return {
        kind: 'missingMember',
        board: unbound[0],
        activeUserName: active
    };
}
