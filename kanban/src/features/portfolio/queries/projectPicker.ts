import type { BoardRecord } from '@/features/portfolio/types';

export function formatProjectPickerLabel(
    board: Pick<BoardRecord, 'title' | 'fileName' | 'data'> | undefined,
    allLabel: string
): string {
    if (!board) return allLabel;
    const projectName = board.title?.trim() || board.fileName?.trim() || '';
    if (!projectName) return allLabel;
    const productName = board.data?.extensions?.project?.productName?.trim() || '';
    return productName ? `${projectName} - ${productName}` : projectName;
}
