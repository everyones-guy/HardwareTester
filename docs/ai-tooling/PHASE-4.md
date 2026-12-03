# AI Tooling Phase 4

## Start with simulation

Set `LAB_AI_MODE=simulated` on Flask and open **AI Tooling → Model and token lab**. The prompt comparison uses the original three synthetic log sets. **Validate a model on one fixture** also offers an intermittent sensor case and two checklist scenarios. Select a fixture and output cap, then run it and open the response evidence. This mode uses no provider requests or API key.

## Validate your configured endpoint

1. In **Walkthroughs → Connect an LLM and configure tokens**, review the endpoint environment, configure the server and model ID, and restart Flask. The connection check verifies that the endpoint returns the expected JSON. Use a local model server if one is installed, or a gateway you intend to use.
2. In **Model and token lab**, start with one fixture and an output cap. **Run one endpoint request** sends a single request with built-in synthetic inputs. The server calculates the simulator comparison locally using the same input profile and token cap. The lab accepts only the fixture ID, prompt profile, mode, and cap. The separate workspace log review uses workspace data as described in that tool.
3. Compare expected items found, missed evidence, and extra suggestions. Read the model's reasons before using the result as a prompt baseline. The score checks fixture labels only.
4. Download the JSON case report. It records the configured model ID, cap, prompt profile for logs, sample ID, evidence, elapsed time, and any failure. Compare provider-reported counts across trials when available. Simulator counts are estimates. The configured cap limits the requested output for one call. Input tokens and any charges follow the endpoint's own accounting.

## Diagnose failures

The report keeps the simulator results when an endpoint request fails. It records distinct errors for missing models, rejected credentials, rate limits, timeouts, output-limit truncation, and invalid JSON or evidence. Provider usage is retained when available in a response with invalid or truncated output. Retry only after checking the corresponding setting or cap. The lab issues a new request for each run.

The automated checks use synthetic inputs and a fixture endpoint. A successful fixture run verifies request handling and scoring. Inference quality depends on the model and needs a separate run against that model.
