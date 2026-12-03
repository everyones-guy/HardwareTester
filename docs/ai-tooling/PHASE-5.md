# Phase 5 · Guided device setup

## Create where you need it

- **Devices → Inspector** and **Test bench** offer **Add new device** in the device selectors. The wizard returns to the same screen with the new device selected and disconnected.
- **Test bench → Test plan** offers **Add new plan** when a device is selected in a connected Flask workspace. The test builder starts on that device’s profile. Save the read-only draft and choose **Use plan in Test bench**.
- **Devices** and **Test bench** offer **Add new scenario** in the simulator’s scenario selector. Save the scenario to return with it selected. Choose **Apply scenario** to put it on the device.
- **Validation suites** offers **Add new suite** and **Add new simulated device** beside existing entries in the selectors. A new suite target starts on the required hardware profile.

The shared library and device creation actions use the existing workspace permissions. The wizard saves setup metadata alongside the device. Run **Test connection** when the device is connected to verify the reading before launching a plan.

## Choose a profile and a connection

A device profile defines the reading, units, test range, and whether it exposes output control. The **Pressure gauge** profile uses kPa, starts at 350 kPa in simulation, and supports read-only tests. Its built-in 0–1,000 kPa band is a bench default. Use a custom read-only test plan for the installed instrument’s actual range.

Choose **Custom sensor** to name a measurement, enter its unit, and set the default test range. The starter profiles include concentration in ppm or ppb, picker arm position in mm, conveyor belt speed in m/min, and feeder rate in parts/min. Replace the sample limits with the range you want to test. Use one device entry per signal when a machine exposes several readings.

Custom measurements are read-only. The workspace profile list includes custom measurements from devices on the bench. Reusing a profile copies its values into the new device. A saved device and its recorded runs keep the measurement settings in workspace archives. The connected responder supplies a numeric reading in the chosen unit.

| Setup | What HardwareTester connects to |
| --- | --- |
| Virtual device | Built-in simulation in either engine |
| USB / RS-232 serial | A JSON responder on the configured serial port and baud rate |
| MQTT device | A broker and base topic for a HardwareTester JSON responder |
| Wi-Fi device via MQTT | A Wi-Fi device or bridge exposing that same MQTT responder |
| Bluetooth LE via MQTT gateway | A separate gateway that pairs with the device and exposes numeric telemetry |
| OBD-II via MQTT gateway | A separate read-only diagnostics gateway that exposes a selected numeric vehicle reading |
| HTTP / REST via MQTT gateway | A gateway that reads the HTTP device and publishes its numeric response |

Every setup can be simulated. Live serial and MQTT need a Flask workspace with hardware adapters enabled and a responder that implements the [HardwareTester JSON protocol](../../WORKBENCH.md#optional-hardware-adapters). Bluetooth LE, OBD-II, and HTTP recipes use MQTT on the HardwareTester side and enforce read-only telemetry. Pairing, vehicle protocol decoding, and HTTP mapping take place on the external gateway. The wizard records the setup and connection details. Connect explicitly from Devices.
