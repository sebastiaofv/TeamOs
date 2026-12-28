import { formatErrorMessage } from '@/domain/util';
import { parseArgv, type ParsedArgs } from './resolve';
import { executePlan } from './plan';
import { CliError } from './storage';
import { runDiscover, runProjectCommand } from './commands/project';
import { runAcceptCommand, runCommentCommand, runRelationCommand, runWorkitemCommand } from './commands/workitem';
import { runSprintCommand } from './commands/sprint';
import { runRoadmapCommand } from './commands/roadmap';
import { runControlCommand } from './commands/control';
import { runPlannerCommand } from './commands/planner';
import { runReportCommand } from './commands/report';

const HELP = `teamos-cli 2.1 — TeamOS v1 Project & Portfolio CLI

Global flags:
  --root <dir>          Project Folder or Portfolio Folder (default: cwd)
  --project <ref>       Project acronym, folder name, id, or title (required in multi-project portfolios)
  --author <member>     Project member name/id for Author Identity (or TEAMOS_AUTHOR env var)
  --dry-run             Validate and preview a mutation without writing to disk
  --apply <token>       Apply the reviewed preview against the same project state
  --read-only           Block mutations (also TEAMOS_READ_ONLY=1)
  --confirm-delete | --confirm-accept   Additional explicit consent at apply time

Commands:
  discover
  batch     --json '[["workitem","create","--title","Example"]]'
  project   summary | create | update
  workitem  list | get | create | update | move | delete
  relation  add | remove
  comment   add
  accept    <story-or-bug> --author <member> [--status <completed-state>]
  sprint    list | create | update | start | finish | analytics
  roadmap   show | phase-create | phase-update | phase-delete | milestone-create | milestone-update | milestone-delete
  control   list | get | create | update | delete | comment
  planner   list | set | clear
  report    overview | activity | health | history
`;

function dispatch(parsed: ParsedArgs) {
    const [group, subcommand, ...rest] = parsed.positionals;

    let output: unknown;
    const subArgs = { positionals: rest, flags: parsed.flags };

    switch (group) {
        case 'discover':
            output = runDiscover({ positionals: [subcommand, ...rest].filter(Boolean), flags: parsed.flags });
            break;
        case 'project':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'project requires a subcommand: summary, create, update.');
            output = runProjectCommand(subcommand, subArgs);
            break;
        case 'workitem':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'workitem requires a subcommand: list, get, create, update, move, delete.');
            output = runWorkitemCommand(subcommand, subArgs);
            break;
        case 'relation':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'relation requires a subcommand: add, remove.');
            output = runRelationCommand(subcommand, subArgs);
            break;
        case 'comment':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'comment requires a subcommand: add.');
            output = runCommentCommand(subcommand, subArgs);
            break;
        case 'accept':
            output = runAcceptCommand({ positionals: [subcommand, ...rest].filter(Boolean), flags: parsed.flags });
            break;
        case 'sprint':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'sprint requires a subcommand: list, create, update, start, finish, analytics.');
            output = runSprintCommand(subcommand, subArgs);
            break;
        case 'roadmap':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'roadmap requires a subcommand: show, phase-create, phase-update, phase-delete, milestone-create, milestone-update, milestone-delete.');
            output = runRoadmapCommand(subcommand, subArgs);
            break;
        case 'control':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'control requires a subcommand: list, get, create, update, delete, comment.');
            output = runControlCommand(subcommand, subArgs);
            break;
        case 'planner':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'planner requires a subcommand: list, set, clear.');
            output = runPlannerCommand(subcommand, subArgs);
            break;
        case 'report':
            if (!subcommand) throw new CliError('INVALID_INPUT', 'report requires a subcommand: overview, activity, health, history.');
            output = runReportCommand(subcommand, subArgs);
            break;
        default:
            throw new CliError('UNKNOWN_COMMAND', `Unknown command "${group}". Run with --help for usage.`);
    }

    return output;
}

try {
    const parsed = parseArgv(process.argv.slice(2));
    if (!parsed.positionals.length || parsed.positionals[0] === 'help' || parsed.flags.help) process.stdout.write(HELP);
    else process.stdout.write(`${JSON.stringify(executePlan(parsed, dispatch), null, 2)}\n`);
} catch (error) {
    const payload = error instanceof CliError
        ? { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } }
        : { error: { code: 'ERROR', message: formatErrorMessage(error) } };
    process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
    process.exitCode = 1;
}
