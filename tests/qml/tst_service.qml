import QtQuick
import QtTest
import Quickshell
import Quickshell.Io
import "../.."
import "../../Model.js" as Model

TestCase {
  name: "SiliconVitalsService"

  property var service: null

  Component {
    id: serviceComponent
    Service {}
  }

  function init() {
    Quickshell.resetDetachedCommands()
    service = serviceComponent.createObject(this)
    verify(service !== null)
    wait(1)
  }

  function cleanup() {
    if (service) service.destroy()
    service = null
  }

  function findProcess(pattern) {
    for (var i = 0; i < ProcessRegistry.processes.length; i++) {
      var p = ProcessRegistry.processes[i]
      var cmd = JSON.stringify(p.command || [])
      if (cmd.indexOf(pattern) !== -1) return p
    }
    return null
  }

  function completeAll(telemetryOut, modelsOut, dictOut) {
    var tp = findProcess("@@THERMAL")
    var mp = findProcess("omarchy-models status")
    var dp = findProcess("omarchy-default-dictation")
    verify(tp !== null)
    verify(mp !== null)
    verify(dp !== null)
    tp.complete(0, telemetryOut, "")
    mp.complete(0, modelsOut, "")
    dp.complete(0, dictOut, "")
    compare(service.busy, false)
    compare(service.probed, true)
  }

  function test_phone_telemetry_and_actions() {
    var phoneOut = [
      "@@META",
      "arch\taarch64",
      "model\tGeneric Pixel ARM64 Phone",
      "@@THERMAL",
      "thermal_zone0\tsoc_thermal\t42100",
      "@@POWER",
      "battery\tBattery\tDischarging\t78\t308\t4100000\t\t\t",
      "@@DEVFREQ",
      "1c00000.gpu\tgpu_devfreq\t650000000\t150000000\t900000000\tsimple_ondemand\t44",
      "@@DRM",
      "renderD128\t/dev/dri/renderD128\tpvr",
      "@@ACCEL",
      "/dev/edgetpu-soc",
      "@@NVIDIA",
      "@@MEMINFO",
      "MemTotal:       12288000 kB",
      "MemAvailable:    7372800 kB"
    ].join("\n")

    var modelsIdle = JSON.stringify({
      models: {
        "qwen3.8-4b": { recipe: "qwen3.8-4b", name: "Qwen 3.8 4B", kind: "text", unit: "inactive", sub_state: "dead" }
      },
      last: "qwen3.8-4b",
      ram_total_gib: 12.0
    })

    completeAll(phoneOut, modelsIdle, "backend\tearwig\navailable\t1\nstate\tidle\n")

    compare(service.telemetry.platform.formFactor, "phone")
    compare(service.telemetry.thermals.socC, 42.1)
    compare(service.telemetry.power.batteryPercent, 78)
    compare(service.telemetry.accelerators.nodes.length, 1)
    compare(service.models.state, "idle")
    compare(service.dictation.backend, "earwig")

    // Toggle AI starts primary model
    verify(service.toggleAiModel())
    var actionProc = findProcess("\"start\"")
    verify(actionProc !== null)
    compare(actionProc.command, ["omarchy-models", "start", "qwen3.8-4b"])
    actionProc.complete(0, "", "")

    // Settle follow-up refresh with active model
    var modelsActive = JSON.stringify({
      models: {
        "qwen3.8-4b": { recipe: "qwen3.8-4b", name: "Qwen 3.8 4B", kind: "text", unit: "active", sub_state: "running" }
      },
      last: "qwen3.8-4b"
    })
    completeAll(phoneOut, modelsActive, "backend\tearwig\navailable\t1\nstate\tidle\n")
    compare(service.models.state, "running")

    // Toggle AI stops active model
    verify(service.toggleAiModel())
    var stopProc = findProcess("\"stop\"")
    verify(stopProc !== null)
    compare(stopProc.command, ["omarchy-models", "stop", "qwen3.8-4b"])
    stopProc.complete(0, "", "")
    completeAll(phoneOut, modelsIdle, "backend\tearwig\navailable\t1\nstate\tidle\n")

    // Toggle dictation executes omarchy-dictation toggle
    verify(service.toggleDictation())
    var dictProc = findProcess("omarchy-dictation")
    verify(dictProc !== null)
    compare(dictProc.command, ["omarchy-dictation", "toggle"])
    dictProc.complete(0, "", "")
    completeAll(phoneOut, modelsIdle, "backend\tearwig\navailable\t1\nstate\trecording\n")
    compare(service.dictation.recording, true)
  }

  function test_gb10_desktop_and_coalesced_refresh() {
    var gb10Out = [
      "@@META",
      "arch\taarch64",
      "model\tNVIDIA DGX Spark GB10",
      "@@THERMAL",
      "thermal_zone0\tsoc-thermal\t54000",
      "@@POWER",
      "@@DEVFREQ",
      "@@DRM",
      "renderD128\t/dev/dri/renderD128\tnvidia-drm",
      "@@ACCEL",
      "@@NVIDIA",
      "NVIDIA GB10, 56, 42, 1800, 2400, 18432, 131072, 62.5",
      "@@MEMINFO",
      "MemTotal:       134217728 kB",
      "MemAvailable:    96000000 kB"
    ].join("\n")

    // Request refresh while initial probe is still running -> queues refreshPending
    service.refresh()
    compare(service.refreshPending, true)

    completeAll(gb10Out, '{"installed":false}', "backend\t\navailable\t0\nstate\tunconfigured\n")
    wait(5)

    // Queued follow-up refresh should have started automatically
    completeAll(gb10Out, '{"installed":false}', "backend\t\navailable\t0\nstate\tunconfigured\n")
    compare(service.telemetry.platform.formFactor, "desktop-gb10")
    compare(service.telemetry.nvidia.gpus[0].utilPercent, 42)
    compare(service.models.installed, false)
  }

  function test_inactive_service_does_not_refresh() {
    completeAll("@@META\narch\taarch64\n", '{"installed":false}', "")
    service.active = false
    service.refresh()
    compare(service.busy, false)
  }
}
