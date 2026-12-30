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

**Active User**:
The person selected for the current session, who can be linked to a different **Project Member** in each open **Project**.

**Author Identity**:
The **Project Member** credited for comments, attachments, **Functional Acceptance**, and authored history in a particular **Project**.

**Reader Mode**:
Read-only participation in a **Project** where the **Active User** has no linked **Project Member**.

**Day Planner**:
A personal daily or weekly schedule of time reserved for **Workitems** and timed **Meetings**. Scheduling time leaves the **Workitem** unchanged, and cancelled **Meetings** reserve no time.

**Timeline**:
The ordered history of a **Project**, grouped into **Operations**. It provides the reference points for **Historical Preview** and **State Restore**.

**Operation**:
A single action and its associated effects, including any changes triggered by automation rules. They form one point in the **Timeline**.

**Change Origin**:
What directly caused a change within an **Operation**, such as a manual edit, a CLI command, a project automation rule or external reconciliation. Changes with different origins can share the same **Author Identity**.

**Historical Preview**:
A read-only view of a **Project** as it stood immediately after a selected **Operation**, shared across the project's views.

**State Restore**:
An **Operation** that reapplies a previous state of the **Project** in the present. The **Timeline** retains the intervening **Operations**, including the state immediately before the restore.

**Project Folder**:
The local directory that holds a single **Project**'s state, history, and attachments.
_Avoid_: Board folder

**Portfolio Folder**:
A parent directory containing one or more **Project Folders** as direct subfolders.

**Skill Pack**:
A standalone collection of AI agent skills placed in a **Project Folder** or **Portfolio Folder** to inspect and update **Projects** across the product management lifecycle.
