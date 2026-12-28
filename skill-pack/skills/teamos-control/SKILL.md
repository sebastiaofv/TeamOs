---
name: teamos-control
description: Manage TeamOS Project Control records — Risks, Decisions, and Deliverables linked to Roadmap Phases and Milestones. Use to log or review risks, record architectural or product decisions, track formal deliverables, or audit governance gates.
---

Governance and uncertainty management for TeamOS **Project Control**. Remember that pending Deliverables linked to a Phase or Milestone cap its reported completion at 99% until accepted. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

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
