---
name: teamos-daily
description: Organize your day or week across a TeamOS Project or Portfolio — surface personal priorities, active Sprint pulse, Calendar deadlines, blockers, unaccepted items, a 1-minute standup, and Day Planner time blocks (07:00–21:00, 15-min slots). Use for "bom dia, organiza o meu dia", standup prep, personal work queue across projects, or end-of-day wrap-up.
---

Personal and team daily execution skill for TeamOS across a single **Project Folder** or a full **Portfolio Folder**. Read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md) and [`../teamos-board/references/safety.md`](../teamos-board/references/safety.md).

## Workflow

1. **Establish personal scope.** Run `discover` via `../teamos-board/scripts/teamos-cli.mjs`. Confirm the local date, available hours, breaks/meetings, and the user's member name per project when planning personal work across multiple projects. Separate personal commitments from broader team context.
2. **Gather today's live state (single or portfolio `--all`):**
   - `workitem list --all --open --assignee <member> --sort due` (and `--responsible <member>`) for the user's queue across all projects.
   - `planner list --all --date <today> --with-deadlines` (or `--week <today>`) to inspect existing **Day Planner** blocks AND upcoming/overdue Calendar Task deadlines together.
   - `report overview --all` for active Sprint goals/progress, blocked items, overdue work, and pending Project Control records.
   - `workitem list --all --unaccepted` to spot Stories/Bugs awaiting human **Functional Acceptance**.
   - `report activity --all --start <last-working-day>` (or `report history --start <last-working-day>` on a single project) for movement since the last working day.
   - Run `workitem get <ref>` on top candidates to trace `blockedBy` dependencies and open child Tasks before recommending them.
3. **Deliver a focused daily briefing:**
   - **Top 3 priorities now**: ranked by fixed deadline, people unblocked, and active Sprint goal — each with full `displayId`, project, reason, and concrete next move.
   - **1-minute standup**: what moved since the last working day, today's intent, and help/unblockers needed.
   - **Active Sprint & acceptance pulse**: Sprint goal, remaining window, blockers, and Stories/Bugs waiting on Functional Acceptance.
   - **Today's Day Planner & Calendar deadlines**: existing blocks, overdue/due Tasks, and open executable Tasks ready to schedule.
4. **Optionally schedule or wrap up (on approval):**
   - **Time-blocking**: Propose 15-minute-aligned blocks (`07:00–21:00`) for executable **Tasks only** around existing blocks across *all* selected projects and breaks. Ask for durations when unclear, leave slack, and list unallocated work explicitly. Preview one reviewed `batch --dry-run` per project (`planner set`), re-check cross-project overlap between projects, and apply only after approval.
   - **End-of-day wrap-up**: Compare outcomes with today's plan (elapsed blocks never prove completion), confirm status moves, checklist ticks (`--check`), or blockers, and offer to reschedule unfinished blocks by block ID (`planner set --id <blockId>`).

## Completion Criteria

- All in-scope projects were checked (with any `errors` or `legacyFiles` surfaced) for personal assignments, deadlines, blockers, unaccepted items, and existing Day Planner blocks.
- Priorities are capped at top 3 actionable items backed by live IDs and verified prerequisites.
- Any written Day Planner blocks schedule Tasks only on the 15-minute grid (`07:00–21:00`) without unintended overlaps.
