import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ApiAction from './ApiAction';
import { workspaceRequest } from './backend';

const connectionPath = '/ai/connection-test';

export function LlmEnvironmentExample() {
  const [docker, setDocker] = useState(true);
  return (
    <div>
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
        <code>
          {docker
            ? 'LAB_AI_BASE_URL=http://host.docker.internal:11434/v1\nLAB_AI_MODEL=<model-id>\nLAB_AI_API_KEY='
            : "$env:LAB_AI_BASE_URL = 'http://127.0.0.1:11434/v1'\n$env:LAB_AI_MODEL = '<model-id>'\n$env:LAB_AI_API_KEY = ''"}
        </code>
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
  const [configured, setConfigured] = useState<boolean>();
  const [refresh, setRefresh] = useState(0);
  const [statusError, setStatusError] = useState('');
  const [result, setResult] = useState<{ ok: boolean; detail: string }>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setConfigured(undefined);
    setStatusError('');
    if (!connected) return;
    let current = true;
    void workspaceRequest<{ configured: boolean }>('/ai/config')
      .then((info) => {
        if (current) setConfigured(info.configured);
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
      await workspaceRequest<{ connected: boolean }>(connectionPath, 'POST', {});
      setResult({ ok: true, detail: 'Connection verified. The model returned the expected JSON.' });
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
          {configured === undefined
            ? statusError
              ? 'Flask AI status unavailable.'
              : 'Reading Flask configuration…'
            : configured
              ? 'Flask has a model and endpoint configured.'
              : 'Flask needs a model ID and a valid base URL.'}
        </p>
      ) : (
        <p>
          <Link to="/settings?tab=engine">Connect the Flask backend</Link> to check its model.
        </p>
      )}
      <p>
        The check sends one small JSON prompt to the configured model endpoint. Operators and admins
        can run it.
      </p>
      <div className="ai-tooling-actions">
        <ApiAction
          method="POST"
          path={connectionPath}
          description="Verifies the configured model can return JSON for a test prompt."
        >
          <button
            className="button primary"
            disabled={!connected || !canOperate || !configured || pending}
            onClick={() => void testConnection()}
          >
            {pending ? 'Checking connection…' : 'Test model connection'}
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
    </div>
  );
}
