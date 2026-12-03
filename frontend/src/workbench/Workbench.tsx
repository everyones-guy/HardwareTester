import ValidationSuites from './ValidationSuites';
import TestBench from './TestBench';
import WorkspaceBackup from './WorkspaceBackup';
import ScenarioLibrary, { ScenarioControls } from './ScenarioLibrary';
import RunReport from './RunReport';
import ResultAnalysis from './ResultAnalysis';
import { markBaseline } from './resultMetrics';
import EventLog from './EventLog';
import ConnectionDiagnostics from './ConnectionDiagnostics';
import UserManagement from './UserDirectory';
import PiInventories from './PiInventories';
import AiTooling from './AiTooling';
import DashboardTabs, { useDashboardTab } from './DashboardTabs';
import HardwarePreferences, { readHardwarePreferences } from './HardwarePreferences';
import FirmwareLibrary from './FirmwareLibrary';
import UiCatalog from './UiCatalog';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import {
  FiActivity,
  FiArrowUpRight,
  FiBox,
  FiCheck,
  FiChevronRight,
  FiCpu,
  FiDownload,
  FiGrid,
  FiLink,
  FiPlay,
  FiPlus,
  FiRadio,
  FiRefreshCw,
  FiSearch,
  FiServer,
  FiTool,
  FiTerminal,
  FiTrash2,
  FiUpload,
  FiX,
} from 'react-icons/fi';
import {
  controlValue,
  createDevice,
  createRun,
  Device,
  DeviceKind,
  evaluateStep,
  Fault,
  finishRun,
  initialState,
  LabState,
  loadState,
  logEntry,
  Plan,
  planNames,
  profiles,
  saveState,
  telemetry,
  TestRun,
} from './simulator';
import './workbench.css';
import BlueprintLibrary from './BlueprintLibrary';
import TestPlanLibrary from './TestPlanLibrary';
import { authRequest, Session, SignIn } from './Accounts';
import BuildInfo from './BuildInfo';
import { labRequest, savedBackendMode, ServerResponse } from './backend';

const overviewTabs = [
  ['overview', 'Overview'],
  ['bench', 'Bench'],
  ['activity', 'Activity'],
] as const;
const deviceTabs = [
  ['overview', 'Overview'],
  ['devices', 'Devices'],
  ['inspector', 'Inspector'],
] as const;
const benchTabs = [
  ['overview', 'Overview'],
  ['run', 'Run a test'],
  ['activity', 'Activity'],
  ['device', 'Device'],
] as const;
const resultTabs = [
  ['overview', 'Overview'],
  ['history', 'Run history'],
  ['analysis', 'Analysis'],
  ['report', 'Run report'],
] as const;
const settingsTabs = [
  ['overview', 'All settings'],
  ['account', 'Account'],
  ['engine', 'Engine'],
  ['hardware', 'Hardware'],
  ['data', 'Workspace data'],
  ['about', 'About'],
] as const;

function download(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const reading = (device: Device) =>
  device.kind === 'relay'
    ? device.value
      ? 'ON'
      : 'OFF'
    : `${device.value}${profiles[device.kind].unit}`;
function Status({ value }: { value: string }) {
  return (
    <span className={`status status-${value.toLowerCase()}`}>
      <i />
      {value}
    </span>
  );
}

export default function Workbench() {
  const navigate = useNavigate();
  const { tab: overviewTab } = useDashboardTab(overviewTabs);
  const { tab: deviceTab } = useDashboardTab(deviceTabs);
  const { tab: benchTab } = useDashboardTab(benchTabs);
  const { tab: resultTab } = useDashboardTab(resultTabs);
  const { tab: settingsTab } = useDashboardTab(settingsTabs);
  const [logRun, setLogRun] = useState('');
  const [lab, setLab] = useState<LabState>(() =>
    savedBackendMode() ? { version: 1, devices: [], runs: [], logs: [] } : loadState(),
  );
  const [serverMode, setServerMode] = useState(savedBackendMode);
  const [session, setSession] = useState<Session>();
  const [authError, setAuthError] = useState('');
  async function refreshSession() {
    try {
      setSession(await authRequest('/session'));
      setAuthError('');
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Authentication unavailable.');
    }
  }
  useEffect(() => {
    void refreshSession();
    const timer = setInterval(refreshSession, 3000);
    window.addEventListener('ht-auth-changed', refreshSession);
    return () => {
      clearInterval(timer);
      window.removeEventListener('ht-auth-changed', refreshSession);
    };
  }, []);
  const canOperate =
    !serverMode ||
    session?.enabled === false ||
    session?.user?.role === 'operator' ||
    session?.user?.role === 'admin';
  const canAdmin = !serverMode || session?.enabled === false || session?.user?.role === 'admin';

  const serverRef = useRef(serverMode);
  serverRef.current = serverMode;
  const [serverError, setServerError] = useState('');
  const [serverReady, setServerReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const revisionRef = useRef(-1);
  const [hardwareAllowed, setHardwareAllowed] = useState(false);
  const [apiToken, setApiToken] = useState(
    () => sessionStorage.getItem('hardware-tester.api-token') ?? '',
  );
  const [adapter, setAdapter] = useState<'simulation' | 'serial' | 'mqtt'>('simulation');
  const [endpoint, setEndpoint] = useState('');
  const [selected, setSelected] = useState(() => lab.devices[0]?.id ?? '');
  const [notice, setNotice] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [modal, setModal] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<DeviceKind>('temperature');
  const [plan, setPlan] = useState<string>('smoke');
  const [query, setQuery] = useState('');
  const [viewRun, setViewRun] = useState('');
  const [suiteInspection, setSuiteInspection] = useState<TestRun>();
  const labRef = useRef(lab);
  labRef.current = lab;
  const activeRef = useRef<{ id: string; index: number; original: Device } | null>(null);
  const tickRef = useRef(0);
  const device = lab.devices.find((d) => d.id === selected);
  const activeRun = lab.runs.find((r) => r.status === 'running');
  const connected = lab.devices.filter((d) => d.connected).length;
  const finished = lab.runs.filter((r) => r.status === 'passed' || r.status === 'failed');
  const passed = finished.filter((r) => r.status === 'passed').length;
  const currentRun =
    lab.runs.find((r) => r.id === viewRun) ??
    (suiteInspection?.id === viewRun ? suiteInspection : undefined) ??
    lab.runs[0];
  useEffect(() => {
    if (
      plan !== 'smoke' &&
      plan !== 'control' &&
      (!serverMode || !lab.testPlans?.some((p) => p.id === plan && p.kind === device?.kind))
    )
      setPlan('smoke');
  }, [plan, serverMode, lab.testPlans, device?.kind]);

  const update = (fn: (state: LabState) => LabState) =>
    setLab((previous) => {
      const next = fn(previous);
      labRef.current = next;
      return next;
    });
  const announce = (message: string) => setNotice(message);
  const record = (
    state: LabState,
    message: string,
    level: 'info' | 'error' | 'success' = 'info',
    deviceId?: string,
    runId?: string,
  ) => ({
    ...state,
    logs: [{ ...logEntry(message, level), deviceId, runId }, ...state.logs].slice(0, 250),
  });

  function acceptServer(result: ServerResponse) {
    if ((result.state.revision ?? 0) < revisionRef.current) return;
    revisionRef.current = result.state.revision ?? 0;
    setLab(result.state);
    labRef.current = result.state;
    setSelected((previous) =>
      result.state.devices.some((d) => d.id === previous)
        ? previous
        : (result.state.devices[0]?.id ?? ''),
    );
    if (result.capabilities) setHardwareAllowed(result.capabilities.hardware);
    setServerReady(true);
    setServerError('');
  }
  async function serverAction(path: string, method = 'POST', data: unknown = {}) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await labRequest(path, method, data);
      acceptServer(result);
      return result;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Backend request failed.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function chooseEngine(useServer: boolean) {
    if (activeRun || busyRef.current) return;
    if (useServer && session?.enabled && !session.user) {
      setServerMode(true);
      return;
    }
    if (useServer) {
      revisionRef.current = -1;
      try {
        const result = await labRequest();
        acceptServer(result);
      } catch (error) {
        setNotice(
          `Could not switch to Flask: ${
            error instanceof Error ? error.message : 'Backend unavailable.'
          }`,
        );
        return;
      }
    } else {
      const next = loadState();
      setLab(next);
      setSelected(next.devices[0]?.id ?? '');
      setServerReady(false);
    }
    setViewRun('');
    setServerMode(useServer);
    serverRef.current = useServer;
    setServerError('');
    setStorageError(false);
    try {
      localStorage.setItem('hardware-tester.engine', useServer ? 'server' : 'browser');
    } catch {
      /* Engine still works without storage. */
    }
  }
  useEffect(() => {
    if (!serverMode || !session || (session.enabled && !session.user)) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await labRequest();
        if (!stopped) acceptServer(result);
      } catch (error) {
        if (!stopped) {
          setServerReady(false);
          setServerError(error instanceof Error ? error.message : 'Backend unavailable.');
        }
      }
      if (!stopped) timer = setTimeout(poll, 1000);
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [serverMode, session?.enabled, session?.user?.id]);
  useEffect(() => {
    if (!serverMode) setStorageError(!saveState(lab));
  }, [lab, serverMode]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (serverRef.current) return;
      tickRef.current++;
      setLab((previous) => {
        const next = {
          ...previous,
          devices: previous.devices.map((d) =>
            d.connected &&
            d.fault !== 'timeout' &&
            !(activeRef.current?.original.id === d.id && activeRef.current.index > 1)
              ? { ...d, value: telemetry(d, tickRef.current) }
              : d,
          ),
        };
        labRef.current = next;
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => {
      if (serverRef.current) return;
      const active = activeRef.current;
      if (!active) return;
      const state = labRef.current;
      const run = state.runs.find((r) => r.id === active.id);
      if (!run || run.status !== 'running') {
        activeRef.current = null;
        return;
      }
      let target = state.devices.find((d) => d.id === run.deviceId);
      const stepName = run.steps[active.index].name;
      const isCommand = stepName === 'Send control command';
      const isRestore = stepName === 'Restore initial state';
      if (target && target.connected && target.fault !== 'timeout' && (isCommand || isRestore)) {
        target = {
          ...target,
          value: isRestore
            ? active.original.value
            : target.fault === 'out-of-range'
              ? telemetry(target, 0)
              : controlValue(target),
          enabled: isRestore ? active.original.enabled : true,
        };
      }
      if (target && target.fault === 'out-of-range')
        target = { ...target, value: telemetry(target, 0) };
      const result = {
        ...evaluateStep(target, stepName),
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: 0,
        observed: target?.connected && target.fault !== 'timeout' ? target?.value : undefined,
        expected:
          stepName === 'Validate operating range'
            ? {
                min: 0,
                max: target?.kind === 'temperature' ? 50 : target?.kind === 'valve' ? 100 : 1,
              }
            : stepName === 'Verify response' && target
              ? { value: controlValue(target), tolerance: 0 }
              : stepName === 'Restore initial state'
                ? { value: active.original.value, tolerance: 0 }
                : undefined,
      };
      let nextRun: TestRun = {
        ...run,
        steps: run.steps.map((s, i) => (i === active.index ? result : s)),
      };
      // A control response must match the command, as well as satisfy its operating range.
      if (
        stepName === 'Verify response' &&
        result.status === 'passed' &&
        target &&
        target.value !== controlValue(target)
      ) {
        nextRun.steps[active.index] = {
          ...result,
          status: 'failed',
          detail: `Expected ${controlValue(target)}, received ${target.value}.`,
        };
      }
      active.index++;
      const done = active.index === run.steps.length;
      if (done) {
        nextRun = {
          ...finishRun(nextRun),
          restoration: run.plan === planNames.control ? 'restored' : 'not-needed',
        };
        activeRef.current = null;
        if (target && run.plan === planNames.control)
          target = { ...target, value: active.original.value, enabled: active.original.enabled };
      }
      const resolvedTarget = target;
      update((previous) =>
        record(
          {
            ...previous,
            devices: previous.devices.map((d) =>
              d.id === run.deviceId && resolvedTarget ? resolvedTarget : d,
            ),
            runs: previous.runs.map((r) => (r.id === run.id ? nextRun : r)),
          },
          `${run.deviceName} · ${stepName}: ${nextRun.steps[active.index - 1].detail}`,
          nextRun.steps[active.index - 1].status === 'failed' ? 'error' : 'success',
          run.deviceId,
          run.id,
        ),
      );
      if (done) announce(`${run.deviceName}: ${nextRun.status}.`);
    }, 750);
    return () => clearInterval(timer);
  }, []);

  function diagnose() {
    if (!device || !canOperate || busy || activeRun) return;
    if (serverMode) {
      void serverAction(`/devices/${device.id}/diagnostics`);
      return;
    }
    const checkedAt = new Date().toISOString();
    const response = device.connected && device.fault !== 'timeout';
    const value = response ? telemetry(device, tickRef.current) : null;
    const maximum = device.kind === 'temperature' ? 50 : device.kind === 'valve' ? 100 : 1;
    const status = !response
      ? ('failed' as const)
      : value! >= 0 && value! <= maximum
        ? ('passed' as const)
        : ('warning' as const);
    const detail = !device.connected
      ? 'Device disconnected. Connect the device and retry.'
      : !response
        ? 'Simulated transport timeout: no acknowledgement received.'
        : status === 'warning'
          ? `Transport responded, but reading ${value} is outside expected range 0–${maximum}.`
          : `Received ${value}; within expected range 0–${maximum}.`;
    update((state) =>
      record(
        {
          ...state,
          devices: state.devices.map((d) =>
            d.id === device.id
              ? {
                  ...d,
                  value: value ?? d.value,
                  lastError: response ? null : detail,
                  lastContactAt: response ? checkedAt : d.lastContactAt,
                  diagnostics: [
                    { checkedAt, status, detail, durationMs: 0, value },
                    ...(d.diagnostics ?? []),
                  ].slice(0, 5),
                }
              : d,
          ),
        },
        `${device.name}: connection check ${status}: ${detail}`,
        status === 'passed' ? 'success' : 'error',
        device.id,
      ),
    );
  }
  function connect(id: string) {
    if (serverMode) {
      void serverAction(`/devices/${id}/connection`, 'POST', {
        connected: !lab.devices.find((d) => d.id === id)?.connected,
      });
      return;
    }
    update((state) => {
      const target = state.devices.find((d) => d.id === id)!;
      const next = !target.connected;
      return record(
        {
          ...state,
          devices: state.devices.map((d) => (d.id === id ? { ...d, connected: next } : d)),
        },
        `${target.name} ${next ? 'connected to' : 'disconnected from'} ${target.endpoint}.`,
        next ? 'success' : 'info',
        target.id,
      );
    });
  }
  function connectAll() {
    if (serverMode) {
      void serverAction('/connect-bench');
      return;
    }
    update((state) =>
      record(
        { ...state, devices: state.devices.map((d) => ({ ...d, connected: true })) },
        `Connected ${state.devices.length} virtual devices.`,
        'success',
      ),
    );
    announce('Simulation bench connected. Select a device to run a test.');
  }
  function setFault(fault: Fault) {
    if (!device) return;
    if (serverMode) {
      void serverAction(`/devices/${selected}/fault`, 'POST', { fault });
      return;
    }
    update((state) =>
      record(
        {
          ...state,
          devices: state.devices.map((d) =>
            d.id === selected
              ? {
                  ...d,
                  fault,
                  value:
                    fault === 'out-of-range'
                      ? telemetry({ ...d, fault }, 0)
                      : fault === 'none'
                        ? d.kind === 'temperature'
                          ? 24
                          : 0
                        : d.value,
                }
              : d,
          ),
        },
        `${device.name}: ${fault === 'none' ? 'fault cleared' : `injected ${fault} fault`}.`,
        fault === 'none' ? 'info' : 'error',
        device.id,
      ),
    );
  }
  function command(value: number) {
    if (!device?.connected || activeRun) return;
    if (serverMode) {
      void serverAction(`/devices/${selected}/command`, 'POST', { value });
      return;
    }
    if (device.fault === 'timeout') {
      update((s) => record(s, `${device.name}: command timed out.`, 'error', device.id));
      announce('Command timed out. Clear the injected fault to retry.');
      return;
    }
    update((state) =>
      record(
        {
          ...state,
          devices: state.devices.map((d) =>
            d.id === selected
              ? {
                  ...d,
                  value: d.fault === 'out-of-range' ? telemetry(d, 0) : value,
                  enabled: value > 0,
                }
              : d,
          ),
        },
        `${device.name}: sent ${value}${profiles[device.kind].unit} command.`,
        'success',
        device.id,
      ),
    );
  }
  async function start(target = device, chosenPlan = plan, releaseSha256?: string) {
    if (!target?.connected || activeRef.current || activeRun || !canOperate || busy) return;
    setSelected(target.id);
    setPlan(chosenPlan);
    if (serverMode) {
      const r = await serverAction('/runs', 'POST', {
        deviceId: target.id,
        plan: chosenPlan,
        releaseSha256,
      });
      if (r?.runId) setViewRun(r.runId);
      return r?.runId;
    }
    const run = createRun(target, chosenPlan as Plan);
    activeRef.current = { id: run.id, index: 0, original: { ...target } };
    setViewRun(run.id);
    update((state) =>
      record(
        { ...state, runs: [run, ...state.runs].slice(0, 100) },
        `Started ${run.plan} on ${target.name}.`,
        'info',
        target.id,
        run.id,
      ),
    );
    return run.id;
  }
  function cancel() {
    if (serverMode) {
      void serverAction('/runs/cancel');
      return;
    }
    const active = activeRef.current;
    if (!active) return;
    activeRef.current = null;
    update((state) =>
      record(
        {
          ...state,
          devices: state.devices.map((d) =>
            d.id === active.original.id
              ? { ...d, value: active.original.value, enabled: active.original.enabled }
              : d,
          ),
          runs: state.runs.map((r) =>
            r.id === active.id
              ? {
                  ...finishRun(r, true),
                  restoration: r.plan === planNames.control ? 'restored' : 'not-needed',
                }
              : r,
          ),
        },
        'Run cancelled. Original control state restored.',
        'info',
        active.original.id,
        active.id,
      ),
    );
    announce('Test cancelled.');
  }
  function openAddDevice() {
    const defaults = readHardwarePreferences();
    setKind(defaults.profile);
    setAdapter(serverMode && hardwareAllowed ? defaults.adapter : 'simulation');
    setEndpoint('');
    setModal(true);
  }

  async function addDevice(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || lab.devices.length >= 100) return;
    if (serverMode) {
      const result = await serverAction('/devices', 'POST', {
        kind,
        name: name.trim(),
        adapter,
        endpoint,
      });
      if (result?.deviceId) {
        setSelected(result.deviceId);
        setModal(false);
        setName('');
        setEndpoint('');
      }
      return;
    }
    const next = createDevice(kind, name.trim());
    update((state) =>
      record(
        { ...state, devices: [...state.devices, next] },
        `Added ${next.name} (${next.protocol} simulator).`,
      ),
    );
    setSelected(next.id);
    setModal(false);
    setName('');
    announce(`${next.name} added. Connect it to begin.`);
  }
  function removeDevice() {
    if (!device || activeRun) return;
    if (serverMode) {
      void serverAction(`/devices/${selected}`, 'DELETE');
      return;
    }
    const remaining = lab.devices.filter((d) => d.id !== selected);
    update((state) => record({ ...state, devices: remaining }, `Removed ${device.name}.`));
    setSelected(remaining[0]?.id ?? '');
  }
  const deviceCards = (filter = false) => (
    <div className="device-grid">
      {lab.devices
        .filter(
          (d) =>
            !filter ||
            d.name.toLowerCase().includes(query.toLowerCase()) ||
            d.protocol.toLowerCase().includes(query.toLowerCase()),
        )
        .map((d) => (
          <button
            className={`device-card ${selected === d.id ? 'selected' : ''}`}
            key={d.id}
            onClick={() => setSelected(d.id)}
          >
            <div className="device-card-top">
              <span className={`device-icon ${d.kind}`}>
                <FiCpu />
              </span>
              <Status
                value={
                  d.connected
                    ? d.lastError
                      ? 'fault'
                      : d.fault === 'none'
                        ? 'connected'
                        : 'fault'
                    : 'offline'
                }
              />
            </div>
            <strong>{d.name}</strong>
            <span className="muted">{profiles[d.kind].name}</span>
            <div className="device-reading">
              {d.connected ? (d.lastError || d.fault === 'timeout' ? '—' : reading(d)) : '—'}
              <span>
                {d.protocol}
                <FiChevronRight />
              </span>
            </div>
          </button>
        ))}
      {!lab.devices.length && (
        <div className="empty">Your bench is empty. Add a virtual device to start.</div>
      )}
      {filter &&
        lab.devices.length > 0 &&
        !lab.devices.some(
          (d) =>
            d.name.toLowerCase().includes(query.toLowerCase()) ||
            d.protocol.toLowerCase().includes(query.toLowerCase()),
        ) && <div className="empty">No devices match your search.</div>}
    </div>
  );
  const inspector = (
    <section className="panel inspector">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">DEVICE INSPECTOR</span>
          <h2>{device?.name ?? 'Select a device'}</h2>
        </div>
        <FiCpu />
      </div>
      {device ? (
        <>
          <div className="inspect-reading">
            <span>
              {device.connected && !device.lastError && device.fault !== 'timeout'
                ? reading(device)
                : '—'}
            </span>
            <Status
              value={
                device.connected
                  ? device.lastError
                    ? 'fault'
                    : device.fault === 'none'
                      ? 'connected'
                      : 'fault'
                  : 'offline'
              }
            />
          </div>
          <dl>
            <div>
              <dt>Transport</dt>
              <dd>
                {device.protocol} ·{' '}
                {device.adapter && device.adapter !== 'simulation' ? 'hardware' : 'emulated'}
              </dd>
            </div>
            <div>
              <dt>Endpoint</dt>
              <dd className="mono">{device.endpoint}</dd>
            </div>
            <div>
              <dt>Update interval</dt>
              <dd>1,000 ms</dd>
            </div>
          </dl>
          <button
            disabled={!canOperate || busy || (serverMode && !serverReady)}
            className={`button ${device.connected ? 'secondary' : 'primary'} full`}
            onClick={() => connect(device.id)}
          >
            <FiLink />
            {device.connected ? 'Disconnect device' : 'Connect device'}
          </button>
          <ScenarioControls
            key={device.id}
            device={device}
            lab={lab}
            enabled={canOperate && serverMode && serverReady && !busy && !activeRun}
            serverMode={serverMode}
            action={serverAction}
          />
          <ConnectionDiagnostics
            device={device}
            disabled={!canOperate || busy || !!activeRun || (serverMode && !serverReady)}
            onCheck={diagnose}
          />
          {(device.safetyWarning || device.lastError) && (
            <p className="helper danger" style={{ padding: 19 }} role="alert">
              {device.safetyWarning || device.lastError}
            </p>
          )}
          <div className="inspector-section">
            <label htmlFor="fault">Fault injection</label>
            <select
              id="fault"
              disabled={
                !canOperate ||
                busy ||
                (device.adapter !== undefined && device.adapter !== 'simulation') ||
                !!device.scenario
              }
              value={device.fault}
              onChange={(e) => setFault(e.target.value as Fault)}
            >
              <option value="none">Healthy · no fault</option>
              <option value="timeout">Transport timeout</option>
              <option value="out-of-range">Out-of-range reading</option>
            </select>
            <p className="helper">
              {device.scenario
                ? 'Clear the scenario before injecting a manual fault.'
                : 'Introduce a failure to verify that your tests catch it.'}
            </p>
          </div>
          {device.kind !== 'temperature' && (
            <div className="inspector-section">
              <label>{device.kind === 'valve' ? 'Valve position' : 'Relay output'}</label>
              {device.kind === 'valve' ? (
                <input
                  aria-label="Valve position"
                  type="range"
                  min="0"
                  max="100"
                  value={Math.min(device.value, 100)}
                  disabled={
                    !canOperate ||
                    !device.connected ||
                    !!activeRun ||
                    busy ||
                    (serverMode && !serverReady)
                  }
                  onChange={(e) => command(Number(e.target.value))}
                />
              ) : (
                <button
                  className="button secondary full"
                  disabled={
                    !canOperate ||
                    !device.connected ||
                    !!activeRun ||
                    busy ||
                    (serverMode && !serverReady)
                  }
                  onClick={() => command(device.value ? 0 : 1)}
                >
                  {device.value ? 'Switch OFF' : 'Switch ON'}
                </button>
              )}
            </div>
          )}
          <button
            className="text-button danger"
            disabled={!canAdmin || !!activeRun || busy}
            onClick={removeDevice}
          >
            <FiTrash2 /> Remove device
          </button>
        </>
      ) : (
        <p className="empty">Choose a device from your bench to view telemetry and controls.</p>
      )}
    </section>
  );
  const runner = (
    <TestBench
      lab={lab}
      device={device}
      selected={selected}
      plan={plan}
      run={currentRun}
      activeRun={activeRun}
      serverMode={serverMode}
      serverReady={serverReady}
      hardwareAllowed={hardwareAllowed}
      busy={busy}
      canOperate={canOperate}
      onSelect={setSelected}
      onPlan={setPlan}
      onConnect={() => device && connect(device.id)}
      onStart={(releaseSha256) => start(device, plan, releaseSha256)}
      onCancel={cancel}
      action={serverAction}
      onExport={(run) => download('hardware-tester-run.json', run)}
      onResults={(run) => {
        setViewRun(run.id);
        navigate('/results');
      }}
    />
  );
  const logPanel = (full = false) => (
    <EventLog
      key={full ? logRun : 'preview'}
      lab={lab}
      full={full}
      selectedRun={logRun}
      onExport={(logs) => download('hardware-tester-logs.json', logs)}
    />
  );
  const history = (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">RUN HISTORY</span>
          <h2>Results you can inspect</h2>
        </div>
        <button
          className="button secondary"
          disabled={!lab.runs.length || !!activeRun}
          onClick={() =>
            download('hardware-tester-results.json', {
              version: 1,
              mode: serverMode ? 'server' : 'simulation',
              exportedAt: new Date().toISOString(),
              runs: lab.runs,
            })
          }
        >
          <FiDownload /> Export results
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Device / plan</th>
              <th>Started</th>
              <th>Checks passed</th>
              <th>Result</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lab.runs.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.deviceName}</strong>
                  <span className="table-sub">
                    {r.plan}
                    {r.baseline ? ' · BASELINE' : ''}
                  </span>
                </td>
                <td>{new Date(r.startedAt).toLocaleString()}</td>
                <td>
                  {r.steps.filter((s) => s.status === 'passed').length} / {r.steps.length}
                </td>
                <td>
                  <Status value={r.status} />
                </td>
                <td>
                  <button className="text-button" onClick={() => setViewRun(r.id)}>
                    Inspect <FiArrowUpRight />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!lab.runs.length && (
          <p className="empty">No results yet. Run a test to build your history.</p>
        )}
      </div>
    </section>
  );

  if (serverMode && (!session || (session.enabled && !session.user)))
    return (
      <main className="workbench auth-screen">
        <h1>HardwareTester</h1>
        <SignIn
          session={session}
          error={authError}
          onSession={(s) => {
            revisionRef.current = -1;
            setSession(s);
          }}
        />
        <button className="button secondary" onClick={() => void refreshSession()}>
          Retry connection
        </button>
        <button className="button secondary" onClick={() => void chooseEngine(false)}>
          Use private browser simulator
        </button>
        <BuildInfo />
      </main>
    );
  return (
    <div className="workbench">
      <aside className="lab-sidebar">
        <NavLink to="/overview" className="brand">
          <span>
            <FiCpu />
          </span>
          <div>
            Hardware<span>TESTER / LAB</span>
          </div>
        </NavLink>
        <div className="sidebar-label">WORKSPACE</div>
        <nav>
          {[
            ['/overview', 'Overview', FiGrid],
            ['/devices', 'Devices', FiCpu],
            ['/pi', 'Raspberry Pi', FiServer],
            ['/firmware', 'Firmware', FiUpload],
            ['/ui-see', 'UISee', FiGrid],
            ['/blueprints', 'Blueprints', FiBox],
            ['/plans', 'Plan library', FiCheck],
            ['/scenarios', 'Emulator scenarios', FiRadio],
            ['/tests', 'Test bench', FiPlay],
            ['/suites', 'Validation suites', FiCheck],
            ['/results', 'Results', FiActivity],
            ['/logs', 'Activity log', FiTerminal],
            ['/ai-tooling', 'AI Tooling', FiTool],
          ].map(([to, label, Icon]) => {
            const Component = Icon as typeof FiGrid;
            return (
              <NavLink key={String(to)} to={String(to)} aria-label={String(label)}>
                <Component />
                <span>{String(label)}</span>
                {to === '/devices' && <small>{lab.devices.length}</small>}
              </NavLink>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="simulation-note">
            <FiRadio />
            <strong>{serverMode ? 'Connected workspace' : 'Simulation workspace'}</strong>
            <p>
              {serverMode ? (
                'Server-managed devices and test flows.'
              ) : (
                <>
                  Virtual devices. Real test flows.
                  <br />
                  No physical hardware required.
                </>
              )}
            </p>
            <span>
              <i />
              {serverMode
                ? serverReady
                  ? 'Flask engine connected'
                  : 'Flask unavailable'
                : 'Local engine available'}
            </span>
          </div>
          <NavLink to="/settings" aria-label="Workspace settings" className="sidebar-settings">
            <FiBox />
            <span>Workspace settings</span>
          </NavLink>
        </div>
      </aside>
      <div className="lab-main">
        <header className="lab-topbar">
          <div>
            <span className="breadcrumb">Workspace</span>
            <FiChevronRight />
            <strong>Development lab</strong>
          </div>
          <div className="inline">
            <span className="mode-pill">
              <FiRadio />{' '}
              {serverMode
                ? lab.devices.some((d) => d.adapter && d.adapter !== 'simulation')
                  ? 'HARDWARE LAB'
                  : 'SERVER SIMULATION'
                : 'SIMULATION'}
            </span>
            <span className="avatar">HT</span>
          </div>
        </header>
        <main className="lab-content">
          {serverError && (
            <div className="backend-warning" role="alert">
              Backend unavailable: {serverError} Commands are disabled until reconnection.
            </div>
          )}
          {busy && (
            <div className="backend-busy" role="status">
              Waiting for backend acknowledgement…
            </div>
          )}
          <Routes>
            <Route path="/" element={<Navigate to="/overview" replace />} />
            <Route
              path="/overview"
              element={
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">YOUR HARDWARE, UNDER CONTROL</span>
                      <h1>Good things start on the bench.</h1>
                      <p>Connect, experiment, and validate. All in one workspace.</p>
                    </div>
                    <button
                      className="button primary"
                      disabled={!canAdmin || lab.devices.length >= 100}
                      onClick={openAddDevice}
                    >
                      <FiPlus /> Add device
                    </button>
                  </div>
                  <DashboardTabs
                    tabs={overviewTabs}
                    selected={overviewTab}
                    label="Overview sections"
                  />
                  <div className="stats dashboard-panel" hidden={overviewTab !== 'overview'}>
                    <div>
                      <span>
                        <FiCpu /> Devices on bench
                      </span>
                      <strong>
                        {lab.devices.length}
                        <small>virtual devices</small>
                      </strong>
                    </div>
                    <div>
                      <span>
                        <FiLink /> Active connections
                      </span>
                      <strong>
                        {connected}
                        <small>of {lab.devices.length} connected</small>
                      </strong>
                    </div>
                    <div>
                      <span>
                        <FiCheck /> Test pass rate
                      </span>
                      <strong>
                        {finished.length ? `${Math.round((passed / finished.length) * 100)}%` : '—'}
                        <small>
                          {finished.length
                            ? `${passed} of ${finished.length} completed runs`
                            : 'Run your first test'}
                        </small>
                      </strong>
                    </div>
                    <div>
                      <span>
                        <FiActivity /> Tests executed
                      </span>
                      <strong>
                        {lab.runs.length}
                        <small>{activeRun ? '1 test in progress' : 'Ready for the next run'}</small>
                      </strong>
                    </div>
                  </div>
                  <div className="bench-banner dashboard-panel" hidden={overviewTab === 'activity'}>
                    <span className="banner-icon">
                      <FiRadio />
                    </span>
                    <div>
                      <strong>A complete lab. Without the cables.</strong>
                      <p>Your MQTT sensor, serial valve, and USB relay are ready to emulate.</p>
                    </div>
                    <button
                      className="button secondary"
                      disabled={
                        !canOperate ||
                        busy ||
                        (serverMode && !serverReady) ||
                        !lab.devices.length ||
                        connected === lab.devices.length
                      }
                      onClick={connectAll}
                    >
                      {connected === lab.devices.length && lab.devices.length ? (
                        <>
                          <FiCheck /> Bench connected
                        </>
                      ) : (
                        <>
                          <FiLink /> Connect bench
                        </>
                      )}
                    </button>
                  </div>
                  <div
                    className="workspace-grid dashboard-panel"
                    hidden={overviewTab === 'activity'}
                  >
                    <div>
                      <div className="section-heading">
                        <h2>
                          Device bench <span>{lab.devices.length}</span>
                        </h2>
                        <NavLink to="/devices">
                          Manage devices <FiArrowUpRight />
                        </NavLink>
                      </div>
                      {deviceCards()}
                      {runner}
                    </div>
                    {inspector}
                  </div>
                  <div className="dashboard-panel" hidden={overviewTab === 'bench'}>
                    {logPanel()}
                  </div>
                </>
              }
            />
            <Route
              path="/devices"
              element={
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">VIRTUAL HARDWARE</span>
                      <h1>Device bench</h1>
                      <p>Explore simulated transports and control device behavior.</p>
                    </div>
                    <button
                      className="button primary"
                      disabled={!canAdmin || lab.devices.length >= 100}
                      onClick={openAddDevice}
                    >
                      <FiPlus /> Add device
                    </button>
                  </div>
                  <DashboardTabs
                    tabs={deviceTabs}
                    selected={deviceTab}
                    label="Device bench sections"
                  />
                  <div className="toolbar dashboard-panel" hidden={deviceTab === 'inspector'}>
                    <label className="search">
                      <FiSearch />
                      <input
                        aria-label="Search devices"
                        placeholder="Search by name or transport…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <button
                      className="button secondary"
                      disabled={
                        !canOperate || busy || (serverMode && !serverReady) || !lab.devices.length
                      }
                      onClick={connectAll}
                    >
                      <FiLink /> Connect all
                    </button>
                  </div>
                  <div className={deviceTab === 'overview' ? 'workspace-grid' : undefined}>
                    <div className="dashboard-panel" hidden={deviceTab === 'inspector'}>
                      {deviceCards(true)}
                    </div>
                    <div className="dashboard-panel" hidden={deviceTab === 'devices'}>
                      {deviceTab === 'inspector' && (
                        <label className="dashboard-selection">
                          Device to inspect
                          <select
                            value={selected}
                            onChange={(event) => setSelected(event.target.value)}
                          >
                            {!lab.devices.length && <option value="">No devices available</option>}
                            {lab.devices.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {inspector}
                    </div>
                  </div>
                </>
              }
            />
            <Route
              path="/pi"
              element={
                <PiInventories
                  serverMode={serverMode}
                  serverReady={serverReady}
                  canAdmin={canAdmin}
                  canOperate={canOperate}
                />
              }
            />
            <Route
              path="/firmware"
              element={
                <FirmwareLibrary
                  serverMode={serverMode}
                  serverReady={serverReady}
                  canAdmin={canAdmin}
                  canOperate={canOperate}
                />
              }
            />
            <Route
              path="/ui-see"
              element={
                <UiCatalog
                  serverMode={serverMode}
                  serverReady={serverReady}
                  canAdmin={canAdmin}
                  canOperate={canOperate}
                  benchBusy={busy || !!activeRun}
                  devices={lab.devices}
                  serverAction={serverAction}
                  start={start}
                />
              }
            />
            <Route
              path="/tests"
              element={
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">EXECUTE & OBSERVE</span>
                      <h1>Test bench</h1>
                      <p>
                        Connect your device, set up the sequence, and watch each check report back.
                      </p>
                    </div>
                  </div>
                  <DashboardTabs tabs={benchTabs} selected={benchTab} label="Test bench sections" />
                  <div className={benchTab === 'overview' ? 'workspace-grid' : undefined}>
                    <div className="dashboard-panel" hidden={benchTab === 'device'}>
                      <div className="dashboard-panel" hidden={benchTab === 'activity'}>
                        {runner}
                      </div>
                      <div className="dashboard-panel" hidden={benchTab === 'run'}>
                        {logPanel()}
                      </div>
                    </div>
                    <div
                      className="dashboard-panel"
                      hidden={benchTab !== 'overview' && benchTab !== 'device'}
                    >
                      {inspector}
                    </div>
                  </div>
                </>
              }
            />
            <Route
              path="/suites"
              element={
                <ValidationSuites
                  lab={lab}
                  serverMode={serverMode}
                  enabled={canOperate && serverMode && serverReady && !busy}
                  canAdmin={canAdmin}
                  action={serverAction}
                  onReport={(run) => {
                    setSuiteInspection(run);
                    setViewRun(run.id);
                    navigate('/results');
                  }}
                />
              }
            />
            <Route
              path="/results"
              element={
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">VALIDATION RECORD</span>
                      <h1>Test results</h1>
                      <p>
                        Compare recorded checks, track changes, and keep a known-good reference.
                      </p>
                    </div>
                  </div>
                  <DashboardTabs tabs={resultTabs} selected={resultTab} label="Results sections" />
                  <div
                    className="dashboard-panel"
                    hidden={resultTab === 'analysis' || resultTab === 'report'}
                  >
                    {history}
                  </div>
                  {(resultTab === 'analysis' || resultTab === 'report') && currentRun && (
                    <label className="dashboard-selection">
                      Result to inspect
                      <select
                        value={currentRun.id}
                        onChange={(event) => setViewRun(event.target.value)}
                      >
                        {[
                          ...lab.runs,
                          ...(!lab.runs.some((run) => run.id === currentRun.id)
                            ? [currentRun]
                            : []),
                        ].map((run) => (
                          <option key={run.id} value={run.id}>
                            {run.deviceName} · {run.plan} ·{' '}
                            {new Date(run.startedAt).toLocaleString()}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {(resultTab === 'analysis' || resultTab === 'report') && !currentRun && (
                    <p>Run a test to see its results here.</p>
                  )}
                  <div
                    className="dashboard-panel"
                    hidden={resultTab !== 'overview' && resultTab !== 'analysis'}
                  >
                    {currentRun && (
                      <ResultAnalysis
                        key={currentRun.id}
                        run={currentRun}
                        lab={lab}
                        canMark={
                          canOperate &&
                          !busy &&
                          !activeRun &&
                          !lab.suiteRuns?.some((r) => r.status === 'running') &&
                          (!serverMode || serverReady)
                        }
                        onInspect={setViewRun}
                        onBaseline={(run, enabled) => {
                          if (serverMode)
                            void serverAction(`/runs/${run.id}/baseline`, 'POST', { enabled });
                          else {
                            update((state) =>
                              record(
                                markBaseline(state, run.id, enabled),
                                `${enabled ? 'Marked' : 'Cleared'} baseline for ${
                                  run.deviceName
                                }: ${run.plan}.`,
                                'info',
                                run.deviceId,
                                run.id,
                              ),
                            );
                            announce(enabled ? 'Known-good baseline saved.' : 'Baseline cleared.');
                          }
                        }}
                      />
                    )}
                  </div>
                  <div
                    className="dashboard-panel"
                    hidden={resultTab !== 'overview' && resultTab !== 'report'}
                  >
                    {currentRun && (
                      <RunReport
                        run={currentRun}
                        lab={lab}
                        enabled={canOperate && !busy && !activeRun && (!serverMode || serverReady)}
                        onExport={() => download('hardware-tester-run.json', currentRun)}
                        onLogs={() => {
                          setLogRun(currentRun.id);
                          navigate('/logs');
                        }}
                        onRerun={(target, id) => start(target, id)}
                      />
                    )}
                  </div>
                </>
              }
            />
            <Route
              path="/scenarios"
              element={
                <ScenarioLibrary
                  lab={lab}
                  enabled={canAdmin && serverMode && serverReady && !busy && !activeRun}
                  serverMode={serverMode}
                  action={serverAction}
                />
              }
            />
            <Route
              path="/plans"
              element={
                <TestPlanLibrary
                  lab={lab}
                  enabled={canAdmin && serverMode && serverReady && !busy && !activeRun}
                  action={serverAction}
                />
              }
            />
            <Route
              path="/blueprints"
              element={
                <BlueprintLibrary
                  lab={lab}
                  enabled={canAdmin && serverMode && serverReady && !busy && !activeRun}
                  action={serverAction}
                />
              }
            />
            <Route
              path="/logs"
              element={
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">TRANSPORT & TEST EVENTS</span>
                      <h1>Activity log</h1>
                      <p>The latest 250 events from your simulation workspace.</p>
                    </div>
                  </div>
                  {logPanel(true)}
                </>
              }
            />
            <Route
              path="/ai-tooling"
              element={
                <AiTooling
                  lab={lab}
                  connected={serverMode && serverReady}
                  canOperate={canOperate}
                  canAdmin={canAdmin}
                  busy={busy}
                  action={serverAction}
                  canPrepareBaseline={canOperate && (!serverMode || serverReady)}
                  onBaseline={(target) => {
                    if (target.adapter && target.adapter !== 'simulation' && !hardwareAllowed) {
                      announce('This workspace has hardware adapters disabled.');
                      return;
                    }
                    setSelected(target.id);
                    setPlan('smoke');
                    navigate('/tests');
                  }}
                  onCompare={(run) => {
                    setViewRun(run.id);
                    navigate('/results?tab=analysis');
                  }}
                />
              }
            />
            <Route
              path="/settings"
              element={
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">WORKSPACE</span>
                      <h1>Lab settings</h1>
                      <p>A self-contained environment for developing your hardware test flows.</p>
                    </div>
                  </div>
                  <DashboardTabs
                    tabs={settingsTabs}
                    selected={settingsTab}
                    label="Lab settings sections"
                  />
                  <section
                    className="panel settings-panel dashboard-panel"
                    hidden={settingsTab === 'hardware'}
                  >
                    <div
                      className="dashboard-panel"
                      hidden={settingsTab !== 'overview' && settingsTab !== 'account'}
                    >
                      <h2>Account and permissions</h2>
                      {session?.enabled ? (
                        session.user ? (
                          <>
                            <p>
                              Signed in as <strong>{session.user.username}</strong> ·{' '}
                              {session.user.role}
                            </p>
                            <button
                              className="button secondary"
                              onClick={async () => {
                                try {
                                  await authRequest('/logout', 'POST', {});
                                  if (serverMode)
                                    setLab({ version: 1, devices: [], runs: [], logs: [] });
                                  revisionRef.current = -1;
                                  await refreshSession();
                                } catch (e) {
                                  announce(e instanceof Error ? e.message : 'Sign out failed.');
                                }
                              }}
                            >
                              Sign out
                            </button>
                          </>
                        ) : (
                          <SignIn session={session} onSession={setSession} />
                        )
                      ) : (
                        <p>
                          Local development mode: account enforcement is disabled on this backend.
                        </p>
                      )}
                    </div>
                    <div
                      className="dashboard-panel"
                      hidden={settingsTab !== 'overview' && settingsTab !== 'engine'}
                    >
                      <h2>Execution engine</h2>
                      <p>
                        Browser mode keeps a private local bench. Flask mode uses shared SQLite
                        state and continues tests when you close or reload a tab. Each workspace is
                        separate.
                      </p>
                      <label>
                        Backend API token (optional)
                        <input
                          type="password"
                          value={apiToken}
                          onChange={(e) => {
                            setApiToken(e.target.value);
                            sessionStorage.setItem('hardware-tester.api-token', e.target.value);
                          }}
                          autoComplete="off"
                        />
                      </label>
                      <p>
                        <NavLink to="/ai-tooling?tool=walkthroughs&guide=llm">
                          LLM connections and tokens walkthrough
                        </NavLink>
                      </p>
                      <div className="inline" style={{ marginTop: 16 }}>
                        <button
                          className="button secondary"
                          disabled={serverMode || !!activeRun || busy}
                          onClick={() => chooseEngine(true)}
                        >
                          Connect Flask backend
                        </button>
                        <button
                          className="button secondary"
                          disabled={!serverMode || !!activeRun || busy}
                          onClick={() => chooseEngine(false)}
                        >
                          Use browser simulator
                        </button>
                        <Status
                          value={serverMode ? (serverReady ? 'connected' : 'offline') : 'offline'}
                        />
                      </div>
                      <h2>Simulation engine</h2>
                      <p>
                        Simulated MQTT, Serial, and USB devices run in the selected engine. Real
                        serial and MQTT adapters are available in Flask mode when the backend
                        explicitly enables hardware.
                      </p>
                      <dl>
                        <div>
                          <dt>Persistence</dt>
                          <dd>
                            {serverMode
                              ? 'Device configurations, runs, and logs are stored in SQLite on the server.'
                              : 'Device configurations and the last 100 test runs stay in this browser.'}
                          </dd>
                        </div>
                        <div>
                          <dt>Reconnect behavior</dt>
                          <dd>
                            {serverMode
                              ? 'Tests survive tab reloads. Server restarts cancel interrupted tests and disconnect transports.'
                              : 'Devices disconnect on reload; interrupted tests are marked cancelled.'}
                          </dd>
                        </div>
                        <div>
                          <dt>Fault profiles</dt>
                          <dd>Transport timeout and out-of-range telemetry.</dd>
                        </div>
                      </dl>
                    </div>
                    <div
                      className="dashboard-panel"
                      hidden={settingsTab !== 'overview' && settingsTab !== 'data'}
                    >
                      <h2>Workspace data</h2>
                      <p>
                        {serverMode
                          ? 'Use Backup & restore below to save a portable archive before resetting. '
                          : 'Export a browser snapshot before resetting. '}
                        Reset removes devices, peripherals, history, and logs. Saved server
                        libraries remain.
                      </p>
                      <div className="inline">
                        {!serverMode && (
                          <button
                            className="button secondary"
                            onClick={() => download('hardware-tester-workspace.json', lab)}
                          >
                            <FiDownload /> Export browser snapshot
                          </button>
                        )}
                        <button
                          className="button secondary danger"
                          disabled={!canAdmin || !!activeRun}
                          onClick={() => {
                            if (
                              window.confirm(
                                'Reset the selected workspace? This removes devices, test history, and logs for this workspace.',
                              )
                            ) {
                              if (serverMode) {
                                void serverAction('/reset');
                                return;
                              }
                              const next = initialState();
                              update(() => next);
                              setSelected(next.devices[0].id);
                              setViewRun('');
                              announce('Workspace reset.');
                            }
                          }}
                        >
                          <FiRefreshCw /> Reset workspace
                        </button>
                      </div>
                    </div>
                    <div
                      className="dashboard-panel"
                      hidden={settingsTab !== 'overview' && settingsTab !== 'about'}
                    >
                      <h2>Existing dashboards</h2>
                      <p>
                        The original dashboards are retained for reference. Their older API contract
                        is separate from this workbench backend and still needs migration.
                      </p>
                      <a className="text-button" href="/legacy/emulator">
                        Open original dashboards <FiArrowUpRight />
                      </a>
                    </div>
                  </section>
                  <div
                    className="dashboard-panel"
                    hidden={settingsTab !== 'overview' && settingsTab !== 'hardware'}
                  >
                    <HardwarePreferences />
                  </div>
                  <div
                    className="dashboard-panel"
                    hidden={settingsTab !== 'overview' && settingsTab !== 'data'}
                  >
                    <WorkspaceBackup
                      serverMode={serverMode}
                      canAdmin={canAdmin}
                      enabled={
                        serverReady &&
                        !busy &&
                        !activeRun &&
                        !lab.suiteRuns?.some((r) => r.status === 'running')
                      }
                      revision={lab.archiveRevision ?? lab.revision ?? 0}
                      action={serverAction}
                    />
                  </div>
                  <div
                    className="dashboard-panel"
                    hidden={settingsTab !== 'overview' && settingsTab !== 'about'}
                  >
                    <BuildInfo />
                  </div>
                  <div
                    className="dashboard-panel"
                    hidden={settingsTab !== 'overview' && settingsTab !== 'account'}
                  >
                    {session?.user?.role === 'admin' && (
                      <UserManagement
                        currentUserId={session.user.id}
                        onChange={() => void refreshSession()}
                      />
                    )}
                  </div>
                </>
              }
            />
            <Route
              path="*"
              element={
                <div className="empty">
                  <h1>Page not found</h1>
                  <NavLink to="/overview">Return to the workbench</NavLink>
                </div>
              }
            />
          </Routes>
          <footer className="lab-footer">
            <span>
              HARDWARE TESTER <b>/</b> Development workspace
            </span>
            <span>
              <i />{' '}
              {lab.devices.some((d) => d.adapter && d.adapter !== 'simulation')
                ? 'Real hardware adapters configured'
                : 'All connections are simulated'}
            </span>
          </footer>
        </main>
      </div>
      {storageError && (
        <div className="storage-warning" role="alert">
          Browser storage is unavailable. Export results before closing this page.
        </div>
      )}
      {notice && (
        <div className="lab-toast" role="status">
          <FiCheck />
          {notice}
          <button aria-label="Dismiss notification" onClick={() => setNotice('')}>
            <FiX />
          </button>
        </div>
      )}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(false)}>
          <section
            className="lab-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setModal(false);
              if (e.key === 'Tab') {
                const items = Array.from(
                  e.currentTarget.querySelectorAll<HTMLElement>('button,input,select'),
                );
                const first = items[0],
                  last = items[items.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault();
                  last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
          >
            <div className="panel-heading">
              <div>
                <span className="eyebrow">EXPAND YOUR BENCH</span>
                <h2 id="add-title">{serverMode ? 'Add a device' : 'Add a virtual device'}</h2>
              </div>
              <button
                className="icon-button"
                aria-label="Close dialog"
                onClick={() => setModal(false)}
              >
                <FiX />
              </button>
            </div>
            <form onSubmit={addDevice}>
              <label>
                Device name
                <input
                  autoFocus
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Outlet temperature"
                />
              </label>
              {serverMode && (
                <>
                  <label>
                    Transport adapter
                    <select
                      value={adapter}
                      onChange={(e) => setAdapter(e.target.value as typeof adapter)}
                    >
                      <option value="simulation">Simulation · no physical hardware</option>
                      <option value="serial" disabled={!hardwareAllowed}>
                        Real serial · JSON protocol
                      </option>
                      <option value="mqtt" disabled={!hardwareAllowed}>
                        Real MQTT · JSON protocol
                      </option>
                    </select>
                  </label>
                  {adapter !== 'simulation' && (
                    <label>
                      Connection endpoint
                      <input
                        required
                        value={endpoint}
                        onChange={(e) => setEndpoint(e.target.value)}
                        placeholder={
                          adapter === 'serial'
                            ? 'COM3 or /dev/ttyUSB0'
                            : 'mqtt://localhost:1883/lab/device'
                        }
                      />
                      <p className="helper">
                        Connect only devices implementing the documented Hardware Tester JSON
                        command protocol. Real commands can change outputs.
                      </p>
                    </label>
                  )}
                </>
              )}
              <label>
                Hardware profile
                <select value={kind} onChange={(e) => setKind(e.target.value as DeviceKind)}>
                  {Object.entries(profiles).map(([id, p]) => (
                    <option key={id} value={id}>
                      {p.name} · {p.protocol}
                    </option>
                  ))}
                </select>
              </label>
              <div className="profile-preview">
                <FiCpu />
                <div>
                  <strong>{profiles[kind].protocol} simulator</strong>
                  <p className="mono">{profiles[kind].endpoint}</p>
                </div>
              </div>
              <button
                className="button primary full"
                disabled={
                  !name.trim() ||
                  busy ||
                  (serverMode && adapter !== 'simulation' && !endpoint.trim())
                }
              >
                <FiPlus /> Add to bench
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
