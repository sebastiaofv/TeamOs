---
name: teamos-discover
description: Explore a product opportunity before committing to a TeamOS project. Use for uncertain needs, customer research, MVP boundaries, experiments, product hypotheses or “tenho uma ideia, por onde começo?”. For an agreed roadmap use teamos-plan-project.
---

Read [shared rules](../teamos-board/CLI-REFERENCE.md). This interview is read-only. Work from the brief alone if there is no project yet. CLI `discover` only locates folders. Use `--read-only` for existing context.

1. Restate the proposed solution as a problem and affected person. Ask one high-impact question per round; explain how the answer changes the decision. Skip facts already known. If the user wants speed, provide a provisional hypothesis and the most consequential unknown.
2. Ask for the last concrete occurrence, current workaround, frequency, cost and evidence. Distinguish observed behaviour, hearsay and guesses. Look for an existing solution via `workitem list --search`, `control list --kind decisions` and focused details. Avoid collecting personal data.
3. Offer two plausible alternatives, including improving the current process or doing nothing. Compare expected user outcome, implementation cost, risk, feasibility and reversibility. Challenge a feature if the evidence points elsewhere.
4. Define the smallest end-to-end outcome a real user can validate, exclusions, constraints and dependencies. Identify the assumption most likely to invalidate the work. Propose a low-cost experiment with audience, baseline, success measure, timebox, decision threshold and guardrail. Mark unknown numbers for agreement. Explain what result would cause a stop or pivot.
5. Return a one-page brief: problem → evidence → options and recommendation → MVP and exclusions → experiment → unresolved decisions → proceed, investigate or stop. Only pass an agreed initiative to `teamos-plan-project` on request.

Example: “We need an FTE dashboard.” Ask which staffing decision fails today. If coordinators need reported hours, test a monthly totals view with sample records before proposing allocation forecasting. Keep actual hours and capacity separate.
