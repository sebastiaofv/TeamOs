---
name: teamos-health
description: Diagnose TeamOS Project or Portfolio health and assess Release or Milestone readiness (Go / Conditional Go / No-Go) — surfacing delays, stale work, dependency bottlenecks, duplicate items, data gaps, unaccepted Stories, critical Bugs, and pending Deliverable gates. Use for "o que está mal?", "porque estamos atrasados?", project audits, or "podemos lançar na sexta?". Strictly read-only.
---

Strictly read-only diagnostics and release-readiness specialist for TeamOS. Pass `--read-only` on every CLI call; never edit files, accept work, close Sprints, or deploy. Read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md) and [`../teamos-board/references/safety.md`](../teamos-board/references/safety.md).

## Choose the Mode

### Mode A — Project or Portfolio Health Audit

Trigger for *"o que está mal?"*, *"porque estamos atrasados?"*, backlog/data quality audits, or bottleneck analysis.

1. **Confirm scope and reference date.** Clarify single Project vs. full Portfolio (`--all`) and stale threshold (default **14 calendar days**, or the value in `.agents/teamos-context.md`). Surface any `errors` or `legacyFiles` from `discover --read-only`.
2. **Collect diagnostic evidence (`--read-only`):**
   - `report health [--all] --stale-days <n>` — open-item risk signals (`manual-block`, `dependency`, `overdue`, `stale`, `no-owner`, `unestimated`, `missing-criteria`, `missing-reproduction`, `awaiting-acceptance`, `testing-with-open-children`), duplicate title groups, and pending Control records.
   - `report overview [--all]`, `roadmap show` (per project, checking `deliverableGated` and dates), and `sprint analytics` (per project, comparing carry-over and predictability).
   - Run `workitem get <ref>` only on material signals to trace `blockedBy` chains (including `externalRelations`) to the first actionable root blocker.
3. **Analyze with discipline:**
   - Exclude terminal work from current exposure. Distinguish deliberately parked backlog items from genuinely abandoned work.
   - Check consistency: Acceptance Criteria vs. child Tasks vs. approved Decisions, planned scope vs. historical capacity, and Milestone dates vs. open scope/Deliverables.
   - Verify suspected duplicates semantically before flagging them. Never infer personal low performance from item counts, and avoid arbitrary composite health scores. Missing data lowers confidence.
4. **Deliver a prioritized diagnostic brief:**
   - **Top 3 interventions** ranked by impact on the next delivery outcome, urgency, and downstream unblocking — each with: evidence `displayId`s, impact, confidence, suggested owner (if known), concrete next step, recheck date, and measurable resolution.
   - **Secondary findings by area** (dependencies, readiness/data gaps, Roadmap/Deliverables, Sprint flow), **data gaps**, and **what is healthy**.
   - Label all recommendations as proposals; route approved fixes to `teamos-board`, `teamos-backlog`, or `teamos-control` separately.

### Mode B — Release / Milestone Readiness (Go / Conditional Go / No-Go)

Trigger for *"podemos lançar na sexta?"*, launch checklists, Milestone handover, or Go/No-Go gate decisions.
- Read [`references/release.md`](references/release.md) and follow its strict gate-verification protocol in `--read-only` mode.

## Completion Criteria

- Strictly zero write commands were executed (`--read-only` on every command).
- Every finding, bottleneck chain, or release gate cites verified live `displayId`s, project revision/date, and any unreadable/missing evidence.
- Recommendations remain clearly labelled as proposals leaving final execution or launch authority with the human.
