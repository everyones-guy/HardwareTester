import type { SuiteRun } from './backend';
import { configurationChanges, elapsedMs, expectedRange, sameSeries } from './resultMetrics';
import type { TestRun } from './simulator';

function evidence(run: TestRun) {
  const config = run.configuration;
  const scenario = config?.device.scenario;
  return {
    plan: { name: run.plan, version: config?.plan.version ?? null },
    configuration: config
      ? {
          profile: config.device.kind,
          adapter: config.device.adapter ?? null,
          setup: config.device.setup,
          measurement: config.device.measurement,
          protocol: config.device.protocol,
          baudrate: config.device.adapter === 'serial' ? config.device.baudrate : undefined,
          fault: config.device.fault,
          scenario: scenario
            ? {
                name: scenario.name,
                version: scenario.version,
                startingCursor: config.device.scenarioCursor ?? 0,
                frames: scenario.frames.map(({ behavior, count, delayMs, value }) => ({
                  behavior,
                  count,
                  delayMs,
                  ...(behavior === 'reading' ? { value } : {}),
                })),
              }
            : null,
          planSteps: config.plan.steps.map((step) =>
            typeof step === 'string'
              ? step
              : {
                  name: step.name,
                  action: step.action,
                  min: step.min,
                  max: step.max,
                  value: step.value,
                  tolerance: step.tolerance,
                  timeout: step.timeout,
                  seconds: step.seconds,
                },
          ),
        }
      : null,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? null,
    elapsedMs: elapsedMs(run) ?? null,
    outcome: run.status,
    restoration: run.restoration ?? null,
    steps: run.steps.map((step) => ({
      name: step.name,
      outcome: step.status,
      expectedRange: expectedRange(step) ?? null,
      observed: step.observed ?? null,
      durationMs: step.durationMs ?? null,
    })),
  };
}

export function runEvidenceReport(run: TestRun, history: TestRun[]) {
  const baseline = history.find((candidate) => candidate.baseline && sameSeries(candidate, run));
  return {
    format: 'hardware-tester-run-evidence',
    version: 1,
    run: evidence(run),
    baseline: baseline && baseline.id !== run.id ? evidence(baseline) : null,
    configurationChanges:
      baseline && baseline.id !== run.id ? configurationChanges(run, baseline) : [],
    isBaseline: run.baseline === true,
  };
}

export function suiteEvidenceReport(report: SuiteRun) {
  return {
    format: 'hardware-tester-suite-evidence',
    version: 1,
    name: report.suite.name,
    suiteVersion: report.suite.version,
    profile: report.suite.kind,
    plan: { name: report.plan.name, version: report.plan.version },
    startedAt: report.startedAt,
    finishedAt: report.finishedAt ?? null,
    outcome: report.status,
    restoration: report.restoration ?? null,
    cases: report.cases.map((item) => ({
      name: item.name,
      scenario: { name: item.scenario.name, version: item.scenario.version },
      attempts: item.expected.map((expected, index) => {
        const attempt = item.attempts[index];
        return {
          expected,
          matched: attempt?.matched ?? null,
          run: attempt ? evidence(attempt.run) : null,
        };
      }),
    })),
  };
}

export function downloadJson(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
