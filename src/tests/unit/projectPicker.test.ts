import { fromPartial } from '@total-typescript/shoehorn';
import { describe, expect, it } from 'vitest';
import { createEmptyProjectData } from '../../src/domain/board';
import { formatProjectPickerLabel } from '../../src/features/portfolio/queries/projectPicker';
import type { BoardRecord } from '../../src/features/portfolio/types';

function makeBoard(title: string, options: { fileName?: string; productName?: string; omitProjectExtension?: boolean } = {}): BoardRecord {
    const data = createEmptyProjectData(title);
    if (options.omitProjectExtension) {
        delete data.extensions.project;
    } else if (options.productName !== undefined) {
        data.extensions.project!.productName = options.productName;
    }
    return fromPartial<BoardRecord>({
        id: 'b1',
        title,
        fileName: options.fileName ?? 'project.board.json',
        data
    });
}

describe('formatProjectPickerLabel', () => {
    it('returns the All label when no individual project is selected', () => {
        expect(formatProjectPickerLabel(undefined, 'All')).toBe('All');
        expect(formatProjectPickerLabel(undefined, 'Todos')).toBe('Todos');
    });

    it('formats product and project names when the project has a product', () => {
        expect(formatProjectPickerLabel(makeBoard('Checkout', { productName: 'E-Commerce' }), 'All')).toBe('E-Commerce - Checkout');
        expect(formatProjectPickerLabel(makeBoard('  Checkout  ', { productName: '  E-Commerce  ' }), 'Todos')).toBe('E-Commerce - Checkout');
    });

    it('returns only the project name when the product name is missing or blank', () => {
        expect(formatProjectPickerLabel(makeBoard('Checkout'), 'All')).toBe('Checkout');
        expect(formatProjectPickerLabel(makeBoard('Checkout', { productName: '' }), 'All')).toBe('Checkout');
        expect(formatProjectPickerLabel(makeBoard('Checkout', { productName: '   ' }), 'All')).toBe('Checkout');
        expect(formatProjectPickerLabel(makeBoard('Checkout', { omitProjectExtension: true }), 'All')).toBe('Checkout');
    });

    it('falls back to fileName when title is blank and still prepends product when present', () => {
        expect(formatProjectPickerLabel(makeBoard('', { fileName: 'checkout.board.json', productName: 'E-Commerce' }), 'All')).toBe('E-Commerce - checkout.board.json');
        expect(formatProjectPickerLabel(makeBoard('   ', { fileName: 'checkout.board.json' }), 'All')).toBe('checkout.board.json');
        expect(formatProjectPickerLabel(makeBoard('', { fileName: '   ', productName: 'E-Commerce' }), 'All')).toBe('All');
    });
});
