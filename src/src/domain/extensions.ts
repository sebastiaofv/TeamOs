import type { BoardExtensions, LooseBoardData } from './types';

export function getBoardExtensionsObject(boardData: LooseBoardData, options: { create: true }): BoardExtensions;
export function getBoardExtensionsObject(boardData: LooseBoardData | null | undefined, options?: { create?: boolean }): BoardExtensions | null;
export function getBoardExtensionsObject(boardData: LooseBoardData | null | undefined, options: { create?: boolean } = {}): BoardExtensions | null {
    const create = Boolean(options.create);
    if (!boardData || typeof boardData !== 'object') return null;
    if (!boardData.extensions || typeof boardData.extensions !== 'object' || Array.isArray(boardData.extensions)) {
        if (!create) return null;
        boardData.extensions = {};
    }
    return boardData.extensions;
}
