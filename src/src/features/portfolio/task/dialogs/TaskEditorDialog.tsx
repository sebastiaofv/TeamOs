import { WorkspaceIcon } from '@/shared/ui/WorkspaceIcon';
import { SaveButton } from '@/features/portfolio/projects/ProjectSaveStatus';
import { DateInput } from '@/shared/ui/DateInput';
import { STORY_POINT_OPTIONS } from '@/domain/sprintResults';
import { workitemLabel } from '@/domain/taskIdentity';
import { WorkitemTypeBadge } from '../WorkitemTypeBadge';
import { WORKITEM_TYPES, validParent } from '@/domain/workitems';
import { useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { TaskEditorFields, TaskEditorViewModel } from '@/features/portfolio/types';
import { useAppStore } from '@/features/portfolio/state/store';
import { portfolioActions } from '@/features/portfolio/commands/portfolioCommands';
import type { TaskFocusField } from '@/features/portfolio/commands/taskCommands';
import { buildTaskDraft } from '@/domain/taskDraft';
import { areSerializableValuesEqual } from '@/domain/serializable';
import { removeTaskParticipant, setTaskResponsible } from '@/domain/taskAssignments';
import { useReturnFocus } from '@/shared/ui/dialogs/useReturnFocus';
import { keepOpenOnUndoToast } from '@/shared/ui/dialogs/keepOpenOnUndoToast';
import { escapeAnswersAppMessage } from '@/shared/ui/dialogs/escapeAnswersAppMessage';
import { useUnsavedDraftGuard } from '@/shared/ui/dialogs/useUnsavedDraftGuard';
import { AssigneeEditor } from './editor/AssigneeEditor';
import { TagEditor } from './editor/TagEditor';
import { EditorSelect } from './editor/EditorSelect';
import { ChecklistEditor } from './editor/ChecklistEditor';
import { FormattedTextField } from '@/shared/ui/FormattedTextField';
import { useI18n } from '@/shared/i18n';

type SubmitRef = RefObject<(() => Promise<void>) | null>;

// The form fields edited through a plain input, textarea or select.
type TextField = 'title' | 'description' | 'responsible' | 'blockerReason' | 'dueDate' | 'priority' | 'effort' | 'phaseId' | 'milestoneId';

const PRIORITY_OPTIONS = [['', 'None'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']];
const EFFORT_OPTIONS = [['', 'None'], ['XS', 'XS'], ['S', 'S'], ['M', 'M'], ['L', 'L'], ['XL', 'XL']];

// The mutation action opens the editor with a view model; this component owns
// the draft and hands a finished draft to the store-backed save action.
export function TaskEditorDialog() {
    const { closeTaskEditor } = portfolioActions;
    const open = useAppStore((s) => s.activeDialog === 'taskEditor');
    const vm = useAppStore((s) => (s.activeDialog === 'taskEditor' ? s.dialogProps as TaskEditorViewModel : null));
    const nameRef = useRef<HTMLInputElement>(null);
    const submitRef: SubmitRef = useRef(null);
    const isDirtyRef = useRef(false);
    const requestClose = useUnsavedDraftGuard(() => isDirtyRef.current, closeTaskEditor);
    const returnFocus = useReturnFocus({ initialFocus: nameRef, selectInitial: true });

    // Ctrl/Cmd+Enter saves from anywhere in the dialog. The global shortcut
    // registry reserves this key combination for the editor.
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key !== 'Enter') return;
        event.preventDefault();
        submitRef.current?.();
    };

    return (
        <Dialog.Root open={open} onOpenChange={(next) => { if (!next) requestClose(); }}>
            <Dialog.Portal>
                <Dialog.Overlay className="modal active" id="taskModal">
                    <Dialog.Content
                        className="modal-content workitem-modal"
                        aria-describedby={undefined}
                        onPointerDownOutside={keepOpenOnUndoToast}
                        onEscapeKeyDown={escapeAnswersAppMessage}
                        onKeyDown={onKeyDown}
                        {...returnFocus}
                    >
                        {vm && <TaskEditorForm key={vm.openId} vm={vm} nameRef={nameRef} submitRef={submitRef} isDirtyRef={isDirtyRef} />}
                    </Dialog.Content>
                </Dialog.Overlay>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

// Remounts on every open (keyed by openId), so the draft always starts from the
// view model's initial values.
function TaskEditorForm({ vm, nameRef, submitRef, isDirtyRef }: {
    vm: TaskEditorViewModel;
    nameRef: RefObject<HTMLInputElement | null>;
    submitRef: SubmitRef;
    isDirtyRef: RefObject<boolean>;
}) {
    const { saveTask, confirmResponsibleParticipantRemoval } = portfolioActions;
    const { t } = useI18n();
    const [busy, setBusy] = useState(false);
    const [form, setForm] = useState<TaskEditorFields>(() => ({ ...vm.initial }));
    const [initialDraft] = useState(() => buildTaskDraft(vm.initial));
    const blockerReasonRef = useRef<HTMLTextAreaElement>(null);
    const dueDateRef = useRef<HTMLInputElement>(null);
    // Fields saveTask can send focus back to after a failed validation.
    const fieldRefs: Record<TaskFocusField, RefObject<HTMLElement | null>> = { title: nameRef, blockerReason: blockerReasonRef, dueDate: dueDateRef };

    const update = <K extends keyof TaskEditorFields>(field: K, fieldValue: TaskEditorFields[K]) => setForm((current) => ({ ...current, [field]: fieldValue }));
    const bind = (field: TextField) => ({
        value: form[field],
        onChange: (event: { target: { value: string } }) => update(field, event.target.value)
    });
    const submit = async () => {
        if (busy || !document.querySelector<HTMLFormElement>('#taskForm')?.reportValidity()) return;
        setBusy(true);
        try { const result = await saveTask(buildTaskDraft(form));
            if (result?.focusField) fieldRefs[result.focusField].current?.focus();
        } finally { setBusy(false); }
    };

    useLayoutEffect(() => {
        submitRef.current = submit;
        isDirtyRef.current = !areSerializableValuesEqual(initialDraft, buildTaskDraft(form));
    });

    const onBlockedChange = (event: ChangeEvent<HTMLInputElement>) => {
        const blocked = event.target.checked;
        setForm((current) => ({ ...current, blocked, blockerReason: blocked ? current.blockerReason : '' }));
        if (blocked) {
            requestAnimationFrame(() => blockerReasonRef.current?.focus());
        }
    };

    const removeParticipant = async (index: number) => {
        const result = removeTaskParticipant(form, index);
        if (result.needsConfirmation && !(await confirmResponsibleParticipantRemoval(form.assignees[index]))) return;
        setForm((current) => removeTaskParticipant(current, index, true).task);
    };

    return (
        <>
            <div className="modal-header workitem-modal-header">
                <WorkitemTypeBadge type={form.type || 'task'} />
                <Dialog.Title asChild>
                    <span className="modal-title" id="modalTitle">{form.type && form.type !== 'task' ? `${t(vm.editing ? 'common.edit' : 'common.new')} ${t(`workitems.type.${form.type}`)}` : vm.heading}</span>
                </Dialog.Title>
                <Dialog.Close className="modal-close" id="taskModalCloseBtn" aria-label={t('common.close')} title={t('common.close')}><WorkspaceIcon name="close" /></Dialog.Close>
            </div>
            <div className="modal-body">
                <form id="taskForm" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
                    {vm.relationNotice && <p className="relation-preview" role="status">{vm.relationNotice} · Backlog</p>}
                    <div className="workitem-overview workitem-editor-layout">
                        <div className="workitem-main">
                    <div className="form-group">
                        <label className="required" htmlFor="taskName">{t('task.title')}</label>
                        <input type="text" id="taskName" ref={nameRef} required maxLength={80} {...bind('title')} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="taskDescription">{t('task.description')}</label>
                        <FormattedTextField id="taskDescription" label={t('task.description')} value={form.description} onChange={(next) => update('description', next)} large />
                    </div>
                    {(form.type === 'epic' ? ['objective', 'scope', 'businessValue'] as const : form.type === 'story' ? ['acceptanceCriteria'] as const : form.type === 'bug' ? ['stepsToReproduce', 'expectedResult', 'actualResult', 'environment'] as const : []).map((field) => <div className="form-group" key={field}><label htmlFor={`workitem-${field}`}>{t(`workitems.${field}`)}</label><FormattedTextField id={`workitem-${field}`} label={t(`workitems.${field}`)} value={form[field] || ''} onChange={(next) => update(field, next)} /></div>)}
                    {(form.type || 'task') === 'task' && <div className="form-group">
                        <label id="taskTodoListLabel">{t('task.todoList')}</label>
                        <ChecklistEditor value={form.checklist} onChange={(next) => update('checklist', next)} />
                    </div>}
                        </div>
                        <aside className="workitem-sidebar" aria-label={t('workitems.properties')}>
                            <section className="workitem-property-group">
                    <div className="form-row">
                        <div className="form-group"><label htmlFor="workitemType">{t('workitems.type')}</label><select id="workitemType" value={form.type || 'task'} disabled={vm.editing} onChange={(event) => {
                            const type = event.target.value as NonNullable<TaskEditorFields['type']>;
                            setForm((current) => ({ ...current, type, parentId: null, ...(type === 'epic' ? { effort: '', storyPoints: null, pullRequests: [] } : {}) }));
                        }}>{WORKITEM_TYPES.map((type) => <option key={type} value={type}>{t(`workitems.type.${type}`)}</option>)}</select></div>
                        {['story', 'bug', 'task'].includes(form.type || 'task') && <div className="form-group"><label htmlFor="workitemParent">{t('workitems.parent')}</label><select id="workitemParent" value={form.parentId || ''} onChange={(event) => setForm((current) => ({ ...current, parentId: event.target.value ? Number(event.target.value) : null, ...(['story', 'bug'].includes(vm.parentCandidates?.find((parent) => parent.id === Number(event.target.value))?.type || '') ? { storyPoints: null } : {}), phaseMode: event.target.value && !current.phaseId ? 'inherit' : current.phaseMode, milestoneMode: event.target.value && !current.milestoneId ? 'inherit' : current.milestoneMode }))}>
                            <option value="">{t('common.none')}</option>{vm.parentCandidates?.filter((parent) => validParent(form.type || 'task', parent)).map((parent) => <option key={parent.id} value={parent.id}>{workitemLabel(parent)} {parent.title}</option>)}
                        </select></div>}
                    </div>
                            </section>
                            <section className="workitem-property-group"><h3>{t('workitems.properties')}</h3>
                    <div className="form-group">
                        <label htmlFor="taskDueDate">{t('task.due')}</label>
                        <DateInput  id="taskDueDate" ref={dueDateRef} {...bind('dueDate')} />
                    </div>
                    <div className="form-row">
                        <div className="form-group">
                            <label htmlFor="taskPriority">{t('task.priority')}</label>
                            <select id="taskPriority" {...bind('priority')}>
                                {PRIORITY_OPTIONS.map(([optionValue, label]) => <option key={label} value={optionValue}>{label === 'None' ? t('common.none') : label === 'High' ? t('toolbar.high') : label === 'Medium' ? t('toolbar.medium') : label === 'Low' ? t('toolbar.low') : label}</option>)}
                            </select>
                        </div>
                        {form.type !== 'epic' && <div className="form-group">
                            <label htmlFor="taskEffort">{t('task.effort')}</label>
                            <select id="taskEffort" {...bind('effort')}>
                                {EFFORT_OPTIONS.map(([optionValue, label]) => <option key={label} value={optionValue}>{label === 'None' ? t('common.none') : label}</option>)}
                            </select>
                        </div>}
                    </div>
                    {form.type !== 'epic' && !(form.type === 'task' && ['story', 'bug'].includes(vm.parentCandidates?.find((parent) => parent.id === form.parentId)?.type || '')) && <div className="form-group">
                        <label htmlFor="taskStoryPoints">{t('task.storyPoints')}</label>
                        <select id="taskStoryPoints" value={form.storyPoints ?? ''} onChange={(event) => update('storyPoints', event.target.value === '' ? null : Number(event.target.value))}>
                            <option value="">{t('common.none')}</option>{[...new Set([...STORY_POINT_OPTIONS, ...(form.storyPoints == null ? [] : [form.storyPoints])])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value}</option>)}
                        </select></div>}
                    <div className="form-group">
                        <label htmlFor="taskBlocked">{t('task.blocked')}</label>
                        <div className="form-checkbox-row">
                            <input type="checkbox" id="taskBlocked" checked={form.blocked} onChange={onBlockedChange} />
                            <span>{t('task.markBlocked')}</span>
                        </div>
                    </div>
                    <div className={`form-group${form.blocked ? '' : ' hidden'}`} id="taskBlockerReasonWrap">
                        <label className="required" htmlFor="taskBlockerReason">{t('task.blocker')}</label>
                        <textarea
                            id="taskBlockerReason"
                            placeholder={t('task.blockerPlaceholder')}
                            ref={blockerReasonRef}
                            {...bind('blockerReason')}
                        />
                    </div>
                            </section>
                            <section className="workitem-property-group"><h3>{t('workitems.people')}</h3>
                    <div className="form-group">
                        <label htmlFor="taskResponsible">{t('task.responsible')}</label>
                        <EditorSelect id="taskResponsible" value={form.responsible} onChange={(event) => setForm((current) => setTaskResponsible(current, event.target.value))}>
                            <option value="">{t('task.noResponsible')}</option>
                            {vm.assigneePool.map((name) => <option key={name} value={name}>{name}</option>)}
                        </EditorSelect>
                    </div>
                    <div className="form-group">
                        <label id="taskAssigneesLabel">{t('task.assignees')}</label>
                        <AssigneeEditor value={form.assignees} onChange={(next) => update('assignees', next)} pool={vm.assigneePool}
                            onRemove={removeParticipant} />
                    </div>
                    <div className="form-group">
                        <label id="taskTagsLabel">{t('task.tags')}</label>
                        <TagEditor value={form.tags} onChange={(next) => update('tags', next)} suggestions={vm.tagSuggestions} />
                    </div>
                            </section>
                            <section className="workitem-property-group"><h3>{t('roadmap.planning')}</h3>
                    <div className="form-row">
                        <div className="form-group">
                            <label htmlFor="taskPhase">{t('task.phase')}</label>
                            <select id="taskPhase" value={form.phaseMode === 'inherit' ? '@inherit' : form.phaseId} onChange={(event) => setForm((current) => ({ ...current, phaseId: event.target.value === '@inherit' ? '' : event.target.value, phaseMode: event.target.value === '@inherit' ? 'inherit' : event.target.value ? 'explicit' : 'none' }))}>
                                {form.parentId && <option value="@inherit">{t('workitems.inherit')}</option>}
                                <option value="">{t('common.none')}</option>
                                {vm.phaseOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                            </select>
                        </div>
                        <div className="form-group">
                            <label htmlFor="taskMilestone">{t('task.milestone')}</label>
                            <select id="taskMilestone" value={form.milestoneMode === 'inherit' ? '@inherit' : form.milestoneId} onChange={(event) => setForm((current) => ({ ...current, milestoneId: event.target.value === '@inherit' ? '' : event.target.value, milestoneMode: event.target.value === '@inherit' ? 'inherit' : event.target.value ? 'explicit' : 'none' }))}>
                                {form.parentId && <option value="@inherit">{t('workitems.inherit')}</option>}
                                <option value="">{t('common.none')}</option>
                                {vm.milestoneOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                            </select>
                        </div>
                    </div>
                            </section>
                        </aside>
                    </div>
                </form>
            </div>
            <div className="modal-footer">
                <button type="button" className="btn" id="taskModalCancelBtn" onClick={() => portfolioActions.closeTaskEditor()}>{t('common.cancel')}</button>
                <SaveButton boardId={vm.boardId} busy={busy} className="btn btn-primary" id="taskModalSaveBtn" onClick={submit}>{t(form.type && form.type !== 'task' ? 'common.save' : 'task.save')}</SaveButton>
            </div>
        </>
    );
}
