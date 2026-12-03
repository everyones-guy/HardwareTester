"""Device defaults and the connection recipes accepted by the workbench."""

from dataclasses import dataclass, replace


@dataclass(frozen=True)
class DeviceProfile:
    protocol: str
    endpoint: str
    maximum: float
    initial: float = 0
    invalid: float = 150
    control: int | None = None
    minimum: float = 0


PROFILES = {
    "temperature": DeviceProfile("MQTT", "sim://mqtt/lab/temperature", 50, 24, 95, 30),
    "valve": DeviceProfile("Serial", "sim://serial/COM-DEMO", 100, control=75),
    "relay": DeviceProfile("USB", "sim://usb/relay-01", 1, control=1),
    "pressure": DeviceProfile("MQTT", "sim://mqtt/lab/pressure", 1000, 350, 1200),
    "custom-sensor": DeviceProfile("MQTT", "sim://mqtt/lab/custom-sensor", 100, 50),
}


def normalize_measurement(value):
    if not isinstance(value, dict) or set(value) != {"name", "unit", "min", "max"}:
        raise ValueError(
            "Enter a profile name, unit, and test range for the custom sensor."
        )
    name, unit = value["name"], value["unit"]
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
        raise ValueError("Use a measurement profile name between 1 and 80 characters.")
    if not isinstance(unit, str) or len(unit.strip()) > 24:
        raise ValueError("Use a unit label of at most 24 characters.")
    minimum, maximum = value["min"], value["max"]
    if (
        type(minimum) not in (float, int)
        or type(maximum) not in (float, int)
        or not -1e9 <= minimum < maximum <= 1e9
    ):
        raise ValueError(
            "Enter a lower limit below the upper limit, both from −1,000,000,000 to 1,000,000,000."
        )
    return {"name": name.strip(), "unit": unit.strip(), "min": minimum, "max": maximum}


def device_profile(device):
    base = PROFILES[device["kind"]]
    if device["kind"] != "custom-sensor":
        return base
    measurement = device["measurement"]
    minimum, maximum = measurement["min"], measurement["max"]
    span = maximum - minimum
    return replace(
        base,
        minimum=minimum,
        maximum=maximum,
        initial=minimum + span / 2,
        invalid=maximum + max(1, span / 10),
    )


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
