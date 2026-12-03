const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const filename = path.resolve(__dirname, '../src/workbench/simulator.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const loaded = new Module(filename, module);
loaded._compile(compiled.outputText, filename);
const sim = loaded.exports;
const testMeasurement = { name: 'Axis position', unit: 'mm', min: -1.5, max: 2.5 };
const createProfileDevice = (kind) =>
  sim.createDevice(
    kind,
    undefined,
    undefined,
    kind === 'custom-sensor' ? testMeasurement : undefined,
  );
const store = new Map();
global.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
test('all profiles pass health checks when connected', () => {
  for (const kind of Object.keys(sim.profiles)) {
    const device = { ...createProfileDevice(kind), connected: true };
    const run = sim.createRun(device, 'smoke');
    run.steps = run.steps.map((step) => sim.evaluateStep(device, step.name));
    assert.equal(sim.finishRun(run).status, 'passed');
  }
});
test('pressure and gateway recipes allow telemetry while rejecting control plans', () => {
  const pressure = sim.createDevice('pressure', 'Gauge', 'serial');
  const gateway = sim.createDevice('relay', 'Telemetry relay', 'ble-gateway');
  assert.equal(pressure.value, 350);
  assert.equal(sim.telemetry({ ...pressure, fault: 'out-of-range' }, 0), 1200);
  assert.equal(sim.createRun(pressure, 'smoke').configuration.device.setup, 'serial');
  for (const device of [pressure, gateway]) {
    assert.throws(() => sim.createRun(device, 'control'), /read-only/);
    assert.equal(sim.allowsDevicePlan(device, 'custom', [{ action: 'set' }]), false);
    assert.equal(sim.allowsDevicePlan(device, 'custom', [{ action: 'read' }]), true);
  }
  assert.ok(sim.isLabState({ ...sim.initialState(), devices: [pressure, gateway] }));
});
test('transport timeout fails a check rather than producing a success', () => {
  const device = { ...sim.createDevice('temperature'), connected: true, fault: 'timeout' };
  assert.equal(sim.evaluateStep(device, 'Read telemetry').status, 'failed');
});
test('out-of-range telemetry fails validation for every profile', () => {
  for (const kind of Object.keys(sim.profiles)) {
    const device = { ...createProfileDevice(kind), connected: true, fault: 'out-of-range' };
    device.value = sim.telemetry(device, 1);
    assert.equal(sim.evaluateStep(device, 'Validate operating range').status, 'failed');
  }
});
test('disconnected and missing targets fail cleanly', () => {
  assert.equal(
    sim.evaluateStep(sim.createDevice('valve'), 'Connection handshake').status,
    'failed',
  );
  assert.equal(sim.evaluateStep(undefined, 'Read telemetry').status, 'failed');
});
test('control plans include verification and restoration', () => {
  const d = sim.createDevice('valve');
  const run = sim.createRun(d, 'control');
  assert.deepEqual(
    run.steps.map((s) => s.name),
    ['Connection handshake', 'Send control command', 'Verify response', 'Restore initial state'],
  );
  assert.equal(sim.controlValue(d), 75);
  assert.equal(sim.controlValue(sim.createDevice('relay')), 1);
  assert.equal(sim.controlValue(sim.createDevice('temperature')), 30);
});
test('failed checks propagate to run results; cancelled runs stay cancelled', () => {
  const run = sim.createRun(sim.createDevice('relay'), 'smoke');
  run.steps[0] = sim.evaluateStep(undefined, run.steps[0].name);
  assert.equal(sim.finishRun(run).status, 'failed');
  assert.equal(sim.finishRun(run, true).status, 'cancelled');
});
test('reload disconnects targets, cancels interrupted runs, and restores controls', () => {
  const lab = sim.initialState();
  const device = lab.devices[1];
  device.connected = true;
  device.value = 20;
  lab.runs = [sim.createRun(device, 'control')];
  device.value = 75;
  device.enabled = true;
  assert.equal(sim.saveState(lab), true);
  const restored = sim.loadState();
  assert.equal(restored.runs[0].status, 'cancelled');
  assert.equal(restored.devices[1].connected, false);
  assert.equal(restored.devices[1].value, 20);
  assert.equal(restored.devices[1].enabled, false);
});
test('corrupt and incompatible storage recover to a default workspace', () => {
  for (const raw of [
    'bad json',
    '{"version":8}',
    '{"version":1,"devices":[{}],"runs":[],"logs":[]}',
  ]) {
    store.set('hardware-tester.lab.v1', raw);
    assert.equal(sim.loadState().devices.length, 3);
  }
});
test('duplicate device IDs are rejected', () => {
  const lab = sim.initialState();
  lab.devices[1].id = lab.devices[0].id;
  assert.equal(sim.isLabState(lab), false);
});
test('incomplete runs cannot be marked passed', () => {
  const run = sim.createRun(sim.createDevice('relay'), 'smoke');
  assert.equal(sim.finishRun(run).status, 'failed');
});
test('blocked storage does not crash the simulator', () => {
  const original = global.localStorage;
  global.localStorage = {
    getItem() {
      throw Error('blocked');
    },
    setItem() {
      throw Error('blocked');
    },
  };
  assert.equal(sim.saveState(sim.initialState()), false);
  assert.equal(sim.loadState().devices.length, 3);
  global.localStorage = original;
});

const metricsFilename = path.resolve(__dirname, '../src/workbench/resultMetrics.ts');
const metricsCompiled = ts.transpileModule(fs.readFileSync(metricsFilename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const metricsModule = new Module(metricsFilename, module);
metricsModule._compile(metricsCompiled.outputText, metricsFilename);
const metrics = metricsModule.exports;
const complete = (device, plan = 'smoke') => {
  const run = sim.createRun(device, plan);
  run.steps = run.steps.map((s) => ({ ...s, status: 'passed', observed: 24 }));
  return sim.finishRun(run);
};
test('baselines replace only their device/plan reference without mutating measurements', () => {
  const state = sim.initialState();
  const old = complete(state.devices[0]);
  const otherPlan = { ...complete(state.devices[0], 'control'), baseline: true };
  const next = complete(state.devices[0]);
  state.runs = [{ ...old, baseline: true }, next, otherPlan];
  const marked = metrics.markBaseline(state, next.id, true);
  assert.equal(marked.runs[0].baseline, false);
  assert.equal(marked.runs[1].baseline, true);
  assert.equal(marked.runs[2].baseline, true);
  assert.equal(state.runs[0].baseline, true);
  assert.deepEqual(marked.runs[0].steps, old.steps);
  assert.throws(() =>
    metrics.markBaseline({ ...state, runs: [{ ...next, status: 'failed' }] }, next.id, true),
  );
});
test('comparison ignores telemetry and workspace revision but flags plan, faults, scenarios and outputs', () => {
  const a = complete(sim.initialState().devices[0]);
  const b = structuredClone(a);
  b.configuration.workspaceRevision = 100;
  b.configuration.device.value = 26;
  assert.deepEqual(metrics.configurationChanges(a, b), []);
  b.configuration.plan.version++;
  b.configuration.device.fault = 'timeout';
  b.configuration.device.scenarioCursor = 4;
  assert.deepEqual(metrics.configurationChanges(a, b), [
    'Plan version or steps',
    'Injected fault',
    'Scenario starting position',
  ]);
  const control = complete(sim.initialState().devices[1], 'control');
  const changed = { ...structuredClone(control), originalValue: 40 };
  assert.ok(metrics.configurationChanges(control, changed).includes('Initial output value'));
});
test('missing timestamps, readings, configuration and changed step identities are not fabricated', () => {
  const run = complete(sim.initialState().devices[0]);
  assert.equal(metrics.elapsedMs({ ...run, finishedAt: undefined }), undefined);
  assert.equal(metrics.elapsedMs({ ...run, finishedAt: 'invalid' }), undefined);
  assert.equal(metrics.numeric(0), true);
  assert.equal(metrics.numeric(undefined), false);
  assert.equal(metrics.matchingStep(run, { ...run, configuration: undefined }, 0), false);
  const renamed = structuredClone(run);
  renamed.steps[1].name = 'Different reading';
  assert.equal(metrics.matchingStep(run, renamed, 1), false);
  assert.deepEqual(metrics.expectedRange({ expected: { value: 0, tolerance: 0 } }), [0, 0]);
});
test('step matching distinguishes different actions even when labels are reused', () => {
  const a = complete(sim.initialState().devices[0]);
  a.configuration.plan.steps = [{ name: 'Check', action: 'read' }];
  a.steps[1].name = 'Check';
  const b = structuredClone(a);
  b.configuration.plan.steps[0].action = 'set';
  assert.equal(metrics.matchingStep(a, b, 1), false);
});

test('custom measurement profiles preserve units and signed decimal ranges', () => {
  const device = { ...createProfileDevice('custom-sensor'), connected: true, value: -0.4 };
  assert.equal(sim.deviceProfile(device).unit, ' mm');
  assert.equal(sim.evaluateStep(device, 'Validate operating range').status, 'passed');
  assert.equal(
    sim.evaluateStep({ ...device, value: -1.6 }, 'Validate operating range').status,
    'failed',
  );
  assert.equal(sim.allowsDevicePlan(device, 'control'), false);
  const run = complete(device);
  const otherUnits = structuredClone(run);
  otherUnits.configuration.device.measurement.unit = 'cm';
  assert.deepEqual(metrics.configurationChanges(run, otherUnits), ['Measurement profile']);
  assert.equal(metrics.matchingStep(run, otherUnits, 0), false);
  assert.ok(sim.isLabState({ ...sim.initialState(), devices: [device] }));
});

const evidenceFilename = path.resolve(__dirname, '../src/workbench/reportEvidence.ts');
const evidenceCompiled = ts.transpileModule(fs.readFileSync(evidenceFilename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const evidenceModule = new Module(evidenceFilename, module);
const importEvidenceDependency = evidenceModule.require.bind(evidenceModule);
evidenceModule.require = (id) =>
  id === './resultMetrics' ? metrics : importEvidenceDependency(id);
evidenceModule._compile(evidenceCompiled.outputText, evidenceFilename);
const { runEvidenceReport, suiteEvidenceReport } = evidenceModule.exports;

test('shareable reports retain expectations and evidence without raw connection or audit data', () => {
  const device = {
    ...sim.createDevice('relay'),
    adapter: 'mqtt',
    endpoint: 'mqtt://internal-bench/private-topic',
  };
  const run = complete(device);
  run.configuration.peripherals.push({ properties: { apiKey: 'private-secret' } });
  run.steps[0].detail = 'Diagnostic at internal-bench';
  run.steps[1].expected = { value: 0 };
  run.steps[1].observed = 0;
  run.audit = { redactionFixture: 'private-secret' };
  const baseline = { ...complete(device), baseline: true };
  const report = runEvidenceReport(run, [baseline]);
  assert.equal(report.run.configuration.adapter, 'mqtt');
  assert.equal(report.run.steps[1].observed, 0);
  assert.deepEqual(report.run.steps[1].expectedRange, [0, 0]);
  assert.equal(report.baseline.outcome, 'passed');
  assert.deepEqual(report.configurationChanges, ['Attached peripherals']);
  assert.doesNotMatch(JSON.stringify(report), /internal-bench|private-topic|private-secret/);

  run.configuration.device.scenario = {
    name: 'Captured signal',
    version: 1,
    frames: [{ behavior: 'reading', count: 1, value: 0, delayMs: 250, endpoint: 'private-topic' }],
  };
  const suite = suiteEvidenceReport({
    suite: { name: 'Demo validation', version: 2, kind: 'relay' },
    plan: { name: 'Connection & health', version: 1 },
    device,
    status: 'cancelled',
    cases: [
      {
        name: 'Recovery',
        scenario: { name: 'Timeout and recovery', version: 1 },
        expected: ['failed', 'passed'],
        attempts: [{ matched: false, run }],
      },
    ],
  });
  assert.equal(suite.cases[0].attempts[0].expected, 'failed');
  assert.equal(suite.cases[0].attempts[0].run.outcome, 'passed');
  assert.deepEqual(suite.cases[0].attempts[0].run.configuration.scenario.frames, [
    { behavior: 'reading', count: 1, value: 0, delayMs: 250 },
  ]);
  assert.deepEqual(suite.cases[0].attempts[1], { expected: 'passed', matched: null, run: null });
  assert.doesNotMatch(JSON.stringify(suite), /internal-bench|private-topic|private-secret/);
});
