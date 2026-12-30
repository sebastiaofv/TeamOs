import { WorkspaceIcon, type WorkspaceIconName } from '@/shared/ui/WorkspaceIcon';
import { WORKITEM_TYPES } from '@/domain/workitems';
// The command palette dialog (⌘K / Ctrl+K, "/", or the toolbar search box).
// Results come from buildPaletteModel; running an item goes through
// runPaletteAction with the app's own commands, so undo, saving and
// read-only projects behave as everywhere else.

import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useShallow } from 'zustand/react/shallow';
import type { CommandPaletteProps } from '@/features/portfolio/types';
import { todayLocalIsoDate } from '@/domain/util';
import { useAppStore } from '@/features/portfolio/state/store';
import { getSelectedPortfolioTimelineView } from '../queries/portfolioTimelineViews';
import { buildPortfolioRowsFromBoardData } from '../queries/portfolioRowViews';
import { closeDialog } from '@/app/overlays/dialogs';
import { getActivePortfolioSearch } from '@/features/portfolio/commands/portfolioControls';
import { useReturnFocus } from '@/shared/ui/dialogs/useReturnFocus';
import { formatPlannerDateLabel, useI18n } from '@/shared/i18n';
import { buildPaletteModel, type PaletteFrame, type PaletteIcon, type PaletteItem } from './paletteModel';
import { keepsDocsOpen, runPaletteAction } from './paletteActions';
import { closeDocs } from '@/app/docs/docsMode';
import { loadRecentPaletteItems, rememberPaletteItem } from './recentItems';

const ICONS: Record<PaletteIcon, WorkspaceIconName> = {
    task: 'task', project: 'folder', roadmap: 'roadmap', command: 'command', filter: 'filters', create: 'plus', open: 'external', move: 'arrowRight',
    assign: 'assign', priority: 'priority', plan: 'planner', edit: 'edit', archive: 'archive', person: 'user', time: 'clock'
};

function Highlighted({ text, ranges }: { text: string; ranges: [number, number][] }) {
    if (!ranges.length) return <>{text}</>;
    const parts: ReactNode[] = [];
    let cursor = 0;
    ranges.forEach(([start, end], index) => {
        if (start > cursor) parts.push(text.slice(cursor, start));
        parts.push(<mark key={index}>{text.slice(start, end)}</mark>);
        cursor = end;
    });
    parts.push(text.slice(cursor));
    return <>{parts}</>;
}

function ItemIcon({ item }: { item: PaletteItem }) {
    if (item.checked !== undefined) return <span className="palette-item-icon" aria-hidden="true">{item.checked && <WorkspaceIcon name="check" />}</span>;
    return (
        <span className="palette-item-icon" aria-hidden="true" style={item.color ? { color: item.color } : undefined}>
            <WorkspaceIcon name={ICONS[item.icon]} />
        </span>
    );
}

const sameFrame = (a: PaletteFrame | undefined, b: PaletteFrame) => Boolean(a)
    && a!.kind === b.kind && a!.boardId === b.boardId && a!.taskId === b.taskId
    && (a!.kind !== 'step' || (b.kind === 'step' && a!.step === b.step));

function PaletteBody({ contextTask, initialQuery }: { contextTask: CommandPaletteProps['contextTask']; initialQuery: string }) {
    const { t, language, toggleLanguage } = useI18n();
    const state = useAppStore(useShallow((s) => ({
        preview: s.portfolioTimelineView?.isPreview ? getSelectedPortfolioTimelineView(s)?.projectedBoard : null,
        boards: s.portfolioBoards,
        projectIdentityByBoardId: s.projectIdentityByBoardId,
        rows: s.portfolioTasks,
        selectedBoardId: s.selectedPortfolioBoardId,
        tableView: s.selectedPortfolioViewMode === 'table',
        boardSearch: getActivePortfolioSearch(s)
    })));
    const [query, setQuery] = useState(initialQuery);
    const [stack, setStack] = useState<PaletteFrame[]>([]);
    const [active, setActive] = useState(0);
    const [recent] = useState(() => loadRecentPaletteItems());
    const inputRef = useRef<HTMLInputElement>(null);
    const now = new Date();

    const selected = state.boards.find(board => board.id === state.selectedBoardId);
    const historical = state.preview && selected ? {
        boards: [{ ...selected, data: state.preview, title: state.preview.board.settings.title, handle: null }],
        rows: buildPortfolioRowsFromBoardData(useAppStore.getState(), selected, state.preview, { historical: true, canMutate: false })
    } : {};
    const model = buildPaletteModel({
        ...state,
        ...historical,
        query,
        stack,
        contextTask,
        recent,
        today: todayLocalIsoDate(),
        nowMinutes: now.getHours() * 60 + now.getMinutes(),
        t,
        language
    });
    const items = model.sections.flatMap((section) => section.items);
    const activeIndex = Math.min(active, Math.max(0, items.length - 1));

    const changeQuery = (value: string) => {
        setQuery(value);
        setActive(0);
    };

    const drill = (item: PaletteItem | undefined) => {
        if (!item?.drill) return false;
        setStack((current) => [...current, item.drill!]);
        changeQuery('');
        return true;
    };

    const run = (item: PaletteItem | undefined) => {
        if (!item) return;
        const { action } = item;
        if (action.type === 'push') {
            setStack((current) => {
                const frames = sameFrame(current[current.length - 1], action.frames[0]) ? action.frames.slice(1) : action.frames;
                return [...current, ...frames];
            });
            changeQuery('');
            inputRef.current?.focus();
            return;
        }
        if (action.type === 'setQuery') {
            changeQuery(action.query);
            inputRef.current?.focus();
            return;
        }
        if (item.recentKey) rememberPaletteItem(item.recentKey);
        closeDialog('commandPalette');
        if (!keepsDocsOpen(action)) closeDocs();
        void runPaletteAction(action, { toggleLanguage });
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!items.length) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive((activeIndex + step + items.length) % items.length);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            run(items[activeIndex]);
        } else if (event.key === 'Tab' || (event.key === 'ArrowRight' && input.selectionStart === input.value.length)) {
            if (drill(items[activeIndex])) event.preventDefault();
        } else if (event.key === 'Backspace' && !input.value && stack.length) {
            event.preventDefault();
            setStack((current) => current.slice(0, -1));
            setActive(0);
        }
    };

    let itemIndex = -1;
    const activeId = items.length ? `palette-item-${activeIndex}` : undefined;
    return (
        <>
            {model.breadcrumbs.length > 0 && (
                <div className="palette-crumbs">
                    {model.breadcrumbs.map((crumb, index) => <span className="palette-crumb" key={index}>{crumb}</span>)}
                </div>
            )}
            <div className="palette-input-row">
                <WorkspaceIcon name="search" className="palette-input-icon" />
                <input
                    ref={inputRef}
                    id="commandPaletteInput"
                    className="palette-input"
                    role="combobox"
                    aria-expanded="true"
                    aria-controls="commandPaletteResults"
                    aria-activedescendant={activeId}
                    aria-autocomplete="list"
                    aria-label={t('palette.title')}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={t('palette.placeholder')}
                    value={query}
                    onChange={(event) => changeQuery(event.target.value)}
                    onKeyDown={onKeyDown}
                />
            </div>
            <div className="palette-results" id="commandPaletteResults" role="listbox" aria-label={t('palette.title')}>
                {model.preview && (
                    <div className="palette-preview" aria-live="polite">
                        <div className="palette-preview-title">{model.preview.title || <span className="palette-muted">{t('palette.previewEmpty')}</span>}</div>
                        <label>{t('workitems.type')} <select aria-label={t('workitems.type')} value={model.preview.type || 'task'} onChange={(event) => changeQuery(query.replace(/\s+type:(epic|story|task|bug)\b/gi, '') + ` type:${event.target.value}`)}>{WORKITEM_TYPES.map((type) => <option key={type} value={type}>{t(`workitems.type.${type}`)}</option>)}</select></label>
                        <div className="palette-preview-fields">
                            {model.preview.projectTitle && <span className="palette-chip strong">{t('palette.inProject', { project: model.preview.projectTitle })}</span>}
                            <span className="palette-chip">{t('board.backlog')}</span>
                            {model.preview.assignees.map((name) => <span className="palette-chip strong" key={name}>@{name}</span>)}
                            {model.preview.priority && <span className="palette-chip strong">!{t(`toolbar.${model.preview.priority}`)}</span>}
                            {model.preview.effort && <span className="palette-chip strong">~{model.preview.effort}</span>}
                            {model.preview.tags.map((tag) => <span className="palette-chip strong" key={tag}>#{tag}</span>)}
                            {model.preview.dueDate && <span className="palette-chip strong">{t('palette.dueOn', { date: formatPlannerDateLabel(language, model.preview.dueDate, 'medium') })}</span>}
                            {model.preview.warnings.map((warning) => (
                                <span className="palette-chip warn" key={`${warning.kind}:${warning.value}`}>
                                    {t(warning.kind === 'newPerson' ? 'palette.warnNewPerson' : warning.kind === 'unknownTag' ? 'palette.warnTag' : warning.kind === 'unknownProject' ? 'palette.warnProject' : 'palette.warnDate', { value: warning.value })}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
                {model.sections.map((section) => section.items.length > 0 && (
                    <Fragment key={section.id}>
                        <div className="palette-section" role="presentation">{section.title}</div>
                        {section.items.map((item) => {
                            itemIndex += 1;
                            const index = itemIndex;
                            return (
                                <div
                                    key={item.key}
                                    id={`palette-item-${index}`}
                                    className={`palette-item${index === activeIndex ? ' active' : ''}`}
                                    role="option"
                                    aria-selected={index === activeIndex}
                                    data-palette-key={item.key}
                                    onMouseMove={() => { if (index !== activeIndex) setActive(index); }}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => run(item)}
                                >
                                    <ItemIcon item={item} />
                                    <span className="palette-item-label">
                                        <Highlighted text={item.label} ranges={item.ranges} />
                                        {item.detail && <span className="palette-item-detail">{item.detail}</span>}
                                    </span>
                                    {item.hint && (
                                        <span className="palette-item-hint">
                                            {item.hint.map((key) => <kbd key={key}>{key}</kbd>)}
                                        </span>
                                    )}
                                </div>
                            );
                        })}
                    </Fragment>
                ))}
            </div>
            <div className="palette-footer">
                <span className="palette-keyboard-hint"><kbd>↑</kbd><kbd>↓</kbd> {t('palette.hintMove')}</span>
                <span className="palette-keyboard-hint"><kbd>Enter</kbd> {t('palette.hintRun')}</span>
                <span className="palette-keyboard-hint"><kbd>Tab</kbd> {t('palette.hintActions')}</span>
                <span className="palette-keyboard-hint"><kbd>⌫</kbd> {t('palette.hintBack')}</span>
                <span className="palette-keyboard-hint"><kbd>Esc</kbd> {t('palette.hintClose')}</span>
                <span className="palette-touch-hint">{t('palette.touchHint')}</span>
                <span className="palette-footer-tip">{t('palette.hintCreate')}</span>
            </div>
        </>
    );
}

export function CommandPalette() {
    const open = useAppStore((s) => s.activeDialog === 'commandPalette');
    const props = useAppStore((s) => (s.activeDialog === 'commandPalette' ? s.dialogProps as CommandPaletteProps | null : null));
    // Radix focuses the first focusable element: the search input.
    const returnFocus = useReturnFocus();
    const { t } = useI18n();
    return (
        <Dialog.Root open={open} onOpenChange={(next) => { if (!next) closeDialog('commandPalette'); }}>
            <Dialog.Portal>
                <Dialog.Overlay className="palette-overlay" id="commandPaletteOverlay">
                    <Dialog.Content className="palette" id="commandPalette" aria-describedby={undefined} {...returnFocus}>
                        <Dialog.Title className="sr-only">{t('palette.title')}</Dialog.Title>
                        {open && <PaletteBody contextTask={props?.contextTask || null} initialQuery={props?.initialQuery || ''} />}
                    </Dialog.Content>
                </Dialog.Overlay>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
