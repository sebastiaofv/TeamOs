---
name: teamos-plan-project
description: Turn a product idea, brief, or PRD into a structured TeamOS Project plan with Epics, Roadmap Phases, Milestones, initial User Stories, and Project Control Risks, Decisions, and Deliverables. Use for greenfield project kickoff or major initiative planning.
---

Structured product kickoff for TeamOS — from raw idea or specification to an actionable Project Folder ready for refinement and Sprint planning. For exact CLI syntax and shared rules, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Workflow

1. **Locate or create the Project.**
   - Run `discover` via `../teamos-board/scripts/teamos-cli.mjs`.
   - If planning a **new Project** inside a **Portfolio Folder**, propose a title, folder name, unique 4-letter uppercase acronym, optional Product name, initial members (including the user as Author Identity), and tags. Preview with `project create --dry-run` and create once confirmed.
   - If planning inside an **existing Project**, run `project summary` and `roadmap show` to align with existing Phases, Milestones, members, and tags. If `project.members` is empty, ask the user for their name and add them via `project update --add-member`.
2. **Clarify scope before structuring.** If the brief leaves outcome, target release window, key constraints, or major milestones ambiguous, ask concise, concrete questions (at most one focused round) before drafting the plan.
3. **Draft the cohesive TeamOS structure** (in the project's/user's language) and present it for review before writing:
   - **Roadmap Phases** (hierarchical if helpful; remember Workitems attach only to *leaf* Phases) with realistic `YYYY-MM-DD` ranges and clear objectives.
   - **Milestones** for key release/validation dates.
   - **Epics** with `objective`, `scope`, and `businessValue` (titles ≤80 chars), mapped to leaf Phases and Milestones.
   - **Top-level User Stories** under each Epic with clear user-value descriptions and initial **Acceptance Criteria** (leave deep Task decomposition to `teamos-refine`).
   - **Initial Project Control records**: top Risks (with probability, impact, mitigation), key architectural/product Decisions (with rationale), and major Deliverables (linked to Phases/Milestones).
4. **Validate and commit on approval.**
   - Wait for the user to approve or adjust the drafted plan.
   - Create Phases and Milestones first (`roadmap phase-create`, `roadmap milestone-create`), then Epics, then Stories (`--parent <epic>`), then Project Control records (`control create --author <member>`), linking each to the new Phases/Milestones.
   - Use `--json` for multi-line fields so formatting stays clean.

## Completion Criteria

- Every Epic has `objective`, `scope`, and `businessValue`; every Workitem title is ≤80 characters and assigned only to leaf Phases.
- Project Control Risks, Decisions, and Deliverables are linked to relevant Phases/Milestones and attributed to the user's Author Identity.
- Final summary lists created IDs (`displayId`, Phase/Milestone IDs, Control IDs) and recommends `teamos-refine` or `teamos-sprint-plan` as the next step.
