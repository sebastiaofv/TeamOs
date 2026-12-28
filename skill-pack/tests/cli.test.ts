import { execFileSync } from 'node:child_process';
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

function runCli(args: string[], options: { cwd?: string; expectFail?: boolean } = {}) {
    try {
        const stdout = execFileSync(process.execPath, [cliPath, ...args], {
            cwd: options.cwd || packRoot,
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
        return JSON.parse(err.stderr || '{}');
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
            '--type', 'story', '--title', 'CLI round-trip check',
            '--story-points', '3', '--responsible', 'Sebastião', '--tags', 'feature'
        ]);
        const storyId = created.result.workitem.displayId;
        runCli(['comment', 'add', storyId, '--author', 'Sebastião', '--text', 'Round-trip verification comment', '--root', copyDir]);
        runCli([
            'control', 'create', '--root', copyDir,
            '--kind', 'decisions', '--title', 'Keep Skill Pack standalone',
            '--author', 'Sebastião', '--decision-maker', 'Sebastião', '--rationale', 'Decoupled from browser bundle'
        ]);
        const task = runCli(['workitem', 'create', '--root', copyDir, '--type', 'task', '--parent', storyId, '--title', 'Verify history replay']);
        runCli(['planner', 'set', '--task', task.result.workitem.displayId, '--date', '2026-12-01', '--start', '10:00', '--end', '11:00', '--root', copyDir]);

        const { data } = await assertTeamOsRoundTrip(copyDir);
        expect(data.board.tasks.some((t) => t.displayId === storyId)).toBe(true);
    });

    it('validates all 9 SKILL.md files and installs cleanly without touching non-TeamOS skills', () => {
        const expectedSkills = [
            'teamos-board',
            'teamos-control',
            'teamos-daily',
            'teamos-handoff',
            'teamos-plan-project',
            'teamos-refine',
            'teamos-report',
            'teamos-sprint-plan',
            'teamos-sprint-review'
        ];
        const skillsDir = path.join(packRoot, 'skills');
        const actualSkills = fs.readdirSync(skillsDir).filter((n) => n.startsWith('teamos-')).sort();
        expect(actualSkills).toEqual(expectedSkills);

        for (const name of expectedSkills) {
            const md = fs.readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8');
            expect(md).toMatch(new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---`, 'm'));
        }

        // Install into a temp folder that already has a custom non-TeamOS skill
        const target = makeTempDir('teamos-install-');
        const customSkillDir = path.join(target, '.agents', 'skills', 'my-custom-skill');
        fs.mkdirSync(customSkillDir, { recursive: true });
        fs.writeFileSync(path.join(customSkillDir, 'SKILL.md'), '---\nname: my-custom-skill\ndescription: Custom\n---\n');

        execFileSync(process.execPath, [installerPath, target, '--claude'], { encoding: 'utf8' });

        // All 9 installed in .agents/skills and mirrored in .claude/skills, custom skill untouched
        for (const name of expectedSkills) {
            expect(fs.existsSync(path.join(target, '.agents', 'skills', name, 'SKILL.md'))).toBe(true);
            expect(fs.existsSync(path.join(target, '.claude', 'skills', name, 'SKILL.md'))).toBe(true);
        }
        expect(fs.existsSync(path.join(customSkillDir, 'SKILL.md'))).toBe(true);

        // Installed CLI runs standalone from target folder
        const installedCli = path.join(target, '.agents', 'skills', 'teamos-board', 'scripts', 'teamos-cli.mjs');
        const helpOut = execFileSync(process.execPath, [installedCli, '--help'], { encoding: 'utf8' });
        expect(helpOut).toContain('teamos-cli');

        // Uninstall removes only teamos-* and preserves custom skill
        execFileSync(process.execPath, [installerPath, target, '--uninstall'], { encoding: 'utf8' });
        expect(fs.existsSync(path.join(target, '.agents', 'skills', 'teamos-board'))).toBe(false);
        expect(fs.existsSync(path.join(target, '.claude', 'skills', 'teamos-board'))).toBe(false);
        expect(fs.existsSync(path.join(customSkillDir, 'SKILL.md'))).toBe(true);
    });
});
