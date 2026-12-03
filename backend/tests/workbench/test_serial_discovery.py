from types import SimpleNamespace

from serial.tools.list_ports_common import ListPortInfo

from Hardware_Tester_App import create_app
from Hardware_Tester_App.auth import required_role
from Hardware_Tester_App import serial_discovery


def test_inventory_lists_usb_metadata_without_opening(monkeypatch, tmp_path):
    item = ListPortInfo("COM4")
    item.vid, item.pid = 0x1234, 0x56
    item.manufacturer, item.product = "Fixture vendor", "USB serial adapter"
    item.serial_number = "device-unique-identifier"
    monkeypatch.setattr(serial_discovery.list_ports, "comports", lambda: [item])

    def unexpected_open(*args, **kwargs):
        raise AssertionError("Reading the inventory opened a port")

    monkeypatch.setattr(serial_discovery.serial, "Serial", unexpected_open)
    for enabled in (False, True):
        app = create_app(
            "testing",
            {
                "LAB_DB_PATH": str(tmp_path / f"discovery-{enabled}.sqlite3"),
                "LAB_WORKER": False,
                "LAB_ALLOW_HARDWARE": enabled,
            },
        )
        try:
            result = app.test_client().get("/api/lab/discovery/serial").get_json()
            assert result["enabled"] is enabled
            if enabled:
                assert result["ports"] == [
                    {
                        "port": "COM4",
                        "usbId": "1234:0056",
                        "manufacturer": "Fixture vendor",
                        "product": "USB serial adapter",
                    }
                ]
            else:
                assert "ports" not in result
        finally:
            app.extensions["lab"].close()
    assert required_role("/api/lab/discovery/serial", "GET") == "operator"


def test_recorder_discards_partial_and_invalid_lines_and_closes_at_limit(monkeypatch):
    class Port:
        def __init__(self, port, baudrate, timeout):
            assert port is None and baudrate == 115200 and timeout == 0.1
            self.data = bytearray(b'2.4\n{"value":18.25}\nNAN\n{"value":true}\n')
            self.data.extend(b"0" * 513 + b"\n-2.5\r\n6\n")
            self.closed = False
            self.opened = False

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            self.closed = True

        @property
        def in_waiting(self):
            return len(self.data)

        def open(self):
            assert self.port == "COM4" and self.rts is False and self.dtr is False
            self.opened = True

        def read(self, size):
            assert self.opened
            count = min(size, 23)
            chunk = bytes(self.data[:count])
            del self.data[:count]
            return chunk

    port = Port(None, 115200, 0.1)
    monkeypatch.setattr(
        serial_discovery, "inventory", lambda: {"ports": [{"port": "COM4"}]}
    )
    monkeypatch.setattr(serial_discovery.serial, "Serial", lambda **kwargs: port)
    times = iter(range(100))
    monkeypatch.setattr(
        serial_discovery, "time", SimpleNamespace(monotonic=lambda: next(times) / 100)
    )
    result = serial_discovery.record("COM4", 115200, 10, 2, "ppm")
    assert port.closed
    assert result["unit"] == "ppm"
    assert [reading["value"] for reading in result["samples"]] == [18.25, -2.5]
    assert result["samples"][1]["elapsedMs"] > result["samples"][0]["elapsedMs"]
