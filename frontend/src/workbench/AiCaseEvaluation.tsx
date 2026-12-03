import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ApiAction from './ApiAction';
import { aiCasesPath, workspaceRequest, type AiConfig, type AiUsage } from './backend';
import { downloadJson } from './reportEvidence';

interface Fixture {
  id: string;
  title: string;
  kind: 'logs' | 'suggestions';
}

type CaseReply = {
  elapsedMs: number;
  usage: AiUsage | null;
} & (
  | { status: 'failed'; error: string }
  | {
      status: 'completed';
      score: { expected: number; matched: number; extra: number; missed: string[] };
      evidence: { id: number | string; label: string; reason: string; expected: boolean }[];
    }
);

interface CaseReport {
  caseId: string;
  title: string;
  outputLimit: number;
  simulated: CaseReply;
  model: string | null;
  endpoint: CaseReply | null;
}

export default function AiCaseEvaluation({
  connected,
  config,
  canOperate,
}: {
  connected: boolean;
  config?: AiConfig;
  canOperate: boolean;
}) {
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [fixtureId, setFixtureId] = useState('');
  const [profile, setProfile] = useState('compact');
  const [cap, setCap] = useState<number>();
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState<CaseReport>();
  const limit = config?.outputLimit ?? 900;
  const outputLimit = cap ?? Math.min(256, limit);
  const fixture = fixtures.find(({ id }) => id === fixtureId) ?? fixtures[0];
  const live = config?.mode === 'endpoint';
  const replies =
    report &&
    (report.endpoint
      ? [
          { name: 'Simulator', reply: report.simulated },
          { name: report.model ?? 'Endpoint', reply: report.endpoint },
        ]
      : [{ name: 'Simulator', reply: report.simulated }]);

  useEffect(() => {
    if (!connected) return;
    let active = true;
    setLoadError('');
    void workspaceRequest<{ cases: Fixture[] }>(aiCasesPath)
      .then(({ cases }) => {
        if (active) setFixtures(cases);
      })
      .catch(() => {
        if (active) setLoadError('The fixture list is unavailable.');
      });
    return () => {
      active = false;
    };
  }, [connected]);

  async function run() {
    if (!fixture || !config?.configured || pending) return;
    setPending(true);
    setError('');
    setReport(undefined);
    try {
      setReport(
        await workspaceRequest<CaseReport>(aiCasesPath, 'POST', {
          caseId: fixture.id,
          profile,
          mode: config.mode,
          outputLimit,
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not evaluate the fixture.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="ai-tooling-results" aria-labelledby="model-case-heading">
      <h3 id="model-case-heading">Validate a model on one fixture</h3>
      <p>
        Review log highlights or checklist suggestions against expected results for a synthetic
        case.
      </p>
      {connected && config?.configured && (
        <p>
          {live
            ? `Each run sends one synthetic request to ${config.modelId ?? 'the configured endpoint'}. Provider usage is shown when available.`
            : 'The workspace uses the simulator. Each run uses zero provider requests.'}
        </p>
      )}
      {connected && config && !config.configured && (
        <p>
          <Link to="/ai-tooling?tool=walkthroughs&guide=llm">Configure model replies</Link> to run a
          case.
        </p>
      )}
      <div className="ai-tooling-fields">
        <label>
          Evaluation fixture
          <select
            value={fixture?.id ?? ''}
            disabled={!fixture || pending}
            onChange={(event) => setFixtureId(event.target.value)}
          >
            {!fixture && <option value="">No fixtures loaded</option>}
            {fixtures.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        {fixture?.kind === 'logs' && (
          <label>
            Prompt profile
            <select
              value={profile}
              disabled={pending}
              onChange={(event) => setProfile(event.target.value)}
            >
              <option value="compact">Compact</option>
              <option value="full">Full</option>
            </select>
          </label>
        )}
        <label>
          Case output cap (tokens)
          <input
            type="number"
            min={64}
            max={limit}
            value={Number.isNaN(outputLimit) ? '' : outputLimit}
            disabled={pending}
            onChange={(event) => setCap(event.target.valueAsNumber)}
          />
        </label>
      </div>
      <div className="ai-tooling-actions">
        <ApiAction
          method="POST"
          path={aiCasesPath}
          description="Runs a synthetic fixture and scores the reply against its expected highlights or suggestions."
        >
          <button
            className="button primary"
            onClick={() => void run()}
            disabled={
              !connected ||
              !canOperate ||
              !config?.configured ||
              !fixture ||
              pending ||
              !Number.isInteger(outputLimit) ||
              outputLimit < 64 ||
              outputLimit > limit
            }
          >
            {pending
              ? 'Evaluating fixture…'
              : live
                ? 'Run one endpoint request'
                : 'Run simulated fixture'}
          </button>
        </ApiAction>
        {report && (
          <button
            className="button secondary"
            onClick={() => downloadJson(`hardwaretester-${report.caseId}-evaluation.json`, report)}
          >
            Download case report
          </button>
        )}
      </div>
      {loadError && <p role="alert">{loadError}</p>}
      {error && <p role="alert">{error}</p>}
      {report && replies && (
        <div className="ai-tooling-results">
          <p role="status">
            {report.title} · {report.outputLimit} token cap
          </p>
          <div className="ai-evaluation-table">
            <table className="ai-tooling-fixtures">
              <caption>Fixture results</caption>
              <thead>
                <tr>
                  <th scope="col">Reply</th>
                  <th scope="col">Expected items found</th>
                  <th scope="col">Extra items</th>
                  <th scope="col">Token use</th>
                  <th scope="col">Elapsed</th>
                </tr>
              </thead>
              <tbody>
                {replies.map(({ name, reply }, index) => (
                  <tr key={index}>
                    <th scope="row">{name}</th>
                    <td>
                      {reply.status === 'completed'
                        ? `${reply.score.matched} / ${reply.score.expected}`
                        : 'Failed'}
                    </td>
                    <td>{reply.status === 'completed' ? reply.score.extra : '—'}</td>
                    <td>
                      {reply.usage
                        ? `${reply.usage.inputTokens} in / ${reply.usage.outputTokens} out (${reply.usage.source === 'estimate' ? 'estimated' : 'provider'})`
                        : 'Unavailable'}
                    </td>
                    <td>{reply.elapsedMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {replies.map(({ name, reply }, index) =>
            reply.status === 'failed' ? (
              <p key={index} role="alert">
                {name} · {reply.error}
              </p>
            ) : (
              <details key={index} className="ai-evaluation-details">
                <summary>{name} response evidence</summary>
                {reply.score.missed.map((label) => (
                  <p key={label}>Missed {label}</p>
                ))}
                {reply.evidence.length ? (
                  <ul>
                    {reply.evidence.map(({ id, label, reason, expected }) => (
                      <li key={id}>
                        <small>{expected ? 'Expected item' : 'Extra item'}</small>
                        <p>
                          <strong>{label}</strong>
                        </p>
                        <p>{reason}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No items returned.</p>
                )}
              </details>
            ),
          )}
        </div>
      )}
    </section>
  );
}
