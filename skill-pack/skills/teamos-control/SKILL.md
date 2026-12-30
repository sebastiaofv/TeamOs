---
name: teamos-control
description: Manage and audit TeamOS Project Control governance — Risks, Decisions, Deliverables, and Meetings linked to Roadmap Phases and Milestones, including 99% Deliverable completion gates. Use to log or review risks, record architectural/product decisions, track validators, log meetings, or scan a Project or Portfolio for emerging delivery exposure.
---

Governance and uncertainty management for TeamOS **Project Control**. Pending Deliverables linked to a Phase or Milestone cap its reported completion at **99%** until accepted. Read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md) and [`../teamos-board/references/safety.md`](../teamos-board/references/safety.md).

## Workflow

1. **Inspect governance state:**
   - Run `discover`, `project summary` (members, tags, Author Identity), `roadmap show` (Phase/Milestone IDs and `deliverableGated` flags), and `control list [--all] [--pending] [--kind risks|decisions|deliverables|meetings]`.
   - Use `control get <id>` for full descriptions, rationales, mitigation/contingency plans, comments, history, and attachment references.
2. **Proactive exposure scan (when auditing or reviewing):**
   - Cross-check `report health [--all]`, `report overview [--all]`, and `sprint analytics` for approaching Milestones with unfinished scope, Deliverables missing validators or holding a Phase/Milestone at 99%, pending Decisions blocking multiple Workitems, critical dependency chains, concentrated assignments, or repeated carry-over.
   - Distinguish observed issues from potential future Risks, and compare against existing Control records before proposing new ones.
   - For each material exposure report: **evidence IDs → cause → possible event → consequence**, proposed `probability`/`impact` with rationale, trigger, mitigation, contingency, suggested owner, and review date (kept distinct from agreed due dates). Wait for approval before recording inferred Risks or changing Decisions.
3. **Apply strict record-type rules when creating or updating:**
   - **Risks (`risks`)**: statuses `open | in-mitigation | materialized | closed`; `probability` & `impact` (`low | medium | high`), `mitigationPlan`, `contingencyPlan`, and Phase/Milestone links. `materialized` requires `--materialized-date YYYY-MM-DD` and should capture `actualImpact`.
   - **Decisions (`decisions`)**: statuses `proposed | approved | rejected | superseded | cancelled`; capture `decisionMaker` (only from explicit evidence), `decisionDate`, and clear `rationale` (alternatives & trade-offs).
   - **Deliverables (`deliverables`)**: statuses `planned | in-progress | delivered | accepted | cancelled`; capture `validator`, `dueDate`, and linked Phases/Milestones. `delivered` requires `--delivered-date`; `accepted` requires `--delivered-date`, `--accepted-date` (`acceptedDate >= deliveredDate`), and explicit user approval (`--confirm-accept`).
   - **Meetings (`meetings`)**: statuses `scheduled | held | cancelled`; optional `--date YYYY-MM-DD` (required when `held` or timed), paired `--start-time HH:MM` / `--end-time HH:MM` (`endTime > startTime`, same day, no `--due`), `--description` (Agenda/Context), `--minutes` (Minutes/Notes and action points), `--owner` (Organizer, project member), `--assignees` (internal participants), `--external-participants` (free-text names), `--phases`, `--milestones`, and `--control-records` (same-project Risk/Decision/Deliverable IDs). Timed non-cancelled meetings project automatically into the Day Planner.
4. **Preview and commit with Author Identity:**
   - All `control create`, `control update`, `control delete`, and `control comment` writes require `--author <member>` matching an existing project member, valid member owners/assignees, and valid project tags.
   - Follow `--dry-run` → `--apply <token>` (using `--confirm-delete` for deletions and `--confirm-accept` for Deliverable acceptance).

## Completion Criteria

- Every created or updated record has valid type-specific fields, chronological dates, verified member/tag references, and accurate Phase/Milestone links.
- High-exposure Risks, Decisions awaiting sign-off, and unaccepted Deliverables gating Milestones at 99% are clearly highlighted.
