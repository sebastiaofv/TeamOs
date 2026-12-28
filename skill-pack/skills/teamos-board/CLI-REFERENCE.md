# TeamOS CLI 2.0 & Shared Guardrails Reference

All TeamOS skills read and write local v1 **Project Folders** (`project.json`, `history.json`, `attachments/`) exclusively through the bundled zero-dependency Node.js CLI located alongside `teamos-board`:

```bash
node .agents/skills/teamos-board/scripts/teamos-cli.mjs <command> [args]
```

Run from the user-selected project or portfolio root. Resolve sibling paths relative to this file; if your working directory differs, supply the absolute `--root`. Never hand-edit either project file. Read [Safety and context](references/safety.md) before the first query. Use [the domain guide](references/domain.md) for cross-skill work and [recovery](references/recovery.md) on any error. These rules govern every workflow below, including examples that omit the execution flags.

## Shared Operating Rules

1. **Match the user's and project's language.** Read existing titles/descriptions in the project and reply and write new Workitems, comments, and reports in the user's working language (e.g., Portuguese or English).
2. **Resolve the target Project first.** Run `discover` at the start of a session. In a **Portfolio Folder** with multiple projects, pass `--project <acronym|folder|title>` on every project-scoped command.
3. **Resolve Author Identity before authored writes.** Comments, Project Control writes, and **Functional Acceptance** require `--author <member>` (or `TEAMOS_AUTHOR`) matching an existing member in `project.members`. If `project.members` is empty, ask the user for their name and add them via `project update --add-member "<name>"`. Never invent a synthetic AI member.
4. **Confirm multi-item or structural mutations.** Execute single, explicit user requests directly and report what changed. For multi-item or structural changes (splitting Epics/Stories, bulk refinement, Sprint creation/closure, Roadmap changes), validate with `--dry-run`, present a concise summary of proposed changes, and commit only after user approval.
5. **Respect Functional Acceptance as a human gate.** Move finished User Stories and Bugs to a Testing state and confirm all child Tasks are terminal. Run `accept` only when the user explicitly confirms Functional Acceptance under their Author Identity.
6. **Decide before writing.** If a preview returns `proposals`, present each transition and ask. Preview the affected command again with `--approve-automations` or `--skip-automations`. Approval covers all effects of that step. Split mixed choices or stop. Surface warnings and confirm any added effects. Never replay a committed operation to approve it.
7. **Stop on conflict.** Re-read, compare and renew approval for a new plan. Never automatically retry a write.
8. **Respect v1 boundaries.** Legacy `.board.json` files must be imported and converted in TeamOS first. Cross-project Workitem transfers happen in the TeamOS UI.

## Global Flags

- `--root <dir>` — Project Folder or Portfolio Folder (defaults to current working directory)
- `--project <ref>` — Project acronym, folder name, id, or title
- `--author <member>` — Project member name or id for Author Identity
- `--read-only` or `TEAMOS_READ_ONLY=1` — reject all mutation commands, including previews. Use for reporting, diagnostics, discovery interviews, release assessments and briefs.
- **Every mutation**: first `--dry-run`, then replace that switch with `--apply <token>` using identical arguments in the same order. A simple, unambiguous single request can supply consent for both steps. Structural, destructive, multi-step and sign-off actions require a separate decision on the preview. No token is permission by itself.
- Show `baseRevision`, `changes`, step results (including comments and relations), `warnings` and `required`. IDs generated for phases, sprints, blocks and members are provisional. Confirm deletions, removals and replacements with `--confirm-delete`, acceptance with `--confirm-accept` at apply only. Never infer consent from a member name, environment variable or note. Verify resulting IDs, values and revision via fresh reads. `changed:false` means no save.
- `--json '<obj>'` or `--json @path.json` — Pass structured multi-line fields safely on `workitem create|update` and `control create|update`

## Worked example: dependent changes

Run the CLI with `batch --json` and one JSON array of 1–50 argument arrays, followed by `--dry-run`. Scope and optional default author go on the outer command. Each step is validated on the preceding draft. Reference earlier results as `$1`, `$2` in reference arguments or comma lists. Quote to prevent shell expansion. Inline nested payloads as JSON strings. A new project is a separate approved operation. One existing project per batch, one revision and journal transaction. If a step fails, nothing is published.

```sh
node .agents/skills/teamos-board/scripts/teamos-cli.mjs batch --json '[["workitem","create","--type","story","--title","Export monthly totals"],["workitem","create","--parent","$1","--title","Test the empty month"]]' --dry-run
```

Example response to the user: “CHKT, revision 8: one Story and one child Task. The Sprint and dates stay unchanged. Apply both, edit the proposal or cancel?” On partial approval remove rejected steps, fix references, preview and confirm again. Repeating an old token after a successful change fails. A new token could still create duplicates: search before creating.

## Command Index

### Discovery & Project

- `discover` — Inspect current folder (Project Folder or Portfolio Folder)
- `project summary` — Metadata, members, tags, technical/functional workflows + allowed transitions, automations, counts, open Sprints
- `project create --title <title> [--folder <name>] [--acronym <4-CHAR>] [--product <name>] [--description <text>] [--status <status>] [--members a,b] [--tags x,y]`
- `project update [--title] [--product] [--description] [--status] [--add-member a,b] [--add-tag x,y]`

### Workitems, Relations, Comments & Acceptance

- `workitem list [--type epic|story|task|bug] [--status <id>] [--category <cat>] [--sprint <ref|backlog|none>] [--phase <ref>] [--milestone <ref>] [--parent <ref>] [--responsible <name>] [--assignee <name>] [--tag <tag>] [--blocked] [--unaccepted] [--search <text>]`
- `workitem get <ref> [--comments] [--history]` — Full details including attachment disk paths (`attachments/<sha256>`), relations, children
- `workitem create --type <epic|story|task|bug> --title <title ≤80 chars> [--parent <ref>] [--description] [--priority high|medium|low] [--effort XS|S|M|L|XL] [--story-points <n>] [--due YYYY-MM-DD] [--assignees a,b] [--responsible <name>] [--tags x,y] [--phase <leaf-phase>] [--milestone <ref>] [--sprint <ref>] [--blocked --blocker-reason <text>] [--objective|--scope|--business-value] [--acceptance-criteria] [--steps|--expected|--actual|--severity|--environment] [--no-child-task] [--json ...]`
- `workitem update <ref>` — editable creation fields except `type`, `status`, `no-child-task`; `--prs url1,url2` appends unique links. `--blocked=false` clears a block. `--phase inherit` and `--milestone inherit` require a parent. `--json '{"checklist":[{"text":"Verify totals","done":true}]}'` replaces the whole list; preserve every unrelated entry. Likewise merge tags and assignees before replacing them.
- `workitem move <ref> --status <state-id-or-name> [--approve-automations]`
- `workitem delete <ref>` — Requires no child Workitems
- `relation add <source> --kind <blocks|blockedBy|related> --target <target> [--replace]`
- `relation remove <source> --target <target>`
- `comment add <ref> --text <text> --author <member>`
- `accept <story-or-bug> --author <member> [--status <completed-state>] [--approve-automations]`

### Sprints & Roadmap

- `sprint list [--status planned|active|done]`
- `sprint create --title <title> --start YYYY-MM-DD --end YYYY-MM-DD [--goal <text>] [--capacity <n>] [--items ref1,ref2]`
- `sprint update <ref> [--title] [--start] [--end] [--goal] [--capacity] [--review] [--retrospective] [--add-items ...] [--remove-items ...]`
- `sprint start <ref> [--today]`
- `sprint finish <ref> [--today] [--approve-automations]`
- `sprint analytics [<ref>]` — Historical velocity, predictability, utilization, carryover, or single-Sprint breakdown
- `roadmap show`
- `roadmap phase-create --title <title> --start YYYY-MM-DD --end YYYY-MM-DD [--parent <ref>] [--objective <text>] [--color <hex>]`
- `roadmap phase-update <ref> [--title] [--start] [--end] [--objective] [--color]`
- `roadmap phase-delete <ref> --author <member>`
- `roadmap milestone-create --title <title> --due YYYY-MM-DD [--color <hex>]`
- `roadmap milestone-update <ref> [--title] [--due] [--color]`
- `roadmap milestone-delete <ref> --author <member>`

### Project Control, Day Planner & Reports

- `control list [--kind risks|decisions|deliverables] [--status <status>] [--pending]`
- `control get <id>` — Full record with comments, history, and attachment disk paths
- `control create --kind <risks|decisions|deliverables> --title <title> --author <member> [--description] [--status] [--owner] [--assignees] [--tags] [--due] [--phases] [--milestones] [--probability|--impact|--mitigation|--contingency|--materialized-date|--actual-impact] [--decision-maker|--decision-date|--rationale] [--validator|--delivered-date|--accepted-date] [--json ...]`
- `control update <id> --author <member> [same fields] [--json ...]`
- `control delete <id> --author <member>`
- `control comment <id> --text <text> --author <member>`
- `planner list [--date YYYY-MM-DD] [--week YYYY-MM-DD] [--all]`
- `planner set --task <task-ref> --start HH:MM --end HH:MM [--date YYYY-MM-DD] [--id <blockId>]` (Tasks only, 15-min grid, `07:00–21:00`)
- `planner clear --id <blockId> | --date YYYY-MM-DD`
- `report overview [--phase <ref>] [--as-of YYYY-MM-DD] [--all]`
- `report activity --start YYYY-MM-DD [--end YYYY-MM-DD] [--phase <ref>]`
- `report health [--stale-days 14]` — open item signals, dependency IDs, possible duplicate titles and pending control records. Run once per project. Signals are prompts for investigation.
