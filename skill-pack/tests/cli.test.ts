import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { BoardFile, BoardFileHandle, ProjectDirectoryHandle } from '@/infrastructure/browser/types';
import { openProjectDirectory, readDirectoryHistory } from '@/infrastructure/persistence/projectDirectory';
import { validateBoardData } from '@/domain/board';
import { parseConversations } from '@/domain/comments';
import { attachmentsFromHashes, fromProjectFile } from '@/domain/projectFormat';
import { reconstructBoardStateFromTimeline } from '@/domain/timeline';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packRoot, '..');
const cliPath = path.join(packRoot, 'skills', 'teamos-board', 'scripts', 'teamos-cli.mjs');
const installerPath = path.join(packRoot, 'install.mjs');
const exampleProjectDir = path.join(repoRoot, 'test-board', 'teamos-development');

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (tempDirs.length) {
        const dir = tempDirs.pop()!;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

function runCli(args: string[], options: { cwd?: string; expectFail?: boolean } = {}): ReturnType<typeof JSON.parse> {
    const write = args[0] !== 'discover' && !['list','get','show','analytics','overview','activity','summary','health','history'].includes(args[1]);
    if (write && !args.includes('--dry-run') && !args.includes('--apply')) {
        const preview = runCli([...args, '--dry-run'], { cwd: options.cwd, expectFail: options.expectFail });
        if (options.expectFail) return preview;
        if (preview.required?.includes('automation-choice')) return runCli([...args, '--skip-automations'], options);
        return runCli([...args, '--apply', preview.token, ...(preview.required || []).map((s: string) => `--${s}`)], options);
    }
    try {
        const stdout = execFileSync(process.execPath, [cliPath, ...args], {
            cwd: options.cwd || packRoot,
            env: { ...process.env, TEAMOS_AUTHOR: 'Ana' },
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe']
        });
        if (options.expectFail) throw new Error(`Expected CLI to fail, but succeeded:\n${stdout}`);
        return JSON.parse(stdout);
    } catch (error) {
        if (!options.expectFail) {
            const err = error as { stderr?: string; stdout?: string; message?: string };
            throw new Error(`CLI failed unexpectedly: ${err.stderr || err.stdout || err.message}`);
        }
        const err = error as { stderr?: string };
        if (!err.stderr) throw error;
        return JSON.parse(err.stderr);
    }
}

/** Minimal Node fs adapter implementing TeamOS's browser ProjectDirectoryHandle for round-trip checks. */
function makeNodeDirectoryHandle(dirPath: string): ProjectDirectoryHandle {
    const makeFileHandle = (filePath: string): BoardFileHandle => ({
        name: path.basename(filePath),
        async getFile(): Promise<BoardFile> {
            const buf = fs.readFileSync(filePath);
            const stat = fs.statSync(filePath);
            const blob = new Blob([buf]);
            return {
                name: path.basename(filePath),
                size: stat.size,
                lastModified: stat.mtimeMs,
                text: () => Promise.resolve(buf.toString('utf8')),
                slice: (start?: number, end?: number) => blob.slice(start, end)
            };
        },
        async createWritable() {
            const chunks: string[] = [];
            return {
                async write(chunk: string | Blob | Uint8Array) {
                    if (typeof chunk === 'string') chunks.push(chunk);
                    else if (chunk instanceof Blob) chunks.push(await chunk.text());
                    else chunks.push(Buffer.from(chunk).toString('utf8'));
                },
                async close() {
                    fs.writeFileSync(filePath, chunks.join(''), 'utf8');
                }
            };
        }
    });

    const handle: ProjectDirectoryHandle = {
        kind: 'directory',
        name: path.basename(dirPath),
        async getFileHandle(name: string) {
            const full = path.join(dirPath, name);
            if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new Error(`Not found: ${name}`);
            return makeFileHandle(full);
        },
        async getDirectoryHandle(name: string) {
            const full = path.join(dirPath, name);
            if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) throw new Error(`Not found: ${name}`);
            return makeNodeDirectoryHandle(full);
        },
        async *entries() {
            for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
                yield [entry.name, { kind: entry.isDirectory() ? 'directory' : 'file', name: entry.name }];
            }
        }
    };
    return handle;
}

/** Verify a Project Folder opens, validates, hydrates history, and replays every timeline event cleanly in TeamOS. */
async function assertTeamOsRoundTrip(projectDir: string) {
    const dirHandle = makeNodeDirectoryHandle(projectDir);
    const fileHandle = await openProjectDirectory(dirHandle);
    const history = await readDirectoryHistory(fileHandle);
    expect(history).toBeDefined();
    const raw = JSON.parse(fs.readFileSync(path.join(projectDir, 'project.json'), 'utf8'));
    const data = fromProjectFile(attachmentsFromHashes(raw, String(raw.project.id)));
    data.extensions.timeline = history!.timeline;
    validateBoardData(data);
    parseConversations(data.extensions.conversations, history!.timeline.events);
    // Replay the latest event index to prove timeline reconstruction succeeds cleanly.
    const lastIndex = history!.timeline.events.length - 1;
    const replayed = reconstructBoardStateFromTimeline(data, lastIndex);
    expect(replayed.board.tasks.length).toBe(data.board.tasks.length);
    return { data, timeline: history!.timeline };
}

describe('preview and installation safety', () => {
    function setup() {
        const cwd = makeTempDir('teamos-guard-');
        runCli(['project', 'create', '--title', 'Checkout', '--members', 'Ana', '--acronym', 'CHKT'], { cwd });
        const raw = (...args: string[]) => {
            const r = spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8', env: { ...process.env, TEAMOS_AUTHOR: 'Ana' } });
            return JSON.parse(r.stdout || r.stderr);
        };
        const state = () => ['project.json', 'history.json'].map(name => fs.readFileSync(path.join(cwd, 'checkout', name), 'utf8'));
        return { cwd, raw, state };
    }

    it('requires a valid member for every CLI write and keeps queries available', () => {
        const { cwd, state } = setup();
        const initial = state();
        const invoke = (author: string, ...args: string[]) => {
            const result = spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8', env: { ...process.env, TEAMOS_AUTHOR: author } });
            return JSON.parse(result.stdout || result.stderr);
        };
        expect(invoke('', 'workitem', 'list').total).toBe(0);
        expect(invoke('', 'workitem', 'create', '--title', 'Test', '--dry-run').error.code).toBe('AUTHOR_REQUIRED');
        expect(invoke('Missing', 'project', 'update', '--title', 'Test', '--dry-run').error.code).toBe('UNKNOWN_AUTHOR');
        expect(state()).toEqual(initial);
    });

    it('never applies an unknown switch, a read-only write, a changed plan or a stale preview', () => {
        const { raw, state } = setup();
        const cmd = ['workitem', 'create', '--title', 'Draft'];
        const initial = state();
        expect(raw(...cmd, '--dryrun').error?.code).toBe('INVALID_INPUT');
        expect(raw(...cmd).error.code).toBe('PREVIEW_REQUIRED');
        expect(raw(...cmd, '--read-only', '--dry-run').error.code).toBe('READ_ONLY');
        const { token } = raw(...cmd, '--dry-run');
        expect(raw(...cmd, '--priority', 'high', '--apply', token).error.code).toBe('CONFLICT');
        expect(state()).toEqual(initial);
        expect(raw(...cmd, '--apply', token).changed).toBe(true);
        const written = state();
        expect(raw(...cmd, '--apply', token).error.code).toBe('CONFLICT');
        expect(state()).toEqual(written);
    });

    it('rejects a batch containing an unsupported operation without changing the project or journal', () => {
        const { raw, state } = setup();
        const before = state();
        const batch = [['workitem', 'create', '--title', 'Check totals'], ['history', 'rewrite']];
        const preview = raw('batch', '--json', JSON.stringify(batch), '--dry-run');
        expect(preview.error.code).toBe('INVALID_INPUT');
        expect(preview.token).toBeUndefined();
        expect(state()).toEqual(before);
    });

    it('keeps the source intact when mirroring a release unpacked in place', () => {
        const cwd = makeTempDir('teamos-release-');
        const skills = path.join(cwd, '.agents', 'skills');
        fs.cpSync(path.join(packRoot, 'skills'), skills, { recursive: true });
        fs.copyFileSync(installerPath, path.join(cwd, 'install.mjs'));
        execFileSync(process.execPath, ['install.mjs', '.', '--claude'], { cwd });
        expect(fs.existsSync(path.join(skills, 'teamos-board', 'SKILL.md'))).toBe(true);
        expect(fs.existsSync(path.join(cwd, '.claude/skills/teamos-board/scripts/teamos-cli.mjs'))).toBe(true);
    });

    it('validates the entire batch before one journal transaction; preserves PRs and inherited fields', async () => {
        const { raw, state, cwd } = setup();
        const first = ['workitem','create','--type','story','--title','Parent'];
        const initial = state();
        expect(raw('batch','--json',JSON.stringify([first,['workitem','update','$1','--tags','missing']]),'--dry-run').error.code).toBe('UNKNOWN_TAG');
        expect(state()).toEqual(initial);
        const steps = [first, ['workitem','create','--title','Child','--parent','$1','--phase','inherit'],
            ['workitem','update','$2','--prs','https://github.com/example/demo/pull/1'],
            ['workitem','update','$2','--prs','https://github.com/example/demo/pull/2'],
            ['workitem','update','US-1','--acceptance-criteria','Observable outcome']];
        const cmd = ['batch','--json',JSON.stringify(steps)];
        const preview = raw(...cmd,'--dry-run');
        expect(preview.changes[0].fields.acceptanceCriteria.after).toBe('Observable outcome');
        expect(state()).toEqual(initial);
        expect(raw(...cmd,'--apply',preview.token).verified).toBe(true);
        expect(JSON.parse(state()[1]).transactions).toHaveLength(2);
        expect(raw('workitem','get','TK-2').pullRequests).toHaveLength(2);
        const { data } = await assertTeamOsRoundTrip(path.join(cwd,'checkout'));
        expect(data.board.tasks[1].parentId).toBe(1);
        const cmdDelete = ['workitem','delete','TK-2'];
        const plan = raw(...cmdDelete,'--dry-run');
        expect(raw(...cmdDelete,'--apply',plan.token).error.code).toBe('CONFIRMATION_REQUIRED');
    });

    it('decides automations before the original transition is committed', () => {
        const { raw, cwd, state } = setup();
        runCli(['workitem','create','--type','story','--title','Safari'], { cwd });
        runCli(['workitem','create','--type','task','--title','Child','--parent','US-1'], { cwd });
        runCli(['sprint','create','--title','A','--items','US-1','--start','2026-01-01','--end','2026-01-14'], { cwd });
        runCli(['sprint','start','A'], { cwd });
        const cmd = ['workitem','move','TK-2','--status','doing'];
        const initial = state();
        const preview = raw(...cmd,'--dry-run');
        expect(raw(...cmd,'--apply',preview.token).error.code).toBe('AUTOMATION_CHOICE');
        expect(state()).toEqual(initial);
        runCli([...cmd,'--approve-automations'], { cwd });
        expect(raw('workitem','get','US-1').status).toBe('doing');
        const events = JSON.parse(state()[1]).transactions.at(-2).events;
        expect(events[0].meta).toMatchObject({ author: 'Ana', origin: 'cli' });
        expect(events.find((e: { meta: { automatic?: boolean } }) => e.meta.automatic).meta).toMatchObject({
            author: 'Ana', automationOutcome: 'approved', operationId: events[0].meta.operationId
        });
    });

    it('isolates phase counts and labels missing coverage', () => {
        const cwd = makeTempDir('teamos-coverage-');
        fs.cpSync(exampleProjectDir, path.join(cwd, 'fixture'), { recursive: true });
        fs.mkdirSync(path.join(cwd, 'broken'));
        fs.writeFileSync(path.join(cwd, 'broken/project.json'), '{}');
        const args = ['report', 'overview', '--phase', 'future'];
        const single = runCli(args, { cwd });
        const portfolio = runCli([...args, '--all'], { cwd });
        expect(portfolio.projects[0].counts).toEqual(single.counts);
        expect(portfolio.errors[0].folder).toBe('broken');
        const early = runCli(['report', 'activity', '--start', '2025-01-01', '--end', '2025-01-31'], { cwd });
        expect(early.period.available).toBe(false);
        expect(early.counts.completed).toBeNull();
    });
});

describe('TeamOS Skill Pack CLI & round-trip compatibility', () => {
    it('creates a greenfield project, enforces 4-char unique acronyms, and round-trips through TeamOS', async () => {
        const portfolio = makeTempDir('teamos-portfolio-');

        const dry = runCli(['project', 'create', '--root', portfolio, '--title', 'Mobile App', '--acronym', 'MOBI', '--members', 'Ana,Bruno', '--dry-run']);
        expect(dry.dryRun).toBe(true);
        expect(fs.existsSync(path.join(portfolio, 'mobile-app'))).toBe(false);

        const created = runCli(['project', 'create', '--root', portfolio, '--title', 'Mobile App', '--acronym', 'MOBI', '--product', 'Core', '--members', 'Ana,Bruno']);
        expect(created.created).toBe(true);
        expect(created.project.acronym).toBe('MOBI');

        // Reject invalid 3-letter acronym on new project creation (US-40).
        const badAcronym = runCli(['project', 'create', '--root', portfolio, '--title', 'Web', '--acronym', 'WEB'], { expectFail: true });
        expect(badAcronym.error.code).toBe('INVALID_ACRONYM');

        // Reject duplicate acronym within same Portfolio Folder.
        const dup = runCli(['project', 'create', '--root', portfolio, '--title', 'Mobile V2', '--acronym', 'MOBI'], { expectFail: true });
        expect(dup.error.message).toMatch(/duplicateAcronym/);

        const discovered = runCli(['discover', '--root', portfolio]);
        expect(discovered.mode).toBe('portfolio');
        expect(discovered.projects).toHaveLength(1);
        expect(discovered.projects[0].acronym).toBe('MOBI');

        await assertTeamOsRoundTrip(path.join(portfolio, 'mobile-app'));
    });

    it('runs full PM lifecycle: roadmap, epic/story/task/bug, relations, comments, human acceptance gate, sprint, control, and planner', async () => {
        const portfolio = makeTempDir('teamos-lifecycle-');
        runCli(['project', 'create', '--root', portfolio, '--title', 'Checkout', '--acronym', 'CHKT', '--members', 'Ana,Bruno']);
        const projectDir = path.join(portfolio, 'checkout');

        // Roadmap: parent phase -> leaf phase + milestone
        const pRoot = runCli(['roadmap', 'phase-create', '--root', projectDir, '--title', 'Release 1', '--start', '2026-07-01', '--end', '2026-08-31']);
        const pLeaf = runCli(['roadmap', 'phase-create', '--root', projectDir, '--title', 'Payments', '--parent', pRoot.result.phase.id, '--start', '2026-07-01', '--end', '2026-07-31']);
        const ms = runCli(['roadmap', 'milestone-create', '--root', projectDir, '--title', 'Beta Launch', '--due', '2026-07-31']);

        // Epic -> Story -> Task + Bug (with auto child Task)
        const epic = runCli([
            'workitem', 'create', '--root', projectDir,
            '--type', 'epic', '--title', 'Card payments',
            '--objective', 'Accept Visa/Mastercard', '--scope', 'Web checkout', '--business-value', 'Increase conversion',
            '--phase', pLeaf.result.phase.id, '--milestone', ms.result.milestone.id
        ]);
        expect(epic.result.workitem.displayId).toBe('CHKT-EP-1');

        const story = runCli([
            'workitem', 'create', '--root', projectDir,
            '--type', 'story', '--parent', 'CHKT-EP-1',
            '--title', 'Pay with saved card', '--story-points', '5', '--priority', 'high',
            '--acceptance-criteria', '- User selects saved card\n- Payment succeeds',
            '--responsible', 'Ana', '--tags', 'feature'
        ]);
        expect(story.result.workitem.displayId).toBe('CHKT-US-2');

        const task = runCli([
            'workitem', 'create', '--root', projectDir,
            '--type', 'task', '--parent', 'CHKT-US-2',
            '--title', 'Build Stripe token handler', '--effort', 'M', '--responsible', 'Bruno'
        ]);
        expect(task.result.workitem.displayId).toBe('CHKT-TK-3');

        const bug = runCli([
            'workitem', 'create', '--root', projectDir,
            '--type', 'bug', '--parent', 'CHKT-EP-1',
            '--title', '3DS modal clips on Safari', '--severity', 'high', '--story-points', '2'
        ]);
        expect(bug.result.workitem.displayId).toBe('CHKT-BG-4');
        expect(bug.result.autoChildTask.displayId).toBe('CHKT-TK-5');

        // Relations: duplicate pair rejection + 3-node cycle rejection
        runCli(['relation', 'add', 'CHKT-TK-3', '--kind', 'blocks', '--target', 'CHKT-BG-4', '--root', projectDir]);
        const dupRel = runCli(['relation', 'add', 'CHKT-BG-4', '--kind', 'blocks', '--target', 'CHKT-TK-3', '--root', projectDir], { expectFail: true });
        expect(dupRel.error.message).toMatch(/duplicate/);
        runCli(['relation', 'add', 'CHKT-BG-4', '--kind', 'blocks', '--target', 'CHKT-TK-5', '--root', projectDir]);
        const cycle = runCli(['relation', 'add', 'CHKT-TK-5', '--kind', 'blocks', '--target', 'CHKT-TK-3', '--root', projectDir], { expectFail: true });
        expect(cycle.error.message).toMatch(/cycle/);

        // Sprint create (triggers phase date conflict warning if extending past phase end) + start
        const sprint = runCli([
            'sprint', 'create', '--root', projectDir,
            '--title', 'Sprint Alpha', '--start', '2026-07-06', '--end', '2026-07-17',
            '--goal', 'Ship saved card payments', '--capacity', '10',
            '--items', 'CHKT-US-2,CHKT-BG-4'
        ]);
        expect(sprint.result.assignedCount).toBe(2);
        const sprintId = sprint.result.sprint.id;

        const started = runCli(['sprint', 'start', sprintId, '--root', projectDir]);
        expect(started.result.movedToTodo.length).toBeGreaterThanOrEqual(3);

        // Move child task to doing: surfaces On 1 (confirm) startParent proposal for parent Story
        const doingMove = runCli(['workitem', 'move', 'CHKT-TK-3', '--status', 'doing', '--root', projectDir]);
        expect(doingMove.proposals.some((p: { rule: string }) => p.rule === 'startParent')).toBe(true);

        // Move Story to doing, then finish child Task: surfaces prepareTesting proposal, then accept with --approve-automations
        runCli(['workitem', 'move', 'CHKT-US-2', '--status', 'doing', '--root', projectDir]);
        const doneMove = runCli(['workitem', 'move', 'CHKT-TK-3', '--status', 'done', '--root', projectDir]);
        expect(doneMove.proposals.some((p: { rule: string }) => p.rule === 'prepareTesting')).toBe(true);

        // Direct move of Story to done MUST be blocked by Functional Acceptance human gate!
        runCli(['workitem', 'move', 'CHKT-US-2', '--status', 'ready-to-test', '--root', projectDir]);
        runCli(['workitem', 'move', 'CHKT-US-2', '--status', 'testing', '--root', projectDir]);
        const blockedDone = runCli(['workitem', 'move', 'CHKT-US-2', '--status', 'done', '--root', projectDir], { expectFail: true });
        expect(blockedDone.error.code).toBe('ACCEPTANCE_REQUIRED');

        // Explicit Functional Acceptance under Author Identity succeeds
        const accepted = runCli(['accept', 'CHKT-US-2', '--author', 'Ana', '--root', projectDir]);
        expect(accepted.result.acceptance.author).toBe('Ana');
        expect(accepted.result.workitem.statusCategory).toBe('completed');

        // Comment on workitem
        const comment = runCli(['comment', 'add', 'CHKT-US-2', '--author', 'Ana', '--text', 'Verified on staging', '--root', projectDir]);
        expect(comment.result.comment.author).toBe('Ana');

        // Project Control: Risk + Decision + Deliverable + Comment
        const risk = runCli([
            'control', 'create', '--root', projectDir,
            '--kind', 'risks', '--title', 'Gateway rate limit', '--author', 'Ana',
            '--probability', 'medium', '--impact', 'high', '--mitigation', 'Add exponential backoff',
            '--phases', pLeaf.result.phase.id
        ]);
        expect(risk.result.record.id).toBe('CHKT-RK-1');
        runCli(['control', 'comment', 'CHKT-RK-1', '--author', 'Bruno', '--text', 'Backoff implemented', '--root', projectDir]);

        // Day Planner: rejects non-Task, accepts Task on 15-min grid
        const badPlan = runCli(['planner', 'set', '--task', 'CHKT-US-2', '--date', '2026-07-08', '--start', '09:00', '--end', '10:00', '--root', projectDir], { expectFail: true });
        expect(badPlan.error.code).toBe('INVALID_TYPE');
        const goodPlan = runCli(['planner', 'set', '--task', 'CHKT-TK-5', '--date', '2026-07-08', '--start', '09:00', '--end', '10:30', '--root', projectDir]);
        expect(goodPlan.result.block.start).toBe('09:00');

        // Finish Sprint & check analytics + read-only reports
        const finished = runCli(['sprint', 'finish', sprintId, '--root', projectDir]);
        expect(finished.result.closure.velocity).toBe(5);
        expect(finished.result.closure.completedCount).toBe(1);
        expect(finished.result.closure.carryOverCount).toBe(1);

        const analytics = runCli(['sprint', 'analytics', '--root', projectDir]);
        expect(analytics.summary.velocity).toBe(5);

        const overview = runCli(['report', 'overview', '--root', projectDir]);
        expect(overview.counts.total).toBe(5);

        const { timeline } = await assertTeamOsRoundTrip(projectDir);
        expect(timeline.events.length).toBeGreaterThan(10);
    });

    it('mutates a disposable copy of test-board/teamos-development and round-trips cleanly', async () => {
        const scratch = makeTempDir('teamos-example-copy-');
        const copyDir = path.join(scratch, 'teamos-development');
        fs.cpSync(exampleProjectDir, copyDir, { recursive: true });

        // Read-only reports work on real 396-workitem project with 8.9MB history
        const activity = runCli(['report', 'activity', '--root', copyDir, '--start', '2026-10-01', '--end', '2026-10-31']);
        expect(activity.period.available).toBe(true);
        expect(activity.counts.completed).toBeGreaterThan(0);

        // Mutate: create a Story, add a comment, log a Decision, schedule a Task in Day Planner
        const created = runCli([
            'workitem', 'create', '--root', copyDir,
            '--author', 'Sebastião', '--type', 'story', '--title', 'CLI round-trip check',
            '--story-points', '3', '--responsible', 'Sebastião', '--tags', 'feature'
        ]);
        const storyId = created.result.workitem.displayId;
        runCli(['comment', 'add', storyId, '--author', 'Sebastião', '--text', 'Round-trip verification comment', '--root', copyDir]);
        runCli([
            'control', 'create', '--root', copyDir,
            '--kind', 'decisions', '--title', 'Keep Skill Pack standalone',
            '--author', 'Sebastião', '--decision-maker', 'Sebastião', '--rationale', 'Decoupled from browser bundle'
        ]);
        const task = runCli(['workitem', 'create', '--root', copyDir, '--author', 'Sebastião', '--type', 'task', '--parent', storyId, '--title', 'Verify history replay']);
        runCli(['planner', 'set', '--task', task.result.workitem.displayId, '--date', '2026-12-01', '--start', '10:00', '--end', '11:00', '--author', 'Sebastião', '--root', copyDir]);

        const { data } = await assertTeamOsRoundTrip(copyDir);
        expect(data.board.tasks.some((t) => t.displayId === storyId)).toBe(true);
    });

    it('supports portfolio --all queries, developer filters, incremental updates, roadmap progress, and report history', async () => {
        const portfolio = makeTempDir('teamos-v21-');
        runCli(['project', 'create', '--root', portfolio, '--title', 'Alpha', '--acronym', 'ALPH', '--members', 'Ana,Bruno,Carlos', '--tags', 'feature,bug,temp']);
        runCli(['project', 'create', '--root', portfolio, '--title', 'Beta', '--acronym', 'BETA', '--members', 'Ana,Diana']);
        fs.mkdirSync(path.join(portfolio, 'broken'));
        fs.writeFileSync(path.join(portfolio, 'broken/project.json'), '{}');

        const alphaDir = path.join(portfolio, 'alpha');
        const betaDir = path.join(portfolio, 'beta');

        // Roadmap + deliverable 99% gate check in roadmap show
        const phase = runCli(['roadmap', 'phase-create', '--root', alphaDir, '--title', 'Phase 1', '--start', '2026-07-01', '--end', '2026-08-31']);
        const ms = runCli(['roadmap', 'milestone-create', '--root', alphaDir, '--title', 'Release 1', '--due', '2026-08-31']);
        runCli([
            'workitem', 'create', '--root', alphaDir,
            '--type', 'task', '--title', 'Finished task',
            '--phase', phase.result.phase.id, '--milestone', ms.result.milestone.id,
            '--priority', 'low', '--effort', 'L', '--responsible', 'Ana', '--tags', 'feature',
            '--due', '2026-07-10', '--json', JSON.stringify({ checklist: ['Step one', 'Step two'] })
        ]);
        runCli([
            'workitem', 'create', '--root', alphaDir,
            '--type', 'task', '--title', 'Overdue urgent task',
            '--phase', phase.result.phase.id, '--priority', 'high', '--effort', 'XS',
            '--responsible', 'Ana', '--due', '2025-01-15', '--tags', 'bug'
        ]);
        runCli([
            'workitem', 'create', '--root', betaDir,
            '--type', 'task', '--title', 'Beta open task',
            '--priority', 'medium', '--effort', 'S', '--responsible', 'Ana', '--due', '2099-07-08'
        ]);

        // Incremental tags, assignees, and checklist updates on ALPH-TK-1
        runCli(['workitem', 'update', 'ALPH-TK-1', '--root', alphaDir, '--add-tags', 'bug', '--add-assignees', 'Bruno', '--check', '1', '--add-check', 'Step three']);
        let detail = runCli(['workitem', 'get', 'ALPH-TK-1', '--root', alphaDir]);
        expect(detail.tags).toEqual(['feature', 'bug']);
        expect(detail.assignees).toEqual(['Ana', 'Bruno']);
        expect(detail.checklist).toEqual([
            { text: 'Step one', done: true },
            { text: 'Step two', done: false },
            { text: 'Step three', done: false }
        ]);
        // Guard removing responsible without clearing --responsible
        const remResp = runCli(['workitem', 'update', 'ALPH-TK-1', '--root', alphaDir, '--remove-assignees', 'Ana'], { expectFail: true });
        expect(remResp.error.code).toBe('INVALID_INPUT');
        runCli(['workitem', 'update', 'ALPH-TK-1', '--root', alphaDir, '--remove-tags', 'bug', '--remove-assignees', 'Bruno', '--uncheck', 'Step one', '--check', 'Step two']);
        detail = runCli(['workitem', 'get', 'ALPH-TK-1', '--root', alphaDir]);
        expect(detail.tags).toEqual(['feature']);
        expect(detail.assignees).toEqual(['Ana']);
        expect(detail.checklist[0].done).toBe(false);
        expect(detail.checklist[1].done).toBe(true);

        // Project member rename + unused removal + in-use rejection
        runCli(['project', 'update', '--root', alphaDir, '--rename-member', 'Bruno=Bruno Silva', '--remove-member', 'Carlos', '--remove-tag', 'temp']);
        const sumAfter = runCli(['project', 'summary', '--root', alphaDir]);
        expect(sumAfter.members.map((m: { name: string }) => m.name)).toEqual(['Ana', 'Bruno Silva']);
        expect(sumAfter.tags).not.toContain('temp');
        const usedTag = runCli(['project', 'update', '--root', alphaDir, '--remove-tag', 'feature'], { expectFail: true });
        expect(usedTag.error.code).toBe('TAG_IN_USE');

        // Complete ALPH-TK-1 and attach an unaccepted Deliverable to verify roadmap show 99% gate
        runCli(['workitem', 'move', 'ALPH-TK-1', '--status', 'to-do', '--root', alphaDir]);
        runCli(['workitem', 'move', 'ALPH-TK-1', '--status', 'doing', '--root', alphaDir]);
        runCli(['workitem', 'move', 'ALPH-TK-1', '--status', 'done', '--root', alphaDir]);
        runCli(['control', 'create', '--root', alphaDir, '--kind', 'deliverables', '--title', 'Sign-off pack', '--author', 'Ana', '--milestones', ms.result.milestone.id]);
        runCli(['control', 'create', '--root', betaDir, '--kind', 'risks', '--title', 'Vendor delay', '--author', 'Ana', '--probability', 'high', '--impact', 'high']);

        const roadmap = runCli(['roadmap', 'show', '--root', alphaDir]);
        expect(roadmap.milestones[0].workitemCount).toBe(1);
        expect(roadmap.milestones[0].openCount).toBe(0);
        expect(roadmap.milestones[0].progress).toBe(99);
        expect(roadmap.milestones[0].deliverableGated).toBe(true);

        // Portfolio --all queries + filters + sorting + limit
        const openAll = runCli(['workitem', 'list', '--root', portfolio, '--all', '--open', '--assignee', 'Ana', '--sort', 'priority', '--limit', '1']);
        expect(openAll.mode).toBe('portfolio');
        expect(openAll.total).toBe(2);
        expect(openAll.truncated).toBe(true);
        expect(openAll.workitems).toHaveLength(1);
        expect(openAll.workitems[0].displayId).toBe('ALPH-TK-2');
        expect(openAll.workitems[0].project.acronym).toBe('ALPH');
        expect(openAll.errors[0].folder).toBe('broken');

        const overdue = runCli(['workitem', 'list', '--root', portfolio, '--all', '--overdue']);
        expect(overdue.workitems.map((w: { displayId: string }) => w.displayId)).toEqual(['ALPH-TK-2']);

        const controlAll = runCli(['control', 'list', '--root', portfolio, '--all', '--pending']);
        expect(controlAll.mode).toBe('portfolio');
        expect(controlAll.total).toBe(2);

        runCli(['sprint', 'create', '--root', alphaDir, '--title', 'S1', '--start', '2026-07-06', '--end', '2026-07-17', '--items', 'ALPH-TK-2']);
        const sprintsAll = runCli(['sprint', 'list', '--root', portfolio, '--all']);
        expect(sprintsAll.mode).toBe('portfolio');
        expect(sprintsAll.total).toBe(1);

        const healthAll = runCli(['report', 'health', '--root', portfolio, '--all']);
        expect(healthAll.mode).toBe('portfolio');
        expect(healthAll.projects).toHaveLength(2);
        expect(healthAll.errors[0].folder).toBe('broken');

        const activityAll = runCli(['report', 'activity', '--root', portfolio, '--all', '--start', '2026-01-01']);
        expect(activityAll.mode).toBe('portfolio');
        expect(activityAll.projects).toHaveLength(2);

        // Day Planner enriched blocks + --with-deadlines + --responsible
        runCli(['planner', 'set', '--root', betaDir, '--task', 'BETA-TK-1', '--date', '2099-07-08', '--start', '09:00', '--end', '10:00']);
        const planned = runCli(['planner', 'list', '--root', portfolio, '--all', '--date', '2099-07-08', '--responsible', 'Ana', '--with-deadlines']);
        expect(planned.blocks).toHaveLength(1);
        expect(planned.blocks[0].responsible).toBe('Ana');
        expect(planned.blocks[0].dueDate).toBe('2099-07-08');
        expect(planned.deadlines.map((d: { displayId: string }) => d.displayId)).toEqual(['ALPH-TK-2', 'BETA-TK-1']);
        expect(planned.deadlines[0].overdue).toBe(true);
        expect(planned.deadlines[1].overdue).toBe(false);

        // report history
        const hist = runCli(['report', 'history', '--root', alphaDir, '--limit', '5']);
        expect(hist.returned).toBe(5);
        expect(hist.total).toBeGreaterThan(5);
        expect(hist.truncated).toBe(true);

        await assertTeamOsRoundTrip(alphaDir);
        await assertTeamOsRoundTrip(betaDir);
    });

    it('validates all 10 SKILL.md files, reference links, and installer upgrades/customizations', () => {
        const expectedSkills = [
            'teamos-backlog',
            'teamos-board',
            'teamos-control',
            'teamos-daily',
            'teamos-dev',
            'teamos-health',
            'teamos-meeting',
            'teamos-plan',
            'teamos-report',
            'teamos-sprint'
        ];
        const skillsDir = path.join(packRoot, 'skills');
        const actualSkills = fs.readdirSync(skillsDir).filter((n) => n.startsWith('teamos-')).sort();
        expect(actualSkills).toEqual(expectedSkills);

        for (const name of expectedSkills) {
            const skillPath = path.join(skillsDir, name, 'SKILL.md');
            const md = fs.readFileSync(skillPath, 'utf8');
            expect(md).toMatch(new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---`, 'm'));
            expect(md).toContain('## Completion Criteria');
            expect(md).not.toMatch(/\bTOS-(EP|US|TK|BG)-\d+\b/);
            const links = Array.from(md.matchAll(/\]\(([^)]+\.md)\)/g), match => path.resolve(path.dirname(skillPath), match[1]));
            expect(links, name).toContain(path.join(skillsDir, 'teamos-board', 'references', 'safety.md'));
            expect(links, name).toContain(path.join(skillsDir, 'teamos-board', 'CLI-REFERENCE.md'));
            for (const targetFile of links) {
                expect(fs.existsSync(targetFile), `${name}: broken link ${targetFile}`).toBe(true);
            }
        }

        // Install into a temp folder that already has a custom non-TeamOS skill
        const target = makeTempDir('teamos-install-');
        const customSkillDir = path.join(target, '.agents', 'skills', 'my-custom-skill');
        fs.mkdirSync(customSkillDir, { recursive: true });
        fs.writeFileSync(path.join(customSkillDir, 'SKILL.md'), '---\nname: my-custom-skill\ndescription: Custom\n---\n');

        execFileSync(process.execPath, [installerPath, target, '--claude'], { encoding: 'utf8' });

        // All installed and mirrored, custom skill untouched
        for (const name of expectedSkills) {
            expect(fs.existsSync(path.join(target, '.agents', 'skills', name, 'SKILL.md'))).toBe(true);
            expect(fs.existsSync(path.join(target, '.claude', 'skills', name, 'SKILL.md'))).toBe(true);
        }
        expect(fs.existsSync(path.join(customSkillDir, 'SKILL.md'))).toBe(true);

        // Installed CLI runs standalone from target folder
        const installedCli = path.join(target, '.agents', 'skills', 'teamos-board', 'scripts', 'teamos-cli.mjs');
        const helpOut = execFileSync(process.execPath, [installedCli, '--help'], { encoding: 'utf8' });
        expect(helpOut).toContain('teamos-cli');

        // Verify upgrade cleans up unmodified retired v2.0 skills while preserving customized ones
        const retiredManaged = path.join(target, '.agents/skills/teamos-refine');
        fs.cpSync(path.join(target, '.agents/skills/teamos-control'), retiredManaged, { recursive: true });
        const retiredMirror = path.join(target, '.claude/skills/teamos-refine');
        fs.symlinkSync(path.relative(path.join(target, '.claude/skills'), retiredManaged), retiredMirror, 'dir');
        const retiredCustom = path.join(target, '.agents/skills/teamos-discover');
        fs.mkdirSync(retiredCustom, { recursive: true });
        fs.writeFileSync(path.join(retiredCustom, 'SKILL.md'), 'custom edited');

        const custom = path.join(target, '.agents/skills/teamos-mine');
        fs.mkdirSync(custom);
        const local = path.join(target, '.agents/skills/teamos-backlog/local.md');
        fs.writeFileSync(local, 'local');
        execFileSync(process.execPath, [installerPath, target, '--claude']);
        expect(fs.existsSync(retiredManaged)).toBe(false);
        expect(fs.existsSync(retiredMirror)).toBe(false);
        expect(fs.existsSync(retiredCustom)).toBe(true);
        expect(fs.readdirSync(path.join(target, '.teamos-backups')).some(name => fs.existsSync(path.join(target, '.teamos-backups', name, 'local.md')))).toBe(true);
        fs.writeFileSync(local, 'personal');
        execFileSync(process.execPath, [installerPath, target, '--uninstall'], { encoding: 'utf8' });
        expect(fs.existsSync(custom)).toBe(true);
        expect(fs.readFileSync(local,'utf8')).toBe('personal');
        expect(fs.existsSync(path.join(target, '.agents', 'skills', 'teamos-board'))).toBe(false);
        expect(fs.existsSync(path.join(target, '.claude', 'skills', 'teamos-board'))).toBe(false);
        expect(fs.existsSync(path.join(customSkillDir, 'SKILL.md'))).toBe(true);
    });

    it('supports Project Control Meetings end-to-end (create, bidirectional links, planner list, health/overview reports, delete cleanup, and round-trip)', async () => {
        const portfolio = makeTempDir('teamos-meetings-');
        runCli(['project', 'create', '--root', portfolio, '--title', 'Payments', '--acronym', 'PAYM', '--members', 'Ana,Bruno']);
        const projectDir = path.join(portfolio, 'payments');
        const phase = runCli(['roadmap', 'phase-create', '--root', projectDir, '--title', 'Phase 1', '--start', '2026-08-01', '--end', '2026-08-31']);
        const risk = runCli(['control', 'create', '--root', projectDir, '--kind', 'risks', '--title', 'Gateway latency', '--author', 'Ana']);
        const decision = runCli(['control', 'create', '--root', projectDir, '--kind', 'decisions', '--title', 'Use idempotency keys', '--author', 'Ana']);
        expect(risk.result.record.id).toBe('PAYM-RK-1');
        expect(decision.result.record.id).toBe('PAYM-DC-2');

        const meeting = runCli([
            'control', 'create', '--root', projectDir,
            '--kind', 'meetings',
            '--title', 'Architecture review',
            '--author', 'Ana',
            '--owner', 'Ana',
            '--assignees', 'Ana,Bruno',
            '--external-participants', 'Stripe Architect,Client PO',
            '--date', '2026-08-12',
            '--start-time', '09:15',
            '--end-time', '10:30',
            '--description', 'Review gateway latency',
            '--minutes', 'Agreed to cache tokens',
            '--phases', phase.result.phase.id,
            '--control-records', 'PAYM-RK-1'
        ]);
        expect(meeting.result.record.id).toBe('PAYM-MT-3');
        expect(meeting.result.record.date).toBe('2026-08-12');
        expect(meeting.result.record.startTime).toBe('09:15');
        expect(meeting.result.record.endTime).toBe('10:30');
        expect(meeting.result.record.externalParticipants).toEqual(['Stripe Architect', 'Client PO']);
        expect(meeting.result.record.related.controlRecordIds).toEqual(['PAYM-RK-1']);

        // Link from Decision side updates Meeting's controlRecordIds bidirectionally.
        runCli(['control', 'update', 'PAYM-DC-2', '--root', projectDir, '--author', 'Bruno', '--meetings', 'PAYM-MT-3']);
        const meetingDetail = runCli(['control', 'get', 'PAYM-MT-3', '--root', projectDir]);
        expect(meetingDetail.minutes).toBe('Agreed to cache tokens');
        expect(meetingDetail.related.controlRecordIds).toEqual(['PAYM-RK-1', 'PAYM-DC-2']);
        const decisionDetail = runCli(['control', 'get', 'PAYM-DC-2', '--root', projectDir]);
        expect(decisionDetail.linkedMeetings.map((m: { id: string }) => m.id)).toEqual(['PAYM-MT-3']);

        // Planner list projects scheduled/held timed meetings and respects participant filter.
        const plannerAll = runCli(['planner', 'list', '--root', projectDir, '--date', '2026-08-12']);
        expect(plannerAll.meetings).toHaveLength(1);
        expect(plannerAll.meetings[0]).toMatchObject({ id: 'PAYM-MT-3', startTime: '09:15', endTime: '10:30', organizer: 'Ana' });
        const plannerBruno = runCli(['planner', 'list', '--root', projectDir, '--date', '2026-08-12', '--responsible', 'Bruno']);
        expect(plannerBruno.meetings).toHaveLength(0);

        // Health & overview reports handle pending meetings cleanly.
        const health = runCli(['report', 'health', '--root', projectDir]);
        expect(health.control.find((c: { id: string }) => c.id === 'PAYM-MT-3')).toMatchObject({ kind: 'meetings', status: 'scheduled', date: '2026-08-12', overdue: false });
        const overview = runCli(['report', 'overview', '--root', projectDir]);
        expect(overview.pendingControl.find((c: { id: string }) => c.id === 'PAYM-MT-3')).toMatchObject({ kind: 'meetings', date: '2026-08-12', startTime: '09:15', endTime: '10:30' });

        // Round-trip through TeamOS production parser/validator before deletion.
        await assertTeamOsRoundTrip(projectDir);

        // Deleting Risk cleans orphan controlRecordIds on Meeting and records history.
        runCli(['control', 'delete', 'PAYM-RK-1', '--root', projectDir, '--author', 'Bruno']);
        const afterRiskDelete = runCli(['control', 'get', 'PAYM-MT-3', '--root', projectDir]);
        expect(afterRiskDelete.related.controlRecordIds).toEqual(['PAYM-DC-2']);
        expect(afterRiskDelete.history.at(-1).author).toBe('Bruno');

        // Deleting Meeting records history on surviving Decision.
        runCli(['control', 'delete', 'PAYM-MT-3', '--root', projectDir, '--author', 'Ana']);
        const afterMeetingDelete = runCli(['control', 'get', 'PAYM-DC-2', '--root', projectDir]);
        expect(afterMeetingDelete.linkedMeetings).toEqual([]);
        expect(afterMeetingDelete.history.at(-1).changes.meetings).toEqual({ before: ['PAYM-MT-3'], after: [] });

        await assertTeamOsRoundTrip(projectDir);
    });
});
