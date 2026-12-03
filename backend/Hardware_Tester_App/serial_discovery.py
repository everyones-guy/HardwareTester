"""Inventory serial ports and record a bounded, numeric signal from a selected port."""

import argparse
import json
import math
import time
from pathlib import Path

import serial
from serial.tools import list_ports

CAPTURE_FORMAT = "hardware-tester-telemetry"
INVENTORY_FORMAT = "hardware-tester-serial-inventory"
MAX_LINE_BYTES = 512


def inventory():
    return {
        "format": INVENTORY_FORMAT,
        "version": 1,
        "ports": [
            {
                "port": item.device,
                "product": item.product,
                "manufacturer": item.manufacturer,
                "usbId": (
                    f"{item.vid:04X}:{item.pid:04X}"
                    if item.vid is not None and item.pid is not None
                    else None
                ),
            }
            for item in sorted(list_ports.comports())
        ],
    }


def register_serial_discovery(app):
    from flask import jsonify
    from .lab import LabError

    @app.get("/api/lab/discovery/serial")
    def serial_inventory():
        if not app.config["LAB_ALLOW_HARDWARE"]:
            return jsonify(enabled=False)
        try:
            return jsonify(enabled=True, **inventory())
        except OSError as exc:
            raise LabError(
                "Serial inventory is unavailable on the engine host.", 503
            ) from exc


def parse_reading(line):
    try:
        payload = line.decode("ascii").strip()
        if payload.startswith("{"):
            value = json.loads(payload).get("value")
        else:
            value = float(payload)
        if type(value) in (int, float) and math.isfinite(value):
            return value
    except (ValueError, OverflowError, RecursionError):
        pass
    return None


def record(port_name, baud, seconds, limit, unit):
    if port_name not in {item["port"] for item in inventory()["ports"]}:
        raise ValueError("Choose a detected serial port from the list command.")
    samples = []
    line = bytearray()
    with serial.Serial(port=None, baudrate=baud, timeout=0.1) as port:
        port.dtr = False
        port.rts = False
        port.port = port_name
        port.open()
        start = time.monotonic()
        # Discard a partial first line when attaching to an ongoing stream.
        oversized = True
        while time.monotonic() - start < seconds and len(samples) < limit:
            chunk = port.read(min(port.in_waiting or 1, 4096))
            elapsed = time.monotonic() - start
            if elapsed > seconds:
                break
            for byte in chunk:
                if byte == 10:
                    value = None if oversized else parse_reading(line)
                    line.clear()
                    oversized = False
                    if value is not None:
                        samples.append(
                            {"elapsedMs": round(elapsed * 1000), "value": value}
                        )
                        if len(samples) == limit:
                            break
                elif not oversized:
                    if len(line) == MAX_LINE_BYTES:
                        line.clear()
                        oversized = True
                    else:
                        line.append(byte)

    if not samples:
        raise ValueError(
            "No complete numeric readings arrived. Check the documented serial settings and streaming mode."
        )
    return {"format": CAPTURE_FORMAT, "version": 1, "unit": unit, "samples": samples}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    listing = actions.add_parser("list", help="List serial ports without opening any.")
    capture = actions.add_parser(
        "record",
        help="Listen without writing. Opening a port can briefly change its control lines.",
    )
    for action in (listing, capture):
        action.add_argument("--output", type=Path, help="Write a new UTF-8 JSON file.")
    capture.add_argument("--port", required=True)
    capture.add_argument("--baud", required=True, type=int)
    capture.add_argument("--seconds", type=int, default=10)
    capture.add_argument("--samples", type=int, default=200)
    capture.add_argument("--unit", default="")
    opts = parser.parse_args()

    try:
        if opts.output and opts.output.exists():
            raise ValueError("Choose a new output file. Existing files are preserved.")
        if opts.action == "list":
            payload = inventory()
        else:
            if (
                not 1 <= opts.baud <= 4_000_000
                or not 1 <= opts.seconds <= 60
                or not 1 <= opts.samples <= 200
            ):
                raise ValueError(
                    "Use a baud rate within 1–4000000, a duration of 1–60 seconds, and 1–200 samples."
                )
            unit = opts.unit.strip()
            if len(unit) > 24 or any(not char.isprintable() for char in unit):
                raise ValueError("Use a printable unit label up to 24 characters.")
            payload = record(opts.port, opts.baud, opts.seconds, opts.samples, unit)
        document = json.dumps(payload, indent=2, allow_nan=False) + "\n"
        if opts.output:
            with opts.output.open("x", encoding="utf-8") as output:
                output.write(document)
        else:
            print(document, end="")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")


if __name__ == "__main__":
    main()
