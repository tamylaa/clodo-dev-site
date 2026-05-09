# Docs summary

This project uses a hybrid documentation strategy:

- `CLAUDE.md` (root): quick reference for purpose, rules, and commands.
- `docs/ARCHITECTURE.md`: detailed system architecture, data flow, and risk areas.
- `src/*/CLAUDE.md`: per-module safety guidelines for high-risk modules.
- `.claude/hooks/pre-edit.sh`, `.claude/hooks/post-edit.sh`: editing automation checks.
- `.claude/skills/*`: CLAUDE skill templates for consistent behavior.

## Navigation

- Primary index: [DOCUMENTATION_INDEX.md](../DOCUMENTATION_INDEX.md)
- Outbound hub: [outbound/OUTBOUND_PRODUCT_STRATEGY_SCOPE_AND_IMPLEMENTATION_PLAN.md](outbound/OUTBOUND_PRODUCT_STRATEGY_SCOPE_AND_IMPLEMENTATION_PLAN.md)
- Agent-led roadmap: [strategy/AGENT_NATIVE_TRANSITION_ROADMAP.md](strategy/AGENT_NATIVE_TRANSITION_ROADMAP.md)
- Positioning and messaging: [growth/POSITIONING_DISCUSSION_OPTIONS.md](growth/POSITIONING_DISCUSSION_OPTIONS.md)
- Immediate execution + positioning stack: [growth/NEXT_STEPS_AND_POSITIONING.md](growth/NEXT_STEPS_AND_POSITIONING.md)

## Update process

1. Any code change to a critical module must include update of that module's `CLAUDE.md`.
2. CI enforces: module `CLAUDE.md` exists, hooks are executable.
3. Maintainers should review and keep the policy in sync with `docs/ARCHITECTURE.md`.
