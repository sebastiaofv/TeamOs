---
name: teamos-sprint-review
description: Run a TeamOS Sprint Review and Retrospective — inspect completed vs. carry-over work, check Stories awaiting Functional Acceptance, draft Review and Retrospective notes, close the Sprint, and turn retro actions into Backlog items or Decisions. Use at the end of a Sprint.
---

End-of-Sprint inspection, closure, and continuous-improvement workflow for TeamOS. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Evidence before interpretation

Use the recorded roster for a closed Sprint. Compare initial commitment with work completed from that commitment, scope added or removed, and final roster. Use `sprint analytics <ref>` and `workitem get <ref> --history` for supporting transitions. Report missing baselines explicitly. Intersect project activity with Sprint membership by ID, and flag uncertain membership. Distinguish delivered value, development credit, acceptance and cancellations. For time blocked or in testing, pair evidenced entry/exit timestamps, clip intervals to the Sprint, mark open intervals and gaps. Do not infer duration from a current status.

Look for recurrence across comparable Sprints. Check previous retrospective notes against actual follow-up IDs. Present facts, alternative hypotheses and one question for the team. Never attribute blame or fabricate feedback. For each agreed experiment record **change / owner by agreement / due or next review / success measure / follow-up ID**. Example: reserve a validation slot and compare pending acceptance next review. Preserve existing notes when appending.

## Workflow

1. **Inspect Sprint outcomes** via `../teamos-board/scripts/teamos-cli.mjs`:
   - `sprint list` and `sprint analytics <sprint>` for Planned vs. Completed Story Points, Goal, capacity, and the full list of Planning Units in the Sprint.
   - `sprint analytics` (all Sprints) to compare velocity, predictability, and carryover against recent Sprints.
   - `workitem list --sprint <sprint>` and `workitem list --unaccepted` to distinguish:
     - **Completed & accepted** Planning Units
     - **Awaiting Functional Acceptance**: check children. Stories with all Tasks terminal stay allocated. Bugs and childless Stories follow their own status. Cancelled Tasks do not earn completion credit. Use the actual closure preview for carry-over.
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
