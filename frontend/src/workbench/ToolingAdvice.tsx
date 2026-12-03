import { useState } from 'react';
import { Link } from 'react-router-dom';
import AiTokenUsage from './AiTokenUsage';
import ApiAction from './ApiAction';
import BenchSetupPresets from './BenchSetupPresets';
import { aiSuggestionsPath, workspaceRequest, type AiConfig, type AiUsage } from './backend';
import { type HardwareAdapter, readHardwarePreferences } from './HardwarePreferences';
import { planKey } from './resultMetrics';
import {
  deviceProfile,
  type Device,
  type DeviceKind,
  type LabState,
  type TestRun,
  profiles,
} from './simulator';

type Adapter = HardwareAdapter;
type AdviceRequest =
  { task: 'tests'; deviceId: string } | { task: 'setup'; profile: DeviceKind; adapter: Adapter };

type Suggestion = { id: string; title: string; reason: string };
type AdviceResult = { suggestions: Suggestion[]; mode: AiConfig['mode']; usage: AiUsage | null };

function ModelAdvice({
  request,
  available,
  simulated,
}: {
  request: AdviceRequest;
  available: boolean;
  simulated: boolean;
}) {
  const [result, setResult] = useState<AdviceResult>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function ask() {
    setError('');
    setResult(undefined);
    setPending(true);
    try {
      setResult(await workspaceRequest<AdviceResult>(aiSuggestionsPath, 'POST', request));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not get AI suggestions.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="ai-tooling-results">
      <h3>AI suggestions</h3>
      <p>
        {available
          ? simulated
            ? 'The simulator prioritizes checklist options without contacting a provider.'
            : request.task === 'tests'
              ? 'Sends the device profile, adapter, connection status, and recent result counts to the configured model.'
              : 'Sends the selected profile and adapter to the configured model.'
          : 'Connect a configured Flask model with operator access to ask for additional suggestions.'}
      </p>
      <ApiAction
        method="POST"
        path={aiSuggestionsPath}
        description="Asks the configured model to prioritize the applicable checklist options."
      >
        <button
          className="button secondary"
          disabled={!available || pending}
          onClick={() => void ask()}
        >
          {pending
            ? 'Getting suggestions…'
            : simulated
              ? 'Get simulated suggestions'
              : 'Get AI suggestions'}
        </button>
      </ApiAction>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          {result.mode === 'simulated' && <p role="status">Simulated suggestions</p>}
          <AiTokenUsage usage={result.usage} />
          {result.suggestions.length ? (
            <ul aria-label="Suggested actions">
              {result.suggestions.map((item) => (
                <li key={item.id}>
                  <strong>{item.title}</strong>
                  <p>{item.reason}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p>The model returned no suggestions for this selection.</p>
          )}
        </>
      )}
    </div>
  );
}

export function TestSuggestions({
  lab,
  aiAvailable,
  simulated,
}: {
  lab: LabState;
  aiAvailable: boolean;
  simulated: boolean;
}) {
  const [selectedId, setSelectedId] = useState('');
  const device = lab.devices.find((entry) => entry.id === selectedId) ?? lab.devices[0];
  const finished = lab.runs.filter(
    (run) => run.deviceId === device?.id && run.status !== 'running',
  );

  return (
    <section className="panel settings-panel ai-tooling-panel">
      <h2>Test suggestions</h2>
      {device ? (
        <>
          <label>
            Device to review
            <select value={device.id} onChange={(event) => setSelectedId(event.target.value)}>
              {lab.devices.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <div className="ai-tooling-results">
            <p>
              {deviceProfile(device).name} · {finished.length} recorded completed runs
            </p>
            <ul>
              <li>
                <strong>Capture a healthy baseline</strong>
                <p>
                  {finished.some((run) => run.baseline)
                    ? 'Compare the next run with the existing baseline under the same configuration.'
                    : 'Run a read-only check on a known healthy device and mark that result as a baseline.'}
                </p>
              </li>
              <li>
                <strong>Check operating limits</strong>
                <p>
                  Use accepted boundary values and out-of-range sample readings to exercise the
                  pass/fail criteria.
                </p>
              </li>
              {(!device.adapter || device.adapter === 'simulation') && (
                <li>
                  <strong>Check timeout and recovery</strong>
                  <p>
                    Use a simulator scenario to confirm that a missed response fails and a later
                    healthy response passes.
                  </p>
                </li>
              )}
            </ul>
          </div>
          <div className="ai-tooling-actions">
            <Link className="button primary" to={`/ai-tooling?tool=tests&profile=${device.kind}`}>
              Create a test for this profile
            </Link>
          </div>
          <ModelAdvice
            key={device.id}
            request={{ task: 'tests', deviceId: device.id }}
            available={aiAvailable}
            simulated={simulated}
          />
        </>
      ) : (
        <p>
          <Link to="/devices">Add a device</Link> to get tailored suggestions.
        </p>
      )}
    </section>
  );
}

const adapterChecklist: Record<Adapter, string[]> = {
  simulation: [
    'Choose Simulation in Add device and select the matching profile.',
    'Connect the simulated device and check its initial reading.',
  ],
  serial: [
    'Use a Flask workspace with hardware adapters enabled and make the port available to that host.',
    'Verify the serial port and baud rate. The responder uses newline-delimited HardwareTester JSON.',
  ],
  mqtt: [
    'Use a Flask workspace with hardware adapters enabled and verify access to the intended broker.',
    'Confirm the responder uses the device topic with /command and /reply and correlates each reply to the request.',
  ],
};

function SetupChecklist({
  adapter,
  targets,
  runs,
  canPrepare,
  onBaseline,
  onCompare,
}: {
  adapter: Adapter;
  targets: Device[];
  runs: TestRun[];
  canPrepare: boolean;
  onBaseline: (device: Device) => void;
  onCompare: (run: TestRun) => void;
}) {
  const [deviceId, setDeviceId] = useState('');
  const [review, setReview] = useState<{ configuration: string; checked: string[] }>();
  const target = targets.find((device) => device.id === deviceId);
  const configuration = JSON.stringify([
    target?.id,
    target?.endpoint,
    target?.baudrate,
    target?.connected,
    target?.fault,
    target?.scenario,
  ]);
  const checked = review?.configuration === configuration ? review.checked : [];
  const results = runs.filter((run) => run.deviceId === target?.id && planKey(run) === 'smoke');
  const baseline = results.find((run) => run.baseline);
  const comparison =
    baseline &&
    results.find(
      (run) =>
        (run.status === 'passed' || run.status === 'failed') &&
        Date.parse(run.startedAt) > Date.parse(baseline.startedAt),
    );
  const blockedBySimulation =
    adapter === 'simulation' && !!target && (target.fault !== 'none' || !!target.scenario);
  const items = [
    'Confirm the device profile, units, and expected operating range.',
    ...adapterChecklist[adapter],
    'Run the connection diagnostic and confirm the observed value.',
    'Confirm the target is a known healthy device and is ready for a read-only run.',
  ];

  return (
    <div className="ai-tooling-results">
      <label>
        Baseline target
        <select
          value={deviceId}
          onChange={(event) => {
            setDeviceId(event.target.value);
            setReview(undefined);
          }}
        >
          <option value="">Choose a matching device</option>
          {targets.map((device) => (
            <option key={device.id} value={device.id}>
              {device.name}
              {device.connected ? '' : ' · disconnected'}
            </option>
          ))}
        </select>
      </label>
      {blockedBySimulation && (
        <p>Clear the simulated fault or scenario in Devices to prepare a healthy baseline.</p>
      )}
      {target?.diagnostics?.[0] && (
        <p>
          Latest connection diagnostic {target.diagnostics[0].status} ·{' '}
          {new Date(target.diagnostics[0].checkedAt).toLocaleString()}
        </p>
      )}
      <p role="status">
        {checked.length} of {items.length} setup checks complete
      </p>
      <ul>
        {items.map((item) => (
          <li key={item}>
            <label className="ai-tooling-toggle">
              <input
                type="checkbox"
                disabled={!target}
                checked={checked.includes(item)}
                onChange={(event) =>
                  setReview({
                    configuration,
                    checked: event.target.checked
                      ? [...checked, item]
                      : checked.filter((name) => name !== item),
                  })
                }
              />
              {item}
            </label>
          </li>
        ))}
      </ul>
      <div className="ai-tooling-actions">
        <button
          className="button primary"
          disabled={
            !canPrepare ||
            !target?.connected ||
            blockedBySimulation ||
            checked.length !== items.length
          }
          onClick={() => {
            if (target) onBaseline(target);
          }}
        >
          Prepare read-only baseline
        </button>
        {comparison && (
          <button className="button secondary" onClick={() => onCompare(comparison)}>
            Compare latest run with baseline
          </button>
        )}
      </div>
      <p>
        Choose a connected device and complete the checklist. The bench opens with Connection &amp;
        health selected. After a passing run, mark it as the baseline in Results → Analysis.
      </p>
    </div>
  );
}

export function HardwareSetup({
  aiAvailable,
  simulated,
  lab,
  canPrepare,
  onBaseline,
  onCompare,
}: {
  aiAvailable: boolean;
  simulated: boolean;
  lab: LabState;
  canPrepare: boolean;
  onBaseline: (device: Device) => void;
  onCompare: (run: TestRun) => void;
}) {
  const [profile, setProfile] = useState(() => readHardwarePreferences().profile);
  const [adapter, setAdapter] = useState(() => readHardwarePreferences().adapter);
  const [reviewVersion, setReviewVersion] = useState(0);
  const selection = `${profile}-${adapter}`;
  const targets = lab.devices.filter(
    (device) => device.kind === profile && (device.adapter ?? 'simulation') === adapter,
  );

  return (
    <section className="panel settings-panel ai-tooling-panel">
      <h2>Hardware setup</h2>
      <p>Prepare a bench connection and verify its first reading.</p>
      <div className="ai-tooling-fields">
        <label>
          Device profile
          <select
            value={profile}
            onChange={(event) => setProfile(event.target.value as DeviceKind)}
          >
            {Object.entries(profiles).map(([id, entry]) => (
              <option key={id} value={id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Adapter
          <select value={adapter} onChange={(event) => setAdapter(event.target.value as Adapter)}>
            <option value="simulation">Simulation</option>
            <option value="serial">Serial</option>
            <option value="mqtt">MQTT</option>
          </select>
        </label>
      </div>
      <BenchSetupPresets
        setup={{ profile, adapter }}
        onLoad={(setup) => {
          setProfile(setup.profile);
          setAdapter(setup.adapter);
          setReviewVersion((version) => version + 1);
        }}
      />
      <SetupChecklist
        key={`${selection}-${reviewVersion}`}
        adapter={adapter}
        targets={targets}
        runs={lab.runs}
        canPrepare={canPrepare}
        onBaseline={onBaseline}
        onCompare={onCompare}
      />
      <div className="ai-tooling-actions">
        <Link className="button primary" to="/devices">
          Open devices
        </Link>
        <Link className="button secondary" to={`/ai-tooling?tool=tests&profile=${profile}`}>
          Create a baseline test
        </Link>
        <Link className="button secondary" to="/settings?tab=hardware">
          Hardware preferences
        </Link>
      </div>
      <ModelAdvice
        key={selection}
        request={{ task: 'setup', profile, adapter }}
        available={aiAvailable}
        simulated={simulated}
      />
    </section>
  );
}
