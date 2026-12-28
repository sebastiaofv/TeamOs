---
name: teamos-daily
description: Run a daily standup or morning check-in across a TeamOS Project or Portfolio — surfacing active Sprint progress, blockers, overdue work, Stories awaiting Functional Acceptance, and scheduling Tasks in the Day Planner. Use for daily planning, standup prep, or time-blocking today.
---

Daily execution briefing and **Day Planner** scheduler for TeamOS. Works for a single **Project Folder** or across every project in a **Portfolio Folder**. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Answer “Bom dia, organiza o meu dia”

Resolve the person per project, local date, available hours, breaks, meetings and last working day (ask about holidays). Separate personal commitments from team context. Use `report activity` for movement since that day, scoped `workitem list --assignee` and `--responsible` plus `report health` for pending work. Check `workitem get` for blockers and open children. History counts selected transitions; never infer all activity from them.

Lead with at most three actions ranked by fixed deadline, people unblocked and Sprint goal. Each gets a reason, ID and next move. Follow with a standup under one minute: progress, today's intent, help needed. Mention stale items only when action is warranted. For example, in the sample check `TOS-US-348` for sign-off and ask for evidence from `TOS-TK-395` before scheduling `TOS-TK-394`.

For a schedule, fit executable Tasks around existing blocks across **all** selected projects and breaks. Ask for durations when unknown; leave slack. Propose unallocated work explicitly. Use one reviewed batch per project, recheck portfolio availability after each and stop on conflicts. At day end compare outcomes with intentions, ask what remains useful, and offer to reschedule by block ID. Elapsed time is never evidence of completion.

## Workflow

1. **Gather today's snapshot** via `../teamos-board/scripts/teamos-cli.mjs`:
   - `discover` to detect single-project vs. portfolio mode.
   - `report overview --all` (in portfolio mode) or `report overview` (single project) for progress, active Sprints, blocked items, overdue Workitems, and pending Project Control records.
   - `workitem list --unaccepted` (per active project) to catch Stories/Bugs waiting on **Functional Acceptance**.
   - `planner list --date <today> [--all]` (or `--week <today>`) to see what is already time-blocked.
2. **Deliver a crisp daily briefing** (in the user's language), prioritized by urgency:
   - **Action needed now**: blocked items (manual + dependency blockers), overdue Workitems, overdue/high-level Risks or Deliverables, and Stories/Bugs ready for Functional Acceptance.
   - **Active Sprint pulse**: current Sprint Goal, dates remaining, in-progress vs. remaining items.
   - **Today's schedule**: existing **Day Planner** blocks and open candidate Tasks (remember: Day Planner only schedules **Tasks**, on 15-minute slots within `07:00–21:00`).
3. **Optionally plan the day or capture quick updates:**
   - Offer concrete time-block suggestions for today's top Tasks (respecting existing blocks and typical working hours `09:00–17:00` unless the user specifies otherwise).
   - Preview blocks (`planner set --dry-run`) and write only after the user approves the schedule.
   - If the user reports status updates or blockers during the check-in, apply them via `workitem move` / `workitem update` (following the confirmation and Functional Acceptance guardrails).

## Completion Criteria

- Every active project in scope was inspected for blockers, overdue items, unaccepted Testing items, and existing Day Planner blocks.
- Any Day Planner blocks written are Tasks only, on the 15-minute grid (`07:00–21:00`), with no unintended overlaps.
