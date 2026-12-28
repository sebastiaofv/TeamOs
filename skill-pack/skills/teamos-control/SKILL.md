---
name: teamos-control
description: Manage TeamOS Project Control records — Risks, Decisions, and Deliverables linked to Roadmap Phases and Milestones. Use to log or review risks, record architectural or product decisions, track formal deliverables, or audit governance gates.
---

Governance and uncertainty management for TeamOS **Project Control**. Remember that pending Deliverables linked to a Phase or Milestone cap its reported completion at 99% until accepted. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Find emerging exposure

For a review, run `report health`, `report overview`, `sprint analytics` and focused `workitem get` queries. Check approaching Milestones with unfinished scope, missing validators/owners, pending Decisions blocking multiple Stories, critical dependencies, concentrated assignments, repeated replanning and unestimated critical work. Look for actual timestamps and dependencies. A shared Phase is a lead, not proof of causation. Distinguish an observed issue from a possible future event. Compare candidate risks with existing records before suggesting a new one.

For each material exposure report **evidence IDs → cause → possible event → consequence**, proposed probability and impact with reasoning, trigger, prevention, contingency, proposed owner and review date. Keep proposed review dates separate from agreed due dates. Example: an unvalidated release document may keep a Milestone at 99%; ask for a validation slot and backup reviewer. Present a short ranked list and wait for approval before recording inferred Risks or changing Decisions. Record who made a decision only from explicit evidence.

## Workflow

1. **Inspect context** via `../teamos-board/scripts/teamos-cli.mjs`:
   - `project summary` (members, tags, Author Identity)
   - `roadmap show` (existing Phase and Milestone IDs to link records accurately)
   - `control list` (or `control list --pending` / `--kind risks|decisions|deliverables`) and `control get <id>` for full descriptions, comments, history, and attachment paths.
2. **Apply record-type rigor:**
   - **Risks** (`risks`): statuses `open | in-mitigation | materialized | closed`. Capture `probability` & `impact` (`low | medium | high`), actionable `mitigationPlan`, `contingencyPlan`, and link affected Phases/Milestones. Setting status to `materialized` requires `--materialized-date YYYY-MM-DD` (and should record `actualImpact`).
   - **Decisions** (`decisions`): statuses `proposed | approved | rejected | superseded | cancelled`. Capture `decisionMaker`, `decisionDate`, and clear `rationale` (alternatives considered and trade-offs).
   - **Deliverables** (`deliverables`): statuses `planned | in-progress | delivered | accepted | cancelled`. Capture `validator`, `dueDate`, and linked Phases/Milestones. `delivered` requires `--delivered-date`; `accepted` requires `--delivered-date` and `--accepted-date` (`acceptedDate >= deliveredDate`). Confirm explicitly with the user before marking a Deliverable `accepted`.
3. **Resolve Author Identity & write safely:**
   - All `control create`, `control update`, and `control comment` writes require `--author <member>` matching an existing project member.
   - Owners and assignees must be existing project members; tags must exist in `project.tags`.
   - Execute single explicit captures directly; preview batch updates, status reviews, or deletions (`control delete`) with `--dry-run` and ask for approval before writing.

## Completion Criteria

- Every created or updated record uses valid type-specific fields, chronological dates, valid member/tag references, and appropriate Phase/Milestone links.
- High-level open Risks (`high`), pending Deliverables gating Milestones, and proposed Decisions waiting on sign-off are clearly highlighted.
