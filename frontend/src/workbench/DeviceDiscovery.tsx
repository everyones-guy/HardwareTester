import { useState, type ChangeEvent } from 'react';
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

  async function importRecording(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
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
      <section className="panel" aria-labelledby="serial-discovery-heading">
        <h2 id="serial-discovery-heading">Find serial devices</h2>
        <p>
          See which ports the operating system recognizes. A USB ID may belong to the adapter
          between the computer and the equipment.
        </p>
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
              Find ports on engine host
            </button>
          </ApiAction>
          <label>
            Import serial inventory
            <input
              type="file"
              accept=".json,application/json"
              disabled={finding}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void findPorts(file);
              }}
            />
          </label>
        </div>
        {!canScan && (
          <p>Finding ports on the engine host requires the Flask engine and operator access.</p>
        )}
        {inventoryMessage && <p role={inventoryError ? 'alert' : 'status'}>{inventoryMessage}</p>}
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
        <details>
          <summary>List and record from your desktop</summary>
          <p>
            Run these commands from the Hardware Tester checkout with the workbench Python
            dependencies installed. In Docker, use the desktop helper to see your Windows ports.
          </p>
          <pre>
            python backend/Hardware_Tester_App/serial_discovery.py list --output serial-ports.json
          </pre>
          <p>
            Import the inventory above. For a confirmed streaming device, substitute its port,
            documented baud rate, and unit below. Opening a serial port can briefly change USB
            adapter control lines.
          </p>
          <pre>
            python backend/Hardware_Tester_App/serial_discovery.py record --port COM4 --baud 115200
            --unit ppm --output recording.json
          </pre>
          <p>
            The recorder listens for one numeric reading or a JSON object with a numeric{' '}
            <code>value</code> per line. Import the resulting recording below.
          </p>
        </details>
      </section>
      <section className="panel" aria-labelledby="recording-heading">
        <h2 id="recording-heading">Review a telemetry recording</h2>
        <div className="discovery-actions">
          <label>
            Import recording
            <input
              type="file"
              accept=".json,application/json"
              disabled={loading || saving}
              onChange={(event) => void importRecording(event)}
            />
          </label>
          <button
            type="button"
            className="button secondary"
            disabled={loading || saving}
            onClick={() =>
              loadRecording(sample, 'Sample particle readings', 'Particle sensor replay')
            }
          >
            Load sample recording
          </button>
        </div>
        {recording && (
          <>
            <p>
              {source} · {recording.samples.length}{' '}
              {recording.samples.length === 1 ? 'reading' : 'readings'}
              {recording.unit && ` · ${recording.unit}`}
            </p>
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
            <p>
              Selected readings {firstRead}–{firstRead + selected.length - 1} · Observed{' '}
              {Math.min(...values)} to {Math.max(...values)}
              {recording.unit && ` ${recording.unit}`}.
              {limitCount > 0 &&
                ` ${limitCount} ${limitCount === 1 ? 'pause shortened' : 'pauses shortened'} to ${delayLimit} ms.`}
            </p>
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
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
