# AI Tooling Phase 2

Run the model workflows against deterministic fixture replies and compare how prompt size and reply length affect log-review coverage. Simulated replies go through the same JSON parser and evidence checks as endpoint replies.

## Run the offline demo

Set `LAB_AI_MODE=simulated` in the Flask environment or in the environment for the existing Compose project, then restart or recreate the backend. This mode needs no model server or API key. It ignores endpoint credentials and makes no provider requests.

1. Open **AI Tooling → Walkthroughs → Connect an LLM and configure tokens**. Select your environment and advance to **Verify a reply**. Run **Test simulated reply**.
2. Open **Interpret logs and errors**. Select **Use simulated model** and run a review. Each reason appears alongside its original workspace log entry. Compare the number reviewed with the number submitted after grouping repeated events.
3. Open **Test suggestions** or **Hardware setup**. Request simulated suggestions to see how the model workflow chooses among the applicable checklist options.
4. Open **Model and token lab**. If the toolbar runs out of room, look under **More**. Run the comparison at 256 tokens, then at 64. Expand the response evidence to see which events were missed. Download the JSON report to keep a baseline before changing a prompt or fixture.

## Compare results

The same three synthetic cases exercise timeouts and recovery, invalid telemetry and restore failure, and a healthy baseline. Each case includes the expected distinct events. The full prompt sends every fixture row. The compact prompt groups identical messages of the same severity within one device and run, retains a count, and links the result to the newest matching workspace entry. The workspace log-review route uses compact prompts.

Choose a cap from 64 to 900 tokens. The simulator drops trailing suggestions or highlights to fit its estimate. The report shows expected events found, missed events, and extra highlights so you can compare the effect of lowering the cap or changing prompt construction. It estimates one token per four UTF-8 bytes of message and reply text, rounding up. Model tokenizers and billed totals can differ. The fixture scores measure this simulator on these cases.

## Configure an endpoint later

`LAB_AI_MODE=endpoint` preserves the existing connection to a model server. Set `LAB_AI_BASE_URL`, `LAB_AI_MODEL`, and `LAB_AI_API_KEY` when required. `LAB_AI_MAX_OUTPUT_TOKENS` sets the limit per reply and defaults to 900. Each supported request shows provider-reported token counts when the response includes them. The full-versus-compact prompt comparison continues to use simulation in endpoint mode. See the [Phase 4 walkthrough](PHASE-4.md) for endpoint testing on one synthetic case.
