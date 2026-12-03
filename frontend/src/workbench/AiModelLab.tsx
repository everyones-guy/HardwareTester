import { useState } from 'react';
import { Link } from 'react-router-dom';
import ApiAction from './ApiAction';
import { aiEvaluationPath, workspaceRequest, type AiConfig, type AiUsage } from './backend';

interface Case {
  title: string;
  expected: number;
  matched: number;
  extra: number;
  missed: string[];
  submitted: number;
  usage: AiUsage;
  highlights: { entry: { id: number; message: string }; reason: string }[];
}

interface Evaluation {
  mode: 'simulated';
  outputLimit: number;
  profiles: { name: 'Full' | 'Compact'; cases: Case[] }[];
}

export default function AiModelLab({
  connected,
  config,
}: {
  connected: boolean;
  config?: AiConfig;
}) {
  const [budget, setBudget] = useState(256);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<Evaluation>();

  async function runEvaluation() {
    setPending(true);
    setError('');
    setReport(undefined);
    try {
      const result = await workspaceRequest<Evaluation>(
        `${aiEvaluationPath}?outputLimit=${budget}`,
      );
      setReport(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The evaluation could not be run.');
    } finally {
      setPending(false);
    }
  }

  function exportReport() {
    if (!report) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const download = document.createElement('a');
    download.href = url;
    download.download = `hardwaretester-model-evaluation-${report.outputLimit}.json`;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const totals = report?.profiles.map((profile) => ({
    name: profile.name,
    input: profile.cases.reduce((sum, item) => sum + item.usage.inputTokens, 0),
    output: profile.cases.reduce((sum, item) => sum + item.usage.outputTokens, 0),
    matched: profile.cases.reduce((sum, item) => sum + item.matched, 0),
    expected: profile.cases.reduce((sum, item) => sum + item.expected, 0),
    extra: profile.cases.reduce((sum, item) => sum + item.extra, 0),
  }));
  const inputSaved = totals ? totals[0].input - totals[1].input : 0;

  return (
    <section className="panel settings-panel ai-tooling-panel">
      <h2>Model and token lab</h2>
      <p>
        Compare full and compact prompts on the same synthetic logs. Compact groups repeated events
        within the same run while preserving the original event as evidence.
      </p>
      <p>
        This evaluation always uses deterministic simulated replies. Token counts are estimates
        based on text length. Match counts reflect the included fixtures.
      </p>
      <p>
        {config?.mode === 'simulated'
          ? 'The workspace also uses simulated replies for log review, suggestions, and connection checks.'
          : 'Set LAB_AI_MODE to simulated on the Flask server to use fixture replies throughout AI Tooling.'}
        {config && ` The workspace output cap is ${config.outputLimit} tokens per request.`}
      </p>
      <p>
        Start at 256 tokens, then try a lower cap and check the missed events to see where coverage
        starts to drop.
      </p>
      {!connected && (
        <p>
          <Link to="/settings?tab=engine">Connect the Flask workspace</Link> to run the evaluation.
        </p>
      )}
      <label className="dashboard-selection">
        Output cap per fixture
        <select
          value={budget}
          disabled={pending}
          onChange={(event) => {
            setBudget(Number(event.target.value));
            setReport(undefined);
          }}
        >
          {[64, 128, 256, 512, 900].map((limit) => (
            <option key={limit} value={limit}>
              {limit} estimated tokens
            </option>
          ))}
        </select>
      </label>
      <div className="ai-tooling-actions">
        <ApiAction
          method="GET"
          path={`${aiEvaluationPath}?outputLimit=${budget}`}
          description="Runs both prompt profiles against built-in fixtures using the simulator."
        >
          <button
            className="button primary"
            disabled={!connected || pending}
            onClick={() => void runEvaluation()}
          >
            {pending ? 'Evaluating…' : 'Compare prompt profiles'}
          </button>
        </ApiAction>
        {report && (
          <button className="button secondary" onClick={exportReport}>
            Download evaluation
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {report && totals && (
        <div className="ai-tooling-results">
          <p role="status">Simulated evaluation complete.</p>
          <div className="ai-evaluation-table">
            <table className="ai-tooling-fixtures">
              <caption>Estimated token use and event coverage</caption>
              <thead>
                <tr>
                  <th scope="col">Prompt profile</th>
                  <th scope="col">Input</th>
                  <th scope="col">Output</th>
                  <th scope="col">Key events found</th>
                  <th scope="col">Extra highlights</th>
                </tr>
              </thead>
              <tbody>
                {totals.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td>{row.input}</td>
                    <td>{row.output}</td>
                    <td>
                      {row.matched} / {row.expected}
                    </td>
                    <td>{row.extra}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {inputSaved > 0 && (
            <p>Compact saved {inputSaved} estimated input tokens across these fixtures.</p>
          )}
          {report.profiles.map((profile) => (
            <details key={profile.name} className="ai-evaluation-details">
              <summary>{profile.name} response evidence</summary>
              {profile.cases.map((item) => (
                <article key={item.title}>
                  <h3>{item.title}</h3>
                  <p>
                    {item.submitted} events sent · {item.matched} of {item.expected} expected events
                    found
                  </p>
                  {item.missed.length > 0 && (
                    <p>Missed events include {item.missed.join(' and ')}</p>
                  )}
                  {item.highlights.length > 0 && (
                    <ul>
                      {item.highlights.map(({ entry, reason }) => (
                        <li key={entry.id}>
                          <strong>{entry.message}</strong>
                          <p>{reason}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
