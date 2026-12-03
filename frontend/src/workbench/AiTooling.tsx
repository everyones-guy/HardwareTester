import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useSearchParams } from 'react-router-dom';
import AiModelLab from './AiModelLab';
import AiTokenUsage from './AiTokenUsage';
import ApiAction from './ApiAction';
import DashboardTabs, { useDashboardTab } from './DashboardTabs';
import TestDraft from './TestDraft';
import { HardwareSetup, TestSuggestions } from './ToolingAdvice';
import ToolingWalkthroughs from './ToolingWalkthroughs';
import {
  logReviewPath,
  simulatorStressPath,
  type AiConfig,
  type AiUsage,
  type ServerResponse,
  workspaceRequest,
} from './backend';
import {
  profiles,
  type Device,
  type DeviceKind,
  type LabState,
  type LogEntry,
  type TestRun,
} from './simulator';
import './ai-tooling.css';

const localLimit = 40;
const stressSuite = 'simulator-stress';
const cancelPath = '/suite-runs/cancel';
const tools = [
  ['logs', 'Interpret logs and errors'],
  ['tests', 'Create tests'],
  ['walkthroughs', 'Walkthroughs'],
  ['suggestions', 'Test suggestions'],
  ['setup', 'Hardware setup'],
  ['stress', 'Simulator stress test'],
  ['model', 'Model and token lab'],
] as const;

interface Review {
  reviewed: number;
  submitted?: number;
  mode?: AiConfig['mode'];
  usage?: AiUsage | null;
  highlights: { entry: LogEntry; reason: string }[];
}

function explainError(entry: LogEntry) {
  const message = entry.message.toLowerCase();
  if (message.includes('timeout') || message.includes('acknowledgement')) {
    return 'The response deadline elapsed without a device acknowledgement.';
  }
  if (message.includes('out of range') || message.includes('outside expected')) {
    return 'A reading was outside the configured range. Compare the reported value with the plan limits and device units.';
  }
  if (message.includes('restore') || message.includes('restoration')) {
    return 'Inspect the run report and confirm the current output before a follow-up test.';
  }
  return 'Check the surrounding events and the run report for the first failed step.';
}

export default function AiTooling({
  lab,
  connected,
  canOperate,
  canAdmin,
  busy,
  action,
  canPrepareBaseline,
  onUseDraft,
  onBaseline,
  onCompare,
}: {
  lab: LabState;
  connected: boolean;
  canOperate: boolean;
  canAdmin: boolean;
  busy: boolean;
  action: (path: string, method?: string, data?: unknown) => Promise<ServerResponse | undefined>;
  canPrepareBaseline: boolean;
  onUseDraft: (deviceId: string, planId: string) => void;
  onBaseline: (device: Device) => void;
  onCompare: (run: TestRun) => void;
}) {
  const [params] = useSearchParams();
  const origin = useLocation().state?.planForDevice;
  const draftTarget = lab.devices.find((entry) => entry.id === origin);
  const { tab: tool } = useDashboardTab(tools, 'tool');
  const draftProfile = (Object.keys(profiles).find((id) => id === params.get('profile')) ??
    'temperature') as DeviceKind;
  const [model, setModel] = useState<AiConfig>();
  const [useAi, setUseAi] = useState(false);
  const [review, setReview] = useState<{ result: Review; ai: boolean }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const devices = lab.devices.filter(
    (device) => device.adapter === 'simulation' && device.connected,
  );
  const device = devices.find((item) => item.id === deviceId) ?? devices[0];
  const stress = lab.suiteRuns?.find((report) => report.suite.id === stressSuite);
  const running = stress?.status === 'running';
  const benchBusy =
    lab.runs.some((run) => run.status === 'running') ||
    lab.suiteRuns?.some((report) => report.status === 'running');
  const aiAvailable = Boolean(connected && canOperate && model?.configured);
  const simulated = model?.mode === 'simulated';

  useEffect(() => {
    setModel(undefined);
    setUseAi(false);
    if (!connected) return;
    let current = true;
    void workspaceRequest<AiConfig>('/ai/config')
      .then((result) => {
        if (current) setModel(result);
      })
      .catch(() => {
        if (current) setModel(undefined);
      });
    return () => {
      current = false;
    };
  }, [connected, canOperate]);

  async function reviewLogs() {
    setError('');
    setReview(undefined);
    if (!useAi) {
      const recent = lab.logs.slice(0, localLimit);
      const expectedFailures = new Set(
        (lab.suiteRuns ?? [])
          .filter((report) => report.suite.id === stressSuite)
          .flatMap((report) => report.cases)
          .flatMap((test) => test.attempts)
          .filter((attempt) => attempt.expected === 'failed' && attempt.matched)
          .map((attempt) => attempt.run.id),
      );
      setReview({
        ai: false,
        result: {
          reviewed: recent.length,
          highlights: recent
            .filter((entry) => entry.level === 'error')
            .slice(0, 8)
            .map((entry) => ({
              entry,
              reason:
                explainError(entry) +
                (entry.runId && expectedFailures.has(entry.runId)
                  ? ' This failure matched the expected simulator outcome.'
                  : ''),
            })),
        },
      });
      return;
    }
    setPending(true);
    try {
      const result = await workspaceRequest<Review>(logReviewPath, 'POST', {});
      setReview({ result, ai: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Log review failed.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>AI Tooling</h1>
          <p>Inspect results, prepare a test plan, or follow a bench walkthrough.</p>
        </div>
      </div>

      <DashboardTabs tabs={tools} selected={tool} parameter="tool" label="Available tools" />

      {tool === 'walkthroughs' && (
        <ToolingWalkthroughs connected={connected} canOperate={canOperate} />
      )}
      {tool === 'tests' && (
        <TestDraft
          key={draftTarget?.id ?? draftProfile}
          initialKind={draftTarget?.kind ?? draftProfile}
          measurement={draftTarget?.measurement}
          onUsePlan={draftTarget ? (planId) => onUseDraft(draftTarget.id, planId) : undefined}
          scenarios={lab.scenarios ?? []}
          canSave={canAdmin && connected}
          busy={busy || Boolean(benchBusy)}
          action={action}
        />
      )}
      {tool === 'suggestions' && (
        <TestSuggestions lab={lab} aiAvailable={aiAvailable} simulated={simulated} />
      )}
      {tool === 'setup' && (
        <HardwareSetup
          aiAvailable={aiAvailable}
          simulated={simulated}
          lab={lab}
          canPrepare={canPrepareBaseline && !busy && !benchBusy}
          onBaseline={onBaseline}
          onCompare={onCompare}
        />
      )}
      {tool === 'model' && (
        <AiModelLab connected={connected} config={model} canOperate={canOperate} />
      )}

      {(tool === 'logs' || tool === 'stress') && (
        <div className={tool === 'logs' ? 'ai-tooling-grid' : undefined}>
          {tool === 'logs' && (
            <section className="panel settings-panel ai-tooling-panel">
              <h2>Interpret logs and errors</h2>
              <p>Scan the latest {model?.limit ?? localLimit} workspace events.</p>
              <label className="ai-tooling-toggle">
                <input
                  type="checkbox"
                  checked={useAi}
                  disabled={!aiAvailable || pending}
                  onChange={(event) => setUseAi(event.target.checked)}
                />
                {simulated ? 'Use simulated model' : 'Use the configured AI model'}
              </label>
              <p>
                {aiAvailable
                  ? simulated
                    ? 'The simulator uses recent workspace logs and returns fixture replies without contacting a provider.'
                    : 'AI review sends recent log messages and their severity to the configured model. It returns highlights with the original events.'
                  : 'Error-level review is available here. A configured Flask model and operator access enable AI review.'}
              </p>
              {!model?.configured && (
                <Link to="/ai-tooling?tool=walkthroughs&guide=llm">Set up an LLM connection</Link>
              )}
              <div className="ai-tooling-actions">
                {useAi ? (
                  <ApiAction
                    method="POST"
                    path={logReviewPath}
                    description="Reviews recent server logs and returns the original events selected by the model."
                  >
                    <button
                      className="button primary"
                      disabled={!aiAvailable || pending}
                      onClick={reviewLogs}
                    >
                      {pending ? 'Reviewing logs…' : 'Review recent logs'}
                    </button>
                  </ApiAction>
                ) : (
                  <button className="button primary" onClick={reviewLogs}>
                    Review recent logs
                  </button>
                )}
                <NavLink className="button secondary" to="/logs">
                  Activity log
                </NavLink>
              </div>
              {error && (
                <p className="backend-warning" role="alert">
                  {error}
                </p>
              )}
              {review && (
                <div className="ai-tooling-results">
                  <p role="status">
                    {review.result.reviewed} events reviewed · {review.result.highlights.length}{' '}
                    {review.result.mode === 'simulated'
                      ? 'simulated highlights'
                      : review.ai
                        ? 'AI highlights'
                        : 'error highlights'}
                  </p>
                  {review.result.submitted !== undefined &&
                    review.result.submitted < review.result.reviewed && (
                      <p>{review.result.submitted} events sent after grouping repeated messages.</p>
                    )}
                  <AiTokenUsage usage={review.result.usage ?? null} />
                  {review.result.highlights.length === 0 ? (
                    <p>
                      {review.ai
                        ? 'The model flagged no events.'
                        : 'The recent logs contain no error-level events.'}
                    </p>
                  ) : (
                    <ul>
                      {review.result.highlights.map(({ entry, reason }) => (
                        <li key={entry.id}>
                          <small>
                            {entry.level.toUpperCase()} · {new Date(entry.time).toLocaleString()}
                          </small>
                          <p>{entry.message}</p>
                          {reason && <p className="ai-tooling-reason">{reason}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="panel settings-panel ai-tooling-panel">
            <h2>Simulator stress test</h2>
            <p>
              Runs five checks covering a healthy baseline, delays, invalid readings, timeout, and
              recovery. The suite restores the simulator settings when it finishes.
            </p>
            {connected ? (
              devices.length ? (
                <label>
                  Connected simulated device
                  <select
                    value={device?.id ?? ''}
                    onChange={(event) => setDeviceId(event.target.value)}
                  >
                    {devices.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>
                  <NavLink to="/devices">Connect a simulated device</NavLink> to run the suite.
                </p>
              )
            ) : (
              <p>
                <NavLink to="/settings">Connect the Flask workspace</NavLink> to run the suite.
              </p>
            )}
            <div className="ai-tooling-actions">
              {running ? (
                <ApiAction
                  method="POST"
                  path={cancelPath}
                  description="Stops the validation suite and restores the simulator settings."
                >
                  <button
                    className="button secondary"
                    disabled={!connected || !canOperate || busy}
                    onClick={() => void action(cancelPath)}
                  >
                    Stop stress test
                  </button>
                </ApiAction>
              ) : (
                <ApiAction
                  method="POST"
                  path={simulatorStressPath}
                  description="Starts a validation suite on the selected simulated device and returns its run ID."
                >
                  <button
                    className="button secondary"
                    disabled={!connected || !canOperate || busy || benchBusy || !device}
                    onClick={() =>
                      device && void action(simulatorStressPath, 'POST', { deviceId: device.id })
                    }
                  >
                    Run stress test
                  </button>
                </ApiAction>
              )}
              <NavLink className="button secondary" to="/suites">
                Validation suites
              </NavLink>
            </div>
            {stress && (
              <div className="ai-tooling-results">
                <p role="status">
                  <strong>{stress.device.name}</strong> · {stress.status}
                </p>
                <ul>
                  {stress.cases.map((test) => (
                    <li key={test.name}>
                      <strong>{test.name}</strong> · {test.status}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
