# Sprint Review, Closure & Retrospective Protocol

1. **Evidence before interpretation.**
   - Use recorded closure rosters for closed Sprints. Compare initial commitment, scope added/removed, and final outcomes via `sprint analytics <ref>`, `sprint analytics`, and `workitem get <ref> --history` where needed. State missing baselines honestly.
   - Intersect `report activity --start <start> --end <end>` with Sprint membership by ID and flag uncertain membership.
   - Distinguish **delivered & accepted value**, **development credit** (Stories with all child Tasks terminal stay allocated while awaiting Functional Acceptance), **cancelled items** (earn no completion credit), and **carry-over**.
   - Measure time blocked or in testing only from paired entry/exit timestamps clipped to the Sprint window, marking open intervals and gaps.
2. **Present the Sprint Review brief:**
   - **Sprint Goal verdict**: achieved / partially achieved / missed with evidence.
   - **Metrics trend**: velocity, predictability, utilization, and carry-over vs. recent comparable Sprints.
   - **Awaiting Functional Acceptance**: list unaccepted Stories/Bugs in Testing and ask whether the user wants to accept any before closing (`accept <ref> --author <member> --confirm-accept` only on explicit confirmation).
   - **Carry-over preview**: exact Planning Units returning to Backlog upon closure.
3. **Facilitate a blameless Retrospective:**
   - Check previous retrospective notes (`sprint list`) against actual follow-up Workitem/Decision IDs to spot recurring patterns.
   - Present factual observations, alternative hypotheses, and focused questions for the team. Never attribute blame or invent team feedback.
   - For each agreed improvement experiment, record: **change · agreed owner · due/next review date · measurable success criterion · follow-up ID**.
   - Append to existing `review`/`retrospective` text rather than overwriting prior notes.
4. **Close and record follow-ups (on explicit approval):**
   - If the Sprint is `active` and closure is confirmed, preview `sprint finish <ref> --dry-run`, resolve any `sprintUnfinishedTasks` automation `proposals`, then commit (`sprint finish` freezes the Sprint except for `review` and `retrospective`).
   - Save Review/Retrospective text via `sprint update` and create agreed follow-up Backlog Tasks or Decisions in a reviewed `batch`.
