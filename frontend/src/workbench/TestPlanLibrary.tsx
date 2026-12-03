import SavedPlanLibrary from './SavedPlanLibrary';
import DashboardTabs, { useDashboardTab } from './DashboardTabs';
import PlanStepRow from './PlanStepRow';
import './plan-library.css';
import { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { PlanStep, SavedPlan, ServerResponse } from './backend';
import { LabState, profiles } from './simulator';

const planTabs = [
  ['overview', 'Overview'],
  ['editor', 'Plan editor'],
  ['saved', 'Saved plans'],
] as const;

const blankStep = (): PlanStep => ({ name: 'Read telemetry', action: 'read', timeout: 2 });
const actions = {
  read: 'Read telemetry',
  set: 'Set output',
  assert_range: 'Check range',
  assert_equal: 'Check expected value',
  wait: 'Wait for response to settle',
};
function changeAction(action: keyof typeof actions, kind: SavedPlan['kind']): PlanStep {
  return {
    name: actions[action],
    action,
    ...(action === 'wait' ? { seconds: 1 } : { timeout: 2 }),
    ...(action === 'set'
      ? { value: 0 }
      : action === 'assert_equal'
        ? { value: 0, tolerance: 0 }
        : action === 'assert_range'
          ? { min: 0, max: profiles[kind].max }
          : {}),
  };
}

export default function TestPlanLibrary({
  lab,
  enabled,
  action,
}: {
  lab: LabState;
  enabled: boolean;
  action: (path: string, method?: string, data?: unknown) => Promise<ServerResponse | undefined>;
}) {
  const { tab, show } = useDashboardTab(planTabs);
  const [name, setName] = useState('My health check');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<SavedPlan['kind']>('temperature');
  const [steps, setSteps] = useState<PlanStep[]>([
    blankStep(),
    { name: 'Operating range', action: 'assert_range', min: 0, max: 50, timeout: 2 },
  ]);
  const [editing, setEditing] = useState<{ id: string; version: number }>();
  const [error, setError] = useState('');
  const [revealId, setRevealId] = useState('');
  const [revealVersion, setRevealVersion] = useState(0);
  const [editorFocus, setEditorFocus] = useState(0);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (editorFocus) editorHeading.current?.focus();
  }, [editorFocus]);
  function reveal(result: ServerResponse) {
    setRevealId(result.planId ?? editing?.id ?? '');
    setRevealVersion((n) => n + 1);
    reset();
  }
  const [expanded, setExpanded] = useState<Set<number>>(new Set([0]));
  const toggle = (i: number) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });
  const problems = steps.map((s) => {
    if (!s.name.trim()) return 'Give this step a name.';
    if (
      profiles[kind].control === null &&
      (s.action === 'set' || s.action === 'ui_input' || s.action === 'ui_confirm')
    )
      return 'This device profile supports read-only steps.';
    const valid = (n: number | undefined, min = -1e9, max = 1e9) =>
      n !== undefined && Number.isFinite(n) && n >= min && n <= max;
    if (s.action === 'wait')
      return valid(s.seconds, 0, 30) ? '' : 'Wait duration must be 0–30 seconds.';
    if (!valid(s.timeout ?? 2, 0.1, 10)) return 'Response timeout must be 0.1–10 seconds.';
    if ((s.action === 'set' || s.action === 'assert_equal') && !valid(s.value))
      return 'Enter a finite output or expected value.';
    if (
      s.action === 'set' &&
      (!valid(s.value, 0, profiles[kind].max) ||
        (kind === 'relay' && s.value !== 0 && s.value !== 1))
    )
      return 'Output is outside the device profile limits.';
    if (s.action === 'assert_equal' && !valid(s.tolerance ?? 0, 0, 1e6))
      return 'Tolerance must be 0–1,000,000.';
    if (s.action === 'assert_range' && (!valid(s.min) || !valid(s.max) || s.min! > s.max!))
      return 'Minimum must not exceed maximum; both must be finite numbers.';
    return '';
  });
  const update = (index: number, changes: Partial<PlanStep>) =>
    setSteps((previous) => previous.map((s, i) => (i === index ? { ...s, ...changes } : s)));
  function reset() {
    setExpanded(new Set([0]));
    setEditing(undefined);
    setName('My health check');
    setDescription('');
    setKind('temperature');
    setSteps([blankStep()]);
    setError('');
  }
  function load(p: SavedPlan, clone = false) {
    if (tab === 'saved') show('editor');
    setEditorFocus((n) => n + 1);
    setExpanded(new Set());
    setEditing(clone ? undefined : { id: p.id, version: p.version });
    setName(clone ? `${p.name.slice(0, 90)} copy` : p.name);
    setDescription(p.description);
    setKind(p.kind);
    setSteps(p.steps.map((s) => ({ ...s })));
    setError('');
  }
  function exportPlan(p: SavedPlan) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'test-plan.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">DEFINE SUCCESS</span>
          <h1>Test plan library</h1>
          <p>Build repeatable commands and assertions for your devices.</p>
        </div>
      </div>
      <DashboardTabs tabs={planTabs} selected={tab} label="Test plan sections" />
      {!enabled && (
        <p className="backend-warning">
          Plan changes use the Flask backend and require an idle bench.{' '}
          <NavLink to="/settings">Workspace settings</NavLink>
        </p>
      )}
      {error && (
        <p className="backend-warning" role="alert">
          {error}
        </p>
      )}
      <div className={tab === 'overview' ? 'plan-management-grid' : undefined}>
        <section
          className="panel settings-panel plan-library-panel dashboard-panel"
          aria-label="Test plan editor"
          hidden={tab === 'saved'}
        >
          <h2 ref={editorHeading} tabIndex={-1}>
            {editing ? 'Edit test plan' : 'New test plan'}
          </h2>
          <label>
            Plan name
            <input
              aria-label="Plan name"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Description
            <input
              aria-label="Plan description"
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label>
            Device profile
            <select
              aria-label="Plan device profile"
              value={kind}
              onChange={(e) => setKind(e.target.value as SavedPlan['kind'])}
            >
              {Object.entries(profiles).map(([id, profile]) => (
                <option key={id} value={id}>
                  {profile.name}
                </option>
              ))}
            </select>
          </label>
          <p>
            Every run starts with a connection check. Plans that set outputs automatically restore
            the original output after completion, failure, or cancellation.
          </p>
          <div className="plan-index-controls">
            <span>
              {steps.length} STEPS ·{' '}
              {steps
                .reduce((total, s) => total + (s.action === 'wait' ? (s.seconds ?? 0) : 0), 0)
                .toFixed(1)}
              s CONFIGURED WAITS
            </span>
            <button
              className="text-button"
              onClick={() => setExpanded(new Set(steps.map((_, i) => i)))}
            >
              Expand all
            </button>
            <button className="text-button" onClick={() => setExpanded(new Set())}>
              Collapse all
            </button>
          </div>
          {steps.map((s, i) => (
            <PlanStepRow
              key={i}
              step={s}
              index={i}
              open={expanded.has(i)}
              onToggle={() => toggle(i)}
              error={problems[i]}
            >
              <fieldset className="plan-step-editor" key={i}>
                <legend>Step {i + 1}</legend>
                <label>
                  Name
                  <input
                    aria-label={`Step ${i + 1} name`}
                    value={s.name}
                    maxLength={100}
                    onChange={(e) => update(i, { name: e.target.value })}
                  />
                </label>
                <label>
                  Action
                  <select
                    aria-label={`Step ${i + 1} action`}
                    value={s.action}
                    onChange={(e) =>
                      setSteps((previous) =>
                        previous.map((step, j) =>
                          j === i
                            ? changeAction(e.target.value as keyof typeof actions, kind)
                            : step,
                        ),
                      )
                    }
                  >
                    {Object.entries(actions).map(([id, label]) => (
                      <option
                        key={id}
                        value={id}
                        disabled={id === 'set' && profiles[kind].control === null}
                      >
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {s.action !== 'wait' && (
                  <label>
                    Response timeout (seconds)
                    <input
                      aria-label={`Step ${i + 1} timeout`}
                      type="number"
                      min="0.1"
                      max="10"
                      step="0.1"
                      value={s.timeout ?? 2}
                      onChange={(e) => update(i, { timeout: Number(e.target.value) })}
                    />
                  </label>
                )}
                {(s.action === 'set' || s.action === 'assert_equal') && (
                  <label>
                    {s.action === 'set' ? 'Output value' : 'Expected value'}
                    <input
                      aria-label={`Step ${i + 1} value`}
                      type="number"
                      step="any"
                      value={s.value ?? 0}
                      onChange={(e) => update(i, { value: Number(e.target.value) })}
                    />
                  </label>
                )}
                {s.action === 'assert_equal' && (
                  <label>
                    Tolerance
                    <input
                      aria-label={`Step ${i + 1} tolerance`}
                      type="number"
                      min="0"
                      step="any"
                      value={s.tolerance ?? 0}
                      onChange={(e) => update(i, { tolerance: Number(e.target.value) })}
                    />
                  </label>
                )}
                {s.action === 'assert_range' && (
                  <div className="inline">
                    <label>
                      Minimum
                      <input
                        aria-label={`Step ${i + 1} minimum`}
                        type="number"
                        step="any"
                        value={s.min ?? 0}
                        onChange={(e) => update(i, { min: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Maximum
                      <input
                        aria-label={`Step ${i + 1} maximum`}
                        type="number"
                        step="any"
                        value={s.max ?? 50}
                        onChange={(e) => update(i, { max: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                )}
                {s.action === 'wait' && (
                  <label>
                    Wait duration (seconds)
                    <input
                      aria-label={`Step ${i + 1} duration`}
                      type="number"
                      min="0"
                      max="30"
                      step="0.1"
                      value={s.seconds ?? 1}
                      onChange={(e) => update(i, { seconds: Number(e.target.value) })}
                    />
                  </label>
                )}
                <div className="inline">
                  <button
                    className="button secondary"
                    disabled={i === 0}
                    onClick={() => {
                      setSteps((previous) => {
                        const next = [...previous];
                        [next[i - 1], next[i]] = [next[i], next[i - 1]];
                        return next;
                      });
                      setExpanded(
                        (previous) =>
                          new Set(
                            [...previous].map((n) => (n === i ? i - 1 : n === i - 1 ? i : n)),
                          ),
                      );
                    }}
                  >
                    Move up
                  </button>
                  <button
                    className="button secondary danger"
                    disabled={steps.length === 1}
                    onClick={() => {
                      setSteps((previous) => previous.filter((_, j) => i !== j));
                      setExpanded(
                        (previous) =>
                          new Set(
                            [...previous].filter((n) => n !== i).map((n) => (n > i ? n - 1 : n)),
                          ),
                      );
                    }}
                  >
                    Remove step
                  </button>
                </div>
              </fieldset>
            </PlanStepRow>
          ))}
          <div className="plan-editor-actions">
            <button
              className="button secondary"
              disabled={steps.length >= 30}
              onClick={() => {
                setExpanded((previous) => new Set([...previous, steps.length]));
                setSteps((previous) => [...previous, blankStep()]);
              }}
            >
              Add step
            </button>
            <button
              className="button primary"
              disabled={!enabled || !name.trim() || problems.some(Boolean)}
              onClick={async () => {
                setError('');
                const result = await action(
                  editing ? `/test-plans/${editing.id}` : '/test-plans',
                  editing ? 'PUT' : 'POST',
                  { name, description, kind, steps, version: editing?.version },
                );
                if (result) reveal(result);
              }}
            >
              {editing ? 'Save changes' : 'Save test plan'}
            </button>
            <button className="button secondary" onClick={reset}>
              New plan
            </button>
          </div>
          <label>
            Import test plan JSON
            <input
              aria-label="Import test plan JSON"
              type="file"
              accept=".json,application/json"
              disabled={!enabled}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setError('');
                try {
                  if (file.size > 100000) throw new Error('Choose a JSON file under 100 KB.');
                  const input = JSON.parse(await file.text());
                  const result = await action('/test-plans', 'POST', input);
                  if (result) reveal(result);
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Invalid JSON.');
                }
                e.target.value = '';
              }}
            />
          </label>
        </section>
        <div className="dashboard-panel" hidden={tab === 'editor'}>
          <SavedPlanLibrary
            plans={lab.testPlans ?? []}
            enabled={enabled}
            revealId={revealId}
            revealVersion={revealVersion}
            onEdit={load}
            onExport={exportPlan}
            onDelete={(p) => {
              if (confirm(`Delete test plan ${p.name}? Previous results keep their saved plan.`))
                void action(`/test-plans/${p.id}`, 'DELETE', { version: p.version });
            }}
          />
        </div>
      </div>
    </>
  );
}
