# AI Tooling Phase 3

## Prepare and repeat a bench baseline

1. Open **AI Tooling → Hardware setup**. Select the device profile and Simulation, Serial, or MQTT. Under **Bench setup presets**, give the combination a name and save it. Presets live in this browser. The target device keeps its own connection settings.
2. Open **Devices**. Confirm the target's connection settings and run the connection diagnostic. Return to **Hardware setup**, choose the connected device, and complete its checklist. Check off the review for each target. A simulated device needs a healthy setup with its fault and scenario cleared.
3. Select **Prepare read-only baseline**. Test bench opens with the selected device and **Connection & health**. Select **Run test** when ready.
4. Open the passing run in **Results → Analysis** and select **Use this run as baseline**. After another finished run on the same device and plan, select **Compare latest run with baseline** in Hardware setup. Results shows the readings, timing, and any configuration changes.

## Carry a test draft into a validation suite

In **AI Tooling → Create tests**, generate and review a read-only draft. Save it to the Plan library, choose a saved emulator scenario, and set the expected outcome for the entire test. **Review in suite editor** opens a draft with the correct plan, device profile, scenario, and expectation selected. Add more cases or attempts in the editor before saving. Validation suites run on matching simulated devices.

For an offline demo, use **Healthy device** with **Pass**, then add **Sustained bad telemetry** with **Fail**. Use a draft range that includes the healthy reading and excludes the injected value. Confirm the failed check in the run report. A matched fail expectation means the test failed as expected. Inspect the evidence to identify the failing step.

## Export the evidence

Use **Export shareable evidence** in **Results → Report** or **Validation suites → Reports**. The JSON includes readings, expected bands, timing, outcomes, plan version, and selected captured configuration. Run reports can include the saved baseline and configuration differences. Suite reports include expected and actual outcomes for each attempt. Names for plans, steps, scenarios, and suites are included. Raw logs, connection addresses, peripheral properties, and audit records stay in the workspace and its full exports.

## Profile ranges and physical stress acceptance criteria

| Profile | Built-in read-only health range | Criteria before a physical stress profile is enabled |
| --- | --- | --- |
| Temperature sensor | 0–50 °C | Verify the device's admissible measurement range, sampling rate, and response deadline. Establish test inputs and duration with an appropriately rated source. |
| Proportional valve | 0–100% reported position | Record qualified travel and duty cycle limits and verify position feedback and safe restoration for the installed rig. |
| Relay controller | 0–1 reported state | Verify permitted load, switching rate, minimum dwell, and a known safe state for the installed relay and load. |

The ranges above come from the built-in health check. Bench owners must establish the installed rig's operating limits before authorizing any physical stress profile. Before approval, demonstrate operator access control, a time and cycle cap, cancellation, independent cutoff where the rig requires it, and verification of the final safe state. Acceptance includes a passing read-only baseline and repeatable proof that timeout, invalid feedback, and cancellation stop the test and surface the final state. The workbench stress suite runs on simulated devices.
