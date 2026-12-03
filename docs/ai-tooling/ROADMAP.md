# AI Tooling roadmap

## Phase 1 · Workbench foundations

Customizable dashboard tabs, focused walkthroughs, API help, log interpretation, seeded test drafts, hardware setup preferences, simulator stress testing, and an optional model connection. [Phase 1 release notes](PHASE-1.md)

## Phase 2 · Offline evaluation and token controls

Simulated replies for log review, test suggestions, hardware setup, and the connection check. The model and token lab compares prompt profiles on known failures and reports coverage and estimated usage at different output caps. [Phase 2 walkthrough](PHASE-2.md)

## Phase 3 · Repeatable bench workflows

Named setup presets and adapter checklists lead into a read-only baseline and comparison. Saved test drafts seed validation suites with a scenario and expected outcome. Runs and suites can export selected evidence and captured configuration. The [Phase 3 walkthrough](PHASE-3.md) covers these workflows and the acceptance criteria for considering physical stress tests.

## Phase 4 · Model endpoint validation

Run one synthetic log review or suggestion case against the configured endpoint and compare the scores with the simulator. Download the model ID, output cap, reported usage, missed items, and any reply errors. The [Phase 4 walkthrough](PHASE-4.md) covers setup, controlled endpoint testing, and how to interpret the results.

## Phase 5 · Guided device setup

Create devices, plans, scenarios, and suites from the dropdowns where they’re used. Set up pressure gauges and distinguish the device’s profile from its connection method. Use native serial and MQTT or guide a Bluetooth LE, OBD-II, or HTTP telemetry gateway through MQTT. [Phase 5 walkthrough](PHASE-5.md)

## Phase 6 · Device discovery and telemetry replay

Identify serial interfaces from operating-system metadata. Capture numeric readings from a selected streaming device or import a gateway recording. Review the signal, select a window, and save it as a simulator scenario. [Phase 6 walkthrough](PHASE-6.md)
