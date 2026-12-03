# AI Tooling roadmap

## Phase 1 · Workbench foundations

Customizable dashboard tabs, focused walkthroughs, API help, log interpretation, seeded test drafts, hardware setup preferences, simulator stress testing, and an optional model connection. [Phase 1 release notes](PHASE-1.md)

## Phase 2 · Offline evaluation and token controls

Simulated replies for log review, test suggestions, hardware setup, and the connection check. The model and token lab compares prompt profiles on known failures and reports coverage and estimated usage at different output caps. [Phase 2 walkthrough](PHASE-2.md)

## Phase 3 · Repeatable bench workflows

- Add reusable setup presets and checklists for supported serial and MQTT bench configurations.
- Extend test drafts with expected outcomes for saved emulator scenarios so a reviewed draft can seed a validation suite.
- Carry a reviewed setup into a read-only baseline, then compare later runs against it.
- Export a shareable report with selected run evidence, expected outcomes, and the configuration that produced each result.
- Define device-specific limits, operator controls, and acceptance checks before extending stress workflows to physical devices.

## Phase 4 · Live model validation

- Verify the connection probe, log review, and suggestions against an installed local model or configured gateway.
- Compare measured usage and coverage on the offline fixtures and additional synthetic examples. Record model IDs, settings, and cases where a model misses an important event or gives an unhelpful suggestion.
- Exercise unavailable models, invalid credentials, slow responses, and provider-specific limits before depending on an endpoint.
