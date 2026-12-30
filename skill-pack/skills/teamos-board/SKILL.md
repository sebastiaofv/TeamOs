---
name: teamos-board
description: Search, capture, update, move, comment on, accept, or manage Workitems, relations, blockers, and Project settings (members, tags, status) in a local TeamOS Project or Portfolio. Use for ad-hoc board queries, bug/task captures, duplicate checks, status transitions, QA Functional Acceptance, or quick edits when no specialized ceremony skill applies.
---

Everyday operational skill for TeamOS **Workitems** and **Project** settings. Read [`CLI-REFERENCE.md`](CLI-REFERENCE.md) and [`references/safety.md`](references/safety.md) before running commands.

## Workflow

1. **Discover context.** Run `discover` via `scripts/teamos-cli.mjs`. Once the target Project is clear, run `project summary` to load exact workflow states, transitions, automations, members, tags, and open Sprints.
2. **Select the branch:**
   - **Undo or correct**: Check the public CLI first. For unsupported requests, stop without writing and follow the [shared safety rules](references/safety.md).
   - **Lookup / Query**: Run `workitem list` with focused filters (`--all`, `--open`, `--overdue`, `--priority`, `--sprint`, `--category`, `--blocked`, `--unaccepted`, `--responsible`, `--assignee`, `--search`, `--sort`, `--limit`) or `workitem get <ref> --comments --history`. Present concise tables with `displayId`, title, status, responsible person, priority, due date, and blockers (including `externalRelations`).
   - **Capture (with duplicate check)**: Before creating a Bug or Workitem, search with two distinctive keywords/synonyms via `workitem list --search` (including completed items). Compare actor, symptom, and expected behavior across candidate details. Present plausible matches and ask whether to comment/reopen or create new. Validate tags/members against `project summary` and keep titles ≤80 chars. Note that creating a Bug also creates a default child Fix Task unless `--no-child-task` is passed.
   - **Edit, Move, Block, Link, Comment**: Use incremental update flags (`--add-tags`/`--remove-tags`, `--add-assignees`/`--remove-assignees`, `--check`/`--uncheck`/`--add-check`, `--prs`) so existing data stays intact. Before moving a Workitem, inspect `blockedBy`, downstream `blocks`, parent, children, and Sprint. Before deleting a Workitem or removing a relation, surface lost links and Day Planner blocks and confirm (`--confirm-delete`).
   - **QA & Functional Acceptance**: To review work ready for sign-off, run `workitem list --unaccepted` and inspect `workitem get <ref> --comments`. Verify all child Tasks are terminal and present the Acceptance Criteria (or Bug reproduction) alongside evidence. Run `accept <ref> --author <member> --confirm-accept` only after explicit user confirmation.
   - **Project Settings**: Use `project update` (`--title`, `--product`, `--description`, `--status`, `--add-member`, `--rename-member`, `--remove-member`, `--add-tag`, `--remove-tag`). Confirm before removing unused members/tags (`--confirm-delete`).
3. **Preview, apply, and verify.** Follow the `--dry-run` → `--apply <token>` protocol. Surface any `proposals` (`On 1 (confirm)`) or `warnings`, obtain decisions before committing, and report verified `displayId`s, new revision, `automationsApplied`, and any remaining decisions.

## Completion Criteria

- Every target Workitem, member, tag, and transition was verified against live `project summary` data (zero guessed IDs or states).
- Duplicate checks ran before creating new Bugs or ambiguous Workitems, and unrelated checklists, tags, and assignees were preserved.
- Any `proposals`, `warnings`, deletions, or Functional Acceptance gates were confirmed explicitly before `--apply`.
