# Phase 6 · Discover and replay serial telemetry

Open **Devices → Discover and record** to identify serial interfaces, review a recording, and save a simulator scenario. Use **Load sample recording** for a simulated particle sensor with readings in ppm. This workflow runs locally and uses no model calls.

## Identify the interface

**Find ports on engine host** shows the serial ports visible to Flask, their manufacturer and product names when available, and the USB vendor and product ID. An ID may describe a USB-to-serial adapter. The inventory leaves ports closed and omits their serial numbers. On a shared installation, engine-host inventory requires operator access and `LAB_ALLOW_HARDWARE=true`.

A Docker engine sees only devices exposed to its container. Run the helper on Windows from the checkout with Python and the workbench dependencies installed. To run just the helper, install pySerial in a dedicated environment and use that environment's Python for the commands below.

```powershell
python -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install pyserial==3.5
```

Import `serial-ports.json` in the discovery tab.

```powershell
.\backend\.venv\Scripts\python.exe backend/Hardware_Tester_App/serial_discovery.py list --output serial-ports.json
```

## Record an observed signal

Confirm the device's interface and serial settings before selecting the port. This first recorder supports 8 data bits, no parity, one stop bit, and no flow control. It listens for newline-delimited numbers or JSON objects with a numeric `value` field. Each captured value gets a receive timestamp relative to the start of the recording. The helper discards the first line in case it joined the stream midway through a message. It also skips malformed or oversized lines.

Use a known, safe bench setup when opening the port. The helper requests inactive DTR and RTS and sends no serial data. Some drivers and adapters can briefly toggle control lines during opening. The example uses a device that streams at 115200 baud and reports in ppm. Change the port, baud rate, and unit for your equipment. A silent device may need a documented read via its own driver. The recorder has no active probe mode.

```powershell
.\backend\.venv\Scripts\python.exe backend/Hardware_Tester_App/serial_discovery.py record --port COM4 --baud 115200 --unit ppm --output recording.json
```

Recording stops at 200 samples or 10 seconds by default. Use `--seconds` for a 1–60 second window and `--samples` for a 1–200 sample cap. The unit is a label you supply. Existing output files are preserved.

## Review and replay

Import `recording.json`. Review the timestamps, values, and observed range. For files with over 20 samples, select the first reading of the window to replay. Save a named scenario from an administrator account on an idle Flask engine. The scenario library retains the selected numeric values, and its editor can adjust each stage.

To use it, apply the saved scenario in a **simulated device's** inspector, connect the simulated device, and use **Test connection** or a read-only test plan. Each simulated read consumes a staged value and the final stage repeats. **Restart sequence** returns to the first reading. Choose a device profile with the same measurement unit. Recorded values and the observed range are evidence from the capture. Set validation limits from the device's specifications or your test requirements.

Turn on **Use recorded pauses between reads** to add the gaps between selected samples as per-read delays. The preview shows how pauses over 2000 ms will be shortened. Step timeouts still apply. Several readings received in the same serial buffer can have the same receive timestamp. Playback follows test requests and the recorded data has receive-time resolution.

## Import from a telemetry gateway

Another recorder can produce the same versioned file. Supply 1–200 finite values in order, with nonnegative whole-millisecond timestamps. The unit is optional and can be up to 24 characters. The app reads the file locally until you explicitly save the scenario.

```json
{
  "format": "hardware-tester-telemetry",
  "version": 1,
  "unit": "ppb",
  "samples": [
    { "elapsedMs": 0, "value": 8.4 },
    { "elapsedMs": 250, "value": 9.1 }
  ]
}
```
