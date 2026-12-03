import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import ApiAction from './ApiAction';
import { type SavedPlan, type ServerResponse, type SuiteDraftSeed } from './backend';
import type { Scenario } from './ScenarioLibrary';
import { deviceProfile, type DeviceKind, type MeasurementProfile, profiles } from './simulator';

const planPath = '/test-plans';
type DraftPlan = Omit<SavedPlan, 'id' | 'version'>;

function createTestDraft(
  plan: Pick<DraftPlan, 'name' | 'kind'>,
  seed: number,
  min: number,
  max: number,
  profileName: string,
) {
  const mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  const sample = ((Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b) ^ (mixed >>> 7)) >>> 0) / 2 ** 32;
  const interior = max - min - 1;
  const cases = [
    {
      label: 'Typical reading',
      value:
        Number.isInteger(min) && Number.isInteger(max)
          ? min + (interior > 0 ? 1 + Math.floor(sample * interior) : Math.round(sample))
          : min + (max - min) * sample,
    },
    { label: 'Lower limit', value: min },
    { label: 'Upper limit', value: max },
    { label: 'Below range', value: min - 1 },
    { label: 'Above range', value: max + 1 },
  ].map((item) => ({
    ...item,
    expected: item.value >= min && item.value <= max ? 'pass' : 'fail',
  }));
  const savedPlan: DraftPlan = {
    ...plan,
    description: `Generated read-only range test for ${profileName}. Synthetic fixture seed ${seed}.`,
    steps: [
      { action: 'read', name: 'Read device telemetry', timeout: 2 },
      { action: 'assert_range', name: 'Check the operating range', min, max, timeout: 2 },
    ],
  };
  return { seed, plan: savedPlan, cases };
}

export default function TestDraft({
  initialKind,
  measurement,
  scenarios,
  canSave,
  busy,
  action,
  onUsePlan,
}: {
  initialKind: DeviceKind;
  measurement?: MeasurementProfile;
  scenarios: Scenario[];
  canSave: boolean;
  busy: boolean;
  action: (path: string, method?: string, data?: unknown) => Promise<ServerResponse | undefined>;
  onUsePlan?: (planId: string) => void;
}) {
  const [kind, setKind] = useState(initialKind);
  const profile = deviceProfile({
    kind,
    measurement: kind === initialKind ? measurement : undefined,
  });
  const [draft, setDraft] = useState<ReturnType<typeof createTestDraft>>();
  const [saved, setSaved] = useState<{ planId: string; draft: NonNullable<typeof draft> }>();
  const [scenarioId, setScenarioId] = useState('preset-healthy');
  const [expected, setExpected] = useState<SuiteDraftSeed['expected']>('passed');
  const [error, setError] = useState('');
  const savedId = saved?.draft === draft ? saved?.planId : undefined;
  const scenario = scenarios.find((item) => item.id === scenarioId);

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name')).trim();
    const min = Number(fields.get('min'));
    const max = Number(fields.get('max'));
    if (!name || min >= max) {
      setDraft(undefined);
      setError('Enter a plan name and an upper limit above the lower limit.');
      return;
    }
    setError('');
    setSaved(undefined);
    setDraft(createTestDraft({ name, kind }, Number(fields.get('seed')), min, max, profile.name));
  }

  async function save() {
    if (!draft || !canSave || savedId || busy) return;
    const response = await action(planPath, 'POST', draft.plan);
    if (response?.planId) setSaved({ planId: response.planId, draft });
  }

  function download() {
    if (!draft) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `hardware-tester-${draft.plan.kind}-seed-${draft.seed}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="panel settings-panel ai-tooling-panel">
      <h2>Create tests</h2>
      <p>
        Generate a read-only plan and sample readings. The same seed, profile, and limits reproduce
        the same fixtures.
      </p>
      <form onSubmit={generate} onChange={() => setDraft(undefined)}>
        <div className="ai-tooling-fields">
          <label>
            Device profile
            <select
              value={kind}
              disabled={!!onUsePlan}
              onChange={(event) => setKind(event.target.value as DeviceKind)}
            >
              {Object.entries(profiles).map(([id, profile]) => (
                <option key={id} value={id}>
                  {profile.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Plan name
            <input
              key={kind}
              name="name"
              maxLength={100}
              defaultValue={`${profile.name} range check`.slice(0, 100)}
              required
            />
          </label>
          <label>
            Lower limit
            <input
              key={`min-${kind}`}
              name="min"
              type="number"
              step="any"
              min={-1000000000}
              max={1000000000}
              defaultValue={profile.min}
              required
            />
          </label>
          <label>
            Upper limit
            <input
              key={`max-${kind}`}
              name="max"
              type="number"
              step="any"
              min={-1000000000}
              max={1000000000}
              defaultValue={profile.max}
              required
            />
          </label>
          <label>
            Fixture seed
            <input name="seed" type="number" min={0} max={4294967295} defaultValue={42} required />
          </label>
        </div>
        <div className="ai-tooling-actions">
          <button className="button primary">Generate test draft</button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {draft && (
        <div className="ai-tooling-results">
          <h3>{draft.plan.name}</h3>
          <p role="status">Generated two plan steps and {draft.cases.length} sample readings.</p>
          <ol>
            {draft.plan.steps.map((step) => (
              <li key={step.name}>
                {step.name}
                {step.action === 'assert_range' && ` (${step.min} to ${step.max})`}
              </li>
            ))}
          </ol>
          <table className="ai-tooling-fixtures">
            <caption>Synthetic fixture preview</caption>
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Reading</th>
                <th scope="col">Expected</th>
              </tr>
            </thead>
            <tbody>
              {draft.cases.map((item) => (
                <tr key={item.label}>
                  <th scope="row">{item.label}</th>
                  <td>{item.value}</td>
                  <td>{item.expected}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="ai-tooling-actions">
            <ApiAction
              method="POST"
              path={planPath}
              description="Saves the reviewed plan to the Flask workspace library."
            >
              <button
                className="button primary"
                disabled={!canSave || busy || !!savedId}
                onClick={() => void save()}
              >
                {savedId ? 'Plan saved' : 'Save to plan library'}
              </button>
            </ApiAction>
            <button className="button secondary" onClick={download}>
              Download draft and fixtures
            </button>
            {savedId && (
              <Link className="button secondary" to="/plans">
                Open plan library
              </Link>
            )}
            {savedId && onUsePlan && (
              <button className="button primary" onClick={() => onUsePlan(savedId)}>
                Use plan in Test bench
              </button>
            )}
          </div>
          {savedId && scenarios.length > 0 && (
            <div className="ai-tooling-results">
              <h3>Draft a validation suite</h3>
              <p>
                Choose a saved emulator scenario and its expected test outcome. You can add cases
                and recovery attempts in the suite editor.
              </p>
              <div className="ai-tooling-fields">
                <label>
                  Emulator scenario
                  <select
                    value={scenarioId}
                    onChange={(event) => setScenarioId(event.target.value)}
                  >
                    {!scenario && <option value="">Choose a scenario</option>}
                    {scenarios.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · v{item.version}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Expected test outcome
                  <select
                    value={expected}
                    onChange={(event) =>
                      setExpected(event.target.value as SuiteDraftSeed['expected'])
                    }
                  >
                    <option value="passed">Pass</option>
                    <option value="failed">Fail</option>
                  </select>
                </label>
              </div>
              {scenario && <p>{scenario.description}</p>}
              {scenario && canSave && (
                <Link
                  className="button primary"
                  to="/suites?tab=library"
                  state={{
                    suiteDraft: {
                      planId: savedId,
                      scenarioId: scenario.id,
                      expected,
                    } satisfies SuiteDraftSeed,
                  }}
                >
                  Review in suite editor
                </Link>
              )}
            </div>
          )}
          {!canSave && <p>Saving requires admin access in a connected Flask workspace.</p>}
        </div>
      )}
    </section>
  );
}
