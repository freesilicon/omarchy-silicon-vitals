# Silicon Vitals — Omarchy & Omamobile Quickshell Plugin

A clean-room Quickshell bar widget and background service plugin for **Omarchy 4.6** and **Omamobile** that surfaces live silicon telemetry, accelerator status, local AI models, and dictation controls using strictly standard Linux `sysfs`, `devfreq`, DRM, POSIX device nodes, and Omarchy CLI contracts.

## Features

- **Adaptive Bar Pill (`Panel.qml`):** Compact status pill that automatically adapts to the host form factor:
  - **ARM64 Phone:** SoC temperature + battery percentage (+ `AI` / `MIC` badge when active).
  - **ARM64 Laptop:** SoC temperature + battery percentage (+ active AI/dictation/GPU badge).
  - **Desktop / DGX Spark GB10:** SoC/GPU temperature + wattage or GPU utilization + `AI` badge.
- **Thermals & Power:** Reads `/sys/class/thermal/thermal_zone*`, `/sys/class/power_supply/*`, and `/proc/meminfo` in a single bounded probe per refresh interval.
- **GPU & Memory Fabric:** Reads `/sys/class/devfreq/*` (GPU, memory-fabric/DDR/LLCC/NoC, NPU governors and frequencies), discovers `/dev/dri/renderD*` DRM render nodes and drivers via `uevent`, and supports `nvidia-smi` fallback on NVIDIA / GB10 systems.
- **Accelerators:** Checks standard POSIX device nodes (`/dev/edgetpu-soc`, `/dev/accel/accel*`, `/dev/fastrpc-*`, `/dev/npu*`, `/dev/hailo*`).
- **Local AI & Dictation Controls:** Reads `omarchy-models status --json` with 1-click Start/Stop (`[a]` shortcut) and `omarchy-default-dictation` (`earwig`, `voxtype`, `hex`, `superwhisper`) with 1-click Toggle (`[d]` shortcut).
- **Shared Multi-Monitor Service:** Uses `Service.qml` registered once per shell via `bar.shell.serviceFor("freesilicon.silicon-vitals")`, falling back cleanly to a widget-local service when needed.

## Installation

```bash
omarchy plugin add <repo-url>
omarchy plugin validate ~/.config/omarchy/plugins/freesilicon.silicon-vitals
```

Or copy/clone into `~/.config/omarchy/plugins/freesilicon.silicon-vitals` and add `freesilicon.silicon-vitals` to your bar layout in `~/.config/omarchy/shell.json`.

## IPC

```bash
omarchy-shell freesilicon.silicon-vitals toggle
omarchy-shell freesilicon.silicon-vitals refresh
omarchy-shell freesilicon.silicon-vitals toggleAi
omarchy-shell freesilicon.silicon-vitals toggleDictation
omarchy-shell freesilicon.silicon-vitals status
```

## Testing

```bash
./tests/run
```

Runs Node unit tests (including real bash probe execution against temporary mock `/sys`, `/dev`, and `/proc` trees), `Panel.qml` / `manifest.json` contract assertions, and `qmltestrunner` QML component tests.

## License

MIT — see [LICENSE](LICENSE).
