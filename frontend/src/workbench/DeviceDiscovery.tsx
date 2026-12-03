import { useRef, useState } from 'react';
import {
  FiActivity,
  FiArrowUpRight,
  FiCpu,
  FiFileText,
  FiLayers,
  FiPlay,
  FiRadio,
  FiUploadCloud,
} from 'react-icons/fi';
import { NavLink } from 'react-router-dom';
import { requestSerialInventory, serialInventoryPath, type ServerResponse } from './backend';
import ApiAction from './ApiAction';
import type { Scenario, ScenarioFrame } from './ScenarioLibrary';
import './device-discovery.css';

interface Port {
  port: string;
  manufacturer?: string;
  product?: string;
  usbId?: string;
}

interface Recording {
  unit: string;
  samples: { elapsedMs: number; value: number }[];
}

const sample: Recording = {
  unit: 'ppm',
  samples: [
    { elapsedMs: 0, value: 18.2 },
    { elapsedMs: 250, value: 21.5 },
    { elapsedMs: 750, value: 47.1 },
    { elapsedMs: 1000, value: 20.3 },
    { elapsedMs: 1500, value: 18.1 },
  ],
};
const stageLimit = 20;
const delayLimit = 2000;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function parseInventory(payload: unknown): Port[] {
  const { format, version, ports } = object(payload);
  if (format !== 'hardware-tester-serial-inventory' || version !== 1 || !Array.isArray(ports)) {
    throw new Error('Choose a serial inventory JSON file created by the discovery helper.');
  }
  return ports.map((item: unknown) => {
    const { port, manufacturer, product, usbId } = object(item);
    if (typeof port !== 'string' || !port.trim())
      throw new Error('An inventory entry is missing a port name.');
    return {
      port,
      manufacturer: typeof manufacturer === 'string' ? manufacturer : undefined,
      product: typeof product === 'string' ? product : undefined,
      usbId: typeof usbId === 'string' ? usbId : undefined,
    };
  });
}

function parseRecording(payload: unknown): Recording {
  const { format, version, samples, unit = '' } = object(payload);
  if (format !== 'hardware-tester-telemetry' || version !== 1 || !Array.isArray(samples)) {
    throw new Error('Choose a Hardware Tester telemetry recording in JSON format.');
  }
  if (
    !samples.length ||
    samples.length > 200 ||
    typeof unit !== 'string' ||
    unit.trim().length > 24 ||
    /[\u0000-\u001F\u007F]/u.test(unit)
  ) {
    throw new Error('Use 1–200 readings and an optional unit label up to 24 characters.');
  }
  let previous = 0;
  return {
    unit: unit.trim(),
    samples: samples.map((sample: unknown, index) => {
      const { elapsedMs, value } = object(sample);
      if (
        typeof elapsedMs !== 'number' ||
        !Number.isSafeInteger(elapsedMs) ||
        elapsedMs < previous ||
        typeof value !== 'number' ||
        !Number.isFinite(value)
      ) {
        throw new Error(`Reading ${index + 1} needs a finite value and a timestamp in order.`);
      }
      previous = elapsedMs;
      return { elapsedMs, value };
    }),
  };
}

async function readFile(file: File): Promise<unknown> {
  if (file.size > 128 * 1024) throw new Error('Choose a JSON file up to 128 KB.');
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error('The selected file could not be read as JSON.');
  }
}

function DiscoveryFile({
  label,
  disabled,
  onFile,
}: {
  label: string;
  disabled: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className="discovery-file"
      data-dragging={dragging && !disabled}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        if (!disabled) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (!disabled && file) onFile(file);
      }}
    >
      <FiUploadCloud aria-hidden="true" />
      <div>
        <button type="button" disabled={disabled} onClick={() => input.current?.click()}>
          {label}
        </button>
        <small>Browse or drop a JSON file</small>
      </div>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        disabled={disabled}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) onFile(file);
        }}
      />
    </div>
  );
}

function CaptureGuide() {
  const [linux, setLinux] = useState(false);
  const python = linux ? './backend/.venv/bin/python' : 'python';
  const examplePort = linux ? '/dev/ttyUSB0' : 'COM4';
  return (
    <details className="discovery-guide">
      <summary>
        <FiCpu aria-hidden="true" /> Capture from Windows or Raspberry Pi
      </summary>
      <p>
        Run the helper on the computer with the serial device attached. It can inventory ports for a
        bench running in Docker or on another machine.
      </p>
      <div className="discovery-platforms" role="group" aria-label="Capture platform">
        <button type="button" aria-pressed={!linux} onClick={() => setLinux(false)}>
          Windows
        </button>
        <button type="button" aria-pressed={linux} onClick={() => setLinux(true)}>
          Raspberry Pi / Linux
        </button>
      </div>
      <p>
        From the Hardware Tester checkout,{' '}
        {linux
          ? 'set up the helper in a Python virtual environment.'
          : 'use Python with the workbench dependencies installed.'}
      </p>
      {linux && (
        <pre>
          {'python3 -m venv backend/.venv\n./backend/.venv/bin/python -m pip install pyserial==3.5'}
        </pre>
      )}
      <pre>
        {python} backend/Hardware_Tester_App/serial_discovery.py list --output serial-ports.json
      </pre>
      <p>
        Import the inventory above. For a known streaming device, substitute the listed port,
        documented baud rate, and unit. Opening the port can briefly change its control lines.
      </p>
      <pre>
        {python} backend/Hardware_Tester_App/serial_discovery.py record --port {examplePort} --baud
        115200 --unit ppm --output recording.json
      </pre>
      <p>
        Import the recording to review numeric lines or JSON messages with a numeric{' '}
        <code>value</code> field.
      </p>
      {linux && (
        <NavLink className="text-button" to="/pi">
          Open Raspberry Pi inventories <FiArrowUpRight aria-hidden="true" />
        </NavLink>
      )}
    </details>
  );
}

export default function DeviceDiscovery({
  canScan,
  canSave,
  saveUnavailable,
  saveScenario,
}: {
  canScan: boolean;
  canSave: boolean;
  saveUnavailable: string;
  saveScenario: (
    data: Pick<Scenario, 'name' | 'description' | 'frames'>,
    onError: (error: string) => void,
  ) => Promise<ServerResponse | undefined>;
}) {
  const [ports, setPorts] = useState<Port[]>();
  const [inventorySource, setInventorySource] = useState('');
  const [inventoryMessage, setInventoryMessage] = useState('');
  const [inventoryError, setInventoryError] = useState(false);
  const [finding, setFinding] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState<Recording>();
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [firstRead, setFirstRead] = useState(1);
  const [usePauses, setUsePauses] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ id: string; name: string }>();

  async function findPorts(file?: File) {
    setFinding(true);
    setPorts(undefined);
    setInventorySource('');
    setInventoryMessage('');
    setInventoryError(false);
    try {
      const payload = file ? await readFile(file) : await requestSerialInventory();
      if (!file && object(payload).enabled === false) {
        setInventoryMessage(
          'Hardware access is disabled on the engine. You can import a desktop inventory below.',
        );
        return;
      }
      const result = parseInventory(payload);
      setPorts(result);
      setInventorySource(file?.name ?? 'Engine host');
      setInventoryMessage(
        result.length
          ? `${result.length} serial ${result.length === 1 ? 'port' : 'ports'} found.`
          : 'No serial ports found.',
      );
    } catch (failure) {
      setInventoryError(true);
      setInventoryMessage(
        failure instanceof Error ? failure.message : 'Could not load the serial inventory.',
      );
    } finally {
      setFinding(false);
    }
  }

  function loadRecording(capture: Recording, label: string, title: string) {
    setRecording(capture);
    setSource(label);
    setName(title);
    setFirstRead(1);
    setUsePauses(false);
    setSaved(undefined);
    setError('');
  }

  async function importRecording(file: File) {
    setLoading(true);
    setRecording(undefined);
    setSaved(undefined);
    setError('');
    try {
      loadRecording(
        parseRecording(await readFile(file)),
        file.name,
        file.name.replace(/\.json$/i, '').slice(0, 100),
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load the recording.');
    } finally {
      setLoading(false);
    }
  }

  const selected = recording?.samples.slice(firstRead - 1, firstRead - 1 + stageLimit) ?? [];
  const pauses = selected.map((point, i) => (i ? point.elapsedMs - selected[i - 1].elapsedMs : 0));
  const limitCount = usePauses ? pauses.filter((pause) => pause > delayLimit).length : 0;
  const values = selected.map((point) => point.value);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const span = maxValue - minValue;
  const scale = Number.isFinite(span) ? 1 : 2;

  async function save() {
    if (!recording || !canSave || saving || !name.trim() || !selected.length) return;
    setError('');
    setSaving(true);
    setSaved(undefined);
    const frames: ScenarioFrame[] = selected.map(({ value }, i) => ({
      behavior: 'reading',
      count: 1,
      value,
      ...(usePauses && pauses[i] > 0 ? { delayMs: Math.min(pauses[i], delayLimit) } : {}),
    }));
    try {
      const result = await saveScenario(
        {
          name: name.trim(),
          description: `Telemetry readings ${firstRead}–${firstRead + selected.length - 1}${recording.unit ? ` (${recording.unit})` : ''}. ${usePauses ? 'Pauses between recorded samples are capped at 2000 ms.' : 'One recorded value per simulated read.'} Final stage repeats.`,
          frames,
        },
        setError,
      );
      if (result?.scenarioId) setSaved({ id: result.scenarioId, name: name.trim() });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="device-discovery">
      <section className="panel discovery-card" aria-labelledby="serial-discovery-heading">
        <header className="discovery-heading">
          <span className="discovery-icon">
            <FiRadio aria-hidden="true" />
          </span>
          <div>
            <h2 id="serial-discovery-heading">Find serial devices</h2>
            <p>Check which ports the host recognizes without opening them.</p>
          </div>
        </header>
        <DiscoveryFile
          label="Import serial inventory"
          disabled={finding}
          onFile={(file) => void findPorts(file)}
        />
        <div className="discovery-actions">
          <ApiAction
            method="GET"
            path={serialInventoryPath}
            description="Lists serial port metadata on the engine host without opening a port."
          >
            <button
              type="button"
              className="button secondary"
              disabled={!canScan || finding}
              onClick={() => void findPorts()}
            >
              {finding ? 'Checking inventory…' : 'Find ports on engine host'}
            </button>
          </ApiAction>
        </div>
        {!canScan && (
          <p>Finding ports on the engine host requires the Flask engine and operator access.</p>
        )}
        {inventoryMessage && (
          <p className="discovery-status" role={inventoryError ? 'alert' : 'status'}>
            {inventorySource && <strong>{inventorySource} · </strong>}
            {inventoryMessage}
          </p>
        )}
        {!!ports?.length && (
          <dl className="discovery-ports">
            {ports.map((item, i) => (
              <div key={`${item.port}-${i}`}>
                <dt>{item.port}</dt>
                <dd>
                  {[item.manufacturer, item.product].filter(Boolean).join(' · ') ||
                    'Device description unavailable'}
                  {item.usbId && ` · USB ${item.usbId}`}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {!!ports?.length && (
          <p className="discovery-note">
            The USB ID can describe the serial adapter attached to the equipment.
          </p>
        )}
      </section>
      <section className="panel discovery-card" aria-labelledby="recording-heading">
        <header className="discovery-heading">
          <span className="discovery-icon">
            <FiActivity aria-hidden="true" />
          </span>
          <div>
            <h2 id="recording-heading">Load a telemetry recording</h2>
            <p>Bring in a capture from your hardware or try a sample signal.</p>
          </div>
        </header>
        <DiscoveryFile
          label="Import recording"
          disabled={loading || saving}
          onFile={(file) => void importRecording(file)}
        />
        <div className="discovery-actions">
          <button
            type="button"
            className="button secondary"
            disabled={loading || saving}
            onClick={() =>
              loadRecording(sample, 'Sample particle readings', 'Particle sensor replay')
            }
          >
            <FiPlay aria-hidden="true" /> Load sample recording
          </button>
        </div>
        {(loading || (error && !recording)) && (
          <p className="discovery-status" role={error ? 'alert' : 'status'}>
            {error || 'Reading the recording…'}
          </p>
        )}
      </section>
      {recording && (
        <section className="panel discovery-review" aria-labelledby="replay-heading">
          <header className="discovery-heading">
            <span className="discovery-icon">
              <FiActivity aria-hidden="true" />
            </span>
            <div>
              <h2 id="replay-heading">Review and replay</h2>
              <p>
                {source} · {recording.samples.length}{' '}
                {recording.samples.length === 1 ? 'reading' : 'readings'}
              </p>
            </div>
          </header>
          <div className="discovery-signal">
            <div>
              <span>Observed range</span>
              <strong>
                {minValue} to {maxValue} {recording.unit}
              </strong>
              <small>
                Readings {firstRead}–{firstRead + selected.length - 1}
              </small>
            </div>
            <div className="discovery-bars" aria-hidden="true">
              {values.map((value, i) => (
                <i
                  key={i}
                  style={{
                    height: `${span ? 16 + 84 * ((value / scale - minValue / scale) / (maxValue / scale - minValue / scale)) : 55}%`,
                  }}
                />
              ))}
            </div>
          </div>
          <div className="discovery-options">
            {recording.samples.length > stageLimit && (
              <label className="discovery-start">
                Start replay at reading
                <select
                  disabled={saving}
                  value={firstRead}
                  onChange={(event) => {
                    setFirstRead(Number(event.target.value));
                    setSaved(undefined);
                  }}
                >
                  {recording.samples.map((_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
                Up to {stageLimit} consecutive readings per scenario.
              </label>
            )}
            <label className="discovery-checkbox">
              <input
                type="checkbox"
                disabled={saving}
                checked={usePauses}
                onChange={(event) => {
                  setUsePauses(event.target.checked);
                  setSaved(undefined);
                }}
              />
              Use recorded pauses between reads
            </label>
            {limitCount > 0 && (
              <p>
                {limitCount} {limitCount === 1 ? 'pause shortened' : 'pauses shortened'} to{' '}
                {delayLimit} ms.
              </p>
            )}
          </div>
          <div
            className="discovery-table"
            tabIndex={0}
            role="region"
            aria-label="Selected telemetry readings"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Reading</th>
                  <th scope="col">Recorded time (ms)</th>
                  <th scope="col">Value{recording.unit && ` (${recording.unit})`}</th>
                  {usePauses && <th scope="col">Replay delay (ms)</th>}
                </tr>
              </thead>
              <tbody>
                {selected.map((point, i) => (
                  <tr key={i}>
                    <td>{firstRead + i}</td>
                    <td>{point.elapsedMs}</td>
                    <td>{point.value}</td>
                    {usePauses && <td>{Math.min(pauses[i], delayLimit)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label>
              Simulator scenario name
              <input
                value={name}
                maxLength={100}
                disabled={saving}
                onChange={(event) => {
                  setName(event.target.value);
                  setSaved(undefined);
                }}
                required
              />
            </label>
            <p>
              Each simulated read advances the sequence. The final stage repeats until you restart
              or clear the scenario.
            </p>
            {!canSave && !saving && <p>{saveUnavailable}</p>}
            {saved && (
              <p role="status">
                Saved {saved.name}.{' '}
                <NavLink to="/scenarios?tab=saved" state={{ scenarioReveal: saved.id }}>
                  Open saved scenario
                </NavLink>
              </p>
            )}
            <ApiAction
              method="POST"
              path="/scenarios"
              description="Saves the selected numeric readings as stages in the scenario library."
            >
              <button
                className="button primary"
                disabled={!canSave || saving || !name.trim() || !!saved}
              >
                {saving ? 'Saving…' : 'Save simulator scenario'}
              </button>
            </ApiAction>
          </form>
          {error && (
            <p className="discovery-status" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
      <CaptureGuide />
      <section className="panel discovery-migrate" aria-labelledby="migration-heading">
        <h2 id="migration-heading">Bring over an existing bench</h2>
        <div>
          <NavLink to="/blueprints?tab=build">
            <FiLayers aria-hidden="true" />
            <span>
              <strong>Import the hardware setup</strong>
              <small>Preview old device or peripheral JSON as a blueprint.</small>
            </span>
            <FiArrowUpRight aria-hidden="true" />
          </NavLink>
          <NavLink to="/plans?tab=editor">
            <FiFileText aria-hidden="true" />
            <span>
              <strong>Import or map the tests</strong>
              <small>Carry over steps, limits, and timeouts in a saved plan.</small>
            </span>
            <FiArrowUpRight aria-hidden="true" />
          </NavLink>
          <NavLink to="/tests?tab=run">
            <FiPlay aria-hidden="true" />
            <span>
              <strong>Run against the simulator</strong>
              <small>Pair the saved plan with a simulated device and its recording.</small>
            </span>
            <FiArrowUpRight aria-hidden="true" />
          </NavLink>
        </div>
      </section>
    </div>
  );
}
