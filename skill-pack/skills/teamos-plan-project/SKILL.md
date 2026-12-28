---
name: teamos-plan-project
description: Turn a product idea, brief, or PRD into a structured TeamOS Project plan with Epics, Roadmap Phases, Milestones, initial User Stories, and Project Control Risks, Decisions, and Deliverables. Use for greenfield project kickoff or major initiative planning.
---

Structured product kickoff for TeamOS — from raw idea or specification to an actionable Project Folder ready for refinement and Sprint planning. For exact CLI syntax and shared rules, read [`../teamos-board/CLI-REFERENCE.md`](../teamos-board/CLI-REFERENCE.md).

## Choose the depth first

For a detailed, agreed brief use **Quick planning**: extract known facts, list open decisions and draft with labelled assumptions. For “tenho uma ideia” offer **Guided discovery** with `teamos-discover`: ask one consequential question at a time about user, problem, workaround, measurable result, constraints, MVP, exclusions and risky assumptions. Bring the agreed brief back here. Never create a folder during discovery.

Compare at least two delivery sequences when there is a trade-off (e.g. validate a manual export first vs build a full integration). Identify which user outcome each phase enables, an observable exit criterion, a validator, external dependencies, rollout and fallback. Back-plan from fixed dates. Label estimates, identify the least certain date, and challenge commitments that exceed evidenced capacity. Separate hypotheses from approved Decisions. If no dates are agreed, keep a relative plan in chat until dates can be validated.

## Workflow

1. **Locate or create the Project.**
   - Run `discover` via `../teamos-board/scripts/teamos-cli.mjs`.
   - If planning a **new Project** inside a **Portfolio Folder**, propose a title, folder name, unique 4-letter uppercase acronym, optional Product name, initial members (including the user as Author Identity), and tags. Preview with `project create --dry-run` and create once confirmed.
   - If planning inside an **existing Project**, run `project summary` and `roadmap show` to align with existing Phases, Milestones, members, and tags. If `project.members` is empty, ask the user for their name and add them via `project update --add-member`.
2. **Clarify scope before structuring.** Resolve only the unknowns that change the next decision. Show how a different answer changes scope or sequence.
3. **Draft the cohesive TeamOS structure** (in the project's/user's language) and present it for review before writing:
   - **Roadmap Phases** (hierarchical if helpful; remember Workitems attach only to *leaf* Phases) with realistic `YYYY-MM-DD` ranges and clear objectives.
   - **Milestones** for key release/validation dates.
   - **Epics** with `objective`, `scope`, and `businessValue` (titles ≤80 chars), mapped to leaf Phases and Milestones.
   - **Top-level User Stories** under each Epic with clear user-value descriptions and initial **Acceptance Criteria** (leave deep Task decomposition to `teamos-refine`).
   - **Initial Project Control records**: top Risks (with probability, impact, mitigation), key architectural/product Decisions (with rationale), and major Deliverables (linked to Phases/Milestones).
4. **Validate and commit on approval.**
   - Preview the structure as a `batch` with step references. Wait for the user to approve or adjust the plan, then apply the same reviewed batch. Folder creation needs its own preview and approval.
   - Create Phases and Milestones first (`roadmap phase-create`, `roadmap milestone-create`), then Epics, then Stories (`--parent <epic>`), then Project Control records (`control create --author <member>`), linking each to the new Phases/Milestones.
   - Use `--json` for multi-line fields so formatting stays clean.

## Completion Criteria

- Every Epic has `objective`, `scope`, and `businessValue`; every Workitem title is ≤80 characters and assigned only to leaf Phases.
- Project Control Risks, Decisions, and Deliverables are linked to relevant Phases/Milestones and attributed to the user's Author Identity.
- Final summary lists created IDs (`displayId`, Phase/Milestone IDs, Control IDs) and recommends `teamos-refine` or `teamos-sprint-plan` as the next step.
