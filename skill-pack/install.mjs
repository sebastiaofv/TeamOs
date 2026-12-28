#!/usr/bin/env node
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function findSourceSkillsDir() {
    const candidates = [
        path.join(__dirname, 'skills'),
        path.join(__dirname, '.agents', 'skills')
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
            if (fs.existsSync(path.join(candidate, 'teamos-board', 'SKILL.md'))) return fs.realpathSync(candidate);
        }
    }
    throw new Error('Could not locate teamos-* skills directory alongside install.mjs.');
}

function parseArgs(argv) {
    const args = { target: '', claude: false, dryRun: false, uninstall: false, help: false };
    for (const token of argv) {
        if (token === '--claude') args.claude = true;
        else if (token === '--dry-run') args.dryRun = true;
        else if (token === '--uninstall') args.uninstall = true;
        else if (token === '--help' || token === '-h') args.help = true;
        else if (!token.startsWith('--') && !args.target) args.target = token;
        else throw new Error(`Unknown argument: ${token}`);
    }
    return args;
}

function printHelp() {
    console.log(`TeamOS Skill Pack Installer

Usage:
  node install.mjs <target-project-or-portfolio-folder> [--claude] [--dry-run] [--uninstall]

Options:
  --claude      Also mirror/symlink teamos-* skills into <target>/.claude/skills/
  --dry-run     Print planned operations without modifying files
  --uninstall   Remove only unmodified pack skills and their mirrors
  --help        Show this message

Notes:
  Updates back up customised folders under .teamos-backups/ before replacement.
`);
}

function copyDir(src, dest) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const from = path.join(src, entry.name);
        const to = path.join(dest, entry.name);
        if (entry.isDirectory()) copyDir(from, to);
        else if (entry.isFile()) {
            fs.copyFileSync(from, to);
            if (entry.name.endsWith('.mjs')) fs.chmodSync(to, 0o755);
        }
    }
}

const marker = '.teamos-installed';
function digest(dir) {
    const hash = createHash('sha256');
    for (const name of fs.readdirSync(dir).sort()) {
        if (name === marker) continue;
        const file = path.join(dir, name);
        const stat = fs.lstatSync(file);
        if (!stat.isDirectory() && !stat.isFile()) throw new Error(`Unsupported file: ${file}`);
        hash.update(JSON.stringify([name, stat.isDirectory() ? digest(file) : createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
    }
    return hash.digest('hex');
}

const names = 'backlog board control daily dev health meeting plan report sprint'.split(' ').map(s => `teamos-${s}`);
const retired = 'discover handoff plan-project prioritize refine release sprint-plan sprint-review'.split(' ').map(s => `teamos-${s}`);

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help || !args.target) {
        printHelp();
        if (!args.help) process.exitCode = 1;
        return;
    }

    const targetDir = fs.realpathSync(args.target);
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
        throw new Error(`Target directory does not exist: ${targetDir}`);
    }

    const agentsSkillsDir = path.join(targetDir, '.agents', 'skills');
    const claudeSkillsDir = path.join(targetDir, '.claude', 'skills');

    const backupRoot = path.join(targetDir, '.teamos-backups');
    const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
    for (const dir of [backupRoot, agentsSkillsDir, claudeSkillsDir, path.dirname(agentsSkillsDir), path.dirname(claudeSkillsDir)]) {
        if (stat(dir)?.isSymbolicLink()) throw new Error(`Refusing linked installation directory: ${dir}`);
    }
    const source = args.uninstall ? null : findSourceSkillsDir();
    if (source) {
        for (const relative of [...names.map(n => `${n}/SKILL.md`), 'teamos-board/scripts/teamos-cli.mjs']) {
            if (!stat(path.join(source, relative))?.isFile()) throw new Error(`Incomplete Skill Pack: ${relative}`);
        }
    }
    const log = (action, file) => console.log(`${args.dryRun ? '[dry-run] ' : ''}${action} ${path.relative(targetDir, file)}`);
    for (const name of names) {
        const primary = path.join(agentsSkillsDir, name);
        const src = source && path.join(source, name);
        for (const base of [agentsSkillsDir, claudeSkillsDir]) {
            const mirror = base === claudeSkillsDir;
            const dest = path.join(base, name);
            const info = stat(dest);
            if (mirror && !args.claude && !args.uninstall) continue;
            if (info?.isSymbolicLink()) {
                if (!mirror || path.resolve(base, fs.readlinkSync(dest)) !== primary) throw new Error(`Refusing unmanaged link: ${dest}`);
                if (args.uninstall) {
                    log('remove mirror', dest);
                    if (!args.dryRun) fs.unlinkSync(dest);
                }
                continue;
            }
            if (info && !info.isDirectory()) throw new Error(`Expected directory: ${dest}`);
            if (src && info && fs.realpathSync(dest) === fs.realpathSync(src)) { log('keep source', dest); continue; }
            const stamp = path.join(dest, marker);
            const managed = info && stat(stamp)?.isFile() && fs.readFileSync(stamp, 'utf8') === digest(dest);
            if (args.uninstall) {
                if (!info) continue;
                log(managed ? 'remove' : 'keep unmanaged or edited', dest);
                if (managed && !args.dryRun) fs.rmSync(dest, { recursive: true });
                continue;
            }
            if (info && !managed) log('back up', dest);
            log(mirror ? 'mirror' : 'install', dest);
            if (args.dryRun) continue;
            fs.mkdirSync(base, { recursive: true });
            const temp = path.join(base, `.${name}-${randomUUID()}`);
            const backup = path.join(backupRoot, `${name}-${randomUUID()}`);
            try {
                if (mirror) {
                    try { fs.symlinkSync(path.relative(base, primary), temp, 'dir'); }
                    catch { copyDir(src, temp); }
                } else copyDir(src, temp);
                if (!stat(temp).isSymbolicLink()) fs.writeFileSync(path.join(temp, marker), digest(temp));
                if (info) {
                    fs.mkdirSync(backupRoot, { recursive: true });
                    fs.renameSync(dest, backup);
                }
                try { fs.renameSync(temp, dest); } catch (error) {
                    if (info) fs.renameSync(backup, dest);
                    throw error;
                }
                if (managed) fs.rmSync(backup, { recursive: true });
                else if (info) log('saved', backup);
            } finally { fs.rmSync(temp, { recursive: true, force: true }); }
        }
    }

    for (const name of retired) {
        const primary = path.join(agentsSkillsDir, name);
        for (const base of [claudeSkillsDir, agentsSkillsDir]) {
            const mirror = base === claudeSkillsDir;
            const dest = path.join(base, name);
            const info = stat(dest);
            if (!info) continue;
            if (info.isSymbolicLink()) {
                if (mirror && path.resolve(base, fs.readlinkSync(dest)) === primary) {
                    log('remove retired mirror', dest);
                    if (!args.dryRun) fs.unlinkSync(dest);
                }
                continue;
            }
            if (!info.isDirectory()) continue;
            const stamp = path.join(dest, marker);
            const managed = stat(stamp)?.isFile() && fs.readFileSync(stamp, 'utf8') === digest(dest);
            if (managed) {
                log('remove retired', dest);
                if (!args.dryRun) fs.rmSync(dest, { recursive: true });
            } else {
                log('keep customised retired', dest);
            }
        }
    }
}

try {
    main();
} catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
}
