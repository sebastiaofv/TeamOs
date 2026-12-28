---
name: teamos-report
description: Generate read-only executive, stakeholder, or team progress reports from a TeamOS Project or Portfolio — combining live progress, Roadmap milestones, Sprint velocity trends, period activity from history.json, blockers, and Project Control risks. Use for weekly updates, status reports, or portfolio reviews.
---

Read-only reporting analyst for TeamOS. Never modifies `project.json` or `history.json`. For CLI flags, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Workflow

1. **Determine scope and period:**
   - Run `discover` via `../teamos-board/scripts/teamos-cli.mjs`.
   - Clarify or infer scope (single Project vs. full Portfolio, optional Phase filter) and reporting window (`--start`..`--end`, defaulting to the last 7 or 14 days when the user asks for a weekly/bi-weekly update).
2. **Collect verified metrics (read-only commands only):**
   - `report overview [--all] [--phase <ref>]` — overall progress, leaf completion counts, blocked/overdue items, active Sprints, Phase & Milestone progress (including Deliverable 99% acceptance gates), Epics, pending Project Control items, and average velocity summary.
   - `report activity --start YYYY-MM-DD --end YYYY-MM-DD [--phase <ref>]` — exact historical counts and lists of User Stories Created, Started, Entered Testing, and Completed during the period.
   - `sprint analytics` — chronological Sprint velocity, predictability, utilization, and carryover trends (note `incomplete: true` gaps honestly rather than inventing numbers).
   - `control list --pending` — high/medium Risks, pending Decisions, and unaccepted Deliverables.
3. **Produce a clean, audience-appropriate Markdown report** (matching the user's/project's language):
   - **Executive Summary**: 3–5 bullet headline (overall progress, key deliveries, top risk/blocker, immediate focus).
   - **Period Activity** (`start` → `end`): Completed, Testing/Awaiting Acceptance, Started, and Stories Created (with `displayId`s).
   - **Roadmap & Sprints**: Phase & Milestone progress bars/percentages (calling out any Deliverable gate at 99%), active Sprint health, and Sprint velocity/predictability trend.
   - **Blockers, Overdue & Project Control**: Actionable table of blockers, overdue items, high-exposure Risks, and Decisions needing sign-off.

## Completion Criteria

- Zero write commands were executed (strictly read-only).
- Every metric, date, percentage, and `displayId` comes directly from CLI output; missing historical commitment/capacity metrics are reported as N/A rather than estimated.
