import QtQuick
import QtTest
import Quickshell
import Quickshell.Io
import "../.."

TestCase {
  name: "SiliconVitalsPanel"

  property var sharedSvc: null
  property var mockBar: null
  property var panel: null

  Component {
    id: serviceComponent
    Service {}
  }

  Component {
    id: barComponent
    QtObject {
      id: b
      property color foreground: "#eeeeee"
      property color urgent: "#ff5555"
      property string fontFamily: "monospace"
      property var persistedUpdates: []
      property var shell: QtObject {
        function serviceFor(id) {
          return id === "freesilicon.silicon-vitals" ? sharedSvc : null
        }
        function updateEntryInline(id, entry) {
          var next = b.persistedUpdates.slice()
          next.push({ id: id, entry: entry })
          b.persistedUpdates = next
          return true
        }
      }
    }
  }

  Component {
    id: panelComponent
    Panel {}
  }

  function findProcess(pattern) {
    for (var i = 0; i < ProcessRegistry.processes.length; i++) {
      var p = ProcessRegistry.processes[i]
      if (!p.running) continue
      var cmd = JSON.stringify(p.command || [])
      if (cmd.indexOf(pattern) !== -1) return p
    }
    return null
  }

  function settleService(telemetryOut, modelsOut, dictOut) {
    var tp = findProcess("@@THERMAL")
    var mp = findProcess("omarchy-models status")
    var dp = findProcess("omarchy-default-dictation")
    if (tp) tp.complete(0, telemetryOut, "")
    if (mp) mp.complete(0, modelsOut, "")
    if (dp) dp.complete(0, dictOut, "")
  }

  function init() {
    sharedSvc = serviceComponent.createObject(this)
    verify(sharedSvc !== null)
    mockBar = barComponent.createObject(this)
    verify(mockBar !== null)
    panel = panelComponent.createObject(this, {
      bar: mockBar,
      settings: { temperatureUnit: "C", refreshInterval: "5", showPowerInBar: true, showAcceleratorInBar: true }
    })
    verify(panel !== null)
    wait(1)
  }

  function cleanup() {
    if (panel) panel.destroy()
    if (mockBar) mockBar.destroy()
    if (sharedSvc) sharedSvc.destroy()
    panel = null
    mockBar = null
    sharedSvc = null
  }

  function test_shared_service_bar_pill_and_settings() {
    compare(panel.sharedService, sharedSvc)
    compare(panel.service, sharedSvc)

    var phoneOut = [
      "@@META",
      "arch\taarch64",
      "model\tGeneric Pixel ARM64 Phone",
      "@@THERMAL",
      "thermal_zone0\tsoc_thermal\t41000",
      "@@POWER",
      "battery\tBattery\tDischarging\t82\t300\t4000000\t\t\t"
    ].join("\n")

    var modelsRunning = JSON.stringify({
      models: {
        "qwen3.8-4b": { recipe: "qwen3.8-4b", name: "Qwen 3.8 4B", kind: "text", unit: "active", sub_state: "running" }
      },
      last: "qwen3.8-4b"
    })

    settleService(phoneOut, modelsRunning, "backend\tearwig\navailable\t1\nstate\tidle\n")

    compare(panel.barPillText, "41°C · 82% · AI")
    compare(panel.aiActive, true)
    compare(panel.thermalAlert, false)

    // Toggle temperature unit -> persists to shell and updates bar pill to Fahrenheit
    panel.toggleTemperatureUnit()
    compare(panel.settings.temperatureUnit, "F")
    compare(mockBar.persistedUpdates.length, 1)
    compare(panel.barPillText, "106°F · 82% · AI")

    // Cycle refresh interval -> 5 -> 10
    panel.cycleRefreshInterval()
    compare(panel.settings.refreshInterval, "10")
    compare(sharedSvc.refreshIntervalSec, 10)

    // Open and close lifecycle
    panel.open()
    compare(panel.opened, true)
    panel.close()
    compare(panel.opened, false)
  }
}
