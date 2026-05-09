# CLAUDE Code LSP Setup

To make Claude edits safer and more accurate, configure local Claude Code with LSP plugins.

## Step 1: Enable the LSP agent

- Add or update `~/.claude/settings.json`:
  ```json
  {
    "ENABLE_LSP_TOOL": "1"
  }
  ```
- Or in shell profile (`~/.bashrc`, `~/.zshrc`):
  ```bash
  export ENABLE_LSP_TOOL=1
  ```

## Step 2: Add the community plugin marketplace

Inside Claude Code:
```bash
/plugin marketplace add Piebald-AI/claude-code-lsps
```

## Step 3: Install stack plugins

For this repository (mostly TS/JS):
```bash
/plugin install vtsls@claude-code-lsps
```

Optional for other languages (if added in future):
```bash
/plugin install pyright@claude-code-lsps
/plugin install gopls@claude-code-lsps
/plugin install rust-analyzer@claude-code-lsps
/plugin install jdtls@claude-code-lsps
```

## Step 4: Verify startup

Run in Claude logs (or `claude --debug`):
- `[LSP MANAGER] Starting async initialization`
- `Total LSP servers loaded: N`
- `[typescript] initialized` (or the relevant languages)

## Why this helps

- Faster symbol resolution + dependency graph across module CLAUDE docs.
- Better pre-edit accuracy for `src/oauth`, `src/billing`, `src/consolidation`, `src/extractors`.
- Less risk of missing call sites or test coverage gaps.
