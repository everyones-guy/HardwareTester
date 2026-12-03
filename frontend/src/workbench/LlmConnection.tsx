import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AiTokenUsage from './AiTokenUsage';
import ApiAction from './ApiAction';
import { workspaceRequest, type AiConfig, type AiUsage } from './backend';

const connectionPath = '/ai/connection-test';

export function LlmEnvironmentExample() {
  const [docker, setDocker] = useState(true);
  const [simulated, setSimulated] = useState(true);
  const example = simulated
    ? docker
      ? 'LAB_AI_MODE=simulated'
      : "$env:LAB_AI_MODE = 'simulated'"
    : docker
      ? 'LAB_AI_MODE=endpoint\nLAB_AI_BASE_URL=http://host.docker.internal:11434/v1\nLAB_AI_MODEL=<model-id>\nLAB_AI_API_KEY='
      : "$env:LAB_AI_MODE = 'endpoint'\n$env:LAB_AI_BASE_URL = 'http://127.0.0.1:11434/v1'\n$env:LAB_AI_MODEL = '<model-id>'\n$env:LAB_AI_API_KEY = ''";
  return (
    <div>
      <label>
        Reply mode
        <select
          value={simulated ? 'simulated' : 'endpoint'}
          onChange={(event) => setSimulated(event.target.value === 'simulated')}
        >
          <option value="simulated">Simulated replies (no API key)</option>
          <option value="endpoint">Model endpoint</option>
        </select>
      </label>
      <label>
        Where Flask runs
        <select
          value={docker ? 'docker' : 'native'}
          onChange={(event) => setDocker(event.target.value === 'docker')}
        >
          <option value="docker">Docker Desktop</option>
          <option value="native">Native Windows / PowerShell</option>
        </select>
      </label>
      <pre className="ai-tooling-config">
        <code>{example}</code>
      </pre>
      <p>
        {docker
          ? 'Set these variables for the existing Compose project, then recreate its Flask backend service. Keep the existing project name and port settings.'
          : 'Set these variables in the same PowerShell session used to launch Flask. Restart the Flask process from that session.'}
      </p>
    </div>
  );
}

export function LlmConnectionCheck({
  connected,
  canOperate,
}: {
  connected: boolean;
  canOperate: boolean;
}) {
  const [config, setConfig] = useState<AiConfig>();
  const [refresh, setRefresh] = useState(0);
  const [statusError, setStatusError] = useState('');
  const [result, setResult] = useState<{ ok: boolean; detail: string; usage?: AiUsage | null }>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setConfig(undefined);
    setStatusError('');
    if (!connected) return;
    let current = true;
    void workspaceRequest<AiConfig>('/ai/config')
      .then((info) => {
        if (current) setConfig(info);
      })
      .catch((cause: unknown) => {
        if (current)
          setStatusError(
            cause instanceof Error ? cause.message : 'Could not read the Flask AI status.',
          );
      });
    return () => {
      current = false;
    };
  }, [connected, refresh]);

  async function testConnection() {
    setResult(undefined);
    setPending(true);
    try {
      const { mode, usage } = await workspaceRequest<{
        mode: AiConfig['mode'];
        usage: AiUsage | null;
      }>(connectionPath, 'POST', {});
      setResult({
        ok: true,
        detail:
          mode === 'simulated'
            ? 'The simulator returned the expected JSON.'
            : 'Connection verified. The model returned the expected JSON.',
        usage,
      });
    } catch (cause) {
      setResult({
        ok: false,
        detail: cause instanceof Error ? cause.message : 'The model connection check failed.',
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="ai-tooling-results">
      {connected ? (
        <p role="status">
          {!config
            ? statusError
              ? 'Flask AI status unavailable.'
              : 'Reading Flask configuration…'
            : config.mode === 'simulated'
              ? 'Simulated model replies are enabled.'
              : config.mode === 'disabled'
                ? 'Model replies are disabled on the Flask server.'
                : config.configured
                  ? 'Flask has a model and endpoint configured.'
                  : 'Flask needs a model ID and a valid base URL.'}
        </p>
      ) : (
        <p>
          <Link to="/settings?tab=engine">Connect the Flask backend</Link> to check its model.
        </p>
      )}
      <p>
        {config?.mode === 'simulated'
          ? 'The check runs one small JSON prompt through the offline simulator.'
          : 'The check sends one small JSON prompt to the configured model endpoint.'}{' '}
        Operators and admins can run it.
      </p>
      <div className="ai-tooling-actions">
        <ApiAction
          method="POST"
          path={connectionPath}
          description="Verifies the configured model can return JSON for a test prompt."
        >
          <button
            className="button primary"
            disabled={!connected || !canOperate || !config?.configured || pending}
            onClick={() => void testConnection()}
          >
            {pending
              ? 'Checking reply…'
              : config?.mode === 'simulated'
                ? 'Test simulated reply'
                : 'Test model connection'}
          </button>
        </ApiAction>
        <button
          className="button secondary"
          disabled={!connected || pending}
          onClick={() => {
            setResult(undefined);
            setRefresh((value) => value + 1);
          }}
        >
          Refresh configuration status
        </button>
      </div>
      {statusError && <p role="alert">{statusError}</p>}
      {result && <p role={result.ok ? 'status' : 'alert'}>{result.detail}</p>}
      <AiTokenUsage usage={result?.usage ?? null} />
    </div>
  );
}
