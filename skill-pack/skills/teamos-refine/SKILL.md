---
name: teamos-refine
description: Refine rough backlog Workitems, Epics, User Stories, or Bugs into build-ready items with crisp titles, Acceptance Criteria, Bug reproduction details, Story Points, Effort, tags, dependencies, and child Tasks. Use for backlog grooming, splitting stories, or preparing work for a Sprint.
---

Backlog refinement specialist for TeamOS. Turns vague ideas and coarse backlog entries into sharp, estimable, dependency-checked Workitems. For CLI flags and shared guardrails, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Decide readiness before editing

Use the [readiness rubric](references/readiness.md), [worked cases](examples/triage.md) and [proposal format](templates/proposal.md). Compare the user need, approved decisions, description, latest feedback, criteria and existing children. Quote contradictory clauses briefly. Ask the smallest question that distinguishes the options, recommend a choice and explain its cost. Challenge a solution with no evidenced need; suggest deferral or a smaller experiment. Pause estimation and decomposition if the answer could change scope.

## Workflow

1. **Inspect context.** Run `project summary`, `roadmap show`, and inspect the target Workitem(s) with `workitem get <ref> --comments` (or `workitem list --sprint backlog` when grooming the backlog). Check attachments listed in `workitem get` if relevant to the specification.
2. **Audit readiness against TeamOS's type rules:**
   - **Title**: crisp, outcome-oriented, ≤80 characters.
   - **Epic**: clear `objective`, `scope`, `businessValue`, and child User Stories covering the scope.
   - **User Story**: clear need, observable criteria, team-agreed estimates, priority, effort (XS–XL), tags and Tasks. Use the project scale. Fibonacci and discussion of splitting above 8 SP are optional practices. Never split by threshold alone.
   - **Bug**: `stepsToReproduce`, `expectedResult`, `actualResult`, `severity`, `environment`, **Story Points** / **Priority**, and child fix Task(s).
   - **Task**: concrete deliverable, **Effort**, checklist when multi-step; remember child Tasks under a Story or Bug cannot hold Story Points (only Planning Units do).
   - **Dependencies**: identify missing `blocks` / `related` links (`relation add`) and verify no circular dependencies.
3. **Clarify ambiguities.** If acceptance boundaries, edge cases, or scope splits are unclear, ask focused questions before proposing changes.
4. **Propose before mutating.** Preview the agreed changes together via `batch --dry-run` with `workitem update`, `workitem create --parent <ref>` and `relation add`. For advice only, stay read-only and show a draft in chat.
5. **Apply on approval.** Verify changed fields, children and relations. Changing agreed criteria requires a separate decision to reopen an accepted Story and later a new human acceptance.

## Completion Criteria

- Every refined Planning Unit has clear Acceptance Criteria (or Bug repro details), Priority, and an agreed Story Points estimate (or an explicit note if deferred).
- Child Tasks inherit Phase/Milestone cleanly (`--phase inherit`) unless an explicit override is needed, and carry no Story Points when nested under a Story or Bug.
- Summary reports all updated/created `displayId`s and new relations.
