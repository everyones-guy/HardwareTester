import { useState } from 'react';
import { type HardwareAdapter } from './HardwarePreferences';
import { type DeviceKind, profiles, uid } from './simulator';

type Setup = { profile: DeviceKind; adapter: HardwareAdapter };
type Preset = Setup & { id: string; name: string };
const storageKey = 'hardware-tester.bench-setup-presets';
const maxPresets = 20;

function readPresets(): Preset[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(
        (item): item is Preset =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Object.hasOwn(profiles, item.profile) &&
          ['simulation', 'serial', 'mqtt'].includes(item.adapter),
      )
      .slice(0, maxPresets);
  } catch {
    return [];
  }
}

export default function BenchSetupPresets({
  setup,
  onLoad,
}: {
  setup: Setup;
  onLoad: (setup: Setup) => void;
}) {
  const [presets, setPresets] = useState(readPresets);
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const preset = presets.find((item) => item.id === selected);

  function persist(next: Preset[], message: string) {
    setStatus('');
    setError('');
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setPresets(next);
      setStatus(message);
      return true;
    } catch {
      setError('This browser could not save the setup presets.');
      return false;
    }
  }

  return (
    <details className="ai-evaluation-details">
      <summary>Bench setup presets</summary>
      <p>
        Save named profile and adapter combinations in this browser. Choose the target device each
        time you review a setup.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const label = name.trim();
          if (!label || (!preset && presets.length >= maxPresets)) return;
          const entry = { ...setup, name: label, id: preset?.id ?? uid() };
          const next = preset
            ? presets.map((item) => (item.id === entry.id ? entry : item))
            : [...presets, entry];
          if (persist(next, `Saved ${label}.`)) setSelected(entry.id);
        }}
      >
        <div className="ai-tooling-fields">
          <label>
            Saved bench setup
            <select
              value={selected}
              onChange={(event) => {
                const choice = presets.find((item) => item.id === event.target.value);
                setSelected(choice?.id ?? '');
                setName(choice?.name ?? '');
                setStatus('');
                setError('');
                if (choice) onLoad(choice);
              }}
            >
              <option value="">New preset</option>
              {presets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.adapter}
                </option>
              ))}
            </select>
          </label>
          <label>
            Preset name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              required
            />
          </label>
        </div>
        <div className="ai-tooling-actions">
          <button
            className="button secondary"
            disabled={!name.trim() || (!preset && presets.length >= maxPresets)}
          >
            {preset ? 'Update preset' : 'Save preset'}
          </button>
          {preset && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                if (
                  persist(
                    presets.filter((item) => item.id !== preset.id),
                    `Removed ${preset.name}.`,
                  )
                ) {
                  setSelected('');
                  setName('');
                }
              }}
            >
              Remove preset
            </button>
          )}
        </div>
      </form>
      {!preset && presets.length >= maxPresets && (
        <p>Remove a preset to save another. This browser can store {maxPresets} presets.</p>
      )}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
