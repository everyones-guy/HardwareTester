# AI Tooling roadmap

## Phase 1 · Workbench foundations

Customizable dashboard tabs, focused walkthroughs, API help, log interpretation, seeded test drafts, hardware setup preferences, simulator stress testing, and an optional model connection. [Phase 1 release notes](PHASE-1.md)

## Phase 2 · Live model validation

- Verify the connection probe, log review, and suggestions against an installed local model and a configured gateway.
- Record which request formats and model settings work. Exercise unavailable models, invalid credentials, and slow responses with synthetic data.
- Collect examples where the model misses an important event or gives an unhelpful suggestion. Use those examples to improve prompts and verification.
- Extend test drafts with expected outcomes for saved emulator scenarios so a reviewed draft can seed a validation suite.

## Phase 3 · Repeatable bench workflows

- Add reusable setup presets and checklists for supported serial and MQTT bench configurations.
- Carry a reviewed setup into a read-only baseline, then compare later runs against it.
- Export a shareable report with selected run evidence, expected outcomes, and the configuration that produced each result.
- Define device-specific limits, operator controls, and acceptance checks before extending stress workflows to physical devices.
