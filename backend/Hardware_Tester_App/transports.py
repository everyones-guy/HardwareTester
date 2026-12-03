"""Transport boundary. No device is opened until an explicit connect command."""

import json
import math
import threading
import time
import uuid
from urllib.parse import urlparse

from .device_profiles import device_profile
from .run_audit import exchange


class TransportError(Exception):
    pass


class UncertainDelivery(TransportError):
    def __init__(self, message):
        super().__init__(f"{message} Command delivery is uncertain.")


def verify_restoration(write, read, expected):
    try:
        write(expected)
    except UncertainDelivery:
        # The compensating command can take effect even when its reply is lost.
        # A fresh read is the only confirmation in that case.
        pass
    observed = read()
    if observed != expected:
        raise TransportError(
            f"Restoration readback mismatch: expected {expected}, observed {observed}."
        )


def numeric(value):
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(value)
    ):
        raise TransportError("Device response must contain a finite numeric value.")
    return value


class SimulationTransport:
    def __init__(self, device):
        self.device = device

    def connect(self):
        pass

    def close(self):
        pass

    def read(self):
        return exchange("simulation", "read", lambda _: self._read())

    def _read(self):
        d = self.device
        scenario = d.get("scenario")
        if scenario:
            cursor = d.get("scenarioCursor", 0)
            total = sum(f["count"] for f in scenario["frames"])
            position = min(cursor, total - 1)
            frame = scenario["frames"][-1]
            for candidate in scenario["frames"]:
                if position < candidate["count"]:
                    frame = candidate
                    break
                position -= candidate["count"]
            d["scenarioCursor"] = min(cursor + 1, total)
            behavior = frame["behavior"]
            if behavior == "timeout":
                raise TransportError("Scenario timeout: no acknowledgement received.")
            if behavior == "out-of-range":
                return device_profile(d).invalid
            delay = frame.get("delayMs", 0) / 1000
            if delay:
                timeout = getattr(self, "timeout", 2)
                time.sleep(min(delay, timeout))
                if delay > timeout:
                    raise TransportError("Scenario response exceeded its timeout.")
            if behavior == "reading":
                return frame["value"]
            return d.get("scenarioOutput", d["value"])

        if d["fault"] == "timeout":
            raise TransportError(
                "Simulated transport timeout: no acknowledgement received."
            )
        if d["fault"] == "out-of-range":
            return device_profile(d).invalid
        return d["value"]

    def write(self, value):
        return exchange("simulation", "set", lambda _: self._write(value), value)

    def _write(self, value):
        self._read()  # A timeout must never look like a successful command.
        self.device["value"] = value
        if self.device.get("scenario"):
            self.device["scenarioOutput"] = value
        return self._read()


class SerialTransport:
    """Newline-delimited JSON: request {id,command,value?}, reply {id,value}."""

    def __init__(self, device):
        self.device = device
        self.port = None

    def connect(self):
        import serial

        self.port = serial.Serial(
            self.device["endpoint"],
            self.device.get("baudrate", 115200),
            timeout=0.1,
            write_timeout=2,
        )
        try:
            self.read()
        except Exception:
            self.close()
            raise

    def close(self):
        if self.port:
            self.port.close()
            self.port = None

    def exchange(self, command, value=None):
        return exchange(
            "serial",
            command,
            lambda identity: self._exchange(identity, command, value),
            value,
            wire=True,
        )

    def _exchange(self, request_id, command, value):
        if not self.port:
            raise TransportError("Serial device is disconnected.")
        payload = {"id": request_id, "command": command}
        if value is not None:
            payload["value"] = value
        try:
            self.port.write_timeout = getattr(self, "timeout", 2)
            self.port.write((json.dumps(payload) + "\n").encode())
            deadline = time.monotonic() + getattr(self, "timeout", 2)
            buffer = bytearray()
            while time.monotonic() < deadline:
                chunk = self.port.read(1)
                if not chunk:
                    continue
                buffer.extend(chunk)
                if len(buffer) > 4096:
                    raise TransportError("Serial response exceeded 4 KB.")
                if chunk != b"\n":
                    continue
                try:
                    response = json.loads(buffer)
                except (ValueError, UnicodeDecodeError):
                    buffer.clear()
                    continue
                buffer.clear()
                if isinstance(response, dict) and response.get("id") == request_id:
                    if response.get("error"):
                        raise TransportError(str(response["error"])[:200])
                    return numeric(response.get("value"))
            raise TransportError(
                f'Serial response timed out after {getattr(self, "timeout", 2):g} seconds.'
            )
        except TransportError:
            raise
        except Exception as error:
            raise TransportError(f"Serial I/O failed: {error}") from error

    def read(self):
        return self.exchange("read")

    def write(self, value):
        return self.exchange("set", value)


class MQTTTransport:
    """mqtt://broker:1883/base/topic; correlated commands and replies, never retained."""

    def __init__(self, device):
        self.device = device
        self.client = None
        self.ready = threading.Event()
        self.replied = threading.Event()
        self.reply_lock = threading.Lock()
        self.pending = None
        self.value = None
        self.error = None

    def connect(self):
        import paho.mqtt.client as mqtt

        uri = urlparse(self.device["endpoint"])
        self.topic = uri.path.strip("/")
        self.client = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"ht-{uuid.uuid4().hex[:12]}",
            reconnect_on_failure=False,
        )

        def on_connect(client, userdata, flags, reason, properties):
            if reason.is_failure:
                self.error = f"MQTT connection rejected: {reason}"
                self.ready.set()
            else:
                client.subscribe(self.topic + "/reply", qos=1)

        def on_subscribe(client, userdata, mid, reasons, properties):
            if any(reason.is_failure for reason in reasons):
                self.error = "MQTT reply subscription rejected."
            self.ready.set()

        def on_message(client, userdata, message):
            try:
                if len(message.payload) > 4096 or message.retain:
                    return
                response = json.loads(message.payload)
                if not isinstance(response, dict):
                    return
                with self.reply_lock:
                    if (
                        self.pending is None
                        or response.get("id") != self.pending
                        or self.replied.is_set()
                    ):
                        return
                    error = response.get("error")
                    if error is not None and (
                        not isinstance(error, str)
                        or not error.strip()
                        or "value" in response
                    ):
                        return
                    self.value = (
                        numeric(response.get("value")) if error is None else None
                    )
                    self.error = error[:200] if error is not None else None
                    self.replied.set()
            except (ValueError, OverflowError, RecursionError, TransportError):
                return

        self.client.on_connect = on_connect
        self.client.on_subscribe = on_subscribe
        self.client.on_message = on_message
        try:
            self.client.connect_async(uri.hostname, uri.port or 1883)
            self.client.loop_start()
            if not self.ready.wait(3):
                raise TransportError(
                    "MQTT connection/subscription timed out after 3 seconds."
                )
            if self.error:
                raise TransportError(self.error)
            self.read()
        except Exception:
            self.close()
            raise

    def close(self):
        if self.client:
            self.client.disconnect()
            self.client.loop_stop()
            self.client = None

    def exchange(self, command, value=None):
        return exchange(
            "mqtt",
            command,
            lambda identity: self._exchange(identity, command, value),
            value,
            wire=True,
        )

    def _exchange(self, request_id, command, value):
        if not self.client or not self.client.is_connected():
            raise TransportError("MQTT broker is disconnected.")
        payload = {"id": request_id, "command": command}
        if value is not None:
            payload["value"] = value
        with self.reply_lock:
            self.pending = request_id
            self.replied.clear()
            self.error = None
        try:
            result = self.client.publish(
                self.topic + "/command", json.dumps(payload), qos=1, retain=False
            )
            if result.rc != 0:
                raise TransportError(f"MQTT publish failed (code {result.rc}).")
            timeout = getattr(self, "timeout", 2)
            if not self.replied.wait(timeout):
                error_type = UncertainDelivery if command == "set" else TransportError
                raise error_type(
                    f"MQTT device response timed out after {timeout:g} seconds."
                )
            if self.error:
                raise TransportError(self.error)
            return self.value
        finally:
            with self.reply_lock:
                self.pending = None

    def read(self):
        return self.exchange("read")

    def write(self, value):
        return self.exchange("set", value)


def create_transport(device):
    return {
        "simulation": SimulationTransport,
        "serial": SerialTransport,
        "mqtt": MQTTTransport,
    }[device["adapter"]](device)
