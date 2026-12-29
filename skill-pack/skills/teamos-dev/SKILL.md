---
name: teamos-dev
description: Support engineering execution on a TeamOS User Story, Bug, or Task — generate a self-contained read-only implementation brief, track in-flight work (start, checklists, blockers, sub-tasks), and sync completed dev work, PR links, and QA validation scripts back to TeamOS. Use when picking up a Workitem to code, handing work to engineering, or wrapping up a PR.
---

Developer and QA execution companion for TeamOS. Keeps coding, Git, and deployment outside the CLI while keeping TeamOS synchronized with zero data loss. Read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md) and [`../teamos-board/references/safety.md`](../teamos-board/references/safety.md).

## Choose the Branch

### Branch A — Implementation Brief (Read-only)

Use `--read-only` on every command. Ask permission before opening local attachment files or sharing local paths.

1. **Pull full context:**
   - `workitem get <ref> --comments` (description, Acceptance Criteria or Bug repro fields, checklist, `relations`, `externalRelations`, child Tasks, comments, and `attachments/<sha256>` paths).
   - Walk `parentId` up to the Story/Bug and Epic via `workitem get <parent>` to capture `objective`, `scope`, `businessValue`, and sibling context.
   - Inspect any open `blockedBy` items via `workitem get` and highlight active blockers at the top.
   - Run `control list` to include architectural **Decisions**, **Risks**, and **Deliverables** linked to the same Phase or Milestone.
2. **Emit a self-contained brief:**
   - **Identity & Scope**: `displayId`, title, type, status, Sprint, Phase/Milestone, parent Story/Epic objective, explicit exclusions.
   - **Requirements / Bug Context**: verbatim Acceptance Criteria (or steps to reproduce, expected vs. actual, severity, environment), current checklist, and attachment names (paths only if permitted).
   - **Constraints & Context**: `blockedBy`/`blocks`/`related`/`externalRelations`, relevant Decisions/Risks, and key takeaways from comments. Flag any conflict between comments, child Tasks, and approved criteria before coding starts.
   - **Verification Matrix**: map each Acceptance Criterion → child Task(s) → suggested automated/manual checks and edge cases.

### Branch B — Start & In-Flight Tracking (Read / Write)

1. Run `project summary` and `workitem get <ref>` to verify valid transitions and active blockers.
2. Preview and apply requested updates cleanly:
   - Move Task to In Progress (`workitem move <ref> --status <in-progress>`), surfacing any `On 1 (confirm)` parent automation `proposals` before approving.
   - Toggle checklist items safely with `--check <idx|text>`, `--uncheck <idx|text>`, or `--add-check <text>` without overwriting other entries.
   - Log newly discovered blockers (`--blocked --blocker-reason`), follow-up child Tasks (`workitem create --parent <ref>`), or progress notes (`comment add --author <member>`).

### Branch C — Delivery Sync & QA Handback (Read / Write)

1. Inspect `workitem get <ref>` and `project summary`. Compare the developer's summary and test evidence against every Acceptance Criterion — mark each **evidenced**, **failed**, or **unknown** (a PR link alone proves no test result).
2. Draft a **Manual Validation Script** (prerequisites, steps, expected observations, failure handling) for the human reviewer.
3. Preview all updates together in one `batch --dry-run` and apply only on approval:
   - Append PR links (`workitem update <ref> --prs <url1,url2>` — preserves existing links).
   - Mark only evidenced checklist items done (`--check`) and move evidenced finished Tasks to their completed state (`workitem move`).
   - Stop Stories and Bugs in a Testing state once child Tasks are terminal; invite the human to verify and grant **Functional Acceptance** (`accept --author <member> --confirm-accept` only on explicit sign-off).
   - Optionally post a concise completion note (`comment add --author <member>`).

## Completion Criteria

- Briefs include parent/Epic context, verbatim Acceptance Criteria or Bug repro details, active blockers, relevant Decisions/Risks, and a criterion-to-test matrix.
- Syncs preserve existing PR links and unrelated checklist entries, respect valid workflow transitions, and leave Functional Acceptance strictly to the human.
