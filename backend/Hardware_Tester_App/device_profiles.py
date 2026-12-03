"""Device defaults and the connection recipes accepted by the workbench."""

from dataclasses import dataclass


@dataclass(frozen=True)
class DeviceProfile:
    protocol: str
    endpoint: str
    maximum: int
    initial: int = 0
    invalid: int = 150
    control: int | None = None


PROFILES = {
    "temperature": DeviceProfile("MQTT", "sim://mqtt/lab/temperature", 50, 24, 95, 30),
    "valve": DeviceProfile("Serial", "sim://serial/COM-DEMO", 100, control=75),
    "relay": DeviceProfile("USB", "sim://usb/relay-01", 1, control=1),
    "pressure": DeviceProfile("MQTT", "sim://mqtt/lab/pressure", 1000, 350, 1200),
}

CONNECTION_SETUPS = {
    "simulation": "simulation",
    "mqtt": "mqtt",
    "wifi-mqtt": "mqtt",
    "serial": "serial",
    "ble-gateway": "mqtt",
    "obd-gateway": "mqtt",
    "http-gateway": "mqtt",
}
READ_ONLY_SETUPS = ("ble-gateway", "obd-gateway", "http-gateway")
OUTPUT_ACTIONS = ("set", "ui_input", "ui_confirm")


def read_only(device):
    return (
        PROFILES[device["kind"]].control is None
        or device.get("setup") in READ_ONLY_SETUPS
    )


def writes_output(plan_id, steps=()):
    return plan_id == "control" or any(
        step["action"] in OUTPUT_ACTIONS for step in steps
    )
