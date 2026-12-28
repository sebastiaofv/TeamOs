---
name: teamos-health
description: Diagnose TeamOS project or portfolio health, stale work, planning gaps, dependencies, data quality and delivery risks. Use for “o que está mal?”, “porque estamos atrasados?” or a project audit. For a status message use teamos-report.
---

Read [shared rules](../teamos-board/CLI-REFERENCE.md). Use `--read-only` throughout. Identify the scope, reference date, team conventions and missing projects. State the default stale threshold of 14 calendar days unless overridden.

1. For each in-scope project run `project summary`, `report health --stale-days 14`, `report overview`, `sprint analytics`, `roadmap show` and `control list --pending`. Use details only for material signals. Record the revision and date. Exclude terminal work from current exposure.
2. Review readiness, duplicates, ownership and missing estimates; trace dependency chains to the first actionable blocker via `workitem get`. Check testing items against children. Compare effective Phase dates, near Milestones, unaccepted Deliverables, overdue Decisions and Risks without mitigation. Compare carry-over across comparable closures, noting missing observations. A stale backlog idea may be parked deliberately.
3. Check consistency: compare criteria with Tasks and decisions, scope vs capacity, and current results vs dates. Never infer low performance from a person's item count. Verify suspected duplicates semantically; preserve distinct use cases. Missing data lowers confidence. Avoid an arbitrary composite score.
4. Rank by impact on the next outcome, urgency, evidence and downstream work. Lead with three interventions. For each provide evidence IDs, impact, confidence, suggested owner if known, next action, date to recheck and a measurable resolution. List remaining findings by area, data gaps, and what is healthy. Label recommendations as proposals.

Example: `TOS-TK-394` waits on `TOS-TK-395` in the sample. Ask for the measurement and its expected completion before proposing a deadline change. Route approved remediation to board, control or refine separately.
