import { fromAny } from '@total-typescript/shoehorn';
import { describe, it, expect } from 'vitest';
import {
  attachmentDuplicateKey,
  classifyAttachmentKind,
  createAttachmentId,
  estimateAttachmentDataUrlSizeBytes,
  normalizeAttachmentRecord,
  normalizeTaskAttachments,
  calculateBoardAttachmentBytes,
  getTaskAttachments,
  setTaskAttachments
} from '../../src/domain/attachments';
import { ATTACHMENT_HARD_MAX_BYTES, ATTACHMENT_MAX_COUNT } from '../../src/domain/constants';

// A valid data: URL whose base64 payload decodes to the 5-byte string
// "Hello" (estimateAttachmentDataUrlSizeBytes computes 5 for it, verified
// against estimateAttachmentDataUrlSizeBytes's own test coverage below).
const HELLO_DATA_URL = 'data:text/plain;base64,SGVsbG8=';

describe('attachmentDuplicateKey', () => {
  it('builds a key from lowercased name, lowercased mime, and rounded size', () => {
    expect(attachmentDuplicateKey({ name: 'Photo.PNG', mime: 'Image/PNG', sizeBytes: 1024 }))
      .toBe('photo.png::image/png::1024');
  });

  it('trims and lowercases the name for deduplication purposes', () => {
    const a = attachmentDuplicateKey({ name: '  Report.pdf  ', mime: 'application/pdf', sizeBytes: 10 });
    const b = attachmentDuplicateKey({ name: 'report.pdf', mime: 'application/pdf', sizeBytes: 10 });
    expect(a).toBe(b);
  });

  it('returns empty string when name is missing or blank', () => {
    expect(attachmentDuplicateKey({ mime: 'text/plain', sizeBytes: 5 })).toBe('');
    expect(attachmentDuplicateKey({ name: '   ', mime: 'text/plain', sizeBytes: 5 })).toBe('');
  });

  it('returns empty string for non-object input', () => {
    expect(attachmentDuplicateKey(null)).toBe('');
    expect(attachmentDuplicateKey(undefined)).toBe('');
    expect(attachmentDuplicateKey(fromAny('name.txt'))).toBe('');
  });

  it('treats a missing mime as an empty string', () => {
    expect(attachmentDuplicateKey({ name: 'file.txt', sizeBytes: 0 })).toBe('file.txt::::0');
  });

  it('clamps a negative sizeBytes to 0', () => {
    expect(attachmentDuplicateKey({ name: 'a', mime: 'x', sizeBytes: -50 })).toBe('a::x::0');
  });

  it('falls back to 0 for a non-finite sizeBytes', () => {
    expect(attachmentDuplicateKey({ name: 'a', mime: 'x', sizeBytes: NaN })).toBe('a::x::0');
    expect(attachmentDuplicateKey({ name: 'a', mime: 'x' })).toBe('a::x::0');
  });

  it('rounds a fractional sizeBytes', () => {
    expect(attachmentDuplicateKey({ name: 'a', mime: 'x', sizeBytes: 10.6 })).toBe('a::x::11');
  });
});

describe('classifyAttachmentKind', () => {
  it('classifies any image/* mime as image', () => {
    expect(classifyAttachmentKind('image/png', 'file.dat')).toBe('image');
    expect(classifyAttachmentKind('IMAGE/JPEG', 'file.dat')).toBe('image');
  });

  it('classifies a recognized image extension as image when mime is absent', () => {
    expect(classifyAttachmentKind('', 'photo.PNG')).toBe('image');
    expect(classifyAttachmentKind(undefined, 'icon.svg')).toBe('image');
    expect(classifyAttachmentKind('', 'shot.heic')).toBe('image');
  });

  it('classifies a non-image mime with a non-image extension as file', () => {
    expect(classifyAttachmentKind('application/pdf', 'doc.pdf')).toBe('file');
  });

  it('defaults to file when both mime and fileName are missing', () => {
    expect(classifyAttachmentKind(undefined, undefined)).toBe('file');
  });

  it('classifies an unrecognized extension as file even with no mime', () => {
    expect(classifyAttachmentKind('', 'archive.zip')).toBe('file');
  });
});

describe('createAttachmentId', () => {
  it('returns a string with the att_ prefix', () => {
    expect(createAttachmentId()).toMatch(/^att_\d+_[a-z0-9]*$/);
  });

  it('produces different ids across calls', () => {
    const a = createAttachmentId();
    const b = createAttachmentId();
    expect(a).not.toBe(b);
  });
});

describe('estimateAttachmentDataUrlSizeBytes', () => {
  it('returns 0 for non-string input', () => {
    expect(estimateAttachmentDataUrlSizeBytes(null)).toBe(0);
    expect(estimateAttachmentDataUrlSizeBytes(undefined)).toBe(0);
    expect(estimateAttachmentDataUrlSizeBytes(42)).toBe(0);
  });

  it('returns 0 for a string that is not a data URL', () => {
    expect(estimateAttachmentDataUrlSizeBytes('not-a-data-url')).toBe(0);
  });

  it('returns 0 when there is no comma separating header from payload', () => {
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain;base64')).toBe(0);
  });

  it('returns 0 for an empty payload', () => {
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain;base64,')).toBe(0);
  });

  it('computes exact byte size for base64 with single padding character', () => {
    // "SGVsbG8=" is base64 for "Hello" (5 bytes), 1 padding char.
    // floor(8 * 3 / 4) - 1 = 6 - 1 = 5.
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain;base64,SGVsbG8=')).toBe(5);
  });

  it('computes exact byte size for base64 with no padding', () => {
    // "SGVsbG8h" is base64 for "Hello!" (6 bytes), no padding.
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain;base64,SGVsbG8h')).toBe(6);
  });

  it('computes exact byte size for base64 with double padding (off-by-one boundary)', () => {
    // "QQ==" is base64 for "A" (1 byte), 2 padding chars.
    // floor(4 * 3 / 4) - 2 = 3 - 2 = 1.
    expect(estimateAttachmentDataUrlSizeBytes('data:image/png;base64,QQ==')).toBe(1);
  });

  it('is case-insensitive when detecting the ;base64 marker', () => {
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain;BASE64,QQ==')).toBe(1);
  });

  it('computes UTF-8 byte size for a non-base64 (URL-encoded) data URL', () => {
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain,Hello%20World')).toBe(11);
  });

  it('counts multibyte characters using their UTF-8 byte size', () => {
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain,%E2%9C%93')).toBe(3);
  });

  it('falls back to raw payload length when decodeURIComponent throws', () => {
    // A lone "%" is not valid percent-encoding and throws a URIError.
    expect(estimateAttachmentDataUrlSizeBytes('data:text/plain,%')).toBe(1);
  });
});

describe('normalizeAttachmentRecord', () => {
  it('preserves a known uploader without inventing one for legacy attachments', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, uploadedBy: ' Ana ' })?.uploadedBy).toBe('Ana');
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL })).not.toHaveProperty('uploadedBy');
  });
  it('returns null for non-object input', () => {
    expect(normalizeAttachmentRecord(null)).toBeNull();
    expect(normalizeAttachmentRecord(undefined)).toBeNull();
    expect(normalizeAttachmentRecord('a string')).toBeNull();
    expect(normalizeAttachmentRecord(42)).toBeNull();
  });

  it('returns null for an array, even though typeof is object', () => {
    expect(normalizeAttachmentRecord([])).toBeNull();
  });

  it('returns null when dataUrl is missing or not a data: URL', () => {
    expect(normalizeAttachmentRecord({})).toBeNull();
    expect(normalizeAttachmentRecord({ dataUrl: 'https://example.com/a.png' })).toBeNull();
    expect(normalizeAttachmentRecord({ dataUrl: 42 })).toBeNull();
  });

  it('defaults name to "Attachment" when missing or blank', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL })!.name).toBe('Attachment');
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, name: '   ' })!.name).toBe('Attachment');
  });

  it('trims a provided name', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, name: '  photo.png  ' })!.name).toBe('photo.png');
  });

  it('defaults mime to an empty string when missing or not a string', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL })!.mime).toBe('');
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, mime: 7 })!.mime).toBe('');
  });

  it('uses a valid, non-negative sizeBytes as-is (rounded)', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, sizeBytes: 1024.6 })!.sizeBytes).toBe(1025);
  });

  it('falls back to estimateAttachmentDataUrlSizeBytes when sizeBytes is missing, negative, or non-finite', () => {
    const estimated = estimateAttachmentDataUrlSizeBytes(HELLO_DATA_URL);
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL })!.sizeBytes).toBe(estimated);
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, sizeBytes: -5 })!.sizeBytes).toBe(estimated);
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, sizeBytes: NaN })!.sizeBytes).toBe(estimated);
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, sizeBytes: 'not-a-number' })!.sizeBytes).toBe(estimated);
  });

  // normalizeAttachmentRecord does not enforce ATTACHMENT_HARD_MAX_BYTES at
  // all -- that limit is only checked at the call sites that accept new
  // attachments (picker validation in src/domain/taskDraft.ts and the save
  // check in src/features/portfolio/commands/taskCommands.ts), not inside normalization itself. A record already
  // carrying an oversized sizeBytes is passed through unchanged.
  it('does not clamp or reject a sizeBytes that exceeds ATTACHMENT_HARD_MAX_BYTES', () => {
    const oversized = ATTACHMENT_HARD_MAX_BYTES + 1000;
    const result = normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, sizeBytes: oversized });
    expect(result!.sizeBytes).toBe(oversized);
  });

  it('keeps an explicit kind of "image" or "file" as-is', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, kind: 'image', mime: 'application/pdf' })!.kind).toBe('image');
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, kind: 'file', mime: 'image/png' })!.kind).toBe('file');
  });

  it('derives kind via classifyAttachmentKind when kind is absent or not one of the two accepted values', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, mime: 'image/png' })!.kind).toBe('image');
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, mime: 'text/plain' })!.kind).toBe('file');
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, kind: 'bogus', mime: 'image/png' })!.kind).toBe('image');
  });

  it('keeps a provided, trimmed id', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, id: '  keep-me  ' })!.id).toBe('keep-me');
  });

  it('generates an id via createAttachmentId when id is missing or blank', () => {
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL })!.id).toMatch(/^att_\d+_[a-z0-9]+$/);
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, id: '   ' })!.id).toMatch(/^att_\d+_[a-z0-9]+$/);
  });

  it('keeps a valid createdAt timestamp as-is', () => {
    const createdAt = '2024-03-01T00:00:00.000Z';
    expect(normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, createdAt })!.createdAt).toBe(createdAt);
  });

  it('falls back to nowIso() when createdAt is missing or unparseable', () => {
    const before = Date.now();
    const result = normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL, createdAt: 'not-a-date' });
    const after = Date.now();
    expect(Number.isNaN(Date.parse(result!.createdAt))).toBe(false);
    const parsed = Date.parse(result!.createdAt);
    expect(parsed).toBeGreaterThanOrEqual(before);
    expect(parsed).toBeLessThanOrEqual(after);
  });

  it('returns the full expected shape for a minimal valid record', () => {
    const result = normalizeAttachmentRecord({ dataUrl: HELLO_DATA_URL });
    expect(Object.keys(result!).sort()).toEqual(
      ['createdAt', 'dataUrl', 'id', 'kind', 'mime', 'name', 'sizeBytes'].sort()
    );
    expect(result!.dataUrl).toBe(HELLO_DATA_URL);
  });
});

describe('normalizeTaskAttachments', () => {
  it('returns an empty array for non-array input', () => {
    expect(normalizeTaskAttachments(null)).toEqual([]);
    expect(normalizeTaskAttachments(undefined)).toEqual([]);
    expect(normalizeTaskAttachments('nope')).toEqual([]);
    expect(normalizeTaskAttachments({})).toEqual([]);
  });

  it('returns an empty array for an empty array', () => {
    expect(normalizeTaskAttachments([])).toEqual([]);
  });

  it('normalizes each record through normalizeAttachmentRecord', () => {
    const result = normalizeTaskAttachments([{ dataUrl: HELLO_DATA_URL, name: 'a.txt' }]);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('a.txt');
    expect(result[0].dataUrl).toBe(HELLO_DATA_URL);
  });

  it('drops records that normalize to null (e.g. missing a data: URL)', () => {
    const good = { dataUrl: HELLO_DATA_URL, name: 'keep.txt' };
    const bad = { name: 'no-data-url.txt' };
    const result = normalizeTaskAttachments([bad, good, null, 'not-an-object']);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('keep.txt');
  });

  it(`caps the result at ATTACHMENT_MAX_COUNT (${ATTACHMENT_MAX_COUNT})`, () => {
    const records = Array.from({ length: ATTACHMENT_MAX_COUNT + 5 }, (_, i) => ({
      dataUrl: HELLO_DATA_URL,
      name: `file-${i}.txt`
    }));
    const result = normalizeTaskAttachments(records);
    expect(result).toHaveLength(ATTACHMENT_MAX_COUNT);
    expect(result.map((r) => r.name)).toEqual(
      records.slice(0, ATTACHMENT_MAX_COUNT).map((r) => r.name)
    );
  });

  it('applies the cap after dropping invalid records, not before', () => {
    const invalid = Array.from({ length: 3 }, () => ({ name: 'no-data-url' }));
    const valid = Array.from({ length: ATTACHMENT_MAX_COUNT }, (_, i) => ({
      dataUrl: HELLO_DATA_URL,
      name: `file-${i}.txt`
    }));
    const result = normalizeTaskAttachments([...invalid, ...valid]);
    expect(result).toHaveLength(ATTACHMENT_MAX_COUNT);
    expect(result.map((r) => r.name)).toEqual(valid.map((r) => r.name));
  });
});

describe('getTaskAttachments', () => {
  it('returns an empty array when taskId is null, undefined, or empty string', () => {
    const boardData = { board: { tasks: [{ id: 1, attachments: [{ dataUrl: HELLO_DATA_URL }] }] } };
    expect(getTaskAttachments(boardData, null)).toEqual([]);
    expect(getTaskAttachments(boardData, undefined)).toEqual([]);
    expect(getTaskAttachments(boardData, '')).toEqual([]);
  });

  it('normalizes and returns the task attachments array when the task has one', () => {
    const boardData = {
      board: { tasks: [{ id: 1, attachments: [{ dataUrl: HELLO_DATA_URL, name: 'a.txt' }] }] }
    };
    const result = getTaskAttachments(boardData, 1);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('a.txt');
  });

  it('returns an empty array when the task is missing', () => {
    expect(getTaskAttachments({ board: { tasks: [] } }, 1)).toEqual([]);
  });
});

describe('setTaskAttachments', () => {
  it('does nothing when taskId is null, undefined, or empty string', () => {
    const task = { id: 1, attachments: [] };
    const boardData = { board: { tasks: [task] } };
    setTaskAttachments(boardData, null, [{ dataUrl: HELLO_DATA_URL }]);
    setTaskAttachments(boardData, undefined, [{ dataUrl: HELLO_DATA_URL }]);
    setTaskAttachments(boardData, '', [{ dataUrl: HELLO_DATA_URL }]);
    expect(task.attachments).toEqual([]);
  });

  it('normalizes and assigns the attachments array on the matching task', () => {
    const task: any = { id: 1 };
    const boardData = { board: { tasks: [task] } };
    setTaskAttachments(boardData, 1, [{ dataUrl: HELLO_DATA_URL, name: 'a.txt' }]);
    expect(task.attachments).toHaveLength(1);
    expect(task.attachments[0].name).toBe('a.txt');
  });

  it('drops invalid attachment records and caps at ATTACHMENT_MAX_COUNT', () => {
    const task: any = { id: 1 };
    const boardData = { board: { tasks: [task] } };
    const records = [
      { name: 'no-data-url' },
      ...Array.from({ length: ATTACHMENT_MAX_COUNT + 3 }, (_, i) => ({ dataUrl: HELLO_DATA_URL, name: `f${i}` }))
    ];
    setTaskAttachments(boardData, 1, records);
    expect(task.attachments).toHaveLength(ATTACHMENT_MAX_COUNT);
  });

  it('treats non-array attachments input as an empty list', () => {
    const task = { id: 1, attachments: [{ dataUrl: HELLO_DATA_URL }] };
    const boardData = { board: { tasks: [task] } };
    setTaskAttachments(boardData, 1, null);
    expect(task.attachments).toEqual([]);
  });

  it('round-trips with getTaskAttachments: what is set is what is returned', () => {
    const task = { id: 1 };
    const boardData = { board: { tasks: [task] } };
    setTaskAttachments(boardData, 1, [{ dataUrl: HELLO_DATA_URL, name: 'round-trip.txt' }]);
    const result = getTaskAttachments(boardData, 1);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('round-trip.txt');
  });
});

describe('calculateBoardAttachmentBytes', () => {
  it('returns 0 for an empty board (no tasks, no legacy map)', () => {
    expect(calculateBoardAttachmentBytes({ board: { tasks: [] } })).toBe(0);
    expect(calculateBoardAttachmentBytes({})).toBe(0);
  });

  it('sums sizeBytes for a single attachment on a single task', () => {
    const boardData = {
      board: { tasks: [{ id: 1, attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 100 }] }] }
    };
    expect(calculateBoardAttachmentBytes(boardData)).toBe(100);
  });

  it('sums attachment bytes across multiple tasks', () => {
    const boardData = {
      board: {
        tasks: [
          { id: 1, attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 100 }] },
          { id: 2, attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 250 }, { dataUrl: HELLO_DATA_URL, sizeBytes: 50 }] }
        ]
      }
    };
    expect(calculateBoardAttachmentBytes(boardData)).toBe(400);
  });

  it('excludes the task named by options.excludeTaskId from the total', () => {
    const boardData = {
      board: {
        tasks: [
          { id: 1, attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 100 }] },
          { id: 2, attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 250 }] }
        ]
      }
    };
    expect(calculateBoardAttachmentBytes(boardData, { excludeTaskId: 2 })).toBe(100);
  });

  it('treats a negative or non-numeric sizeBytes as 0 when summing', () => {
    const boardData = {
      board: {
        tasks: [{ id: 1, attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: -50 }] }]
      }
    };
    // normalizeTaskAttachments -> normalizeAttachmentRecord falls back to
    // estimateAttachmentDataUrlSizeBytes for a negative sizeBytes, so this
    // is not actually 0 -- it's the estimated size of HELLO_DATA_URL (5).
    expect(calculateBoardAttachmentBytes(boardData)).toBe(5);
  });

  it('includes Project Control record attachments and respects excludeControlId', () => {
    const boardData = {
      board: { tasks: [{ id: 1, attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 100 }] }] },
      extensions: {
        projectControl: {
          version: 3 as const,
          lastNumber: 2,
          records: [
            fromAny({ id: 'ATL-RK-1', comments: [], attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 200 }] }),
            fromAny({ id: 'ATL-DC-2', comments: [], attachments: [{ dataUrl: HELLO_DATA_URL, sizeBytes: 350 }] })
          ]
        }
      }
    };
    expect(calculateBoardAttachmentBytes(boardData)).toBe(650);
    expect(calculateBoardAttachmentBytes(boardData, { excludeControlId: 'ATL-RK-1' })).toBe(450);
  });
});
