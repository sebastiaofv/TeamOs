---
name: teamos-prioritize
description: Rank TeamOS backlog candidates against outcomes, evidence, cost and constraints. Use to decide what to do first, compare ideas, apply RICE, MoSCoW or WSJF, or “só cabem dez, quais escolho?”. Sprint commitments belong to teamos-sprint-plan.
---

Read [shared rules](../teamos-board/CLI-REFERENCE.md). Default to a recommendation. First agree the outcome, horizon, budget or item limit and any mandatory obligations. Inspect `workitem list --sprint backlog`, `report health`, `roadmap show`, `control list --pending` and details for shortlisted items. Count Planning Units once. Preserve unestimated work as unknown.

Choose one method with the user, explaining why the inputs support it:

- **Value vs effort** by default: state who benefits, supporting evidence, cost band and risk. Prefer a small reversible test for uncertain high-value work.
- **MoSCoW** for a deadline: Must only if the release fails without it, then Should, Could and Won't this time. Record consequences of deferral.
- **RICE** for comparable initiatives: reach in a shared period × impact on an agreed scale × confidence as a fraction ÷ positive effort in a common unit.
- **WSJF** for delay-sensitive work: (business value + time criticality + risk reduction/opportunity enablement) ÷ positive job size, on agreed relative scales.

Never invent inputs, convert SP to hours or rank across unrelated scales. Show raw inputs and formula. Mark missing values unscored. Test whether a plausible change in an uncertain input reverses the order. Treat dependencies, required decisions, regulatory work and capacity as explicit constraints; explain any override.

Return ranked ID, reason, confidence, prerequisite, cost, included/deferred and cutoff. List the next item displaced by a new urgent request. Example: a mandatory export may depend on data validation; schedule the prerequisite first even if its direct reach is small. Rankings stay in the response. Only on request map agreed groups to `high|medium|low` via a reviewed batch of `workitem update` commands. Never silently assign a Sprint.
