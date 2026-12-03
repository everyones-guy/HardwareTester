import { useEffect, useRef, useState } from 'react';
import { FiPlus, FiX } from 'react-icons/fi';
import {
  connectionSetups,
  profiles,
  validMeasurement,
  type ConnectionSetup,
  type DeviceAdapter,
  type DeviceKind,
  type MeasurementProfile,
} from './simulator';

export const addNewOption = '__add-new__';

export interface NewDevice {
  kind: DeviceKind;
  name: string;
  setup: ConnectionSetup;
  adapter: DeviceAdapter;
  endpoint?: string;
  baudrate?: number;
  measurement?: MeasurementProfile;
}

const starters: MeasurementProfile[] = [
  { name: 'Concentration (ppm)', unit: 'ppm', min: 0, max: 100 },
  { name: 'Concentration (ppb)', unit: 'ppb', min: 0, max: 100 },
  { name: 'Picker arm position', unit: 'mm', min: 0, max: 100 },
  { name: 'Conveyor belt speed', unit: 'm/min', min: 0, max: 10 },
  { name: 'Feeder rate', unit: 'parts/min', min: 0, max: 60 },
];
const blank: MeasurementProfile = { name: '', unit: '', min: 0, max: 100 };
const measurementKey = (item: MeasurementProfile) =>
  JSON.stringify([item.name, item.unit, item.min, item.max]);

const connectionHelp: Record<ConnectionSetup, string> = {
  simulation: 'Use a virtual device to run tests locally. You can add fault scenarios after setup.',
  serial:
    'Choose the serial port on the Flask host and match the responder’s baud rate. The responder must speak the HardwareTester JSON protocol.',
  mqtt: 'Use the broker and base topic for a HardwareTester JSON responder. Flask exchanges messages on the command and reply topics.',
  'wifi-mqtt':
    'Connect the device or its bridge to your network. Enter the MQTT broker and base topic where it exposes the HardwareTester JSON responder.',
  'ble-gateway':
    'Pair the Bluetooth device with a separate gateway and have it expose the numeric reading through a HardwareTester MQTT responder.',
  'obd-gateway':
    'Use a separate read-only diagnostics gateway that exposes a selected vehicle reading through a HardwareTester MQTT responder.',
  'http-gateway':
    'Configure a gateway to read the HTTP device and expose its numeric reading through a HardwareTester MQTT responder.',
};

export default function DeviceSetupWizard({
  initialKind,
  initialSetup,
  measurements,
  lockProfile,
  simulationOnly,
  needsOutput,
  liveAvailable,
  busy,
  onClose,
  onCreate,
}: {
  initialKind: DeviceKind;
  initialSetup: ConnectionSetup;
  measurements: MeasurementProfile[];
  lockProfile: boolean;
  simulationOnly: boolean;
  needsOutput: boolean;
  liveAvailable: boolean;
  busy: boolean;
  onClose: () => void;
  onCreate: (device: NewDevice, onError: (message: string) => void) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<string>(initialKind);
  const [measurement, setMeasurement] = useState(blank);
  const [name, setName] = useState('');
  const [setup, setSetup] = useState(initialSetup);
  const [live, setLive] = useState(false);
  const [endpoint, setEndpoint] = useState('');
  const [baudrate, setBaudrate] = useState(115200);
  const [error, setError] = useState('');
  const kind: DeviceKind = Object.hasOwn(profiles, choice)
    ? (choice as DeviceKind)
    : 'custom-sensor';
  const custom = kind === 'custom-sensor';
  const profileReady = !!name.trim() && (!custom || validMeasurement(measurement));
  const saved = [...new Map(measurements.map((item) => [measurementKey(item), item])).entries()];
  const starterOptions = starters.map((item) => [`starter:${measurementKey(item)}`, item] as const);
  function chooseProfile(value: string) {
    setChoice(value);
    const selected =
      starterOptions.find(([key]) => key === value)?.[1] ??
      saved.find(([key]) => `existing:${key}` === value)?.[1];
    setMeasurement(selected ?? blank);
  }
  const selected = connectionSetups[setup];
  const canUseHardware = liveAvailable && !simulationOnly && selected.adapter !== 'simulation';
  const adapter = live ? selected.adapter : 'simulation';
  const isReadOnly = profiles[kind].control === null || selected.readOnly;
  const connectionReady =
    adapter === 'simulation' ||
    (canUseHardware &&
      endpoint.trim() &&
      (adapter !== 'serial' ||
        (Number.isInteger(baudrate) && baudrate >= 1200 && baudrate <= 1000000)));

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => {
      if (element.open) element.close();
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  return (
    <dialog
      ref={dialog}
      className="lab-modal device-setup-dialog"
      aria-labelledby="device-setup-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="panel-heading">
        <div>
          <h2 ref={heading} tabIndex={-1} id="device-setup-title">
            Add a device
          </h2>
          <p>
            {['Device profile', 'Connection setup', 'Review device'][step]} · Step {step + 1} of 3
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close device setup"
          disabled={busy}
          onClick={onClose}
        >
          <FiX />
        </button>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setError('');
          if (!profileReady || busy || (step > 0 && !connectionReady)) return;
          if (step < 2) {
            setStep(step + 1);
            return;
          }
          void onCreate(
            {
              kind,
              name: name.trim(),
              setup,
              adapter,
              ...(adapter !== 'simulation' ? { endpoint: endpoint.trim() } : {}),
              ...(adapter === 'serial' ? { baudrate } : {}),
              ...(custom
                ? {
                    measurement: {
                      ...measurement,
                      name: measurement.name.trim(),
                      unit: measurement.unit.trim(),
                    },
                  }
                : {}),
            },
            setError,
          );
        }}
      >
        {step === 0 && (
          <>
            <label>
              Device name
              <input
                required
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={profiles[kind].name}
              />
            </label>
            <label>
              Hardware profile
              <select
                value={choice}
                disabled={lockProfile && initialKind !== 'custom-sensor'}
                onChange={(event) => chooseProfile(event.target.value)}
              >
                {Object.entries(profiles)
                  .filter(([id]) => !lockProfile || id === initialKind)
                  .map(([id, profile]) => (
                    <option key={id} value={id} disabled={needsOutput && profile.control === null}>
                      {profile.name}
                    </option>
                  ))}
                {!needsOutput && (!lockProfile || initialKind === 'custom-sensor') && (
                  <>
                    {saved.length > 0 && (
                      <optgroup label="Reuse a workspace profile">
                        {saved.map(([key, item]) => (
                          <option key={key} value={`existing:${key}`}>
                            {item.name} · {item.min}–{item.max}
                            {item.unit && ` ${item.unit}`}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Starter sensor profiles">
                      {starterOptions.map(([key, item]) => (
                        <option key={key} value={key}>
                          {item.name}
                        </option>
                      ))}
                    </optgroup>
                  </>
                )}
              </select>
            </label>
            {custom && (
              <>
                <div className="device-setup-fields">
                  <label>
                    Profile name
                    <input
                      required
                      maxLength={80}
                      value={measurement.name}
                      onChange={(e) => setMeasurement({ ...measurement, name: e.target.value })}
                      placeholder="e.g. Particle concentration"
                    />
                  </label>
                  <label>
                    Reading unit
                    <input
                      maxLength={24}
                      value={measurement.unit}
                      onChange={(e) => setMeasurement({ ...measurement, unit: e.target.value })}
                      placeholder="e.g. ppm, ppb, mm"
                    />
                  </label>
                  <label>
                    Lower test limit
                    <input
                      type="number"
                      step="any"
                      min={-1e9}
                      max={1e9}
                      required
                      value={Number.isNaN(measurement.min) ? '' : measurement.min}
                      onChange={(e) =>
                        setMeasurement({ ...measurement, min: e.target.valueAsNumber })
                      }
                    />
                  </label>
                  <label>
                    Upper test limit
                    <input
                      type="number"
                      step="any"
                      min={-1e9}
                      max={1e9}
                      required
                      value={Number.isNaN(measurement.max) ? '' : measurement.max}
                      onChange={(e) =>
                        setMeasurement({ ...measurement, max: e.target.valueAsNumber })
                      }
                    />
                  </label>
                </div>
                <p className="helper">
                  Set test limits for this signal. Starter values are examples.
                </p>
                {Number.isFinite(measurement.min) &&
                  Number.isFinite(measurement.max) &&
                  measurement.min >= measurement.max && (
                    <p role="alert">The upper test limit must be above the lower limit.</p>
                  )}
              </>
            )}
            <p className="helper">
              The profile defines the reading and its default test range. Choose the connection
              separately.
            </p>
          </>
        )}
        {step === 1 && (
          <>
            <label>
              Connection setup
              <select
                value={setup}
                onChange={(event) => {
                  setSetup(event.target.value as ConnectionSetup);
                  setEndpoint('');
                  setLive(false);
                }}
              >
                {Object.entries(connectionSetups).map(([id, recipe]) => (
                  <option key={id} value={id} disabled={needsOutput && recipe.readOnly}>
                    {recipe.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="helper">{connectionHelp[setup]}</p>
            {selected.adapter !== 'simulation' && (
              <label>
                Device mode
                <select
                  value={adapter === 'simulation' ? 'simulation' : 'live'}
                  onChange={(event) => setLive(event.target.value === 'live')}
                >
                  <option value="simulation">Simulate this setup</option>
                  <option value="live" disabled={!canUseHardware}>
                    {selected.adapter === 'serial' ? 'Use live serial' : 'Use live MQTT'}
                    {!canUseHardware ? ' · unavailable here' : ''}
                  </option>
                </select>
              </label>
            )}
            {adapter !== 'simulation' && (
              <label>
                {adapter === 'serial' ? 'Serial port' : 'Broker and base topic'}
                <input
                  required
                  maxLength={250}
                  value={endpoint}
                  onChange={(event) => setEndpoint(event.target.value)}
                  placeholder={
                    adapter === 'serial' ? 'COM3 or /dev/ttyUSB0' : 'mqtt://broker:1883/lab/device'
                  }
                />
              </label>
            )}
            {adapter === 'serial' && (
              <label>
                Baud rate
                <input
                  required
                  type="number"
                  min={1200}
                  max={1000000}
                  value={Number.isNaN(baudrate) ? '' : baudrate}
                  onChange={(event) => setBaudrate(event.target.valueAsNumber)}
                />
              </label>
            )}
          </>
        )}
        {step === 2 && (
          <>
            <dl className="device-setup-summary">
              <dt>Device</dt>
              <dd>{name.trim()}</dd>
              <dt>Profile</dt>
              <dd>{custom ? measurement.name.trim() : profiles[kind].name}</dd>
              {custom && (
                <>
                  <dt>Test range</dt>
                  <dd>
                    {measurement.min}–{measurement.max}
                    {measurement.unit.trim() && ` ${measurement.unit.trim()}`}
                  </dd>
                </>
              )}
              <dt>Connection</dt>
              <dd>
                {selected.label} · {adapter === 'simulation' ? 'Simulation' : 'Live hardware'}
              </dd>
              {adapter !== 'simulation' && (
                <>
                  <dt>Endpoint</dt>
                  <dd>{endpoint.trim()}</dd>
                </>
              )}
              {adapter === 'serial' && (
                <>
                  <dt>Baud rate</dt>
                  <dd>{baudrate}</dd>
                </>
              )}
              <dt>Access</dt>
              <dd>{isReadOnly ? 'Read-only telemetry' : 'Readings and output control'}</dd>
            </dl>
            <p className="helper">
              Your device starts disconnected. Connect it when you’re ready and run a connection
              check.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="backend-warning">
            {error}
          </p>
        )}
        <div className="device-setup-actions">
          {step > 0 && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => {
                setError('');
                setStep(step - 1);
              }}
            >
              Back
            </button>
          )}
          <button
            className="button primary"
            disabled={busy || !profileReady || (step > 0 && !connectionReady)}
          >
            {step === 2 ? (
              <>
                <FiPlus /> Add to bench
              </>
            ) : step === 1 ? (
              'Review device'
            ) : (
              'Continue to connection'
            )}
          </button>
        </div>
      </form>
    </dialog>
  );
}
