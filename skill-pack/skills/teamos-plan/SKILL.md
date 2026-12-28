---
name: teamos-plan
description: Explore a product opportunity, kick off a new TeamOS Project or major initiative, or manage and re-plan Roadmap Phases and Milestones mid-project. Use for "tenho uma ideia, por onde começo?", product discovery, greenfield project kickoff from a PRD/brief, or adjusting Phases, Milestones, and delivery timelines.
---

Product discovery, project kickoff, and Roadmap management for TeamOS. Read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md) and [`../teamos-board/references/safety.md`](../teamos-board/references/safety.md).

## Choose One Mode First

### Mode A — Opportunity Discovery (Read-only)

Trigger when the user has an unvalidated idea (*"tenho uma ideia"*, *"por onde começo?"*), unclear user problem, or needs MVP/experiment boundaries before committing.
- Read [`references/discovery.md`](references/discovery.md) and execute it strictly in `--read-only` mode.
- **Hard stop**: output the one-page Discovery Brief in chat and stop. Never create a Project Folder or Workitems during discovery — switch to Mode B only when the user explicitly asks to plan an agreed brief.

### Mode B — Project Kickoff & Initiative Structuring (Read / Write)

Trigger when the user brings an agreed brief/PRD or wants to structure a new Project or major initiative.

1. **Locate or create the Project:**
   - Run `discover` via `../teamos-board/scripts/teamos-cli.mjs`.
   - For a **new Project Folder** inside a Portfolio, propose title, folder name, unique 4-letter uppercase acronym, optional Product name, initial members (including the user as Author Identity), and tags. Preview with `project create --dry-run` and commit (`--apply <token>`) as its own approved step before creating child items.
   - For an **existing Project**, run `project summary` and `roadmap show` to align with existing Phases, Milestones, members, and tags.
2. **Resolve high-impact unknowns & compare sequences:**
   - Ask only questions that change scope or delivery order. When trade-offs exist, compare at least two delivery sequences (user outcome, exit criterion, validator, external dependencies, rollout/fallback).
   - Back-plan from fixed dates, label assumptions, flag the least certain date, and challenge commitments exceeding evidenced capacity. If dates are not agreed, keep a relative plan in chat.
3. **Draft the cohesive structure for review:**
   - **Roadmap Phases** (hierarchical if useful; Workitems attach only to *leaf* Phases) with realistic `YYYY-MM-DD` ranges and clear objectives.
   - **Milestones** for key validation or release dates.
   - **Epics** with `objective`, `scope`, and `businessValue` (titles ≤80 chars), mapped to leaf Phases and Milestones.
   - **Initial User Stories** under each Epic with user-value descriptions and initial Acceptance Criteria (defer deep Task breakdown to `teamos-backlog`).
   - **Initial Project Control records**: top Risks (probability, impact, mitigation), agreed Decisions (rationale), and key Deliverables (linked to Phases/Milestones).
4. **Validate and commit atomically:**
   - Preview all new records in a `batch --dry-run` using `$1`, `$2` step references (Phases and Milestones first → Epics → Stories → Control records with `--author <member>`). Wait for approval, then run `--apply <token>`.

### Mode C — Mid-Project Roadmap Management & Re-planning (Read / Write)

Trigger when adjusting existing Phases, Milestones, or timelines mid-project.

1. Run `roadmap show` (inspecting `workitemCount`, `openCount`, `progress`, and `deliverableGated`), `sprint list`, and `control list --pending`.
2. Analyze the downstream impact of any date shift or restructure: open Sprints extending past Phase dates, Milestone deadlines, dependent Workitems, and linked Deliverables/Risks.
3. Preview `roadmap phase-create|phase-update|phase-delete` and `roadmap milestone-create|milestone-update|milestone-delete` via `batch --dry-run` (deletions require `--author` and `--confirm-delete`), confirm with the user, and apply.

## Completion Criteria

- **Mode A**: Output ends at a one-page Discovery Brief with zero writes executed.
- **Mode B**: Every Epic has `objective`, `scope`, and `businessValue`; titles are ≤80 chars; Workitems attach only to leaf Phases; Control records link to Phases/Milestones with verified Author Identity; next step recommends `teamos-backlog` or `teamos-sprint`.
- **Mode C**: Schedule impacts on Sprints, Milestones, and Control records were surfaced before committing any Roadmap update.
