---
name: teamos-sprint
description: Run the complete TeamOS Sprint lifecycle — plan and start an upcoming Sprint using velocity, capacity, and Phase dates; evaluate mid-Sprint scope additions or swaps; or run Sprint Review, closure, and Retrospective with Functional Acceptance checks and carry-over analysis. Use for Sprint planning, mid-Sprint scope trade-offs, or closing a Sprint.
---

Complete Sprint lifecycle workflow for TeamOS. Read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md) and [`../teamos-board/references/safety.md`](../teamos-board/references/safety.md).

## Choose the Mode

### Mode A — Plan & Start a Sprint

Trigger when planning the next Sprint, sizing capacity, or adjusting a `planned` Sprint.
- Read [`references/planning.md`](references/planning.md) for forecast, scenario comparison, and Phase-conflict rules.
- Gather evidence: `project summary`, `sprint list`, `sprint analytics`, `workitem list --sprint backlog --sort priority`, `roadmap show`, and `control list --pending`, plus `workitem get` on shortlisted Planning Units.
- Present **conservative / recommended / ambitious** options first. Preview the user's chosen plan via `sprint create --dry-run` (or `sprint update --dry-run`) to surface `phaseDateConflicts`, commit via `--apply <token>`, extend Phases via `roadmap phase-update` only if approved, and ask separately before running `sprint start <ref>`.

### Mode B — Mid-Sprint Scope Trade-Off

Trigger when an urgent request arrives during an `active` Sprint (*"cabe esta história no sprint atual?"*, *"o que sai se metermos este bug?"*).
1. Run `sprint list --status active`, `sprint analytics <sprint>`, `workitem list --sprint <sprint>`, and `workitem get` on the incoming item (checking readiness, Story Points, and `blockedBy`).
2. Compare remaining capacity, Sprint Goal impact, and in-progress concentration. Recommend either deferring to Backlog, or swapping out an unstarted lower-priority Planning Unit of comparable size — naming the exact displaced `displayId`.
3. Preview `sprint update <sprint> --add-items ... --remove-items ... --dry-run` (surfacing any `phaseDateConflicts`) and apply only on explicit approval.

### Mode C — Sprint Review, Closure & Retrospective

Trigger at the end of a Sprint or when analyzing past Sprints.
- Read [`references/review.md`](references/review.md) for evidence analysis, Functional Acceptance vs. development credit rules, closure preview, and retrospective experiments.
- Inspect `sprint list`, `sprint analytics <sprint>`, `sprint analytics`, `workitem list --sprint <sprint>`, `workitem list --unaccepted`, and `report activity --start <start> --end <end>`.
- Present the Sprint Review brief and highlight Stories/Bugs awaiting **Functional Acceptance** before closing (never auto-accept).
- On explicit confirmation: preview `sprint finish <ref> --dry-run` (checking `proposals` for `sprintUnfinishedTasks`), commit closure, save Review & Retrospective notes via `sprint update`, and capture agreed retro actions as Backlog Tasks or Control Decisions via reviewed `batch`.

## Completion Criteria

- Every Sprint plan or mid-Sprint change was checked against historical velocity/capacity, blockers, and `phaseDateConflicts`, allocating **Planning Units** only.
- Before any `sprint finish`, unaccepted Stories/Bugs and `sprintUnfinishedTasks` automation proposals were explicitly reviewed with the user.
- Sprint status changes (`planned` → `active` → `done`), Review/Retro notes, and follow-up items match the user's explicit confirmation.
