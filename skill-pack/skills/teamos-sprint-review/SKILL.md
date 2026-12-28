---
name: teamos-sprint-review
description: Run a TeamOS Sprint Review and Retrospective — inspect completed vs. carry-over work, check Stories awaiting Functional Acceptance, draft Review and Retrospective notes, close the Sprint, and turn retro actions into Backlog items or Decisions. Use at the end of a Sprint.
---

End-of-Sprint inspection, closure, and continuous-improvement workflow for TeamOS. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Workflow

1. **Inspect Sprint outcomes** via `../teamos-board/scripts/teamos-cli.mjs`:
   - `sprint list` and `sprint analytics <sprint>` for Planned vs. Completed Story Points, Goal, capacity, and the full list of Planning Units in the Sprint.
   - `sprint analytics` (all Sprints) to compare velocity, predictability, and carryover against recent Sprints.
   - `workitem list --sprint <sprint>` and `workitem list --unaccepted` to distinguish:
     - **Completed & accepted** Planning Units
     - **Dev-complete awaiting Functional Acceptance** (Stories/Bugs in Testing whose child Tasks are all terminal — note that finishing a Sprint keeps these in the Sprint roster without carrying them over, but the user may want to accept them first!)
     - **Incomplete / Carry-over** Planning Units
   - `report activity --start <sprint.startDate> --end <sprint.endDate>` for period movement and scope context.
2. **Present the Sprint Review brief:**
   - Goal assessment (achieved / partially achieved / missed, backed by evidence).
   - Velocity, predictability, and carry-over comparison with previous Sprints.
   - Highlight any Stories/Bugs awaiting **Functional Acceptance** and ask whether the user wants to accept any before closing (`accept <ref> --author <member>` only on explicit confirmation).
   - List carry-over items that will return to Backlog on Sprint finish.
3. **Facilitate Retrospective & draft notes:**
   - Synthesize factual observations (carryover patterns, blockers, unplanned scope, testing bottlenecks) and ask the user for what went well, what didn't, and concrete improvements.
   - Draft concise **Review** and **Retrospective** text ready to store on the Sprint (`sprint update <ref> --review ... --retrospective ...`).
4. **Close & capture follow-up actions (on explicit approval):**
   - If the Sprint is still `active` and the user confirms closure, preview `sprint finish <ref> --dry-run` (checking `proposals` for `sprintUnfinishedTasks` Task status resets), then commit `sprint finish <ref>` (note: closed Sprints become frozen except for `review` and `retrospective`).
   - Save Review and Retrospective notes via `sprint update`.
   - Convert agreed retrospective action items into Backlog Tasks (`workitem create`) or Project Control Decisions (`control create --kind decisions --author <member>`), only after user confirmation.

## Completion Criteria

- Unaccepted Stories/Bugs were explicitly checked with the user before closing (never auto-accepted).
- Any `sprint finish` closure, Review/Retrospective notes, and follow-up Backlog/Decision items were confirmed before writing.
