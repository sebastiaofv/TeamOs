---
name: teamos-sprint-plan
description: Plan a TeamOS Sprint using Backlog candidates, historical velocity and capacity, blockers, and Roadmap Phase dates; propose a Sprint Goal and scope, then create or populate the Sprint. Use for Sprint planning or adjusting a Planned Sprint.
---

Evidence-based Sprint planning for TeamOS. Grounds commitments in historical velocity, open blockers, and Roadmap dates before mutating anything. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Build a defensible forecast

Ask for the outcome, dates, absences, holidays, part-time commitments, specialist constraints and expected interruptions. Compare the last 3–5 similar completed Sprints if available, naming exclusions. Use observed range and median as context. Adjust for relative team availability only when comparable days are known. With no history ask for team capacity and mark the forecast provisional. Do not equate points with hours, measure individual velocity or assume a fixed reserve.

Start with carry-over that still supports the goal. Derive a reserve for unplanned work from recorded scope changes if available, otherwise ask. Avoid counting a reserve twice. Review details for readiness, unresolved Decisions, dependency sequence, critical skills and concentrated work. Flag bottlenecks by person without inferring personal productivity. Offer a smaller goal if no candidate set fits.

Show **conservative / recommended / ambitious** alternatives with IDs added or removed, points, unestimated count, available capacity, buffer, first item to drop and prerequisites. Explain what changes the recommendation. Do not present speculative precision. Only preview the user's selected option. Moving an item out of another open Sprint needs explicit disclosure.

## Workflow

1. **Gather planning evidence** via `../teamos-board/scripts/teamos-cli.mjs`:
   - `project summary` (members, open Sprints, workflows)
   - `sprint list` and `sprint analytics` (historical velocity, predictability, carryover, utilization)
   - `workitem list --sprint backlog` (eligible Planning Units with unfinished work and no open Sprint allocation)
   - `roadmap show` and `control list --pending` (upcoming Milestones, Phase date bounds, open Risks/Deliverables)
2. **Analyze candidate scope:**
   - Run `workitem get` on shortlisted units. Flag missing points, weak criteria or Bug reproduction, manual blockers and unmet `blockedBy` dependencies. Inclusion in the same Sprint does not resolve a dependency.
   - Recommend a target **Capacity** anchored on recent average velocity (adjusted for team availability if the user specifies it) and warn if proposed planned Story Points exceed capacity.
   - Only allocate **Planning Units** (User Stories, Bugs, standalone Tasks); child Tasks inherit their parent's Sprint automatically.
   - Check that every candidate's effective Phase dates cover the proposed Sprint window.
3. **Present the Sprint proposal for confirmation:**
   - Sprint title, `startDate`..`endDate`, **Sprint Goal**, **Capacity (SP)**, selected Planning Units (with `displayId`, title, SP, priority, responsible person), total Planned SP vs. Capacity, and any risks or unrefined items.
   - Run `sprint create --dry-run` (or `sprint update --dry-run`) to surface exact `phaseDateConflicts`.
4. **Commit on approval:**
   - Execute `sprint create` (or `sprint update --add-items ...`).
   - If `phaseDateConflicts` appeared and the user approves extending Phase dates, update the affected Phases via `roadmap phase-update`.
   - Ask whether the user wants to **Start** the Sprint now (`sprint start <ref>`, which moves Backlog items and descendants to To Do) or keep it `planned`.

## Completion Criteria

- Planned Story Points were checked against historical velocity and Capacity, and all dependency blockers were called out.
- Phase date conflicts were surfaced via `--dry-run` and resolved according to the user's choice.
- Sprint status (`planned` vs. `active`) matches the user's explicit confirmation.
