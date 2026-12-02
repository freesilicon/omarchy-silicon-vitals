# Silicon Vitals — Omarchy & Omamobile Quickshell Plugin

A clean-room Quickshell bar widget and background service plugin for **Omarchy 4.6** and **Omamobile** that brings live SoC thermals, battery/power draw, GPU and memory-fabric `devfreq` clocks, POSIX accelerator nodes, and one-tap local AI & dictation controls into a single adaptive bar pill.

## Screenshots

Captured live on Wayland / Quickshell (`Google Pixel 10 Pro Fold`, `aarch64`):

| Bar Pill | Expanded Vitals Panel | Settings Flip View |
|---|---|---|
| ![Compact Bar Pill](assets/01-bar-pill.png) | ![Expanded Vitals Panel](assets/02-panel-expanded.png) | ![Settings Flip View](assets/03-settings-flip.png) |

## Installation

```bash
omarchy-plugin install https://github.com/freesilicon/omarchy-silicon-vitals
```

Or validate a local checkout directly with Omarchy's manifest validator:

```bash
omarchy plugin validate ~/.config/omarchy/plugins/freesilicon.silicon-vitals
```

To place the widget on your bar in `~/.config/omarchy/shell.json`, add `{ "id": "freesilicon.silicon-vitals" }` to `bar.layout.right` (or run `omarchy bar put freesilicon.silicon-vitals`).

## Features

- **Adaptive Bar Pill (`Panel.qml`):** Dynamically scales to its measured label + icon width and adapts across form factors:
  - **ARM64 Phone:** SoC temperature + battery percentage (+ `AI` / `MIC` badge when active).
  - **ARM64 Laptop:** SoC temperature + battery percentage (+ active AI, dictation, or GPU badge).
  - **Desktop / NVIDIA / GB10:** SoC/GPU temperature + wattage or GPU utilization + `AI` badge.
- **Standard Linux Telemetry (`Service.qml` + `Model.js`):**
  - **Thermals & Power:** Reads `/sys/class/thermal/thermal_zone*`, `/sys/class/power_supply/*`, and `/proc/meminfo` in one bounded probe per refresh cycle.
  - **GPU & Memory Fabric:** Reads `/sys/class/devfreq/*` (GPU, DDR/LLCC/NoC/GMC/fabric, NPU clocks, governors, utilization), discovers `/dev/dri/renderD*` DRM render nodes and drivers from `uevent`, and queries `nvidia-smi` when available on discrete/unified NVIDIA systems.
  - **Accelerators:** Standard POSIX checks for `/dev/edgetpu-soc`, `/dev/accel/accel*`, `/dev/fastrpc-*`, `/dev/npu*`, and `/dev/hailo*`.
- **Local AI & Dictation Quick Controls:**
  - Queries `omarchy-models status --json` with 1-click **Start AI / Stop AI** (`[a]` shortcut).
  - Queries `omarchy-default-dictation` (`earwig`, `voxtype`, `hex`, `superwhisper`) with 1-click **Toggle Mic** (`[d]` shortcut).
- **Shared Multi-Monitor Service:** Registers a single `Service.qml` per shell via `bar.shell.serviceFor("freesilicon.silicon-vitals")` so hardware polling runs once regardless of monitor count, with a widget-local fallback when needed.

## IPC

```bash
omarchy-shell freesilicon.silicon-vitals toggle
omarchy-shell freesilicon.silicon-vitals refresh
omarchy-shell freesilicon.silicon-vitals toggleAi
omarchy-shell freesilicon.silicon-vitals toggleDictation
omarchy-shell freesilicon.silicon-vitals openSettings
omarchy-shell freesilicon.silicon-vitals closeSettings
omarchy-shell freesilicon.silicon-vitals status
```

## Testing

```bash
./tests/run
```

Runs:
1. Node unit tests (`tests/*.test.js`), including end-to-end execution of the bash sysfs/devfreq/DRM/accelerator and dictation probes against temporary mock `/sys`, `/dev`, `/proc`, and config trees.
2. Qt6 `qmltestrunner` component and service tests (`tests/qml/`).

## License

MIT — see [LICENSE](LICENSE).
