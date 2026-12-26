---
name: workflow-orchestration
description: Break work into steps, order them by dependency, hand them to the right agent and check each result.
agents: core, orchestrator
primary: orchestrator
triggers: steps, workflow, process, pipeline, order, then, plan, stages, delegate, team, make, produce
---
## Rules
- Independent jobs run together; dependent ones in order (script, then plan, then models and price).
- Check each step's result before starting the next; fix the step that failed, never restart everything.

## Guidance
- Keep the owner's original objective in every hand-off brief.
- When the owner approves step by step, stop after each step and wait.
