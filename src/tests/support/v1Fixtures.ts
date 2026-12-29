import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAttachmentReference } from '../../src/domain/attachmentReferences';
import { attachmentsFromHashes, parseProjectText } from '../../src/domain/projectFormat';
import {
  archivesFromRecordHistory,
  eventFromFile,
  isHistoryFileV1,
  type Archives
} from '../../src/domain/projectHistoryFormat';
import { cloneSerializable } from '../../src/domain/serializable';
import type { TimelineEvent } from '../../src/domain/types';
import { isRecord } from '../../src/domain/util';
import { attachHistoryArchives } from '../../src/infrastructure/persistence/projectDirectory';

function mergeArchives(persisted: Archives, incoming: Archives): Archives {
  const result = cloneSerializable(persisted);
  for (const [key, entry] of Object.entries(incoming)) {
    const existing = result[key];
    const combined = [...(existing?.history || []), ...entry.history];
    result[key] = { history: [...new Map(combined.map((item) => [item.id, item])).values()] };
  }
  return result;
}

function restoreInlineDataUrls(value: unknown, attachments: Record<string, string>, seen = new Map<object, unknown>()): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) return seen.get(value);
    const out: unknown[] = [];
    seen.set(value, out);
    for (const item of value) out.push(restoreInlineDataUrls(item, attachments, seen));
    return out;
  }
  if (!isRecord(value)) return value;
  if (seen.has(value)) return seen.get(value);
  const result: Record<string, unknown> = {};
  seen.set(value, result);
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
    result[key] = restoreInlineDataUrls(child, attachments, seen);
  }
  return result;
}

export function loadV1Fixture<T = any>(folderPath: string): T {
  const projectText = readFileSync(join(folderPath, 'project.json'), 'utf8');
  const parsed = parseProjectText(projectText);
  const attachments: Record<string, string> = {};
  const attachmentsDir = join(folderPath, 'attachments');
  if (existsSync(attachmentsDir)) {
    for (const name of readdirSync(attachmentsDir)) {
      if (name.startsWith('.')) continue;
      attachments[name] = readFileSync(join(attachmentsDir, name)).toString('base64');
    }
  }
  const historyPath = join(folderPath, 'history.json');
  if (existsSync(historyPath)) {
    const rawHistory: unknown = JSON.parse(readFileSync(historyPath, 'utf8'));
    if (isHistoryFileV1(rawHistory)) {
      const baseEvents = (rawHistory.events || []) as (Record<string, unknown> & { id: string })[];
      let archives = archivesFromRecordHistory(rawHistory.recordHistory);
      const known = new Map(baseEvents.map((event) => [event.id, event]));
      const committed = new Set<string>();
      const stages: { id: string; events: (Record<string, unknown> & { id: string })[]; archives: Archives }[] = [];
      for (const entry of (Array.isArray(rawHistory.transactions) ? rawHistory.transactions : []) as unknown[]) {
        if (!isRecord(entry) || typeof entry.id !== 'string') continue;
        if (entry.kind === 'commit') committed.add(entry.id);
        else if (entry.kind === 'stage' && Array.isArray(entry.events)) {
          stages.push({
            id: entry.id,
            events: entry.events as (Record<string, unknown> & { id: string })[],
            archives: archivesFromRecordHistory(entry.recordHistory)
          });
        }
      }
      for (const stage of stages) {
        if (!committed.has(stage.id)) continue;
        for (const event of stage.events) known.set(event.id, event);
        archives = mergeArchives(archives, stage.archives);
      }
      const projectId = String(rawHistory.projectId || parsed.extensions.project?.id || '');
      const events = [...known.values()].map((event) => eventFromFile(attachmentsFromHashes(event, projectId)) as TimelineEvent);
      if (events.length > 0) {
        parsed.extensions.timeline = {
          version: 1,
          baselineEventId: String(rawHistory.baselineEventId || events[0]?.id || ''),
          events
        };
      }
      attachHistoryArchives(parsed, attachmentsFromHashes(archives, projectId), events.length ? events : undefined);
    }
  }
  return restoreInlineDataUrls(parsed, attachments) as T;
}

export function listV1FixtureFolders(dirPath: string): string[] {
  return readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dirPath, entry.name, 'project.json')))
    .map((entry) => join(dirPath, entry.name))
    .sort();
}
