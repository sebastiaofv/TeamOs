// Shared Playwright harness for the black-box suites (tests/e2e/*.test.ts and
// visual.test.ts). Board payload builders, seeding through the real Import and
// drop flows with a fake File System Access disk, page queries, and file-picker
// and disk mocks. Not a test file: Playwright only collects *.test.ts.

import { createHash } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { parseAttachmentReference } from '../../src/domain/attachmentReferences';
import { validateBoardData } from '../../src/domain/board';
import { retainControlContext } from '../../src/domain/controlHistory';
import { controlRecords } from '../../src/domain/projectControl';
import { projectNameKey, syncProjectAssignments } from '../../src/domain/projectData';
import { attachmentsFromHashes, attachmentsToHashes, parseProjectText, toProjectFile } from '../../src/domain/projectFormat';
import {
  archivesFromRecordHistory,
  createHistoryWriter,
  eventFromFile,
  eventToFile,
  isHistoryFileV1,
  serializeHistoryFile,
  type Archives
} from '../../src/domain/projectHistoryFormat';
import { cloneSerializable } from '../../src/domain/serializable';
import { hashTextContent, serializeBoardDataFromObject } from '../../src/domain/serialize';
import { normalizeAssignees } from '../../src/domain/taskAssignments';
import { ensureBoardTimelineBaseline } from '../../src/domain/timeline';
import type { BoardData, LooseBoardData, TimelineEvent } from '../../src/domain/types';
import { isRecord } from '../../src/domain/util';
import { attachHistoryArchives } from '../../src/infrastructure/persistence/projectDirectory';
import type { BoardFileHandle, ProjectDirectoryHandle } from '../../src/infrastructure/browser/types';

const configuredSeedAcronyms = new WeakMap<Page, Set<string>>();
const bridgedPages = new WeakSet<Page>();
export const standaloneUrl = new URL('../../../build/dist-standalone/index.html', import.meta.url).href;

// A task as a test describes it: only `title` is required, everything else
// gets the defaults a freshly created task would have.
export type SeedTask = {
  [key: string]: unknown;
  id?: number;
  title: string;
  status?: string;
  description?: string;
  assignees?: unknown[];
  responsible?: string;
  assignee?: unknown;
  tags?: unknown[];
  blocked?: boolean;
  blockerReason?: string;
  checklist?: { text: string; done: boolean }[];
  archived?: boolean;
  createdAt?: string;
  updatedAt?: string;
  dueDate?: string;
  priority?: string | null;
  effort?: string | null;
  phaseId?: string;
  milestoneId?: string;
  sprintId?: string;
  attachments?: unknown[];
  pullRequests?: string[];
};

export type SeedBoard = {
  // Normal scenarios use configured projects; null explicitly tests legacy first-use setup.
  acronym?: string | null;
  id: string;
  title: string;
  hasHandle?: boolean;
  fileName?: string;
  tasks?: SeedTask[];
  extensions?: Record<string, unknown>;
  members?: string[];
  tags?: string[];
};

type SeededBoard = {
  label: string;
  title: string;
  hasHandle: boolean;
  fileName: string;
  projectJson: string;
  historyJson: string;
  attachments: Record<string, string>;
  text: string;
};

type V1FolderBundle = {
  projectJson: string;
  historyJson: string;
  attachments: Record<string, string>;
  boardText: string;
};

function externalizeInlineDataUrls(value: unknown, projectId: string, attachments: Record<string, string>): unknown {
  if (Array.isArray(value)) return value.map((item) => externalizeInlineDataUrls(item, projectId, attachments));
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'dataUrl' && typeof child === 'string' && child.startsWith('data:')) {
      const comma = child.indexOf(',');
      const meta = comma >= 0 ? child.slice(5, comma) : '';
      const raw = comma >= 0 ? child.slice(comma + 1) : '';
      const bytes = meta.includes(';base64') ? Buffer.from(raw, 'base64') : Buffer.from(decodeURIComponent(raw), 'utf8');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      attachments[sha256] = bytes.toString('base64');
      result[key] = `teamos-attachment:${encodeURIComponent(projectId)}/${sha256}`;
    } else {
      result[key] = externalizeInlineDataUrls(child, projectId, attachments);
    }
  }
  return result;
}

function restoreInlineDataUrls(value: unknown, attachments: Record<string, string>): unknown {
  if (Array.isArray(value)) return value.map((item) => restoreInlineDataUrls(item, attachments));
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'dataUrl' && typeof child === 'string') {
      const ref = parseAttachmentReference(child);
      const base64 = ref ? attachments[ref.fileName] : undefined;
      if (base64 !== undefined) {
        const mime = typeof value.mime === 'string' && value.mime ? value.mime : 'application/octet-stream';
        result[key] = `data:${mime};base64,${base64}`;
        continue;
      }
    }
    result[key] = restoreInlineDataUrls(child, attachments);
  }
  return result;
}

function detachFolderArchives(data: BoardData): Archives {
  const archives: Archives = {};
  for (const [id, history] of Object.entries(data.extensions.controlRecordHistory || {})) {
    archives[`control:${id}`] = { history };
  }
  delete data.extensions.controlRecordHistory;
  for (const record of controlRecords(data)) {
    const key = `control:${record.id}`;
    archives[key] = {
      history: [...new Map([...(archives[key]?.history || []), ...record.history].map((entry) => [entry.id, entry])).values()]
    };
    record.history = [];
  }
  for (const operation of data.extensions.projectTransfers?.operations || []) {
    archives[`transfer:${operation.id}`] = { history: operation.history };
    operation.history = [];
  }
  return archives;
}

function mergeArchives(persisted: Archives, incoming: Archives): Archives {
  const result = cloneSerializable(persisted);
  for (const [key, entry] of Object.entries(incoming)) {
    const existing = result[key];
    const combined = [...(existing?.history || []), ...entry.history];
    result[key] = { history: [...new Map(combined.map((item) => [item.id, item])).values()] };
  }
  return result;
}

function reconstructBoardFromV1Folder(
  projectJsonText: string,
  historyJsonText = '',
  attachments: Record<string, string> = {}
): string {
  const parsed = parseProjectText(projectJsonText);
  if (historyJsonText.trim()) {
    try {
      const rawHistory: unknown = JSON.parse(historyJsonText);
      if (isHistoryFileV1(rawHistory)) {
        const projectHash = hashTextContent(projectJsonText);
        const baseEvents = (rawHistory.events || []) as (Record<string, unknown> & { id: string })[];
        let archives = archivesFromRecordHistory(rawHistory.recordHistory);
        const stages: { id: string; projectHash: string; events: (Record<string, unknown> & { id: string })[]; archives: Archives }[] = [];
        const committed = new Set<string>();
        for (const entry of (Array.isArray(rawHistory.transactions) ? rawHistory.transactions : []) as unknown[]) {
          if (!isRecord(entry) || typeof entry.id !== 'string') continue;
          if (entry.kind === 'commit') committed.add(entry.id);
          else if (entry.kind === 'stage' && typeof entry.projectHash === 'string' && Array.isArray(entry.events)) {
            stages.push({
              id: entry.id,
              projectHash: entry.projectHash,
              events: entry.events as (Record<string, unknown> & { id: string })[],
              archives: archivesFromRecordHistory(entry.recordHistory)
            });
          }
        }
        const known = new Map(baseEvents.map((event) => [event.id, event]));
        for (const stage of stages) {
          if (!committed.has(stage.id) && stage.projectHash !== projectHash) continue;
          for (const event of stage.events) known.set(event.id, event);
          archives = mergeArchives(archives, stage.archives);
        }
        const projectId = String(rawHistory.projectId || parsed.extensions.project?.id || '');
        const events = [...known.values()].map((event) => eventFromFile(attachmentsFromHashes(event, projectId)) as TimelineEvent);
        parsed.extensions.timeline = {
          version: 1,
          baselineEventId: String(rawHistory.baselineEventId || ''),
          events
        };
        attachHistoryArchives(parsed, attachmentsFromHashes(archives, projectId), events);
      }
    } catch {
      // Leave timeline unset if history.json is intentionally malformed.
    }
  }
  return JSON.stringify(restoreInlineDataUrls(parsed, attachments), null, 2);
}

function boardToV1Folder(rawInput: unknown, existingAttachments: Record<string, string> = {}): V1FolderBundle {
  const input = cloneSerializable(rawInput) as LooseBoardData;
  if (!isRecord(input.meta)) input.meta = {};
  input.meta.schemaVersion = 1;
  if (isRecord(input.extensions) && isRecord(input.extensions.roadmap) && Number(input.extensions.roadmap.version) >= 1 && Number(input.extensions.roadmap.version) < 5) {
    input.extensions.roadmap.version = 5;
  }
  const hadUpdatedAt = typeof input.meta.updatedAt === 'string' ? input.meta.updatedAt : undefined;
  const hadRevision = typeof input.meta.revision === 'number' ? input.meta.revision : undefined;
  const data = serializeBoardDataFromObject(input, { reuseTimeline: true });
  if (hadUpdatedAt) data.meta.updatedAt = hadUpdatedAt;
  if (hadRevision !== undefined) data.meta.revision = hadRevision;
  ensureBoardTimelineBaseline(data);
  retainControlContext(data, input, data.extensions.timeline?.events);
  const projectId = data.extensions.project!.id;
  const attachments: Record<string, string> = { ...existingAttachments };
  const externalized = externalizeInlineDataUrls(data, projectId, attachments) as BoardData;
  const archives = detachFolderArchives(externalized);
  const timeline = externalized.extensions.timeline!;
  delete externalized.extensions.timeline;
  const writer = createHistoryWriter(undefined, undefined, externalized);
  const historyEvents = timeline.events.map((event) => eventToFile(event, writer));
  externalized.extensions.projectStorage = {
    version: 1,
    baselineEventId: timeline.baselineEventId,
    checkpointBytes: writer.checkpointBytes,
    patchBytes: writer.patchBytes
  };
  const historyJson = serializeHistoryFile(projectId, timeline.baselineEventId, historyEvents, archives);
  const projectJson = JSON.stringify(attachmentsToHashes(toProjectFile(externalized)), null, 2);
  const boardText = reconstructBoardFromV1Folder(projectJson, historyJson, attachments);
  return { projectJson, historyJson, attachments, boardText };
}

async function ensureV1FolderBridge(page: Page) {
  if (bridgedPages.has(page)) return;
  bridgedPages.add(page);
  await page.exposeFunction('__teamosReconstructV1Board', (projectJson: string, historyJson: string, attachments: Record<string, string>) => {
    try {
      return reconstructBoardFromV1Folder(projectJson, historyJson, attachments || {});
    } catch {
      return projectJson;
    }
  });
}

const FIXED_TIMESTAMP = '2026-02-26T00:00:00.000Z';
const BOARD_APP_ID = 'teamos-kanban';
const BOARD_SCHEMA_VERSION = 1;
const DEFAULT_COLUMNS = [
  { status: 'backlog', title: 'backlog' },
  { status: 'to-do', title: 'to-do' },
  { status: 'doing', title: 'in progress' },
  { status: 'done', title: 'done' }
];

function buildDefaultColumns() {
  return DEFAULT_COLUMNS.map((column) => ({ ...column }));
}

function buildTaskPayload(task: SeedTask, index: number) {
  const assignees = Array.isArray(task.assignees)
    ? task.assignees.filter((name) => typeof name === 'string' && name.trim())
    : (typeof task.assignee === 'string' && task.assignee.trim())
      ? [task.assignee.trim()]
      : [];
  return {
    ...Object.fromEntries(['storyPoints', 'permanentId', 'displayId', 'type', 'parentId', 'objective', 'scope', 'businessValue', 'acceptanceCriteria', 'stepsToReproduce', 'expectedResult', 'actualResult', 'severity', 'environment', 'phaseMode', 'milestoneMode', 'acceptance', 'sprintHistory'].filter((key) => Object.hasOwn(task, key)).map((key) => [key, task[key]])),
    id: task.id ?? index + 1,
    title: task.title,
    description: task.description || '',
    assignees,
    ...(Array.isArray(task.assigneeIds) ? { assigneeIds: task.assigneeIds } : {}),
    ...(typeof task.responsibleId === 'string' ? { responsibleId: task.responsibleId } : {}),
    ...(Object.hasOwn(task, 'responsible') ? { responsible: task.responsible } : {}),
    tags: Array.isArray(task.tags) ? task.tags : [],
    blocked: Boolean(task.blocked),
    blockerReason: task.blocked ? (task.blockerReason || '') : '',
    checklist: task.checklist || [],
    archived: Boolean(task.archived),
    createdAt: task.createdAt || FIXED_TIMESTAMP,
    updatedAt: task.updatedAt || FIXED_TIMESTAMP,
    dueDate: task.dueDate || '',
    priority: Object.hasOwn(task, 'priority') ? task.priority : null,
    effort: Object.hasOwn(task, 'effort') ? task.effort : null,
    phaseId: Object.hasOwn(task, 'phaseId') ? task.phaseId : undefined,
    milestoneId: Object.hasOwn(task, 'milestoneId') ? task.milestoneId : undefined,
    sprintId: Object.hasOwn(task, 'sprintId') ? task.sprintId : undefined,
    ...(Array.isArray(task.attachments) ? { attachments: task.attachments } : {}),
    ...(Object.hasOwn(task, 'pullRequests') ? { pullRequests: task.pullRequests } : {}),
    status: task.status || 'backlog'
  };
}

function buildBoardPayload({ title, tasks = [], extensions = {}, members, tags, acronym }: { acronym?: string; title: string; tasks?: SeedTask[]; extensions?: Record<string, unknown>; members?: string[]; tags?: string[] }) {
  const clonedExtensions = JSON.parse(JSON.stringify(extensions)) as Record<string, any>;
  if (clonedExtensions.roadmap && typeof clonedExtensions.roadmap === 'object' && Number(clonedExtensions.roadmap.version) >= 1 && Number(clonedExtensions.roadmap.version) < 5) {
    clonedExtensions.roadmap.version = 5;
  }
  const workflow = clonedExtensions.workflow as { states: { id: string; name: string }[] } | undefined;
  const payload: any = {
    meta: {
      schemaVersion: BOARD_SCHEMA_VERSION,
      appId: BOARD_APP_ID,
      createdAt: FIXED_TIMESTAMP,
      updatedAt: FIXED_TIMESTAMP
    },
    board: {
      columns: workflow ? workflow.states.map((state) => ({ status: state.id, title: state.name })) : buildDefaultColumns(),
      tasks: tasks.map(buildTaskPayload),
      settings: {
        title,
        sortMode: 'manual',
        showArchivedOnly: false,
        archiveFilter: 'active'
      }
    },
    extensions: clonedExtensions
  };
  const taskMemberNames = payload.board.tasks.flatMap((task: any) => [
    ...normalizeAssignees(task.assignees),
    ...(typeof task.responsible === 'string' && task.responsible.trim() ? [task.responsible.trim()] : [])
  ]);
  const taskTags = payload.board.tasks.flatMap((task: any) => (Array.isArray(task.tags) ? task.tags : [])
    .filter((tag: unknown): tag is string => typeof tag === 'string' && Boolean(tag.trim()))
    .map((tag: string) => tag.trim().toLowerCase()));

  if (members || tags) {
    const names = [...new Set([...(members || []), ...taskMemberNames])];
    const directory = names.map((name, index) => ({ id: `member-${index}`, name }));
    payload.extensions.project = {
      version: 1,
      id: `project-${title}`,
      description: '',
      status: null,
      members: directory,
      tags: [...new Set([...(tags || []).map((tag) => tag.trim().toLowerCase()), ...taskTags])]
    };
  } else if (!payload.extensions.project) {
    const project: { version: 1; id: string; description: string; status: null; members: { id: string; name: string }[]; tags: string[]; acronym?: string } = {
      version: 1,
      id: `project-${title}`,
      description: '',
      status: null,
      members: [],
      tags: []
    };
    const seenMembers = new Set<string>();
    for (const name of taskMemberNames) {
      const key = projectNameKey(name);
      if (seenMembers.has(key)) continue;
      seenMembers.add(key);
      project.members.push({ id: `member-${project.members.length}`, name: name.trim() });
    }
    const seenTags = new Set<string>();
    for (const tag of taskTags) {
      if (!seenTags.has(tag)) {
        seenTags.add(tag);
        project.tags.push(tag);
      }
    }
    payload.extensions.project = project;
  } else {
    const project = payload.extensions.project;
    if (!Array.isArray(project.members)) project.members = [];
    if (!Array.isArray(project.tags)) project.tags = [];
    const seenMembers = new Set(project.members.map((member: { name: string }) => projectNameKey(member.name)));
    for (const name of taskMemberNames) {
      const key = projectNameKey(name);
      if (seenMembers.has(key)) continue;
      seenMembers.add(key);
      project.members.push({ id: `member-${project.members.length}`, name: name.trim() });
    }
    const seenTags = new Set(project.tags.map((tag: string) => projectNameKey(tag)));
    for (const tag of taskTags) {
      if (!seenTags.has(tag)) {
        seenTags.add(tag);
        project.tags.push(tag);
      }
    }
  }

  if (acronym !== undefined) {
    payload.extensions.project.acronym ||= acronym;
  }
  if (members === undefined && !payload.extensions.project.members.length) {
    payload.extensions.project.members.push({ id: 'test-user', name: 'Test user' });
  }
  syncProjectAssignments(payload);
  // Ensure any seeded timeline baseline snapshots also have a valid project extension matching their tasks.
  const timelineEvents = payload.extensions.timeline?.events;
  if (Array.isArray(timelineEvents)) {
    for (const event of timelineEvents) {
      if (event?.snapshot?.board && Array.isArray(event.snapshot.board.tasks)) {
        if (!event.snapshot.extensions) event.snapshot.extensions = {};
        if (!event.snapshot.extensions.project) {
          event.snapshot.extensions.project = cloneSerializable(payload.extensions.project);
        }
        const snapProject = event.snapshot.extensions.project;
        const snapSeenMembers = new Set((snapProject.members || []).map((member: { name: string }) => projectNameKey(member.name)));
        const snapSeenTags = new Set((snapProject.tags || []).map((tag: string) => projectNameKey(tag)));
        for (const task of event.snapshot.board.tasks) {
          const names = [
            ...normalizeAssignees(task.assignees),
            ...(typeof task.responsible === 'string' && task.responsible.trim() ? [task.responsible.trim()] : [])
          ];
          for (const name of names) {
            const key = projectNameKey(name);
            if (!snapSeenMembers.has(key)) {
              snapSeenMembers.add(key);
              snapProject.members.push({ id: `member-${snapProject.members.length}`, name: name.trim() });
            }
          }
          for (const tag of Array.isArray(task.tags) ? task.tags : []) {
            if (typeof tag !== 'string' || !tag.trim()) continue;
            const key = projectNameKey(tag);
            if (!snapSeenTags.has(key)) {
              snapSeenTags.add(key);
              snapProject.tags.push(tag.trim().toLowerCase());
            }
          }
        }
        syncProjectAssignments(event.snapshot);
      }
    }
  }
  return payload;
}

async function gotoApp(page: Page) {
  await ensureV1FolderBridge(page);
  await page.goto('/');
  await expect(page.locator('#portfolioView')).toBeVisible();
  await expect(page.locator('#boardView')).toHaveCount(0);
}

// Seeds boards the way a user loads them: writable boards through the Import
// button (with a fake File System Access picker), read-only boards by dropping
// files on the window. The fake disk below is a double for the browser's file
// system, not for the app: tests may read it, the app only sees file handles.
//
// `board.id` is a test label. The app assigns its own random ids, so the label
// only keys the fake disk (`window.__portfolioDiskByBoardId[label]`) and write
// records; the UI is addressed by board title.
async function identifyOpenProjects(page: Page) {
  while (await page.locator('#projectIdentityModal').count()) {
    const identity = page.locator('#projectIdentityModal');
    const dialog = await identity.elementHandle();
    const mode = await identity.getAttribute('data-identity-mode');
    if (mode === 'missing-member') {
      const linkOption = identity.locator('input[name="missingMemberChoice"][value="link"]');
      if (await linkOption.count()) {
        await linkOption.check();
        await identity.locator('select').selectOption({ index: 1 });
      }
    } else {
      const select = identity.locator('select');
      const member = await select.locator('option').evaluateAll((options) => options.map((option) => option.getAttribute('value')).find((value) => value && value !== '@new' && value !== '@reader') || '');
      if (member) await select.selectOption(member);
      else if (await select.locator('option[value="@new"]').count()) {
        await select.selectOption('@new');
        await identity.locator('input').fill('Test user');
      } else if (await select.locator('option[value="@reader"]').count()) {
        await select.selectOption('@reader');
      }
    }
    await identity.locator('.modal-footer button').click();
    // Creating a member includes a disk save. Wait for this exact form to
    // finish instead of selecting again while it is busy or already closing.
    await dialog?.waitForElementState('hidden');
  }
}

async function seedPortfolioBoards(
  page: Page,
  boards: SeedBoard[],
  { selectedBoardId = '', sortKey = '', identify = true, boardScope = 'all', loadHistory }: { selectedBoardId?: string; sortKey?: string; identify?: boolean; boardScope?: 'all' | 'default'; loadHistory?: boolean } = {}
) {
  await ensureV1FolderBridge(page);
  const usedAcronyms = configuredSeedAcronyms.get(page) || new Set<string>();
  configuredSeedAcronyms.set(page, usedAcronyms);
  for (const board of boards) {
    const project = board.extensions?.project;
    if (project && typeof project === 'object' && 'acronym' in project && typeof project.acronym === 'string') usedAcronyms.add(project.acronym);
    if (board.acronym) usedAcronyms.add(board.acronym);
  }
  let acronymIndex = 0;
  const nextAcronym = () => {
    let acronym: string;
    do {
      const index = acronymIndex++;
      acronym = String.fromCharCode(65 + Math.floor(index / 676), 65 + Math.floor(index / 26) % 26, 65 + index % 26);
    } while (usedAcronyms.has(acronym));
    usedAcronyms.add(acronym);
    return acronym;
  };
  const seededBoards: SeededBoard[] = boards.map((board) => {
    const payload = buildBoardPayload({
      title: board.title,
      tasks: board.tasks || [],
      extensions: board.extensions || {},
      members: board.members,
      tags: board.tags,
      acronym: board.acronym === null ? undefined : board.acronym || nextAcronym()
    });
    const folder = boardToV1Folder(payload);
    return {
      label: board.id,
      title: board.title,
      hasHandle: Boolean(board.hasHandle),
      fileName: board.fileName || board.id,
      projectJson: folder.projectJson,
      historyJson: folder.historyJson,
      attachments: folder.attachments,
      text: folder.boardText
    };
  });
  const writableBoards = seededBoards.filter((board) => board.hasHandle);
  const readOnlyBoards = seededBoards.filter((board) => !board.hasHandle);

  const installDirectory = async (batch: SeededBoard[], readOnly: boolean) => {
    await page.evaluate(({ batch, readOnly }) => {
      window.__portfolioTestWrites = window.__portfolioTestWrites || [];
      window.__portfolioDiskByBoardId = window.__portfolioDiskByBoardId || {};
      window.__portfolioFileOpensByBoardId = window.__portfolioFileOpensByBoardId || {};
      window.__portfolioFileReadsByBoardId = window.__portfolioFileReadsByBoardId || {};

      const decodeBase64 = (base64: string) => {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
      };
      const encodeBase64 = (bytes: Uint8Array) => {
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        return btoa(binary);
      };

      const folderDirs = new Map<string, ProjectDirectoryHandle>();
      for (const board of batch) {
        const label = board.label;
        const folderName = board.fileName.replace(/\.board\.json$/i, '');
        const attachments: Record<string, string> = { ...board.attachments };
        const disk = {
          text: board.text,
          projectJson: board.projectJson,
          historyJson: board.historyJson,
          attachments,
          lastModified: Date.now()
        };
        window.__portfolioDiskByBoardId[label] = disk;
        window.__portfolioFileOpensByBoardId[label] = 0;
        window.__portfolioFileReadsByBoardId[label] = 0;

        const attachmentHandles = new Map<string, BoardFileHandle>();
        const getAttachmentHandle = (sha256: string, create = false): BoardFileHandle => {
          const existing = attachmentHandles.get(sha256);
          if (existing) return existing;
          if (!Object.hasOwn(attachments, sha256)) {
            if (!create) throw new DOMException(`${sha256}: missing attachment`, 'NotFoundError');
            attachments[sha256] = '';
          }
          const handle: BoardFileHandle = {
            name: sha256,
            async isSameEntry(other) { return other === handle; },
            async getFile() {
              if (!Object.hasOwn(attachments, sha256)) throw new DOMException(`${sha256}: missing attachment`, 'NotFoundError');
              return new File([decodeBase64(attachments[sha256])], sha256, { lastModified: disk.lastModified });
            },
            async createWritable() {
              let bytes = new Uint8Array();
              return {
                async write(value) {
                  bytes = typeof value === 'string'
                    ? new TextEncoder().encode(value)
                    : value instanceof Blob
                      ? new Uint8Array(await value.arrayBuffer())
                      : new Uint8Array(value);
                },
                async close() { attachments[sha256] = encodeBase64(bytes); }
              };
            }
          };
          attachmentHandles.set(sha256, handle);
          return handle;
        };

        const attachmentsDir: ProjectDirectoryHandle = {
          kind: 'directory',
          name: 'attachments',
          async *entries() {
            for (const name of Object.keys(attachments)) yield [name, { name, kind: 'file' }];
          },
          async getFileHandle(name, options = {}) {
            return getAttachmentHandle(name, Boolean(options.create));
          },
          async getDirectoryHandle(name) {
            throw new DOMException(`${name}: missing directory`, 'NotFoundError');
          }
        };

        const historyHandle: BoardFileHandle = {
          name: 'history.json',
          async isSameEntry(other) { return other === historyHandle; },
          async getFile() {
            return new File([new TextEncoder().encode(disk.historyJson || '')], 'history.json', { lastModified: disk.lastModified });
          },
          async createWritable(options = {}) {
            let bytes = options.keepExistingData ? new TextEncoder().encode(disk.historyJson || '') : new Uint8Array();
            let position = 0;
            return {
              async write(value) {
                const incoming = typeof value === 'string'
                  ? new TextEncoder().encode(value)
                  : value instanceof Blob
                    ? new Uint8Array(await value.arrayBuffer())
                    : new Uint8Array(value);
                const next = new Uint8Array(Math.max(bytes.length, position + incoming.length));
                next.set(bytes);
                next.set(incoming, position);
                bytes = next;
                position += incoming.length;
              },
              async seek(next) { position = next; },
              async truncate(size) { bytes = bytes.slice(0, size); },
              async close() {
                disk.historyJson = new TextDecoder().decode(bytes);
              }
            };
          }
        };

        const projectHandle: BoardFileHandle = {
          name: 'project.json',
          async isSameEntry(other) { return other === projectHandle; },
          async getFile() {
            window.__portfolioFileOpensByBoardId[label] += 1;
            const snapshot = String(disk.projectJson ?? '');
            const file = new File([new TextEncoder().encode(snapshot)], 'project.json', { lastModified: Number(disk.lastModified) || Date.now() });
            const origText = file.text.bind(file);
            file.text = async () => {
              window.__portfolioFileReadsByBoardId[label] += 1;
              return origText();
            };
            return file;
          },
          async createWritable() {
            let pending = '';
            return {
              async write(value) {
                pending = typeof value === 'string'
                  ? value
                  : value instanceof Blob
                    ? await value.text()
                    : new TextDecoder().decode(value);
              },
              async close() {
                const ctl = window.__portfolioWriteControl;
                const controlled = ctl && ctl.boardId === label;
                let attempt: number | undefined;
                if (controlled) {
                  ctl.attempts += 1;
                  attempt = ctl.attempts;
                  ctl.active += 1;
                  ctl.maxActive = Math.max(ctl.maxActive, ctl.active);
                }
                try {
                  if (controlled && ctl.failRemaining > 0) {
                    ctl.failRemaining -= 1;
                    throw new Error(`Simulated save failure #${attempt}`);
                  }
                  if (controlled && ctl.holdWrites) {
                    if ((ctl.pendingReleases || 0) > 0) {
                      ctl.pendingReleases = (ctl.pendingReleases || 0) - 1;
                    } else {
                      await new Promise<void>((resolve) => ctl.pendingResolvers.push(resolve));
                    }
                  }
                  disk.projectJson = pending;
                  disk.lastModified = Date.now();
                  const reconstructed = window.__teamosReconstructV1Board
                    ? await window.__teamosReconstructV1Board(disk.projectJson, disk.historyJson || '', attachments)
                    : pending;
                  disk.text = reconstructed;
                  window.__portfolioTestWrites.push(controlled
                    ? { boardId: label, text: reconstructed, attempt }
                    : { boardId: label, text: reconstructed });
                } finally {
                  if (controlled) ctl.active -= 1;
                }
              }
            };
          }
        };

        const projectDir: ProjectDirectoryHandle = {
          kind: 'directory',
          name: folderName,
          async requestPermission(options) {
            if (readOnly && options?.mode === 'readwrite') return 'denied';
            return 'granted';
          },
          async *entries() {
            yield ['project.json', { name: 'project.json', kind: 'file' }];
            yield ['history.json', { name: 'history.json', kind: 'file' }];
            yield ['attachments', { name: 'attachments', kind: 'directory' }];
          },
          async getFileHandle(name) {
            if (name === 'project.json') return projectHandle;
            if (name === 'history.json') return historyHandle;
            throw new DOMException(`${name}: missing file`, 'NotFoundError');
          },
          async getDirectoryHandle(name) {
            if (name === 'attachments') return attachmentsDir;
            throw new DOMException(`${name}: missing directory`, 'NotFoundError');
          }
        };
        folderDirs.set(folderName, projectDir);
      }

      const rootDir: ProjectDirectoryHandle = {
        kind: 'directory',
        name: readOnly ? 'portfolio-readonly' : 'portfolio-writable',
        async requestPermission(options) {
          if (readOnly && options?.mode === 'readwrite') return 'denied';
          return 'granted';
        },
        async *entries() {
          for (const name of folderDirs.keys()) yield [name, { name, kind: 'directory' }];
        },
        async getFileHandle(name) {
          throw new DOMException(`${name}: missing file`, 'NotFoundError');
        },
        async getDirectoryHandle(name) {
          const child = folderDirs.get(name);
          if (!child) throw new DOMException(`${name}: missing directory`, 'NotFoundError');
          return child;
        }
      };

      window.showDirectoryPicker = async () => rootDir;
    }, { batch, readOnly });
  };

  await page.evaluate(() => { window.__portfolioTestWrites = []; });

  if (writableBoards.length > 0) {
    await installDirectory(writableBoards, false);
    await page.locator('#importProjectsBtn').click();
    await expect(page.locator('#projectPickerBtn')).toBeVisible();
    await expect.poll(() => page.evaluate((labels) => (
      labels.every((label) => window.__portfolioFileReadsByBoardId[label] >= 2)
    ), writableBoards.map((board) => board.label))).toBe(true);
    if (identify && readOnlyBoards.length > 0) await identifyOpenProjects(page);
  }

  if (readOnlyBoards.length > 0) {
    await installDirectory(readOnlyBoards, true);
    await page.locator('#importProjectsBtn').click();
    await expect(page.locator('#projectPickerBtn')).toBeVisible();
  }

  if (identify) await identifyOpenProjects(page);

  if (identify && boardScope === 'all' && await page.locator('.board-active-sprints input').count()) await page.locator('.board-active-sprints input').uncheck();

  if (!identify) return;

  const selectedBoard = seededBoards.find((board) => board.label === selectedBoardId);
  if (selectedBoard) {
    await selectPortfolioBoard(page, selectedBoard.title);
    const loadBtn = page.locator('#portfolioTimelinePanel > button.btn');
    if (await loadBtn.count()) {
      await loadBtn.click();
      await expect(loadBtn).toHaveCount(0);
    } else {
      const shouldLoadHistory = loadHistory ?? boards.some((board) => board.id === selectedBoardId && Boolean(board.extensions?.timeline));
      if (shouldLoadHistory) {
        await showTimeline(page);
        await page.locator('#appSettingsBtn').click();
        await page.locator('#appSettingsModal input[type="checkbox"]').first().uncheck();
        await page.keyboard.press('Escape');
      }
    }
  } else {
    await page.locator('#projectPickerBtn').click();
    await page.locator('#portfolioBoardsChips [data-action="select-board"][data-board-id=""]').click();
  }

  if (sortKey) await openFiltersPanel(page);
  if (sortKey === 'task') {
    await page.locator('#portfolioSortSelect').selectOption('name');
  } else if (sortKey) {
    await page.locator('#portfolioSortSelect').selectOption(sortKey);
  }
  if (sortKey) await page.keyboard.press('Escape');
}

function escapeForRegExp(text: string) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function portfolioBoardChip(page: Page, title: string) {
  return page.locator('#portfolioBoardsChips .portfolio-chip').filter({
    has: page.locator('[data-action="select-board"]', { hasText: new RegExp(`^\\s*${escapeForRegExp(title)}(\\s|$)`) })
  });
}

async function selectPortfolioBoard(page: Page, title: string) {
  if (await page.locator('#taskDetailModal').count()) await page.locator('#taskDetailModalCloseBtn').click();
  await page.locator('#projectPickerBtn').click();
  const chip = portfolioBoardChip(page, title);
  const group = chip.locator('xpath=ancestor::details[contains(@class, "product-project-menu")]');
  if (await group.count() && !await group.evaluate((node) => (node as HTMLDetailsElement).open)) await group.locator('summary').click();
  if (!(await chip.evaluate((node) => node.classList.contains('active')))) {
    await chip.locator('[data-action="select-board"]').click();
  }
  await expect(page.locator('#projectPickerBtn')).toContainText(title);
  if (await page.locator('#projectPickerBtn').getAttribute('aria-expanded') === 'true') await page.keyboard.press('Escape');
}

// Parsed contents of a seeded board's file on the fake disk: the last write, or
// the seeded text if the app has not saved yet.
async function readSavedBoard(page: Page, boardLabel: string) {
  const held = await page.evaluate(() => Boolean(window.__portfolioWriteControl?.holdWrites));
  if (!held) {
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('.chip-save-state.saving').length), { timeout: 5000, intervals: [10, 25, 50] }).toBe(0);
  }
  const disk = await page.evaluate((label) => {
    const entry = window.__portfolioDiskByBoardId && window.__portfolioDiskByBoardId[label];
    if (!entry) throw new Error(`Disk state not found for board: ${label}`);
    return { text: entry.text, projectJson: entry.projectJson, historyJson: entry.historyJson, attachments: entry.attachments };
  }, boardLabel);
  if (disk.projectJson) {
    try {
      return JSON.parse(reconstructBoardFromV1Folder(disk.projectJson, disk.historyJson || '', disk.attachments || {}));
    } catch {
      // Fall back to disk.text if projectJson was intentionally corrupted.
    }
  }
  return JSON.parse(disk.text);
}

// Waits until the app has written to the fake disk at least `minCount` times
// since the boards were seeded (or the write control was installed).
async function waitForBoardWrites(page: Page, minCount = 1) {
  await expect.poll(() => page.evaluate(() => (window.__portfolioTestWrites || []).length)).toBeGreaterThanOrEqual(minCount);
}

// Filters the board by text through the command palette (the toolbar search
// icon opens it; the first result is "Filter board by ..."). An empty text
// clears the filter.
async function setBoardSearch(page: Page, text: string) {
  if (!text) {
    const clear = page.locator('#portfolioSearchClearBtn');
    if (await clear.count()) await clear.click();
    await expect(clear).toHaveCount(0);
    return;
  }
  await page.locator('#portfolioSearchBtn').click();
  await page.locator('#commandPaletteInput').fill(text);
  await expect(page.locator('#commandPalette .palette-item').first()).toContainText('Filter board by');
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPalette')).toHaveCount(0);
}

// Opens the current section's Filters panel (if it is not already open), where the
// archive, blocked, assignee, priority and effort selects live.
async function openFiltersPanel(page: Page) {
  const button = page.locator('#portfolioFiltersBtn');
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(page.locator('#portfolioFiltersPanel')).toBeVisible();
}

function portfolioCard(page: Page, title: string) {
  return page.locator('.portfolio-task-card').filter({ hasText: title }).first();
}

async function focusIsInside(page: Page, selector: string) {
  return page.evaluate((sel) => Boolean(document.activeElement?.closest(sel)), selector);
}

async function closeDialogBy(page: Page, dialogId: string, method: string) {
  if (method === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (method === 'close button') {
    await page.locator(`#${dialogId}CloseBtn`).click();
  } else if (method === 'footer button') {
    await page.locator(`#${dialogId}FooterCloseBtn`).click();
  } else if (method === 'cancel button') {
    await page.locator(`#${dialogId}CancelBtn`).click();
  } else if (method === 'overlay click') {
    await page.locator(`#${dialogId}`).click({ position: { x: 5, y: 5 } });
  } else {
    throw new Error(`Unknown dialog close method: ${method}`);
  }
}

// Project chips for loaded boards (excludes the "All" chip).
function portfolioProjectChipButtons(page: Page) {
  return page.locator('#portfolioBoardsChips [data-action="select-board"]:not([data-board-id=""])');
}

// Closed Radix content is unmounted. Count the loaded portfolio independently
// of whether a picker or a modal currently owns focus.
export async function expectProjectCount(page: Page, expected: number) {
  await expect.poll(async () => {
    const picker = page.locator('#projectPickerBtn');
    return await picker.count() ? Number(await picker.getAttribute('data-project-count')) : 0;
  }).toBe(expected);
}

async function openTaskEditor(page: Page, cardTitle: string) {
  await portfolioCard(page, cardTitle).click();
  await page.locator('#taskDetailEditBtn').click();
  await expect(page.locator('#taskModal')).toBeVisible();
}

async function renameTaskViaEditor(page: Page, fromTitle: string, toTitle: string) {
  await openTaskEditor(page, fromTitle);
  await page.locator('#taskName').fill(toTitle);
  await page.locator('#taskModal .btn-primary').click();
  await expect(page.locator('#taskModal')).toBeHidden();
  await expect(page.locator('#taskDetailModal')).toBeVisible();
  await expect(page.locator('#detailTitle')).toHaveText(toTitle);
  await page.locator('#taskDetailModalCloseBtn').click();
  await expect(page.locator('#taskDetailModal')).toBeHidden();
}

async function showTimeline(page: Page, { load = true }: { load?: boolean } = {}) {
  await page.locator('#appSettingsBtn').click();
  await page.locator('#appSettingsModal input[type="checkbox"]').first().check();
  await page.keyboard.press('Escape');
  if (load) {
    const loadBtn = page.locator('#portfolioTimelinePanel > button.btn');
    if (await loadBtn.count()) {
      await loadBtn.click();
      await expect(loadBtn).toHaveCount(0);
    }
  }
}

async function setTimelineSlider(page: Page, value: number) {
  await page.locator('#portfolioTimelinePanel .timeline-slider').evaluate((node, value) => {
    (node as HTMLInputElement).value = String(value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

// The app message dialog: the in-app alert, confirm and prompt.
function appMessage(page: Page) {
  return page.locator('#appMessageModal');
}

// Answers the open app message by clicking `button` (default: its primary
// button), after checking its text contains `expectText` and filling `input`
// into a prompt. Waits for the message to close.
async function answerAppMessage(
  page: Page,
  { button, expectText, input }: { button?: string; expectText?: string | RegExp; input?: string } = {}
) {
  const dialog = appMessage(page);
  await expect(dialog).toBeVisible();
  if (expectText !== undefined) {
    await expect(dialog.locator('#appMessageText')).toContainText(expectText);
  }
  if (input !== undefined && await dialog.locator('#appMessageInput').getAttribute('readonly') === null) {
    await dialog.locator('#appMessageInput').fill(input);
  }
  const target = button
    ? dialog.getByRole('button', { name: button, exact: true })
    : dialog.locator('#appMessageConfirmBtn');
  const content = await dialog.locator('.modal-content').elementHandle();
  await target.click();
  await content?.waitForElementState('hidden');
}

// Legacy happy-path planning tests explicitly accept the additional US-12 impact review.
// Other prompts and validation errors remain unanswered so they fail visibly.
async function confirmWorkitemChanges(page: Page) {
  const dialog = page.locator('#appMessageModal');
  if (await dialog.count() && (await dialog.locator('#appMessageTitle').textContent()) === 'Confirm workitem changes') {
    await answerAppMessage(page, { expectText: 'Review the affected workitems and planning' });
  }
}

// Drags with real mouse events, the way dnd-kit's mouse sensor expects: press,
// move past the activation distance, glide to the target in steps, release.
// (Playwright's dragTo moves once, which only activates the drag.)
// `targetPosition` is relative to the target's top-left corner (default: its
// centre). With `release: false` the button stays down, e.g. to capture mid-drag.
async function dragWithMouse(
  page: Page,
  source: Locator,
  target: Locator,
  { targetPosition, release = true }: { targetPosition?: { x: number; y: number }; release?: boolean } = {}
) {
  // Inside a scrolling dialog the source can sit below the fold; pressing where
  // it would be lands on the backdrop and closes the dialog.
  await source.scrollIntoViewIfNeeded();
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  const endX = to.x + (targetPosition ? targetPosition.x : to.width / 2);
  const endY = to.y + (targetPosition ? targetPosition.y : to.height / 2);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 8, startY + 8, { steps: 2 });
  await page.mouse.move(endX, endY, { steps: 10 });
  if (!release) return;
  await page.mouse.up();
  // The app suppresses card clicks for 120 ms after a drop. Let that guard
  // expire before the next interaction opens the card's details.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)));
}

// Fakes the directory picker for New Project. Every project.json written inside
// the fake folder is also mirrored as reconstructed BoardData into __newProjectWrites.
async function mockNewProjectFlow(page: Page, _options: { fileName?: string } = {}) {
  await ensureV1FolderBridge(page);
  await page.addLocatorHandler(page.locator('#projectIdentityModal'), async () => {
    if (await page.locator('#appMessageModal').count()) return;
    await identifyOpenProjects(page);
    if (await page.locator('.board-active-sprints input').count()) await page.locator('.board-active-sprints input').uncheck();
  }, { noWaitAfter: true });
  await page.evaluate(() => {
    window.__newProjectWrites = [];
    const files: Record<string, Uint8Array> = {};
    const directories = new Set<string>(['']);
    const handles = new Map<string, BoardFileHandle>();
    const makeFile = (path: string): BoardFileHandle => {
      const existing = handles.get(path);
      if (existing) return existing;
      const handle: BoardFileHandle = {
        name: path.split('/').at(-1)!,
        async isSameEntry(other) { return other === handle; },
        async getFile() {
          if (!Object.hasOwn(files, path)) throw new DOMException(`${path}: missing file`, 'NotFoundError');
          return new File([new Uint8Array(files[path])], handle.name, { lastModified: Date.now() });
        },
        async createWritable(options = {}) {
          let bytes = options.keepExistingData && files[path] ? new Uint8Array(files[path]) : new Uint8Array();
          let position = 0;
          return {
            async write(value) {
              const incoming = typeof value === 'string'
                ? new TextEncoder().encode(value)
                : value instanceof Blob
                  ? new Uint8Array(await value.arrayBuffer())
                  : new Uint8Array(value);
              const next = new Uint8Array(Math.max(bytes.length, position + incoming.length));
              next.set(bytes);
              next.set(incoming, position);
              bytes = next;
              position += incoming.length;
            },
            async seek(next) { position = next; },
            async truncate(size) { bytes = bytes.slice(0, size); },
            async close() {
              files[path] = bytes;
              if (path.endsWith('/project.json')) {
                const projectText = new TextDecoder().decode(bytes);
                const historyPath = path.replace(/project\.json$/, 'history.json');
                const historyText = files[historyPath] ? new TextDecoder().decode(files[historyPath]) : '';
                const reconstructed = window.__teamosReconstructV1Board
                  ? await window.__teamosReconstructV1Board(projectText, historyText, {})
                  : projectText;
                window.__newProjectWrites.push(reconstructed);
              }
            }
          };
        }
      };
      handles.set(path, handle);
      return handle;
    };
    const makeDir = (path: string): ProjectDirectoryHandle => {
      const childPath = (name: string) => (path ? `${path}/${name}` : name);
      return {
        kind: 'directory',
        name: path.split('/').at(-1) || 'new-projects',
        async requestPermission() { return 'granted'; },
        async *entries() {
          for (const child of [...directories, ...Object.keys(files)]) {
            if (child === path) continue;
            const relative = path ? (child.startsWith(`${path}/`) ? child.slice(path.length + 1) : '') : child;
            if (relative && !relative.includes('/')) {
              yield [relative, { name: relative, kind: directories.has(child) ? 'directory' : 'file' }];
            }
          }
        },
        async getFileHandle(name, options = {}) {
          const next = childPath(name);
          if (directories.has(next)) throw new DOMException(`${name}: expected file`, 'TypeMismatchError');
          if (!Object.hasOwn(files, next)) {
            if (!options.create) throw new DOMException(`${name}: missing file`, 'NotFoundError');
            files[next] = new Uint8Array();
          }
          return makeFile(next);
        },
        async getDirectoryHandle(name, options = {}) {
          const next = childPath(name);
          if (Object.hasOwn(files, next)) throw new DOMException(`${name}: expected directory`, 'TypeMismatchError');
          if (!directories.has(next)) {
            if (!options.create) throw new DOMException(`${name}: missing directory`, 'NotFoundError');
            directories.add(next);
          }
          return makeDir(next);
        }
      };
    };
    window.showDirectoryPicker = async () => makeDir('');
  });
}

// Exposes payloads as v1 project subfolders under a directory picker.
async function mockImportProjectsPicker(page: Page, payloads: { fileName: string; payload: unknown }[]) {
  await ensureV1FolderBridge(page);
  await page.addLocatorHandler(page.locator('#projectIdentityModal'), async () => {
    if (await page.locator('#appMessageModal').count()) return;
    await identifyOpenProjects(page);
    if (await page.locator('.board-active-sprints input').count()) await page.locator('.board-active-sprints input').uncheck();
  }, { noWaitAfter: true });
  const folders = payloads.map((entry) => {
    try {
      const candidate = cloneSerializable(entry.payload) as LooseBoardData;
      if (isRecord(candidate.meta) && candidate.meta.appId && candidate.meta.appId !== BOARD_APP_ID) {
        throw new Error('Invalid appId');
      }
      validateBoardData(candidate);
      const bundle = boardToV1Folder(candidate);
      return { name: entry.fileName, projectJson: bundle.projectJson, historyJson: bundle.historyJson, attachments: bundle.attachments };
    } catch {
      return { name: entry.fileName, projectJson: JSON.stringify(entry.payload), historyJson: '{}', attachments: {} as Record<string, string> };
    }
  });
  await page.evaluate((folders) => {
    const decodeBase64 = (base64: string) => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    };
    const encodeBase64 = (bytes: Uint8Array) => {
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    };
    const folderDirs = new Map<string, ProjectDirectoryHandle>();
    for (const entry of folders) {
      const state = { projectJson: entry.projectJson, historyJson: entry.historyJson, attachments: { ...entry.attachments } };
      const makeTextHandle = (fileName: 'project.json' | 'history.json'): BoardFileHandle => {
        const key = fileName === 'project.json' ? 'projectJson' : 'historyJson';
        const handle: BoardFileHandle = {
          name: fileName,
          async isSameEntry(other) { return other === handle; },
          async getFile() { return new File([new TextEncoder().encode(state[key])], fileName, { lastModified: Date.now() }); },
          async createWritable(options = {}) {
            let bytes = options.keepExistingData ? new TextEncoder().encode(state[key]) : new Uint8Array();
            let position = 0;
            return {
              async write(value) {
                const incoming = typeof value === 'string'
                  ? new TextEncoder().encode(value)
                  : value instanceof Blob
                    ? new Uint8Array(await value.arrayBuffer())
                    : new Uint8Array(value);
                const next = new Uint8Array(Math.max(bytes.length, position + incoming.length));
                next.set(bytes);
                next.set(incoming, position);
                bytes = next;
                position += incoming.length;
              },
              async seek(next) { position = next; },
              async truncate(size) { bytes = bytes.slice(0, size); },
              async close() { state[key] = new TextDecoder().decode(bytes); }
            };
          }
        };
        return handle;
      };
      const projectHandle = makeTextHandle('project.json');
      const historyHandle = makeTextHandle('history.json');
      const attachmentHandles = new Map<string, BoardFileHandle>();
      const attachmentsDir: ProjectDirectoryHandle = {
        kind: 'directory',
        name: 'attachments',
        async *entries() {
          for (const name of Object.keys(state.attachments)) yield [name, { name, kind: 'file' }];
        },
        async getFileHandle(name, options = {}) {
          const existing = attachmentHandles.get(name);
          if (existing) return existing;
          if (!Object.hasOwn(state.attachments, name)) {
            if (!options.create) throw new DOMException(`${name}: missing attachment`, 'NotFoundError');
            state.attachments[name] = '';
          }
          const handle: BoardFileHandle = {
            name,
            async isSameEntry(other) { return other === handle; },
            async getFile() { return new File([decodeBase64(state.attachments[name])], name, { lastModified: Date.now() }); },
            async createWritable() {
              let bytes = new Uint8Array();
              return {
                async write(value) {
                  bytes = typeof value === 'string'
                    ? new TextEncoder().encode(value)
                    : value instanceof Blob
                      ? new Uint8Array(await value.arrayBuffer())
                      : new Uint8Array(value);
                },
                async close() { state.attachments[name] = encodeBase64(bytes); }
              };
            }
          };
          attachmentHandles.set(name, handle);
          return handle;
        },
        async getDirectoryHandle(name) { throw new DOMException(`${name}: missing directory`, 'NotFoundError'); }
      };
      folderDirs.set(entry.name, {
        kind: 'directory',
        name: entry.name,
        async requestPermission() { return 'granted'; },
        async *entries() {
          yield ['project.json', { name: 'project.json', kind: 'file' }];
          yield ['history.json', { name: 'history.json', kind: 'file' }];
          yield ['attachments', { name: 'attachments', kind: 'directory' }];
        },
        async getFileHandle(name) {
          if (name === 'project.json') return projectHandle;
          if (name === 'history.json') return historyHandle;
          throw new DOMException(`${name}: missing file`, 'NotFoundError');
        },
        async getDirectoryHandle(name) {
          if (name === 'attachments') return attachmentsDir;
          throw new DOMException(`${name}: missing directory`, 'NotFoundError');
        }
      });
    }
    window.showDirectoryPicker = async () => ({
      kind: 'directory',
      name: 'imported-projects',
      async requestPermission() { return 'granted'; },
      async *entries() {
        for (const name of folderDirs.keys()) yield [name, { name, kind: 'directory' }];
      },
      async getFileHandle(name) { throw new DOMException(`${name}: missing file`, 'NotFoundError'); },
      async getDirectoryHandle(name) {
        const child = folderDirs.get(name);
        if (!child) throw new DOMException(`${name}: missing directory`, 'NotFoundError');
        return child;
      }
    });
  }, folders);
}

async function mutateExternalBoardFile(
  page: Page,
  { boardId, payload, invalidText = null, preserveRevision = false }: { boardId: string; payload?: unknown; invalidText?: string | null; preserveRevision?: boolean }
) {
  if (typeof invalidText === 'string') {
    await page.evaluate(({ boardId, invalidText }) => {
      const disk = window.__portfolioDiskByBoardId?.[boardId];
      if (!disk) throw new Error(`Disk state not found for board: ${boardId}`);
      disk.projectJson = invalidText;
      disk.text = invalidText;
      disk.lastModified = (Number(disk.lastModified) || Date.now()) + 1000;
    }, { boardId, invalidText });
    return;
  }
  const current = await page.evaluate((boardId) => {
    const disk = window.__portfolioDiskByBoardId?.[boardId];
    if (!disk) throw new Error(`Disk state not found for board: ${boardId}`);
    return { projectJson: disk.projectJson || '', historyJson: disk.historyJson || '', attachments: disk.attachments || {} };
  }, boardId);
  let currentRevision = 0;
  let currentBaseline = '';
  try {
    const parsedCurrent = JSON.parse(current.projectJson) as { meta?: { revision?: number }; system?: { storage?: { baselineEventId?: string } } };
    currentRevision = parsedCurrent.meta?.revision || 0;
    currentBaseline = parsedCurrent.system?.storage?.baselineEventId || '';
  } catch { /* ignore invalid prior disk */ }
  const draft = cloneSerializable(payload) as LooseBoardData;
  if (!isRecord(draft.meta)) draft.meta = {};
  if (!preserveRevision) {
    draft.meta.revision = Math.max(Number(draft.meta.revision) || 0, currentRevision) + 1;
  }
  const bundle = boardToV1Folder(draft, current.attachments);
  let nextProjectJson = bundle.projectJson;
  let nextHistoryJson = bundle.historyJson;
  // Keep baselineEventId consistent if payload had no timeline of its own.
  if (currentBaseline && !draft.extensions?.timeline) {
    const proj = JSON.parse(nextProjectJson) as { system?: { storage?: { baselineEventId?: string } } };
    if (proj.system?.storage) proj.system.storage.baselineEventId = currentBaseline;
    nextProjectJson = JSON.stringify(proj, null, 2);
    nextHistoryJson = current.historyJson;
  }
  const reconstructed = reconstructBoardFromV1Folder(nextProjectJson, nextHistoryJson, bundle.attachments);
  await page.evaluate(({ boardId, nextProjectJson, nextHistoryJson, attachments, reconstructed }) => {
    const disk = window.__portfolioDiskByBoardId?.[boardId];
    if (!disk) throw new Error(`Disk state not found for board: ${boardId}`);
    disk.projectJson = nextProjectJson;
    disk.historyJson = nextHistoryJson;
    disk.attachments = attachments;
    disk.text = reconstructed;
    disk.lastModified = (Number(disk.lastModified) || Date.now()) + 1000;
  }, { boardId, nextProjectJson, nextHistoryJson, attachments: bundle.attachments, reconstructed });
}

// Runs the app's external-change check the way the browser does: a window
// focus event. A focus that lands while a check is already running is ignored
// by the app, so keep re-focusing until every seeded writable file has been
// opened again, then let the (microtask-only) fake reads settle.
async function triggerExternalFileCheck(page: Page) {
  const before = await page.evaluate(() => ({ ...(window.__portfolioFileOpensByBoardId || {}) }));
  await expect.poll(() => page.evaluate((before) => {
    const opens = window.__portfolioFileOpensByBoardId || {};
    const labels = Object.keys(before);
    if (labels.every((label) => opens[label] > before[label])) return true;
    window.dispatchEvent(new Event('focus'));
    return false;
  }, before), { intervals: [50, 100, 250] }).toBe(true);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function portfolioTitlesInColumn(page: Page, status = 'backlog') {
  const titles = await page.locator(`#portfolio-${status}-column .portfolio-task-card .task-title`).allTextContents();
  return titles.map((t) => t.trim());
}

// Controls writes to one seeded board's fake file: hold each write until the
// test releases it, and/or fail the next N writes. Only the fake disk changes;
// the seeded handle's createWritable() consults this control on every write.
async function installControlledPortfolioWriter(
  page: Page,
  { boardId, holdWrites = false, failWrites = 0 }: { boardId: string; holdWrites?: boolean; failWrites?: number }
) {
  await page.evaluate(({ boardId, holdWrites, failWrites }) => {
    if (!window.__portfolioDiskByBoardId || !window.__portfolioDiskByBoardId[boardId]) {
      throw new Error(`Disk state not found for board: ${boardId}`);
    }
    window.__portfolioTestWrites = [];
    window.__portfolioWriteControl = {
      boardId,
      holdWrites: Boolean(holdWrites),
      failRemaining: Math.max(0, Number(failWrites) || 0),
      attempts: 0,
      active: 0,
      maxActive: 0,
      pendingResolvers: [],
      pendingReleases: 0
    };
    window.__releaseNextPortfolioWrite = () => {
      const ctl = window.__portfolioWriteControl;
      if (!ctl) return false;
      const next = ctl.pendingResolvers.shift();
      if (typeof next === 'function') {
        next();
        return true;
      }
      ctl.pendingReleases = (ctl.pendingReleases || 0) + 1;
      return true;
    };
  }, { boardId, holdWrites, failWrites });
}

export {
  FIXED_TIMESTAMP,
  boardToV1Folder,
  reconstructBoardFromV1Folder,
  buildBoardPayload,
  gotoApp,
  seedPortfolioBoards,
  portfolioBoardChip,
  selectPortfolioBoard,
  readSavedBoard,
  waitForBoardWrites,
  identifyOpenProjects,
  portfolioCard,
  openFiltersPanel,
  setBoardSearch,
  focusIsInside,
  closeDialogBy,
  portfolioProjectChipButtons,
  openTaskEditor,
  renameTaskViaEditor,
  showTimeline,
  setTimelineSlider,
  appMessage,
  answerAppMessage,
  confirmWorkitemChanges,
  dragWithMouse,
  mockNewProjectFlow,
  mockImportProjectsPicker,
  mutateExternalBoardFile,
  triggerExternalFileCheck,
  portfolioTitlesInColumn,
  installControlledPortfolioWriter
};

// Preferences and project actions live in their header menus.
export async function toggleTheme(page: Page) {
  const dark = await page.locator('html').getAttribute('data-theme') === 'dark';
  await page.locator('#appSettingsBtn').click();
  await page.locator('input[name="color-mode"]').nth(dark ? 0 : 1).check();
  await page.keyboard.press('Escape');
}

export async function toggleLanguage(page: Page) {
  const portuguese = await page.locator('html').getAttribute('lang') === 'pt-PT';
  await page.locator('#appSettingsBtn').click();
  await page.locator('input[name="language"]').nth(portuguese ? 0 : 1).check();
  await page.keyboard.press('Escape');
}

export async function openProjectPicker(page: Page) {
  if (!await page.locator('#portfolioBoardsChips').isVisible()) await page.locator('#projectPickerBtn').click();
  await expect(page.locator('#portfolioBoardsChips')).toBeVisible();
}

export async function openProjectSettingsFromPicker(page: Page, title?: string) {
  await openProjectPicker(page);
  const target = page.getByRole('button', { name: title ? `Settings for ${title}` : /^Settings for /, exact: Boolean(title), includeHidden: true }).first();
  const product = target.locator('xpath=ancestor::details');
  if (await product.count() && !await product.evaluate((node) => (node as HTMLDetailsElement).open)) await product.locator('summary').click();
  await target.click();
}

export async function selectTableView(page: Page, view: string) {
  const option = page.locator(`[data-table-view="${view}"]`);
  if (!await option.isVisible()) await page.locator('#tableViewBtn').click();
  await option.click();
}

export async function confirmCsvExport(page: Page, separator = ',') {
  await page.locator('#appMessageSelection').selectOption(separator === ';' ? '1' : '0');
  await page.locator('#appMessageConfirmBtn').click();
}

export async function openTableSprintActions(page: Page) {
  const menu = page.locator('#tableSprintActions');
  if (await menu.locator(':scope > button').getAttribute('aria-expanded') !== 'true') await menu.locator(':scope > button').click();
}
