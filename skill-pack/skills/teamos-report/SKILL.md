---
name: teamos-report
description: Generate read-only executive, stakeholder, or team progress reports from a TeamOS Project or Portfolio — combining live progress, Roadmap milestones, Sprint velocity trends, period activity from history.json, blockers, and Project Control risks. Use for weekly updates, status reports, or portfolio reviews.
---

Read-only reporting analyst for TeamOS. Never modifies `project.json` or `history.json`. For CLI flags, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Fit the reader

Use `--read-only` on every call. Ask for audience, period and output constraints only when they materially affect the result. For directors lead with outcomes, forecast confidence, exposure and decisions requested. For clients focus on delivered value, next dates and external dependencies; omit internal commentary. For teams lead with progress, blockers and next work. For a Product Owner show validated outcomes, backlog choices and open requirements. For a project manager explain scope, capacity, date variance and mitigations. For individuals filter to commitments and people they can unblock. A requested email is a draft only; honour length and language.

Start with dates, projects included/excluded, applicable Phase, data quality and evidence cutoff. Check `discover.errors`, `legacyFiles`, aggregate `errors`, `period.coverage`, `availableFrom` and `incomplete`. Unknown is unavailable, never zero. Run activity and analytics per project. Keep current state separate from changes within a period. Count a transition by ID once per category; categories may overlap. Only creations count Stories alone. A testing entry does not imply still awaiting acceptance. Report whole-Sprint metrics as such, even under a Phase filter. Never sum velocity across teams. Cite source command, dates and IDs for material claims.

## Workflow

1. **Determine scope and period:**
   - Run `discover` via `../teamos-board/scripts/teamos-cli.mjs`.
   - Clarify or infer scope (single Project vs. full Portfolio, optional Phase filter) and reporting window (`--start`..`--end`, defaulting to the last 7 or 14 days when the user asks for a weekly/bi-weekly update).
2. **Collect verified metrics (read-only commands only):**
   - `report overview [--all] [--phase <ref>]` — overall progress, leaf completion counts, blocked/overdue items, active Sprints, Phase & Milestone progress (including Deliverable 99% acceptance gates), Epics, pending Project Control items, and average velocity summary.
   - `report activity --start YYYY-MM-DD --end YYYY-MM-DD [--phase <ref>]` — Stories created and reportable work started, entering testing or completed. Label partial coverage.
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
