# AI Tooling Phase 1

Phase 1 adds guided test preparation, log interpretation, and an optional model connection to the HardwareTester workbench. The simulator provides a complete demo with sample hardware behavior.

## What shipped

- **Focused dashboard views.** The workbench uses top tabs for related sections. Edit tabs to choose which ones appear in the row, use More to reach the others, or choose compact spacing to fit more labels. The browser remembers each dashboard's preferences.
- **Focused walkthroughs.** Follow guides for Raspberry Pi inventory drift, simulated failures and logs, synthetic test fixtures, hardware setup, and LLM configuration.
- **API help.** Hover over an inventory action or focus its information button to see the HTTP method and endpoint. The same help appears on selected AI Tooling actions.
- **Log interpretation.** Review the latest 40 workspace events. The built-in review explains common errors and identifies failed attempts that match a simulator stress case. An optional model can select highlights and return them with the original events.
- **Test preparation.** Generate a read-only range test with reproducible synthetic readings. Download the draft and fixtures as JSON, or save a reviewed plan to the Plan library.
- **Bench setup.** Get test suggestions, use an adapter-specific setup checklist, and save a preferred profile and adapter for Hardware setup and Add device.
- **Simulator stress testing.** Run baseline, delay, invalid reading, timeout, and recovery cases on a selected simulated device. The suite records expected and actual outcomes and restores simulator settings.

## Try the workflows

Start the Flask workbench using the [Quick start](../../QUICKSTART.md) and open **AI Tooling → Walkthroughs**.

1. Run the simulator stress test against a connected virtual device. Review its report and interpret the generated log entries.
2. Generate a temperature test draft. Use the same seed, profile, and limits to reproduce the readings. Save the plan, select it in Test bench, and run it against a matching simulator.
3. Import two Raspberry Pi captures. Select the earlier one as the baseline, inspect the API help for Compare captures, and read the reported changes.

## Connect a model

Follow **Connect an LLM and configure tokens** in Walkthroughs. Phase 1 uses a Chat Completions-compatible endpoint that supports JSON-object responses.

| Setting | Where it goes | Purpose |
| --- | --- | --- |
| `LAB_AI_BASE_URL` | Flask environment | Base URL Flask can reach. HardwareTester appends `/chat/completions`. |
| `LAB_AI_MODEL` | Flask environment | Model identifier recognized by the endpoint. |
| `LAB_AI_API_KEY` | Flask environment | Optional credential for the model endpoint. |
| `LAB_API_TOKEN` | Flask environment and Lab settings → Engine | Optional credential for requests from the workbench browser to Flask. |

The connection button sends one small JSON probe. Log messages are shared with the model only when an operator or administrator explicitly chooses AI log review. Test suggestions send the selected profile, adapter, connection state, and result counts. Hardware setup advice sends the chosen profile and adapter.

## Verification

- Verified dashboard navigation, persistent three-tab selection, and narrow-screen overflow in the Docker demo.
- Compared synthetic Raspberry Pi inventories, completed the simulator stress suite, and saved and ran a generated plan against a simulated temperature device.
- Exercised model request validation, role checks, JSON handling, and authentication errors with mocked model responses. Live-provider compatibility and physical-device validation are follow-up work.

[Workbench guide](../../WORKBENCH.md#ai-tooling) · [Phase roadmap](ROADMAP.md)
