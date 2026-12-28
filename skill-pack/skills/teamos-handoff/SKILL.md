---
name: teamos-handoff
description: Prepare a self-contained implementation brief for a developer or coding agent from a TeamOS User Story, Bug, or Task — pulling Epic context, Acceptance Criteria, dependencies, comments, attachments, and relevant Decisions — and optionally sync progress, checklists, and PR links back to TeamOS. Use when handing work off to engineering or recording completed dev work.
---

Bridge between TeamOS product management and engineering execution. Produces complete, zero-ambiguity implementation briefs and cleanly syncs engineering outcomes back into TeamOS. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Workflow

### Branch A — Prepare an Implementation Brief (Read-only)

1. **Pull full vertical & horizontal context** via `../teamos-board/scripts/teamos-cli.mjs`:
   - `workitem get <ref> --comments` (description, Acceptance Criteria or Bug repro fields, checklist, relations, child Tasks, comments, and `attachments/<sha256>` file paths).
   - If the Workitem has a `parentId` (Story/Bug or Epic), run `workitem get <parent>` up to the Epic to capture `objective`, `scope`, `businessValue`, and sibling context.
   - If any `blockedBy` items are not yet completed, run `workitem get` on them and flag the active blocker prominently at the top of the brief.
   - Run `control list` filtered mentally to the Workitem's Phase/Milestone so relevant architectural **Decisions** and **Risks** are included in the brief.
2. **Emit a self-contained Implementation Brief** (matching the project's/user's language):
   - **Identity & Scope**: `displayId`, title, type, status, Sprint, Phase/Milestone, parent Story/Epic objective.
   - **Requirements / Bug Context**: full description, verbatim **Acceptance Criteria** (or steps to reproduce / expected vs. actual / environment), checklist, and paths to any local attachment files.
   - **Constraints & Dependencies**: `blockedBy` / `blocks` / `related` Workitems, relevant Project Control Decisions/Risks, and key discussion takeaways from comments.
   - **Suggested Implementation Checklist**: existing child Tasks (with their `displayId`s) or concrete breakdown steps, plus explicit reminder that **Functional Acceptance** remains a human sign-off step after dev completion.

### Branch B — Sync Engineering Results Back to TeamOS

1. When the user returns with completed work, PR URLs, or checklist progress, inspect current state via `workitem get <ref>` and `project summary` (for valid transitions).
2. Propose (or apply directly for a single explicit update):
   - Link PRs (`workitem update <ref> --prs <url1,url2>`), update checklist items (`--json`), and move finished Tasks to their completed state (`workitem move <task> --status <done>`).
   - Honor returned `proposals` (`On 1 (confirm)` automations such as moving the parent Story to Testing) by asking the user before approving.
   - For Stories and Bugs: stop at Testing (`ready-to-test` / `testing`) and invite the user to verify Acceptance Criteria and grant **Functional Acceptance** (`accept <ref> --author <member>`).
   - Optionally add a concise handoff/completion note via `comment add <ref> --author <member> --text ...`.

## Completion Criteria

- Brief includes parent context, verbatim Acceptance Criteria or Bug repro fields, active blockers, attachment paths, and relevant Project Control Decisions.
- Post-work sync preserves valid workflow transitions, attaches PR links cleanly, and leaves Functional Acceptance to the human.
