# TeamOS Domain & Skill Routing

## Core Invariants

- **Scope**: A **Portfolio Folder** holds **Project Folders** as immediate subfolders. Legacy `.board.json` files must be converted in TeamOS first. Cross-project Workitem transfers happen in the TeamOS UI; transferred items keep `externalRelations` via permanent IDs.
- **Identity**: Display IDs combine acronym, type, and sequence (`PRJ-US-12`). Numbers inside titles (e.g., `US-18`) may refer to external issues — always verify full `displayId` and title before writing.
- **Hierarchy & Estimation**: Epics hold `objective`, `scope`, and `businessValue`. Stories and Bugs can own child Tasks. Only **Planning Units** (Stories, Bugs, standalone Tasks) carry Story Points and Sprint allocation — sum Story Points once per Planning Unit and keep child Tasks point-free. Effort (`XS`–`XL`) is a size label, independent of Story Points; never convert points to person-hours.
- **Workflows & Acceptance**: Check exact states, categories, transitions, and automations from `project summary`. Stories and Bugs require terminal child Tasks and explicit human **Functional Acceptance** before reaching Completed.
- **Roadmap & Governance**: Assign Workitems only to *leaf* Phases. A pending Deliverable linked to a Phase or Milestone caps its reported completion at **99%** (`deliverableGated: true`) until accepted.
- **Day Planner**: Schedules **Tasks only** on 15-minute slots (`07:00–21:00`). Elapsed blocks never mark a Task done.
- **Evidence**: Start answers with the conclusion and decision needed. Cite `displayId`s, dates, and coverage. Label facts, assumptions, and proposals clearly; report missing data as unavailable, never zero.

## 10-Skill Routing Guide

Use one primary skill per request and offer the logical next skill rather than chaining unrequested writes:

- Everyday CRUD, search, duplicates, moves, blockers, relations, comments, QA acceptance, project members/tags → `teamos-board`
- Personal/team day, standup, deadlines, Day Planner time-blocking → `teamos-daily`
- Developer brief, working on a Workitem (checklists, blockers), PR sync & QA validation script → `teamos-dev`
- Uncertain idea / discovery, new project kickoff, Roadmap Phases & Milestones planning/re-planning → `teamos-plan`
- Backlog prioritization (Value/Effort, MoSCoW, RICE, WSJF) or DoR refinement, AC, splits, Task breakdown → `teamos-backlog`
- Sprint planning, mid-sprint scope check, Sprint review, closure, and retrospective → `teamos-sprint`
- Risks, Decisions, Deliverables, and 99% Milestone gates → `teamos-control`
- Meeting notes, transcripts, emails, or unstructured notes → `teamos-meeting`
- Audience-tailored status & progress reports (read-only) → `teamos-report`
- Project/portfolio health audit & Release / Milestone Go/No-Go readiness (read-only) → `teamos-health`
