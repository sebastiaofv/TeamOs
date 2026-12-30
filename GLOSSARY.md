# TeamOS

Local-first Agile portfolio planning and Kanban workspace built around user-owned project folders.

## Language

**Project**:
An independent body of planned work with its own workflows, members, tags, **Workitems**, **Roadmap**, and **Project Control** records.
_Avoid_: Board, Workspace

**Portfolio**:
A collection of one or more **Projects** managed together, optionally grouped under **Products**.

**Product**:
An optional grouping label linking related **Projects** so **Workitems** can be transferred between them.

**Workitem**:
A tracked unit of work within a **Project** — specifically an Epic, User Story, Task, or Bug.
_Avoid_: Ticket, Issue, Card

**Local Reference**:
A label unique within an import that identifies a new **Workitem**, Phase, or Milestone so other entries can refer to it before the **Project** assigns its own identifiers.

**Planning Unit**:
A **Workitem** that carries Story Points and can be allocated to a Sprint: a User Story, a Bug, or a standalone Task without a Story or Bug parent.

**Roadmap**:
The time-based plan of a **Project**, composed of hierarchical Phases, Milestones, and Sprints.

**Project Control**:
Project-level governance tracking Risks, Decisions, Deliverables, and **Meetings** linked to the **Roadmap**.

**Meeting**:
A **Project Control** record of a scheduled, held, or cancelled discussion in one **Project**. Its agenda describes the intended discussion, and its minutes capture outcomes and action points.

**External Participant**:
A person named in a **Meeting** without a link to a **Project Member**.

**Project Member**:
A person in a **Project**'s member catalog, available for attribution and assignment.

**Functional Acceptance**:
Manual confirmation by an **Author Identity** that a completed User Story or Bug delivers its expected result.

**Author Identity**:
A **Project** member selected by the user for a working session to attribute comments, **Functional Acceptance**, and authored history.

**Day Planner**:
A personal daily or weekly schedule of time reserved for **Workitems** and timed **Meetings**. Scheduling time leaves the **Workitem** unchanged, and cancelled **Meetings** reserve no time.

**Project Folder**:
The local directory that holds a single **Project**'s state, history, and attachments.
_Avoid_: Board folder

**Portfolio Folder**:
A parent directory containing one or more **Project Folders** as direct subfolders.

**Skill Pack**:
A standalone collection of AI agent skills placed in a **Project Folder** or **Portfolio Folder** to inspect and update **Projects** across the product management lifecycle.
