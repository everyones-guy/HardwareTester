import { useEffect, useRef, useState } from 'react';
import { FiPlus, FiX } from 'react-icons/fi';
import {
  connectionSetups,
  profiles,
  type ConnectionSetup,
  type DeviceAdapter,
  type DeviceKind,
} from './simulator';

export const addNewOption = '__add-new__';

export interface NewDevice {
  kind: DeviceKind;
  name: string;
  setup: ConnectionSetup;
  adapter: DeviceAdapter;
  endpoint?: string;
  baudrate?: number;
}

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
  const [kind, setKind] = useState(initialKind);
  const [name, setName] = useState('');
  const [setup, setSetup] = useState(initialSetup);
  const [live, setLive] = useState(false);
  const [endpoint, setEndpoint] = useState('');
  const [baudrate, setBaudrate] = useState(115200);
  const [error, setError] = useState('');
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
          if (!name.trim() || busy || (step > 0 && !connectionReady)) return;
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
                value={kind}
                disabled={lockProfile}
                onChange={(event) => setKind(event.target.value as DeviceKind)}
              >
                {Object.entries(profiles).map(([id, profile]) => (
                  <option key={id} value={id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </label>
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
              <dd>{profiles[kind].name}</dd>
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
            disabled={busy || !name.trim() || (step > 0 && !connectionReady)}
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
