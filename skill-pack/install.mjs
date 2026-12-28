#!/usr/bin/env node
import fs from 'node:fs';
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
            const entries = fs.readdirSync(candidate).filter((name) => name.startsWith('teamos-'));
            if (entries.length) return candidate;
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
  --uninstall   Remove only teamos-* skills from <target>/.agents/skills/ (and .claude/skills/)
  --help        Show this message

Notes:
  Only teamos-* skill folders are created, updated, or removed. Any other skills
  you keep in .agents/skills/ or .claude/skills/ are left untouched.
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

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help || !args.target) {
        printHelp();
        if (!args.help) process.exitCode = 1;
        return;
    }

    const targetDir = path.resolve(args.target);
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
        throw new Error(`Target directory does not exist: ${targetDir}`);
    }

    const agentsSkillsDir = path.join(targetDir, '.agents', 'skills');
    const claudeSkillsDir = path.join(targetDir, '.claude', 'skills');

    if (args.uninstall) {
        const removed = [];
        for (const base of [agentsSkillsDir, claudeSkillsDir]) {
            if (!fs.existsSync(base)) continue;
            for (const entry of fs.readdirSync(base)) {
                if (!entry.startsWith('teamos-')) continue;
                const full = path.join(base, entry);
                removed.push(path.relative(targetDir, full));
                if (!args.dryRun) fs.rmSync(full, { recursive: true, force: true });
            }
        }
        console.log(`${args.dryRun ? '[dry-run] Would remove' : 'Removed'} ${removed.length} TeamOS skill entries from ${targetDir}`);
        for (const item of removed) console.log(`  - ${item}`);
        return;
    }

    const sourceSkillsDir = findSourceSkillsDir();
    const skillNames = fs.readdirSync(sourceSkillsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith('teamos-'))
        .map((entry) => entry.name)
        .sort();

    if (!skillNames.length) throw new Error('No teamos-* skills found to install.');

    const cliBundle = path.join(sourceSkillsDir, 'teamos-board', 'scripts', 'teamos-cli.mjs');
    if (!fs.existsSync(cliBundle)) {
        throw new Error(`Missing bundled CLI at ${cliBundle}. Run "npm run build" in skill-pack/ first.`);
    }

    const actions = [];
    for (const name of skillNames) {
        const src = path.join(sourceSkillsDir, name);
        const dest = path.join(agentsSkillsDir, name);
        actions.push(`install ${path.relative(targetDir, dest)}`);
        if (!args.dryRun) {
            fs.rmSync(dest, { recursive: true, force: true });
            copyDir(src, dest);
        }
        if (args.claude) {
            const claudeDest = path.join(claudeSkillsDir, name);
            actions.push(`mirror  ${path.relative(targetDir, claudeDest)}`);
            if (!args.dryRun) {
                fs.mkdirSync(claudeSkillsDir, { recursive: true });
                fs.rmSync(claudeDest, { recursive: true, force: true });
                const relTarget = path.relative(claudeSkillsDir, dest);
                try {
                    fs.symlinkSync(relTarget, claudeDest, 'dir');
                } catch {
                    // Fallback to full copy on filesystems without symlink permissions.
                    copyDir(src, claudeDest);
                }
            }
        }
    }

    console.log(`${args.dryRun ? '[dry-run] Planned' : 'Installed'} ${skillNames.length} TeamOS skills into ${targetDir}:`);
    for (const line of actions) console.log(`  - ${line}`);
}

try {
    main();
} catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
}
