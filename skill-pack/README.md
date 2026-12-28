# TeamOS Skill Pack

A standalone collection of **9 Agent Skills** (`.agents/skills/teamos-*/`) plus a bundled, zero-dependency Node.js CLI (`teamos-cli.mjs`) that lets AI coding and product agents inspect and safely update local **TeamOS v1 Project Folders** and **Portfolio Folders**.

Because the CLI is compiled directly from `src/src/domain/` + Zod, every write validates TeamOS's full domain invariants, bumps `meta.revision`, checks the disk hash to prevent clobbering concurrent browser edits, and appends complete `stage → project.json → commit` transactions to `history.json` so an open TeamOS browser window live-reloads changes seamlessly.

## Requirements

- **Node.js 22+** (no `npm install` needed in your project folder)
- **TeamOS v1 Project Folders** (`project.json`, `history.json`, `attachments/`). Legacy `.board.json` files must be imported and converted in TeamOS first.

## Installation

### Option 1 — From the GitHub Release (`teamos-skill-pack.zip`)

Download `teamos-skill-pack.zip` from the `teamos-latest` release and either:

- Unzip directly inside your **Project Folder** or **Portfolio Folder** (it drops `.agents/skills/teamos-*/` in place), **or**
- Unzip anywhere and run the installer:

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

The installer only touches `teamos-*` directories — any other skills you keep in `.agents/skills/` or `.claude/skills/` remain untouched. Run with `--uninstall` to remove only the TeamOS skills.

## Included Skills

| Skill | Purpose |
|---|---|
| `teamos-board` | Day-to-day capture, search, filters, triage, status moves, blockers, relations, and comments |
| `teamos-plan-project` | Greenfield or existing project kickoff: Epics, Roadmap Phases, Milestones, initial User Stories, and Project Control records |
| `teamos-refine` | Backlog refinement: titles (≤80 chars), Acceptance Criteria, Bug repro fields, Story Points/Effort, dependencies, and child Tasks |
| `teamos-sprint-plan` | Velocity-informed Sprint planning, Sprint Goal, candidate selection, and Phase date alignment |
| `teamos-daily` | Daily standup / portfolio check-in and **Day Planner** time-blocking (`07:00–21:00`, 15-min slots) |
| `teamos-sprint-review` | Sprint Review & Retrospective synthesis, Functional Acceptance check, Sprint closure, and retro action capture |
| `teamos-control` | Project Control governance: Risks, Decisions, and Deliverables linked to Phases and Milestones |
| `teamos-report` | Read-only executive and team progress reports from live state + `history.json` |
| `teamos-handoff` | Self-contained engineering implementation brief + optional post-work PR/checklist/status sync |

## Safety & Guardrails

- **Confirmation before bulk/structural writes**: Single explicit captures run directly; multi-item or structural changes preview with `--dry-run` and wait for your confirmation.
- **Human Functional Acceptance gate**: Stories and Bugs stop at Testing; agents never grant Functional Acceptance unless you explicitly confirm under your **Author Identity**.
- **Real project members only**: Comments, Project Control changes, and Functional Acceptance attribute to your chosen project member (`--author` or `TEAMOS_AUTHOR`) — never a synthetic AI member.
- **Language-aware**: Skill instructions are in English with TeamOS's canonical domain vocabulary, while agents converse and write Workitems/reports in your project's working language (EN, PT, etc.).

## Development & Testing

From the repository root (after `cd src && npm ci`):

```bash
cd skill-pack
npm run typecheck
npm run build
npm test
```
