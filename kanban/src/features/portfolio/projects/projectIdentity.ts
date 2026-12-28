import { projectNameKey } from '@/domain/projectData';
import { useAppStore } from '@/features/portfolio/state/store';
import { isBoardWritableForIdentity, resolveProjectActor } from './projectIdentityModel';

export function useProjectIdentityRevision() {
    return useAppStore((state) => state.projectIdentityByBoardId);
}

export function projectActor(boardId: string) {
    const state = useAppStore.getState();
    return resolveProjectActor(state.portfolioBoards, state.projectIdentityByBoardId, boardId);
}

export function selectProjectMember(boardId: string, memberId: string) {
    useAppStore.setState((state) => ({
        projectIdentityByBoardId: { ...state.projectIdentityByBoardId, [boardId]: { kind: 'member', memberId } }
    }));
}

export function selectProjectsAsReader(boardIds: readonly string[]) {
    useAppStore.setState((state) => {
        const next = { ...state.projectIdentityByBoardId };
        for (const boardId of boardIds) next[boardId] = { kind: 'reader' };
        return { projectIdentityByBoardId: next };
    });
}

export function switchActiveUser(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    // Drop local aliases and reader choices before resolving the new name.
    useAppStore.setState({ activeUserName: trimmed, projectIdentityByBoardId: {} });
}

export async function setSessionName(name: string, addMember: (boardId: string, name: string) => Promise<string | null>) {
    const trimmed = name.trim();
    if (!trimmed) return false;
    const state = useAppStore.getState();
    const writable = state.portfolioBoards.filter((board) => board.handle);
    if (writable.length === 1 && isBoardWritableForIdentity(writable[0], state.projectIdentityByBoardId)) {
        const target = writable[0];
        const existing = target.data.extensions.project?.members.find((member) => projectNameKey(member.name) === projectNameKey(trimmed));
        if (!existing && !await addMember(target.id, trimmed)) return false;
        switchActiveUser(existing?.name || trimmed);
    } else {
        switchActiveUser(trimmed);
    }
    return true;
}

export function requestProjectIdentityResolution(boardId: string) {
    useAppStore.setState((state) => {
        if (state.projectIdentityByBoardId[boardId]?.kind !== 'reader') return state;
        const next = { ...state.projectIdentityByBoardId };
        delete next[boardId];
        return { projectIdentityByBoardId: next };
    });
}
