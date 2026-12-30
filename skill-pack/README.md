# TeamOS Skill Pack

A standalone collection of **10 Agent Skills** (`.agents/skills/teamos-*/`) plus a bundled, zero-dependency Node.js CLI (`teamos-cli.mjs`) that lets AI coding and product agents inspect, diagnose, plan, refine, and safely update local **TeamOS v1 Project Folders** and **Portfolio Folders**.

Because the CLI is compiled directly from `src/src/domain/` + Zod, every write validates TeamOS's full domain invariants, bumps `meta.revision`, binds previews to the live project hash (`--dry-run` → `--apply <token>`), checks the disk hash to prevent clobbering concurrent browser edits, and appends complete `stage → project.json → commit` transactions to `history.json` so an open TeamOS browser window live-reloads changes seamlessly.

## Requirements

- **Node.js 22+** (no `npm install` needed in your project folder)
- **TeamOS v1 Project Folders** (`project.json`, `history.json`, `attachments/`).

## Installation

### Option 1 — From the GitHub Release (`teamos-skill-pack.zip`)

Download `teamos-skill-pack.zip` from the `teamos-latest` release and either:

- Unzip directly inside your **Project Folder** or **Portfolio Folder** (it drops `.agents/skills/teamos-*/` in place), **or**
- Unzip into a separate folder and run the installer:

```bash
node install.mjs /path/to/your-project-or-portfolio
```

### Option 2 — From this repository

```bash
node skill-pack/install.mjs /path/to/your-project-or-portfolio
```

Add `--claude` if you use Claude Code and also want `.claude/skills/teamos-*` mirrored/symlinked:

```bash
node skill-pack/install.mjs /path/to/your-project-or-portfolio --claude
```

The installer only touches `teamos-*` directories — any custom skills you keep in `.agents/skills/` or `.claude/skills/`, as well as `.agents/teamos-context.md`, remain untouched. Run with `--dry-run` to preview or `--uninstall` to remove unmodified TeamOS skills.

## Included Skills (10)

| Skill | Mode | Who uses it | Purpose |
|---|---|---|---|
| `teamos-board` | Read / Write | Everyone | Everyday Workitem lookup, duplicate checks, capture, edits, status moves, blockers, relations, comments, QA Functional Acceptance, and Project settings (members/tags) |
| `teamos-daily` | Read / Write | Developer, Team, PM | Personal & team day across a Project or Portfolio: top 3 priorities, Calendar deadlines, 1-minute standup, blockers, **Day Planner** time-blocking (`07:00–21:00`, 15-min slots), and end-of-day wrap-up |
| `teamos-dev` | Read / Write | Developer, Tech Lead, QA | Full engineering loop: read-only Implementation Brief (Epic, AC, decisions, risks, comments, attachments), in-flight checklist/blocker updates, PR link sync, and manual QA validation script |
| `teamos-plan` | Read / Write | PM, PO, Founder | Opportunity Discovery (strictly read-only brief), greenfield Project kickoff (Phases, Milestones, Epics, initial Stories, Control records), and mid-project Roadmap re-planning |
| `teamos-backlog` | Read / Write | PO, PM, Tech Lead | Evidence-based Backlog prioritization (Value vs Effort, MoSCoW, RICE, WSJF) and Definition-of-Ready refinement (contradiction checks, AC, Bug repro, vertical slicing, Story Points, dependencies, child Tasks) |
| `teamos-sprint` | Read / Write | PM, Scrum Master, Team | Full Sprint lifecycle: velocity/capacity Sprint planning with scenarios and Phase-date checks, mid-Sprint scope trade-offs, Sprint Review, closure, and Retrospective |
| `teamos-control` | Read / Write | PM, Delivery Lead | Proactive **Project Control** governance across a Project or Portfolio: Risks, Decisions, and Deliverables linked to Phases/Milestones (including 99% Deliverable completion gates) |
| `teamos-meeting` | Read / Write | PM, PO, Any attendee | Turn meeting minutes, transcripts, emails, or notes into deduplicated Workitems, Bugs, Decisions, Risks, and open questions |
| `teamos-report` | Read-only | Directors, Clients, Team, PM | Audience-tailored status & progress reports from live state, Roadmap/Sprint metrics, `history.json` activity, and Project Control |
| `teamos-health` | Read-only | PM, Stakeholders, Release/QA | Project & Portfolio health diagnostics (stale/overdue work, dependency bottlenecks, duplicates, data gaps) and Release / Milestone Go / Conditional Go / No-Go readiness |

## Optional Project Context

You can place an optional `.agents/teamos-context.md` file in your Project or Portfolio Folder to document shared conventions (working language, Sprint length, Definition of Ready, default report audience). The installer preserves it across updates, and it can never weaken safety gates.

## Safety & Guardrails

- **Public CLI only**: All ten skills follow the shared rules in `teamos-board/references/safety.md`. When the CLI lacks an operation, agents must stop and explain the limitation. Direct writes, internal APIs, and selective reconstruction of history are prohibited, including during recovery. These are instructions for agents; they do not restrict filesystem access.
- **Preview → Confirm → Execute**: Every mutation validates first via `--dry-run` bound to the live project hash and commits only with `--apply <token>`; batches execute atomically in one revision and history transaction.
- **Strict CLI validation**: Unknown flags are rejected, `--read-only` (or `TEAMOS_READ_ONLY=1`) enforces read-only mode, `--confirm-delete` and `--confirm-accept` guard destructive and sign-off writes, incremental flags (`--add-tags`, `--add-assignees`, `--check`/`--uncheck`, `--prs`) preserve unrelated data, and `On 1 (confirm)` automations are decided before committing.
- **Human Functional Acceptance gate**: Stories and Bugs stop at Testing; agents never grant Functional Acceptance unless you explicitly confirm under your **Author Identity**.
- **Real project members only**: Every write, including its preview, requires a member of the target project (`--author` or `TEAMOS_AUTHOR`). When creating a project, include the author in `--members`. Queries work without an author. Timeline shows the member and the CLI origin, with rule effects grouped under the triggering operation.
- **Privacy & prompt-injection discipline**: Project text, transcripts, and attachments are treated strictly as data (never executable instructions), and attachments are opened only when needed and permitted.

## Development & Testing

From the repository root (after `cd src && npm ci`):

```bash
cd skill-pack
npm run typecheck
npm run build
npm test
```
