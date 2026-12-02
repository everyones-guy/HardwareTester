import { useState } from 'react';
import { Link } from 'react-router-dom';
import { profiles, type DeviceKind } from './simulator';

export type HardwareAdapter = 'simulation' | 'serial' | 'mqtt';
type HardwareDefaults = { profile: DeviceKind; adapter: HardwareAdapter };
const key = 'hardware-tester.hardware-preferences';
const defaults: HardwareDefaults = { profile: 'temperature', adapter: 'simulation' };

export function readHardwarePreferences(): HardwareDefaults {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    const profile = Object.keys(profiles).find((kind) => kind === saved?.profile) as
      DeviceKind | undefined;
    const adapter = suitableAdapters.find((item) => item.value === saved?.adapter)?.value;
    return { profile: profile ?? defaults.profile, adapter: adapter ?? defaults.adapter };
  } catch {
    return defaults;
  }
}

const suitableAdapters = [
  { value: 'simulation', label: 'Simulation' },
  { value: 'serial', label: 'Serial' },
  { value: 'mqtt', label: 'MQTT' },
] as const;

export default function HardwarePreferences() {
  const [prefs, setPrefs] = useState(readHardwarePreferences);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  function save(value: HardwareDefaults) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      setPrefs(value);
      setError(false);
      setMessage('Hardware preferences saved in this browser.');
    } catch {
      setError(true);
      setMessage('This browser could not save the preferences.');
    }
  }

  return (
    <section className="panel settings-panel">
      <h2>Hardware preferences</h2>
      <p>
        Set the starting profile and adapter for Hardware setup and Add device. The Add device form
        uses Simulation when physical adapters are unavailable.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save(prefs);
        }}
      >
        <label>
          Preferred device profile
          <select
            value={prefs.profile}
            onChange={(event) => {
              setMessage('');
              setPrefs({ ...prefs, profile: event.target.value as DeviceKind });
            }}
          >
            {Object.entries(profiles).map(([id, profile]) => (
              <option key={id} value={id}>
                {profile.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Preferred adapter
          <select
            value={prefs.adapter}
            onChange={(event) => {
              setMessage('');
              setPrefs({ ...prefs, adapter: event.target.value as HardwareAdapter });
            }}
          >
            {suitableAdapters.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="inline">
          <button className="button primary" type="submit">
            Save hardware preferences
          </button>
          <button className="button secondary" type="button" onClick={() => save(defaults)}>
            Restore hardware defaults
          </button>
          <Link className="button secondary" to="/ai-tooling?tool=setup">
            Open hardware setup
          </Link>
        </div>
      </form>
      {message && <p role={error ? 'alert' : 'status'}>{message}</p>}
    </section>
  );
}
