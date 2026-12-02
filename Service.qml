import QtQuick
import Quickshell
import Quickshell.Io
import "Model.js" as Model

// Shared plugin service instantiated once per shell; bar widgets on every
// monitor bind to this single instance so hardware polling runs once.
Item {
  id: root

  property var shell: null
  property var settings: ({})
  // Widget-local fallback instances go inert when a shared service exists.
  property bool active: true

  // Configurable roots for deterministic fixture testing.
  property string sysfsRoot: "/sys"
  property string devRoot: "/dev"
  property string procRoot: "/proc"
  property string configHome: ""
  property string nvidiaCmd: "nvidia-smi"

  property bool probed: false
  property bool refreshing: false
  property bool refreshPending: false
  property date lastUpdated: new Date(0)
  property string lastError: ""
  property string actionStatus: ""

  property var telemetry: Model.parseTelemetryOutput("")
  property var models: Model.parseModelsStatus("")
  property var dictation: Model.parseDictationStatus("")

  readonly property int refreshIntervalSec: Model.clampRefreshIntervalSec(setting("refreshInterval", "5"))
  readonly property string temperatureUnit: Model.normalizeTemperatureUnit(setting("temperatureUnit", "C"))
  readonly property bool showPowerInBar: setting("showPowerInBar", true) !== false
  readonly property bool showAcceleratorInBar: setting("showAcceleratorInBar", true) !== false

  readonly property bool busy: refreshing || telemetryProcess.running || modelsProcess.running || dictationProcess.running
  readonly property bool actionRunning: modelActionProcess.running || dictationActionProcess.running

  property string _telemetryOutput: ""
  property string _telemetryError: ""
  property string _modelsOutput: ""
  property string _modelsError: ""
  property string _dictationOutput: ""
  property string _dictationError: ""
  property string _actionOutput: ""
  property string _actionError: ""

  function setting(name, fallback) {
    var value = settings ? settings[name] : undefined
    return value === undefined || value === null ? fallback : value
  }

  function refreshIfStale() {
    var updatedAt = lastUpdated instanceof Date ? lastUpdated.getTime() : 0
    if (updatedAt <= 0 || Date.now() - updatedAt >= refreshIntervalSec * 1000) {
      refresh()
    }
  }

  function refresh() {
    if (!active) return
    if (busy) {
      refreshPending = true
      return
    }
    refreshing = true
    lastError = ""

    _telemetryOutput = ""
    _telemetryError = ""
    telemetryProcess.command = Model.telemetryProbeCommand({
      sysRoot: sysfsRoot,
      devRoot: devRoot,
      procRoot: procRoot,
      nvidiaCmd: nvidiaCmd
    })
    telemetryProcess.running = true

    _modelsOutput = ""
    _modelsError = ""
    modelsProcess.command = Model.modelsStatusCommand()
    modelsProcess.running = true

    _dictationOutput = ""
    _dictationError = ""
    dictationProcess.command = Model.dictationProbeCommand(configHome)
    dictationProcess.running = true
  }

  function checkRefreshSettled() {
    if (telemetryProcess.running || modelsProcess.running || dictationProcess.running) return
    refreshing = false
    probed = true
    lastUpdated = new Date()
  }

  function setActionMessage(msg) {
    actionStatus = Model.cleanText(msg, 140)
    actionStatusTimer.restart()
  }

  function startModel(recipe) {
    if (actionRunning) return false
    var target = Model.cleanText(recipe || (models.primaryModel ? models.primaryModel.recipe : models.lastRecipe), 96)
    _actionOutput = ""
    _actionError = ""
    setActionMessage(target ? ("Starting " + target + "…") : "Starting local model…")
    modelActionProcess.command = Model.modelActionCommand("start", target)
    modelActionProcess.running = true
    return true
  }

  function stopModel(recipe) {
    if (actionRunning) return false
    var target = Model.cleanText(recipe || "", 96)
    _actionOutput = ""
    _actionError = ""
    setActionMessage(target ? ("Stopping " + target + "…") : "Stopping local models…")
    modelActionProcess.command = Model.modelActionCommand("stop", target)
    modelActionProcess.running = true
    return true
  }

  function toggleAiModel() {
    if (!models.installed) {
      setActionMessage("omarchy-models CLI not installed")
      return false
    }
    if (models.state === "running" || models.state === "activating") {
      var activeRecipe = models.activeModels && models.activeModels.length > 0 ? models.activeModels[0].recipe : ""
      return stopModel(activeRecipe)
    }
    var target = models.primaryModel ? models.primaryModel.recipe : models.lastRecipe
    return startModel(target)
  }

  function toggleDictation() {
    if (actionRunning) return false
    if (!dictation.available) {
      setActionMessage("omarchy-dictation not available")
      return false
    }
    _actionOutput = ""
    _actionError = ""
    setActionMessage("Toggling " + (dictation.backend || "dictation") + "…")
    dictationActionProcess.command = Model.dictationToggleCommand()
    dictationActionProcess.running = true
    return true
  }

  onBusyChanged: {
    if (busy || !refreshPending) return
    refreshPending = false
    refreshSoon.restart()
  }

  Timer {
    id: refreshTimer
    interval: root.refreshIntervalSec * 1000
    repeat: true
    running: root.active
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  Timer {
    id: refreshSoon
    interval: 0
    repeat: false
    onTriggered: root.refresh()
  }

  Timer {
    id: actionStatusTimer
    interval: 2600
    repeat: false
    onTriggered: root.actionStatus = ""
  }

  Process {
    id: telemetryProcess
    running: false
    command: []
    stdout: StdioCollector {
      id: telemetryStdout
      waitForEnd: true
      onStreamFinished: root._telemetryOutput = text
    }
    stderr: StdioCollector {
      id: telemetryStderr
      waitForEnd: true
      onStreamFinished: root._telemetryError = text
    }
    onExited: function(exitCode) {
      var out = String(telemetryStdout.text || root._telemetryOutput || "")
      var err = String(telemetryStderr.text || root._telemetryError || "")
      if (exitCode === 0 || out !== "") {
        root.telemetry = Model.parseTelemetryOutput(out)
      } else if (err !== "") {
        root.lastError = Model.cleanText(err, 140)
      }
      root.checkRefreshSettled()
    }
  }

  Process {
    id: modelsProcess
    running: false
    command: []
    stdout: StdioCollector {
      id: modelsStdout
      waitForEnd: true
      onStreamFinished: root._modelsOutput = text
    }
    stderr: StdioCollector {
      id: modelsStderr
      waitForEnd: true
      onStreamFinished: root._modelsError = text
    }
    onExited: function(exitCode) {
      var out = String(modelsStdout.text || root._modelsOutput || "")
      if (out !== "") {
        root.models = Model.parseModelsStatus(out)
      } else if (exitCode !== 0) {
        root.models = Model.parseModelsStatus("")
      }
      root.checkRefreshSettled()
    }
  }

  Process {
    id: dictationProcess
    running: false
    command: []
    stdout: StdioCollector {
      id: dictationStdout
      waitForEnd: true
      onStreamFinished: root._dictationOutput = text
    }
    stderr: StdioCollector {
      id: dictationStderr
      waitForEnd: true
      onStreamFinished: root._dictationError = text
    }
    onExited: function(exitCode) {
      var out = String(dictationStdout.text || root._dictationOutput || "")
      if (out !== "") {
        root.dictation = Model.parseDictationStatus(out)
      } else if (exitCode !== 0) {
        root.dictation = Model.parseDictationStatus("")
      }
      root.checkRefreshSettled()
    }
  }

  Process {
    id: modelActionProcess
    running: false
    command: []
    stdout: StdioCollector {
      id: actionStdout
      waitForEnd: true
      onStreamFinished: root._actionOutput = text
    }
    stderr: StdioCollector {
      id: actionStderr
      waitForEnd: true
      onStreamFinished: root._actionError = text
    }
    onExited: function(exitCode) {
      var err = String(actionStderr.text || root._actionError || "")
      var out = String(actionStdout.text || root._actionOutput || "")
      if (exitCode !== 0) {
        root.lastError = Model.cleanText(err || out || "Local AI command failed", 140)
        root.setActionMessage(root.lastError)
      } else {
        root.setActionMessage("Local AI updated")
      }
      root.refresh()
    }
  }

  Process {
    id: dictationActionProcess
    running: false
    command: []
    stdout: StdioCollector {
      id: dictActionStdout
      waitForEnd: true
      onStreamFinished: root._actionOutput = text
    }
    stderr: StdioCollector {
      id: dictActionStderr
      waitForEnd: true
      onStreamFinished: root._actionError = text
    }
    onExited: function(exitCode) {
      var err = String(dictActionStderr.text || root._actionError || "")
      if (exitCode !== 0) {
        root.lastError = Model.cleanText(err || "Dictation toggle failed", 140)
        root.setActionMessage(root.lastError)
      } else {
        root.setActionMessage("Dictation toggled")
      }
      root.refresh()
    }
  }

  function statusJson() {
    var gpu = telemetry && telemetry.devfreq ? telemetry.devfreq.gpu : null
    var accels = telemetry && telemetry.accelerators ? telemetry.accelerators.nodes : []
    return JSON.stringify({
      platform: telemetry ? telemetry.platform : null,
      thermals: telemetry ? {
        socC: telemetry.thermals.socC,
        peakC: telemetry.thermals.peakC,
        status: telemetry.thermals.status,
        zoneCount: telemetry.thermals.zones.length
      } : null,
      power: telemetry ? {
        present: telemetry.power.present,
        batteryPercent: telemetry.power.batteryPercent,
        watts: telemetry.power.watts,
        status: telemetry.power.status
      } : null,
      gpuCurHz: gpu ? gpu.curHz : 0,
      devfreqCount: telemetry && telemetry.devfreq ? telemetry.devfreq.devices.length : 0,
      drmCount: telemetry && telemetry.drm ? telemetry.drm.devices.length : 0,
      nvidiaCount: telemetry && telemetry.nvidia ? telemetry.nvidia.gpus.length : 0,
      acceleratorCount: accels ? accels.length : 0,
      acceleratorKind: accels && accels.length > 0 ? accels[0].kind : "",
      modelsState: models ? models.state : "unavailable",
      primaryModel: models && models.primaryModel ? models.primaryModel.name : "",
      dictation: dictation || null,
      dictationState: dictation ? dictation.state : "unconfigured",
      temperatureUnit: temperatureUnit,
      error: lastError || ""
    })
  }

  Loader {
    active: root.active
    sourceComponent: Component {
      IpcHandler {
        target: "freesilicon.silicon-vitals.service"
        function status(): string { return root.statusJson() }
        function refresh(): string { root.refresh(); return "ok" }
        function toggleAi(): string { return root.toggleAiModel() ? "ok" : "unavailable" }
        function toggleDictation(): string { return root.toggleDictation() ? "ok" : "unavailable" }
      }
    }
  }
}
