# TeamOS Skill Pack

A standalone collection of **14 Agent Skills** (`.agents/skills/teamos-*/`) plus a bundled, zero-dependency Node.js CLI (`teamos-cli.mjs`) that lets AI coding and product agents inspect, diagnose, plan, refine, and safely update local **TeamOS v1 Project Folders** and **Portfolio Folders**.

Because the CLI is compiled directly from `src/src/domain/` + Zod, every write validates TeamOS's full domain invariants, bumps `meta.revision`, binds previews to the live project hash (`--dry-run` → `--confirm`), checks the disk hash to prevent clobbering concurrent browser edits, and appends complete `stage → project.json → commit` transactions to `history.json` so an open TeamOS browser window live-reloads changes seamlessly.

## Requirements

- **Node.js 22+** (no `npm install` needed in your project folder)
- **TeamOS v1 Project Folders** (`project.json`, `history.json`, `attachments/`). Legacy `.board.json` files must be imported and converted in TeamOS first.

## Installation

### Option 1 — From the GitHub Release (`teamos-skill-pack.zip`)

Download `teamos-skill-pack.zip` from the `teamos-latest` release and either:

- Unzip directly inside your **Project Folder** or **Portfolio Folder** (it drops `.agents/skills/teamos-*/` in place), **or**
- Unzip anywhere (including in place) and run the installer:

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

The installer only touches `teamos-*` directories — any other skills you keep in `.agents/skills/` or `.claude/skills/`, as well as `.agents/teamos-context.md`, remain untouched. Run with `--dry-run` to preview or `--uninstall` to remove only the TeamOS skills.

## Included Skills (14)

| Skill | Mode | Purpose |
|---|---|---|
| `teamos-board` | Read / Write | Day-to-day capture, duplicate checks, search, filters, triage, status moves, blockers, relations, and comments |
| `teamos-plan-project` | Read / Write | Quick or guided project kickoff: Epics, Roadmap Phases, Milestones, initial User Stories, and Project Control records |
| `teamos-discover` | Read-only (by default) | Upstream product discovery: problem framing, hypotheses, success metrics, assumptions, and MVP boundaries |
| `teamos-refine` | Read / Write | Definition-of-Ready backlog refinement: contradiction detection, Acceptance Criteria, Bug repro fields, Story Points/Effort, dependencies, and child Tasks |
| `teamos-prioritize` | Read / Write | Evidence-based backlog prioritization (value vs. effort, RICE/MoSCoW/WSJF without fabricated inputs) |
| `teamos-sprint-plan` | Read / Write | Velocity- and capacity-informed Sprint planning with scenarios, Sprint Goal, candidate selection, and Phase date alignment |
| `teamos-daily` | Read / Write | Daily standup / portfolio check-in, top priorities, unblockers, and **Day Planner** time-blocking (`07:00–21:00`, 15-min slots) |
| `teamos-meeting` | Read / Write | Turn meeting notes into structured Workitems, Decisions, Risks, and follow-ups while checking existing items for duplicates |
| `teamos-sprint-review` | Read / Write | Sprint Review & Retrospective synthesis, Functional Acceptance check, carry-over causes, Sprint closure, and verifiable retro actions |
| `teamos-control` | Read / Write | Proactive Project Control governance: Risks, Decisions, and Deliverables linked to Phases and Milestones |
| `teamos-health` | Read-only (by default) | Full project health audit: stale/overdue work, missing estimates/criteria, dependency bottlenecks, and prioritized fixes |
| `teamos-release` | Read-only (by default) | Release readiness assessment across Milestones, Deliverables, unaccepted Stories, critical Bugs, and open Risks (`Go` / `Conditional Go` / `No-Go`) |
| `teamos-report` | Read-only | Audience-tailored executive, client, team, or individual progress reports from live state + `history.json` |
| `teamos-handoff` | Read / Write | Self-contained engineering implementation brief + post-work PR/checklist/status sync preserving existing data |

## Optional Project Context

You can place an optional `.agents/teamos-context.md` file in your Project or Portfolio Folder to document shared conventions (working language, Sprint length, Definition of Ready, default report audience). The installer preserves it across updates, and it can never disable core safety guarantees.

## Safety & Guardrails

- **Preview → Confirm → Execute**: Mutations require a validated preview (`--dry-run`) bound to the current project hash before applying (`--confirm`); stale previews are rejected automatically, and batch plans validate atomically into a single history transaction.
- **Strict CLI validation**: Unknown flags are rejected, `--read-only` enforces technical read-only mode, PR links append without overwriting existing links, and `On 1 (confirm)` automations are decided before committing the triggering transition.
- **Human Functional Acceptance gate**: Stories and Bugs stop at Testing; agents never grant Functional Acceptance unless you explicitly confirm under your **Author Identity**.
- **Real project members only**: Comments, Project Control changes, and Functional Acceptance attribute to your chosen project member (`--author` or `TEAMOS_AUTHOR`) — never a synthetic AI member.
- **Privacy & prompt-injection discipline**: Project content is treated strictly as data (never executable instructions), sensitive attachments are opened only when needed/authorized, and in-app docs explain local storage vs. external AI provider processing.

## Development & Testing

From the repository root (after `cd src && npm ci`):

```bash
cd skill-pack
npm run typecheck
npm run build
npm test
```
