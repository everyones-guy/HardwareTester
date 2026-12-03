import type { Scenario } from './ScenarioLibrary';
export type DeviceKind = 'temperature' | 'valve' | 'relay' | 'pressure' | 'custom-sensor';
export interface MeasurementProfile {
  name: string;
  unit: string;
  min: number;
  max: number;
}
export type DeviceAdapter = 'simulation' | 'serial' | 'mqtt';
export type ConnectionSetup = keyof typeof connectionSetups;
export type Fault = 'none' | 'timeout' | 'out-of-range';
export interface ConnectionCheck {
  checkedAt: string;
  status: 'passed' | 'warning' | 'failed';
  detail: string;
  durationMs: number;
  value: number | null;
}
export interface Device {
  scenario?: Scenario | null;
  scenarioCursor?: number;
  scenarioOutput?: number;
  lastContactAt?: string | null;
  diagnostics?: ConnectionCheck[];
  adapter?: DeviceAdapter;
  setup?: ConnectionSetup;
  measurement?: MeasurementProfile;
  baudrate?: number;
  lastError?: string | null;
  safetyWarning?: string | null;
  id: string;
  name: string;
  kind: DeviceKind;
  protocol: 'MQTT' | 'Serial' | 'USB';
  endpoint: string;
  connected: boolean;
  fault: Fault;
  value: number;
  enabled: boolean;
}
export interface TestStep {
  name: string;
  status: 'pending' | 'passed' | 'failed';
  detail: string;
  observed?: number;
  startedAt?: string;
  durationMs?: number;
  expected?: { min?: number; max?: number; value?: number; tolerance?: number };
  finishedAt?: string;
}
export interface TestRun {
  audit?: import('./RunAudit').AuditRecord;
  baseline?: boolean;
  restoration?: string;
  planId?: string;
  configuration?: {
    device: Device;
    peripherals: import('./backend').Peripheral[];
    plan: {
      id: string;
      version: number;
      name: string;
      steps: (string | import('./backend').PlanStep)[];
      uiSource?: import('./backend').UiPlanSource;
    };
    workspaceRevision: number;
  };
  id: string;
  deviceId: string;
  deviceName: string;
  plan: string;
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'passed' | 'failed' | 'cancelled';
  steps: TestStep[];
  originalValue?: number;
  originalEnabled?: boolean;
}
export interface LogEntry {
  deviceId?: string | null;
  runId?: string | null;
  id: string;
  time: string;
  level: 'info' | 'error' | 'success';
  message: string;
}
export interface LabState {
  validationSuites?: import('./backend').ValidationSuite[];
  suiteRuns?: import('./backend').SuiteRun[];
  scenarios?: Scenario[];
  version: 1;
  devices: Device[];
  runs: TestRun[];
  logs: LogEntry[];
  revision?: number;
  archiveRevision?: number;
  peripherals?: import('./backend').Peripheral[];
  blueprints?: import('./backend').Blueprint[];
  testPlans?: import('./backend').SavedPlan[];
}
export const connectionSetups = {
  simulation: { label: 'Virtual device', adapter: 'simulation', readOnly: false },
  serial: { label: 'USB / RS-232 serial', adapter: 'serial', readOnly: false },
  mqtt: { label: 'MQTT device', adapter: 'mqtt', readOnly: false },
  'wifi-mqtt': { label: 'Wi-Fi device via MQTT', adapter: 'mqtt', readOnly: false },
  'ble-gateway': { label: 'Bluetooth LE via MQTT gateway', adapter: 'mqtt', readOnly: true },
  'obd-gateway': { label: 'OBD-II via MQTT gateway', adapter: 'mqtt', readOnly: true },
  'http-gateway': { label: 'HTTP / REST via MQTT gateway', adapter: 'mqtt', readOnly: true },
} as const satisfies Record<string, { label: string; adapter: DeviceAdapter; readOnly: boolean }>;

export const profiles: Record<
  DeviceKind,
  {
    name: string;
    protocol: Device['protocol'];
    endpoint: string;
    unit: string;
    max: number;
    initial: number;
    invalid: number;
    control: number | null;
  }
> = {
  temperature: {
    name: 'Temperature sensor',
    protocol: 'MQTT',
    endpoint: 'sim://mqtt/lab/temperature',
    unit: '°C',
    max: 50,
    initial: 24,
    invalid: 95,
    control: 30,
  },
  valve: {
    name: 'Proportional valve',
    protocol: 'Serial',
    endpoint: 'sim://serial/COM-DEMO',
    unit: '%',
    max: 100,
    initial: 0,
    invalid: 150,
    control: 75,
  },
  relay: {
    name: 'Relay controller',
    protocol: 'USB',
    endpoint: 'sim://usb/relay-01',
    unit: '',
    max: 1,
    initial: 0,
    invalid: 150,
    control: 1,
  },
  pressure: {
    name: 'Pressure gauge',
    protocol: 'MQTT',
    endpoint: 'sim://mqtt/lab/pressure',
    unit: ' kPa',
    max: 1000,
    initial: 350,
    invalid: 1200,
    control: null,
  },
  'custom-sensor': {
    name: 'Custom sensor',
    protocol: 'MQTT',
    endpoint: 'sim://mqtt/lab/custom-sensor',
    unit: '',
    max: 100,
    initial: 50,
    invalid: 110,
    control: null,
  },
};

export function validMeasurement(
  value: MeasurementProfile | undefined,
): value is MeasurementProfile {
  return (
    !!value &&
    typeof value.name === 'string' &&
    !!value.name.trim() &&
    value.name.trim().length <= 80 &&
    typeof value.unit === 'string' &&
    value.unit.trim().length <= 24 &&
    typeof value.min === 'number' &&
    typeof value.max === 'number' &&
    value.min >= -1e9 &&
    value.min < value.max &&
    value.max <= 1e9
  );
}

export function deviceProfile(device: Pick<Device, 'kind' | 'measurement'>) {
  const base = profiles[device.kind];
  const measurement = device.measurement;
  if (!measurement) return { ...base, min: 0 };
  const { name, unit, min, max } = measurement;
  const span = max - min;
  return {
    ...base,
    name,
    unit: unit ? ` ${unit}` : '',
    min,
    max,
    initial: min + span / 2,
    invalid: max + Math.max(1, span / 10),
  };
}
export const readOnlyDevice = (device: Device) =>
  profiles[device.kind].control === null ||
  Boolean(device.setup && connectionSetups[device.setup]?.readOnly);

export function planWritesOutput(plan: string, steps: import('./backend').PlanStep[] = []) {
  return (
    plan === 'control' ||
    steps.some(
      (step) => step.action === 'set' || step.action === 'ui_input' || step.action === 'ui_confirm',
    )
  );
}

export function allowsDevicePlan(
  device: Device,
  plan: string,
  steps: import('./backend').PlanStep[] = [],
) {
  return !readOnlyDevice(device) || !planWritesOutput(plan, steps);
}

export const uid = () => crypto.randomUUID();
export function createDevice(
  kind: DeviceKind,
  name = profiles[kind].name,
  setup?: ConnectionSetup,
  measurement?: MeasurementProfile,
): Device {
  if (kind === 'custom-sensor' && !validMeasurement(measurement)) {
    throw new Error('Define the custom sensor measurement before adding the device.');
  }
  const profile = deviceProfile({ kind, measurement });
  return {
    id: uid(),
    name,
    kind,
    ...(setup ? { setup } : {}),
    ...(measurement ? { measurement: { ...measurement } } : {}),
    protocol: profiles[kind].protocol,
    endpoint: profiles[kind].endpoint,
    connected: false,
    fault: 'none',
    value: profile.initial,
    enabled: false,
  };
}
export function initialState(): LabState {
  return {
    version: 1,
    devices: [
      createDevice('temperature', 'Ambient temperature'),
      createDevice('valve', 'Intake valve'),
      createDevice('relay', 'Pump relay'),
    ],
    runs: [],
    logs: [],
  };
}
export function logEntry(message: string, level: LogEntry['level'] = 'info'): LogEntry {
  return { id: uid(), time: new Date().toISOString(), level, message };
}
export function telemetry(device: Device, tick: number): number {
  if (device.fault === 'out-of-range') return deviceProfile(device).invalid;
  if (device.kind === 'temperature') return Math.round((24 + Math.sin(tick / 4) * 1.4) * 10) / 10;
  return device.value;
}
export const planNames = { smoke: 'Connection & health', control: 'Control response' } as const;
export type Plan = keyof typeof planNames;
export function createRun(device: Device, plan: Plan): TestRun {
  if (!allowsDevicePlan(device, plan))
    throw new Error('Choose a read-only plan for this device setup.');
  const names =
    plan === 'smoke'
      ? ['Connection handshake', 'Read telemetry', 'Validate operating range']
      : [
          'Connection handshake',
          'Send control command',
          'Verify response',
          'Restore initial state',
        ];
  return {
    id: uid(),
    deviceId: device.id,
    deviceName: device.name,
    plan: planNames[plan],
    planId: plan,
    configuration: {
      device: { ...device },
      peripherals: [],
      plan: { id: plan, version: 1, name: planNames[plan], steps: names },
      workspaceRevision: 0,
    },
    startedAt: new Date().toISOString(),
    status: 'running',
    originalValue: device.value,
    originalEnabled: device.enabled,
    steps: names.map((name) => ({ name, status: 'pending', detail: 'Waiting to execute' })),
  };
}
// Each check reads current state. A disconnect or fault during a run is observable.
export function evaluateStep(device: Device | undefined, name: string): TestStep {
  const fail = (detail: string): TestStep => ({ name, status: 'failed', detail });
  if (!device?.connected) return fail('Device disconnected. Connect the device and retry.');
  if (device.fault === 'timeout')
    return fail('Simulated transport timeout: no acknowledgement received.');
  const { min, max, unit } = deviceProfile(device);
  if (name === 'Validate operating range' || name === 'Verify response') {
    if (!Number.isFinite(device.value) || device.value < min || device.value > max)
      return fail(`Reading ${device.value}${unit} is outside expected range ${min}–${max}.`);
  }
  return {
    name,
    status: 'passed',
    detail:
      name === 'Connection handshake'
        ? `${device.protocol} simulator acknowledged connection.`
        : name === 'Read telemetry'
          ? `Received ${device.value}${unit}.`
          : name === 'Validate operating range'
            ? `Reading ${device.value}${unit} is within the operating range.`
            : name === 'Verify response'
              ? `Observed expected response: ${device.value}${unit}.`
              : name === 'Restore initial state'
                ? `Restored ${device.value}${unit}.`
                : 'Simulator acknowledged command.',
  };
}
export function controlValue(device: Device): number {
  const output = profiles[device.kind].control;
  if (output === null || readOnlyDevice(device))
    throw new Error('This device setup supports read-only telemetry.');
  return output;
}
export function finishRun(run: TestRun, cancelled = false): TestRun {
  return {
    ...run,
    finishedAt: new Date().toISOString(),
    status: cancelled
      ? 'cancelled'
      : run.steps.length > 0 && run.steps.every((s) => s.status === 'passed')
        ? 'passed'
        : 'failed',
  };
}
const key = 'hardware-tester.lab.v1';
export function saveState(state: LabState): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
export function loadState(): LabState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return initialState();
    const parsed: unknown = JSON.parse(raw);
    if (!isLabState(parsed)) return initialState();
    return {
      ...parsed,
      devices: parsed.devices.map((d) => {
        const interrupted = parsed.runs.find((r) => r.deviceId === d.id && r.status === 'running');
        return {
          ...d,
          connected: false,
          value: interrupted?.originalValue ?? d.value,
          enabled: interrupted?.originalEnabled ?? d.enabled,
        };
      }),
      runs: parsed.runs.map((r) => (r.status === 'running' ? finishRun(r, true) : r)),
    };
  } catch {
    return initialState();
  }
}
export function isLabState(input: unknown): input is LabState {
  if (!input || typeof input !== 'object') return false;
  const s = input as LabState;
  return (
    s.version === 1 &&
    Array.isArray(s.devices) &&
    s.devices.length <= 100 &&
    s.devices.every(
      (d) =>
        typeof d?.id === 'string' &&
        typeof d.name === 'string' &&
        d.name.length <= 100 &&
        Object.hasOwn(profiles, d.kind) &&
        (d.kind === 'custom-sensor'
          ? validMeasurement(d.measurement)
          : d.measurement === undefined) &&
        (d.setup === undefined ||
          (Object.hasOwn(connectionSetups, d.setup) &&
            (!d.adapter ||
              d.adapter === 'simulation' ||
              d.adapter === connectionSetups[d.setup].adapter))) &&
        ['MQTT', 'Serial', 'USB'].includes(d.protocol) &&
        typeof d.endpoint === 'string' &&
        typeof d.connected === 'boolean' &&
        ['none', 'timeout', 'out-of-range'].includes(d.fault) &&
        Number.isFinite(d.value) &&
        typeof d.enabled === 'boolean',
    ) &&
    new Set(s.devices.map((d) => d.id)).size === s.devices.length &&
    Array.isArray(s.runs) &&
    s.runs.every(
      (r) =>
        typeof r?.id === 'string' &&
        typeof r.deviceId === 'string' &&
        typeof r.deviceName === 'string' &&
        typeof r.plan === 'string' &&
        typeof r.startedAt === 'string' &&
        (r.baseline === undefined || typeof r.baseline === 'boolean') &&
        (r.originalValue === undefined || Number.isFinite(r.originalValue)) &&
        (r.originalEnabled === undefined || typeof r.originalEnabled === 'boolean') &&
        ['running', 'passed', 'failed', 'cancelled'].includes(r.status) &&
        Array.isArray(r.steps) &&
        r.steps.every(
          (step) =>
            typeof step?.name === 'string' &&
            typeof step.detail === 'string' &&
            ['pending', 'passed', 'failed'].includes(step.status),
        ),
    ) &&
    Array.isArray(s.logs) &&
    s.logs.every(
      (l) =>
        typeof l?.id === 'string' &&
        typeof l.time === 'string' &&
        typeof l.message === 'string' &&
        ['info', 'error', 'success'].includes(l.level),
    )
  );
}
