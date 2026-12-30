# TeamOS CLI 2.1 & Shared Guardrails Reference

Every TeamOS skill reads and writes local v1 **Project Folders** (`project.json`, `history.json`, `attachments/`) exclusively through the bundled zero-dependency Node.js CLI located in `teamos-board`:

```bash
node .agents/skills/teamos-board/scripts/teamos-cli.mjs <command> [args]
```

Run from the user-selected Project or Portfolio root (or supply `--root <dir>`). Read [Safety & privacy](references/safety.md) before the first query; consult [Domain & routing](references/domain.md) for invariants, [Optional preferences](references/context.md) for `.agents/teamos-context.md`, and [Recovery](references/recovery.md) on any CLI error.

**Check support before previewing.** If the public commands and flags below cannot express the requested change, stop and follow [Public CLI only](references/safety.md). Never edit `project.json` or `history.json` by hand or through internal APIs. History is append-only.

## Mutation Protocol (Preview → Apply)

Every write command enforces a two-step preview-and-apply flow in the CLI:

1. **Preview (`--dry-run`)**: validates invariants in memory against the live project hash and returns `baseRevision`, `changes`, `result`, `warnings`, `proposals`, `required`, and a single-use `token`.
2. **Apply (`--apply <token>`)**: replace `--dry-run` with `--apply <token>` using identical arguments.
   - **Single explicit, unambiguous user request** (e.g., capture one Workitem, add a comment, move one Task, tick a checklist item) with no `proposals`, no `required` confirmations, and no unexpected `warnings`: run `--dry-run`, verify the preview matches the request, then apply with `--apply <token>` and report the verified outcome.
   - **Everything else** — batches, structural edits, inferred assignments, scheduling, deletions/removals (`--confirm-delete`), Functional Acceptance or Deliverable acceptance (`--confirm-accept`), Sprint start/closure, Roadmap changes, or any preview returning `proposals`/`warnings`: present the preview summary and wait for explicit user approval before running `--apply <token>`.
   - **Automations (`On 1 (confirm)`)**: when a preview returns `proposals`, present each proposed transition, get the user's choice, then preview again with `--approve-automations` or `--skip-automations` before applying. Never replay an already-committed command.
   - **Conflicts**: on `CONFLICT` or `VERIFY_FAILED`, stop immediately, re-read the live state, and obtain fresh approval.

## Global Flags

- `--root <dir>` — Project Folder or Portfolio Folder (defaults to cwd)
- `--project <ref>` — Project acronym, folder name, id, or title (required for project-scoped commands in a multi-project Portfolio)
- `--all` — Query across every discovered project in a Portfolio Folder (supported on `workitem list`, `control list`, `sprint list`, `planner list`, `report overview`, `report activity`, `report health`)
- `--author <member>` — Required for every write, including preview. Ask the user to select a project member before the first write, reuse the name or id in the session (`--author` or `TEAMOS_AUTHOR`), and validate membership for each project. Include the author in `--members` on project creation. Reads require no author. Never invent an AI member.
- `--read-only` (or `TEAMOS_READ_ONLY=1`) — Block all write commands and previews. Always pass on read-only workflows.
- `--dry-run` / `--apply <token>` — Preview and commit mutations bound to the live project hash
- `--confirm-delete` / `--confirm-accept` — Explicit confirmation flags required at `--apply` time for deletions/removals/replacements and Functional/Deliverable acceptance
- `--json '<obj>'` or `--json @path.json` — Pass structured multi-line fields safely on `workitem create|update` and `control create|update`

## Atomic Batches (`batch`)

Use `batch --json` with a JSON array of 1–50 command argument arrays targeting one existing project in a single revision and history transaction. Reference earlier step outputs via `$1`, `$2` (displayId, control ID, phase/milestone/sprint ID). Scope (`--root`, `--project`) and optional default `--author` go on the outer `batch` command. If any step fails, nothing is written.

```sh
node .agents/skills/teamos-board/scripts/teamos-cli.mjs batch --author Ana \
  --json '[["workitem","create","--type","story","--title","Export monthly totals"],["workitem","create","--parent","$1","--title","Test empty month"]]' \
  --dry-run
```

## Command Index

### Discovery & Project

- `discover` — Detect single Project vs. Portfolio Folder, listing `projects` and `errors`
- `project summary` — Metadata, members, tags, technical/functional workflows + allowed transitions, automations, counts, open Sprints
- `project create --title <title> [--folder <name>] [--acronym <4-CHAR>] [--product <name>] [--description <text>] [--status planned|active|paused|completed|archived] [--members a,b] [--tags x,y]`
- `project update [--title] [--product] [--description] [--status] [--add-member a,b] [--rename-member "Old=New"] [--remove-member a,b] [--add-tag x,y] [--remove-tag x,y]`

### Workitems, Relations, Comments & Acceptance

- `workitem list [--all] [--type epic|story|task|bug] [--status <id>] [--category backlog|to-do|in-progress|testing|completed|cancelled] [--open] [--overdue] [--due-before YYYY-MM-DD] [--priority high|medium|low|none] [--sprint <ref|backlog|none>] [--phase <ref>] [--milestone <ref>] [--parent <ref>] [--responsible <name>] [--assignee <name>] [--tag <tag>] [--blocked] [--unaccepted] [--search <text>] [--sort priority|due|updated|score|id] [--limit <n>]`
- `workitem get <ref> [--comments] [--history]` — Full details including `relations`, `externalRelations`, `children`, and attachment disk paths (`attachments/<sha256>`)
- `workitem create --type <epic|story|task|bug> --title <≤80 chars> [--parent <ref>] [--description] [--priority high|medium|low] [--effort XS|S|M|L|XL] [--story-points <n>] [--due YYYY-MM-DD] [--assignees a,b] [--responsible <name>] [--tags x,y] [--phase <leaf-phase>] [--milestone <ref>] [--sprint <ref>] [--blocked --blocker-reason <text>] [--objective|--scope|--business-value] [--acceptance-criteria] [--steps|--expected|--actual|--severity|--environment] [--no-child-task] [--json ...]`
- `workitem update <ref>` — Editable fields plus safe incremental updates: `--add-tags x,y`, `--remove-tags x,y`, `--add-assignees a,b`, `--remove-assignees a,b`, `--check <idx|text>`, `--uncheck <idx|text>`, `--add-check <text>`, `--prs url1,url2` (appends unique links), `--blocked=false`, `--phase inherit|none|<ref>`, `--milestone inherit|none|<ref>`. Use `--json '{"checklist":[...]}'` only for full list replacement.
- `workitem move <ref> --status <state-id-or-name> [--approve-automations|--skip-automations]`
- `workitem delete <ref>` — Requires no child Workitems (`--confirm-delete` at apply)
- `relation add <source> --kind <blocks|blockedBy|related> --target <target> [--replace]`
- `relation remove <source> --target <target>` (`--confirm-delete` at apply)
- `comment add <ref> --text <text> --author <member>`
- `accept <story-or-bug> --author <member> [--status <completed-state>] [--approve-automations|--skip-automations]` (`--confirm-accept` at apply)

### Sprints & Roadmap

- `sprint list [--all] [--status planned|active|done]`
- `sprint create --title <title> --start YYYY-MM-DD --end YYYY-MM-DD [--goal <text>] [--capacity <n>] [--items ref1,ref2]`
- `sprint update <ref> [--title] [--start] [--end] [--goal] [--capacity] [--review] [--retrospective] [--add-items ...] [--remove-items ...]`
- `sprint start <ref> [--today]`
- `sprint finish <ref> [--today] [--approve-automations|--skip-automations]`
- `sprint analytics [<ref>]` — Velocity, predictability, utilization, carryover, or single-Sprint breakdown
- `roadmap show` — Phases (with `isLeaf`, `workitemCount`, `openCount`, `progress`, `deliverableGated`), Milestones, and Sprints
- `roadmap phase-create --title <title> --start YYYY-MM-DD --end YYYY-MM-DD [--parent <ref>] [--objective <text>] [--color <hex>]`
- `roadmap phase-update <ref> [--title] [--start] [--end] [--objective] [--color]`
- `roadmap phase-delete <ref> --author <member>` (`--confirm-delete` at apply)
- `roadmap milestone-create --title <title> --due YYYY-MM-DD [--color <hex>]`
- `roadmap milestone-update <ref> [--title] [--due] [--color]`
- `roadmap milestone-delete <ref> --author <member>` (`--confirm-delete` at apply)

### Project Control, Day Planner & Reports

- `control list [--all] [--kind risks|decisions|deliverables|meetings] [--status <status>] [--pending]`
- `control get <id>` — Full record with comments, history, linked meetings (on Risks/Decisions/Deliverables), and attachment disk paths
- `control create --kind <risks|decisions|deliverables|meetings> --title <title> --author <member> [--description] [--status] [--owner] [--assignees] [--tags] [--due] [--phases] [--milestones] [--meetings] [--probability|--impact|--mitigation|--contingency|--materialized-date|--actual-impact] [--decision-maker|--decision-date|--rationale] [--validator|--delivered-date|--accepted-date] [--date|--start-time|--end-time|--minutes|--external-participants|--control-records] [--json ...]`
- `control update <id> --author <member> [same fields] [--json ...]` (`--confirm-accept` when setting a Deliverable `accepted`)
- `control delete <id> --author <member>` (`--confirm-delete` at apply; cleans affected reciprocal meeting links and records the change in surviving records' history)
- `control comment <id> --text <text> --author <member>`
- `planner list [--all] [--date YYYY-MM-DD] [--week YYYY-MM-DD] [--responsible <name>] [--assignee <name>] [--with-deadlines]` (returns scheduled Task `blocks` and non-cancelled timed `meetings`)
- `planner set --task <task-ref> --start HH:MM --end HH:MM [--date YYYY-MM-DD] [--id <blockId>]` (Tasks only, 15-min grid, `07:00–21:00`)
- `planner clear --id <blockId> | --date YYYY-MM-DD` (`--confirm-delete` at apply)
- `report overview [--all] [--phase <ref>] [--as-of YYYY-MM-DD]`
- `report activity [--all] --start YYYY-MM-DD [--end YYYY-MM-DD] [--phase <ref>]`
- `report health [--all] [--stale-days 14]` — Open-item risk signals, dependency blockers, duplicate titles, pending Control records
- `report history [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--entity workitem|project] [--kind <prefix>] [--limit 50]` — Recent timeline events from `history.json`
