---
name: teamos-backlog
description: Prioritize and refine TeamOS Backlog Workitems — rank candidates using Value vs Effort, MoSCoW, RICE, or WSJF, detect contradictions, write observable Acceptance Criteria or Bug reproduction steps, slice oversized Stories, estimate Story Points/Effort, link dependencies, and break down child Tasks. Use for backlog grooming, prioritization, story splitting, or Definition-of-Ready checks.
---

Backlog prioritization and Definition-of-Ready refinement specialist for TeamOS. Read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md) and [`../teamos-board/references/safety.md`](../teamos-board/references/safety.md).

## Choose the Branch (or Run Both in Order: Prioritize → Refine)

### Branch A — Backlog Prioritization

Trigger when deciding *what to build first*, comparing competing candidates, setting a release/capacity cutoff (*"só cabem dez, quais escolho?"*), or applying MoSCoW / RICE / WSJF.

1. Read [`references/prioritization.md`](references/prioritization.md) for scoring rules and constraints.
2. Inspect `workitem list --sprint backlog --sort priority`, `report health`, `roadmap show`, `control list --pending`, and `workitem get` on shortlisted candidates.
3. Agree the target outcome, horizon, cutoff, and method with the user. Produce the ranked table (ID, reason, confidence, prerequisite, cost, included/deferred, cutoff, displaced item) strictly in chat first.
4. Only if the user asks to persist priority tiers, preview a `batch --dry-run` of `workitem update --priority high|medium|low` and apply after approval. Never silently allocate items to a Sprint (hand off Sprint commitments to `teamos-sprint`).

### Branch B — Requirement Refinement & Decomposition (Definition of Ready)

Trigger when turning rough Epics, User Stories, or Bugs into build-ready Workitems, checking readiness, resolving contradictions, splitting oversized Stories, or creating child Tasks.

1. Read [`references/readiness.md`](references/readiness.md) and [`templates/proposal.md`](templates/proposal.md).
2. **Inspect context:** Run `project summary`, `roadmap show`, and `workitem get <ref> --comments` on target items (or `workitem list --sprint backlog --open` when grooming). Check listed attachments only if needed and permitted.
3. **Audit readiness and contradictions:**
   - Compare user need, approved Decisions, description, comments, Acceptance Criteria, and existing child Tasks. Quote contradictory clauses briefly and ask the smallest question that resolves scope before estimating or decomposing.
   - Check TeamOS type rules: crisp titles ≤80 chars; Epics have `objective`/`scope`/`businessValue`; Stories have observable Acceptance Criteria, Priority, Story Points/Effort, tags, and Tasks; Bugs have `stepsToReproduce`/`expectedResult`/`actualResult`/`severity`/`environment`, Priority, Story Points, and child fix Task; child Tasks under a Story/Bug hold **no Story Points** (only Planning Units do) and inherit Phase/Milestone (`--phase inherit`) unless overridden.
   - Identify missing `blocks`/`related` dependencies (`relation add`) and verify no cycles.
   - Challenge features with no evidenced need; propose vertical slices for oversized Stories.
4. **Propose and apply on approval:**
   - Present the structured readiness proposal. If the user asked for advice only, stop in read-only mode.
   - Otherwise preview all edits, new child Tasks, and relations together via `batch --dry-run` and commit via `--apply <token>` once confirmed. Note that editing Acceptance Criteria on an already-accepted Story requires reopening and later fresh human acceptance.

## Completion Criteria

- Prioritizations cite raw inputs and constraints with zero fabricated numbers, and never silently assign Sprints.
- Every refined Planning Unit has verified Acceptance Criteria (or Bug reproduction fields), Priority, agreed estimate (or explicit deferral note), checked dependencies, and clean child Tasks without duplicate Story Points.
- All committed `displayId`s, new relations, and deferred open questions are summarized clearly.
