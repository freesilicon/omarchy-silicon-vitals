// Clean-room telemetry, local AI, and dictation model helpers for the
// Silicon Vitals Omarchy/Omamobile Quickshell plugin.
// Reads strictly standard Linux sysfs/devfreq/DRM/POSIX device paths and
// public Omarchy CLI surfaces (omarchy-models, omarchy-default-dictation).

var TELEMETRY_BYTE_LIMIT = 512 * 1024
var CLI_BYTE_LIMIT = 512 * 1024
var ERROR_BYTE_LIMIT = 32 * 1024
var COMMAND_TIMEOUT_SEC = 10

var THERMAL_WARM_C = 65
var THERMAL_HOT_C = 80

function cleanText(value, maxLen) {
  var limit = maxLen && maxLen > 0 ? maxLen : 160
  var text = String(value === undefined || value === null ? "" : value)
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (text.length > limit) return text.substring(0, limit - 1) + "…"
  return text
}

function normalizeModelName(raw) {
  var text = cleanText(raw, 96)
  if (!text) return ""
  var stripped = text.replace(/\s*\([^)]*\)(?:\s+(?:Stage|Rev|EVT|DVT|PVT)\b.*)?$/i, "").trim()
  return stripped || text
}

function shellQuote(value) {
  return "'" + String(value || "").replace(/'/g, "'\\''") + "'"
}

function clampRefreshIntervalSec(raw) {
  var n = parseInt(String(raw || "5"), 10)
  if (!isFinite(n)) return 5
  if (n < 2) return 2
  if (n > 60) return 60
  return n
}

function normalizeTemperatureUnit(raw) {
  return String(raw || "C").toUpperCase() === "F" ? "F" : "C"
}

function formatTemp(celsius, unit) {
  if (celsius === null || celsius === undefined || !isFinite(Number(celsius))) return "--"
  var c = Number(celsius)
  if (normalizeTemperatureUnit(unit) === "F") {
    return Math.round(c * 9 / 5 + 32) + "°F"
  }
  return Math.round(c) + "°C"
}

function formatFreqMhz(hzOrKhz) {
  var raw = Number(hzOrKhz)
  if (!isFinite(raw) || raw <= 0) return "--"
  // Linux devfreq reports frequencies in Hz (e.g. 600000000 for 600 MHz).
  var mhz = raw >= 1000000 ? raw / 1000000 : (raw >= 1000 ? raw / 1000 : raw)
  if (mhz >= 1000) return (mhz / 1000).toFixed(2).replace(/\.?0+$/, "") + " GHz"
  return Math.round(mhz) + " MHz"
}

function formatWatts(watts) {
  if (watts === null || watts === undefined || !isFinite(Number(watts))) return "--"
  var abs = Math.abs(Number(watts))
  var sign = Number(watts) < 0 ? "-" : ""
  if (abs >= 10) return sign + abs.toFixed(1) + "W"
  return sign + abs.toFixed(1) + "W"
}

function formatGib(gib) {
  if (gib === null || gib === undefined || !isFinite(Number(gib)) || Number(gib) < 0) return "--"
  return Number(gib).toFixed(1) + " GiB"
}

// Builds a single bounded bash snapshot probe that reads standard Linux sysfs,
// devfreq, DRM render nodes, POSIX accelerator devices, /proc/meminfo, and
// optional nvidia-smi without spawning per-metric subprocesses.
function telemetryProbeCommand(options) {
  var opts = options || {}
  var sysRoot = String(opts.sysRoot || "/sys")
  var devRoot = String(opts.devRoot || "/dev")
  var procRoot = String(opts.procRoot || "/proc")
  var nvidiaCmd = String(opts.nvidiaCmd || "nvidia-smi")

  var script = [
    "set -u",
    "SYS_ROOT=" + shellQuote(sysRoot),
    "DEV_ROOT=" + shellQuote(devRoot),
    "PROC_ROOT=" + shellQuote(procRoot),
    "NVIDIA_CMD=" + shellQuote(nvidiaCmd),
    "read_first() { [ -r \"$1\" ] && head -c 256 \"$1\" 2>/dev/null | tr -d '\\0\\r\\n' || true; }",
    "printf '@@META\\n'",
    "ARCH=$(uname -m 2>/dev/null || echo unknown)",
    "MODEL=$(read_first \"$PROC_ROOT/device-tree/model\")",
    "if [ -z \"$MODEL\" ]; then MODEL=$(read_first \"$SYS_ROOT/devices/virtual/dmi/id/product_name\"); fi",
    "printf 'arch\\t%s\\n' \"$ARCH\"",
    "printf 'model\\t%s\\n' \"$MODEL\"",
    "printf '@@THERMAL\\n'",
    "for z in \"$SYS_ROOT\"/class/thermal/thermal_zone*; do",
    "  [ -d \"$z\" ] || continue",
    "  t=$(read_first \"$z/type\")",
    "  v=$(read_first \"$z/temp\")",
    "  [ -n \"$v\" ] && printf '%s\\t%s\\t%s\\n' \"${z##*/}\" \"$t\" \"$v\"",
    "done",
    "printf '@@POWER\\n'",
    "for p in \"$SYS_ROOT\"/class/power_supply/*; do",
    "  [ -d \"$p\" ] || continue",
    "  ptype=$(read_first \"$p/type\")",
    "  pstatus=$(read_first \"$p/status\")",
    "  pcap=$(read_first \"$p/capacity\")",
    "  ptemp=$(read_first \"$p/temp\")",
    "  ppow=$(read_first \"$p/power_now\")",
    "  pcur=$(read_first \"$p/current_now\")",
    "  pvolt=$(read_first \"$p/voltage_now\")",
    "  ponline=$(read_first \"$p/online\")",
    "  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' \"${p##*/}\" \"$ptype\" \"$pstatus\" \"$pcap\" \"$ptemp\" \"$ppow\" \"$pcur\" \"$pvolt\" \"$ponline\"",
    "done",
    "printf '@@DEVFREQ\\n'",
    "for d in \"$SYS_ROOT\"/class/devfreq/*; do",
    "  [ -d \"$d\" ] || continue",
    "  dname=$(read_first \"$d/name\")",
    "  [ -n \"$dname\" ] || dname=\"${d##*/}\"",
    "  cur=$(read_first \"$d/cur_freq\")",
    "  min=$(read_first \"$d/min_freq\")",
    "  max=$(read_first \"$d/max_freq\")",
    "  gov=$(read_first \"$d/governor\")",
    "  load=$(read_first \"$d/load\")",
    "  if [ -z \"$load\" ]; then load=$(read_first \"$d/utilization\"); fi",
    "  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' \"${d##*/}\" \"$dname\" \"$cur\" \"$min\" \"$max\" \"$gov\" \"$load\"",
    "done",
    "printf '@@DRM\\n'",
    "for r in \"$DEV_ROOT\"/dri/renderD*; do",
    "  [ -e \"$r\" ] || continue",
    "  node=\"${r##*/}\"",
    "  drv=''",
    "  uev=\"$SYS_ROOT/class/drm/$node/device/uevent\"",
    "  if [ -r \"$uev\" ]; then",
    "    drv=$(grep -m1 '^DRIVER=' \"$uev\" 2>/dev/null | cut -d= -f2- | tr -d '\\r\\n' || true)",
    "  fi",
    "  printf '%s\\t%s\\t%s\\n' \"$node\" \"$r\" \"$drv\"",
    "done",
    "printf '@@ACCEL\\n'",
    "for n in \"$DEV_ROOT\"/edgetpu-soc \"$DEV_ROOT\"/accel/accel* \"$DEV_ROOT\"/fastrpc-* \"$DEV_ROOT\"/npu* \"$DEV_ROOT\"/hailo*; do",
    "  [ -e \"$n\" ] || continue",
    "  printf '%s\\n' \"$n\"",
    "done",
    "printf '@@NVIDIA\\n'",
    "if command -v \"$NVIDIA_CMD\" >/dev/null 2>&1; then",
    "  \"$NVIDIA_CMD\" --query-gpu=name,temperature.gpu,utilization.gpu,clocks.current.graphics,clocks.max.graphics,memory.used,memory.total,power.draw --format=csv,noheader,nounits 2>/dev/null || true",
    "fi",
    "printf '@@MEMINFO\\n'",
    "if [ -r \"$PROC_ROOT/meminfo\" ]; then",
    "  grep -E '^(MemTotal|MemAvailable|MemFree):' \"$PROC_ROOT/meminfo\" 2>/dev/null || true",
    "fi"
  ].join("\n")

  return ["bash", "-c", script]
}

function classifyDevfreqRole(id, name) {
  var hay = (String(id || "") + " " + String(name || "")).toLowerCase()
  if (/(gpu|adreno|kgsl|panthor|mali|pvr|powervr|drm|3d)/.test(hay)) return "gpu"
  if (/(npu|tpu|edgetpu|dsp|cdsp|hexagon|aiu|dla)/.test(hay)) return "npu"
  if (/(ddr|dram|emc|mem|memlat|llcc|noc|fabric|fab|gmc|bus|cci|bwmon|l3|snoc|bimc|ufs)/.test(hay)) return "fabric"
  return "other"
}

function classifyAcceleratorNode(nodePath) {
  var p = String(nodePath || "").toLowerCase()
  if (p.indexOf("edgetpu") !== -1) return { kind: "tpu", label: "EdgeTPU" }
  if (p.indexOf("fastrpc") !== -1) return { kind: "npu", label: "DSP / NPU (FastRPC)" }
  if (p.indexOf("/accel/") !== -1) return { kind: "accel", label: "Linux Accel" }
  if (p.indexOf("hailo") !== -1) return { kind: "npu", label: "Hailo NPU" }
  if (p.indexOf("npu") !== -1) return { kind: "npu", label: "NPU" }
  return { kind: "accel", label: "Accelerator" }
}

function classifyPlatform(arch, modelName, power, nvidia, devfreq) {
  var model = String(modelName || "")
  var lower = model.toLowerCase()
  var archStr = String(arch || "unknown").toLowerCase()
  var hasBattery = !!(power && power.present)
  var hasNvidia = !!(nvidia && nvidia.available && nvidia.gpus.length > 0)

  if (hasNvidia && (/gb10|spark|ascent|gx10/.test(lower) || archStr === "aarch64" || archStr === "arm64")) {
    return {
      arch: archStr,
      modelName: cleanText(model, 80) || "DGX Spark GB10",
      formFactor: "desktop-gb10",
      label: "Spark GB10"
    }
  }
  if (hasBattery && /(pixel|phone|handset|mobile)/.test(lower)) {
    return {
      arch: archStr,
      modelName: cleanText(model, 80) || "ARM64 Phone",
      formFactor: "phone",
      label: "Phone"
    }
  }
  if (hasBattery && (archStr === "aarch64" || archStr === "arm64") && (/(snapdragon|qualcomm|x1|thinkpad|zenbook|vivobook|laptop|book)/.test(lower) || hasNvidia === false)) {
    // Distinguish phone vs ARM laptop when model string mentions laptop/Snapdragon,
    // or default battery+EdgeTPU/mobile thermal profile to phone.
    if (/(snapdragon|qualcomm|x1|thinkpad|zenbook|vivobook|laptop|book|asahi|macbook)/.test(lower)) {
      return {
        arch: archStr,
        modelName: cleanText(model, 80) || "ARM64 Laptop",
        formFactor: "arm-laptop",
        label: "ARM Laptop"
      }
    }
    return {
      arch: archStr,
      modelName: cleanText(model, 80) || "ARM64 Mobile",
      formFactor: "phone",
      label: "Mobile"
    }
  }
  if (hasBattery) {
    return {
      arch: archStr,
      modelName: cleanText(model, 80) || "Laptop",
      formFactor: "laptop",
      label: "Laptop"
    }
  }
  return {
    arch: archStr,
    modelName: cleanText(model, 80) || (hasNvidia ? "NVIDIA Workstation" : "Linux Host"),
    formFactor: hasNvidia ? "desktop-nvidia" : "desktop",
    label: hasNvidia ? "NVIDIA" : "Desktop"
  }
}

function parseThermalZone(cols) {
  if (cols.length < 3) return null
  var rawTemp = Number(cols[2])
  if (!isFinite(rawTemp)) return null
  // Linux thermal_zone temp is millidegrees Celsius (values > 1000 or < -1000).
  var tempC = Math.abs(rawTemp) >= 500 ? rawTemp / 1000 : rawTemp
  if (tempC < -40 || tempC > 160) return null
  return {
    id: cleanText(cols[0], 48),
    type: cleanText(cols[1] || cols[0], 48),
    tempC: Math.round(tempC * 10) / 10
  }
}

function parsePowerSupply(cols) {
  if (cols.length < 2) return null
  var name = cleanText(cols[0], 48)
  var type = cleanText(cols[1], 32)
  var status = cleanText(cols[2] || "Unknown", 32)
  var capRaw = cols[3] !== "" ? Number(cols[3]) : NaN
  var tempRaw = cols[4] !== "" ? Number(cols[4]) : NaN
  var powerNowRaw = cols[5] !== "" ? Number(cols[5]) : NaN
  var currentNowRaw = cols[6] !== "" ? Number(cols[6]) : NaN
  var voltageNowRaw = cols[7] !== "" ? Number(cols[7]) : NaN
  var onlineRaw = cols[8] !== "" ? Number(cols[8]) : NaN

  var watts = null
  if (isFinite(powerNowRaw) && powerNowRaw !== 0) {
    watts = Math.round((powerNowRaw / 1000000) * 10) / 10
  } else if (isFinite(currentNowRaw) && isFinite(voltageNowRaw) && voltageNowRaw > 0) {
    watts = Math.round(((currentNowRaw * voltageNowRaw) / 1e12) * 10) / 10
  }
  if (watts !== null && status.toLowerCase() === "discharging" && watts > 0) {
    watts = -watts
  }
  if (watts === 0) watts = 0

  var tempC = null
  if (isFinite(tempRaw)) {
    // sysfs power_supply/temp is in tenths of degree Celsius.
    tempC = Math.round((Math.abs(tempRaw) > 150 ? tempRaw / 10 : tempRaw) * 10) / 10
  }

  return {
    name: name,
    type: type,
    status: status,
    capacity: isFinite(capRaw) ? Math.max(0, Math.min(100, Math.round(capRaw))) : null,
    tempC: tempC,
    watts: watts,
    online: isFinite(onlineRaw) ? onlineRaw === 1 : null
  }
}

function parseDevfreqRow(cols) {
  if (cols.length < 3) return null
  var id = cleanText(cols[0], 64)
  var name = cleanText(cols[1] || cols[0], 64)
  var curHz = Number(cols[2])
  var minHz = cols[3] !== "" ? Number(cols[3]) : NaN
  var maxHz = cols[4] !== "" ? Number(cols[4]) : NaN
  var governor = cleanText(cols[5] || "", 32)
  var loadStr = cleanText(cols[6] || "", 32)

  var utilPct = null
  var loadMatch = /^(\d+(?:\.\d+)?)/.exec(loadStr)
  if (loadMatch) {
    var parsedLoad = Number(loadMatch[1])
    if (isFinite(parsedLoad) && parsedLoad >= 0 && parsedLoad <= 100) {
      utilPct = Math.round(parsedLoad)
    }
  } else if (isFinite(curHz) && isFinite(maxHz) && maxHz > 0) {
    utilPct = Math.round(Math.max(0, Math.min(100, (curHz / maxHz) * 100)))
  }

  return {
    id: id,
    name: name,
    role: classifyDevfreqRole(id, name),
    curHz: isFinite(curHz) ? curHz : 0,
    minHz: isFinite(minHz) ? minHz : 0,
    maxHz: isFinite(maxHz) ? maxHz : 0,
    governor: governor,
    utilPercent: utilPct
  }
}

function parseNvidiaLine(line) {
  var parts = String(line || "").split(",")
  if (parts.length < 8) return null
  var num = function(idx) {
    var v = Number(String(parts[idx] || "").trim())
    return isFinite(v) ? v : null
  }
  return {
    name: cleanText(parts[0], 80),
    tempC: num(1),
    utilPercent: num(2),
    curMhz: num(3),
    maxMhz: num(4),
    memUsedMib: num(5),
    memTotalMib: num(6),
    powerWatts: num(7)
  }
}

function parseTelemetryOutput(raw) {
  var text = String(raw || "")
  var lines = text.split("\n")
  var section = ""
  var arch = "unknown"
  var modelName = ""
  var zones = []
  var supplies = []
  var devfreqDevices = []
  var drmDevices = []
  var accelNodes = []
  var nvidiaGpus = []
  var memKb = {}

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/\r$/, "")
    if (!line) continue
    if (line.indexOf("@@") === 0) {
      section = line.slice(2).trim()
      continue
    }
    var cols = line.split("\t")
    if (section === "META") {
      if (cols[0] === "arch") arch = cleanText(cols[1] || "unknown", 32)
      else if (cols[0] === "model") modelName = normalizeModelName(cols[1] || "")
    } else if (section === "THERMAL") {
      var z = parseThermalZone(cols)
      if (z) zones.push(z)
    } else if (section === "POWER") {
      var ps = parsePowerSupply(cols)
      if (ps) supplies.push(ps)
    } else if (section === "DEVFREQ") {
      var df = parseDevfreqRow(cols)
      if (df) devfreqDevices.push(df)
    } else if (section === "DRM") {
      if (cols[0]) {
        drmDevices.push({
          node: cleanText(cols[0], 32),
          path: cleanText(cols[1] || ("/dev/dri/" + cols[0]), 64),
          driver: cleanText(cols[2] || "", 32)
        })
      }
    } else if (section === "ACCEL") {
      var info = classifyAcceleratorNode(line)
      accelNodes.push({
        path: cleanText(line, 80),
        kind: info.kind,
        label: info.label,
        present: true
      })
    } else if (section === "NVIDIA") {
      var gpu = parseNvidiaLine(line)
      if (gpu) nvidiaGpus.push(gpu)
    } else if (section === "MEMINFO") {
      var m = /^(\w+):\s+(\d+)\s*kB/i.exec(line)
      if (m) memKb[m[1]] = Number(m[2])
    }
  }

  // Pick peak & SoC temperatures cleanly.
  zones.sort(function(a, b) { return b.tempC - a.tempC })
  var peakC = zones.length > 0 ? zones[0].tempC : null
  var socC = null
  for (var zi = 0; zi < zones.length; zi++) {
    if (/(soc|cpu|pkg|x86_pkg|big|mid|little|gpu|tboard|skin)/.test(zones[zi].type.toLowerCase())) {
      socC = zones[zi].tempC
      break
    }
  }
  if (socC === null && peakC !== null) socC = peakC
  if (socC === null && nvidiaGpus.length > 0 && nvidiaGpus[0].tempC !== null) {
    socC = nvidiaGpus[0].tempC
    peakC = nvidiaGpus[0].tempC
  }
  var thermalStatus = "unknown"
  if (peakC !== null) {
    if (peakC >= THERMAL_HOT_C) thermalStatus = "hot"
    else if (peakC >= THERMAL_WARM_C) thermalStatus = "warm"
    else thermalStatus = "nominal"
  }

  // Pick primary battery supply.
  var battery = null
  var acOnline = false
  for (var pi = 0; pi < supplies.length; pi++) {
    var s = supplies[pi]
    var t = s.type.toLowerCase()
    if (t === "battery" && !battery) battery = s
    else if (t !== "battery" && s.online === true) acOnline = true
  }
  var power = {
    present: battery !== null,
    supplies: supplies,
    batteryPercent: battery ? battery.capacity : null,
    status: battery ? battery.status : (acOnline ? "AC" : "Wall"),
    watts: battery && battery.watts !== null ? battery.watts : (nvidiaGpus.length > 0 ? nvidiaGpus[0].powerWatts : null),
    batteryTempC: battery ? battery.tempC : null,
    onBattery: battery ? battery.status.toLowerCase() === "discharging" : false
  }

  // Partition devfreq by role.
  var gpuDevfreq = null
  var fabricDevfreq = []
  var npuDevfreq = []
  for (var di = 0; di < devfreqDevices.length; di++) {
    var dev = devfreqDevices[di]
    if (dev.role === "gpu" && !gpuDevfreq) gpuDevfreq = dev
    else if (dev.role === "fabric") fabricDevfreq.push(dev)
    else if (dev.role === "npu") npuDevfreq.push(dev)
  }

  var totalGib = memKb.MemTotal !== undefined ? Math.round((memKb.MemTotal / (1024 * 1024)) * 10) / 10 : null
  var availKb = memKb.MemAvailable !== undefined ? memKb.MemAvailable : memKb.MemFree
  var availGib = availKb !== undefined ? Math.round((availKb / (1024 * 1024)) * 10) / 10 : null
  var usedGib = (totalGib !== null && availGib !== null) ? Math.max(0, Math.round((totalGib - availGib) * 10) / 10) : null
  var usedPct = (totalGib !== null && usedGib !== null && totalGib > 0) ? Math.round((usedGib / totalGib) * 100) : null

  var nvidia = { available: nvidiaGpus.length > 0, gpus: nvidiaGpus }
  var devfreqSummary = { devices: devfreqDevices, gpu: gpuDevfreq, fabric: fabricDevfreq, npu: npuDevfreq }
  var platform = classifyPlatform(arch, modelName, power, nvidia, devfreqSummary)

  return {
    platform: platform,
    thermals: { zones: zones, peakC: peakC, socC: socC, status: thermalStatus },
    power: power,
    devfreq: devfreqSummary,
    drm: { devices: drmDevices },
    accelerators: { nodes: accelNodes },
    nvidia: nvidia,
    memory: { totalGib: totalGib, availableGib: availGib, usedGib: usedGib, usedPercent: usedPct }
  }
}

// Local AI status parser for `omarchy-models status --json`
function modelsStatusCommand() {
  return ["bash", "-c", "if command -v omarchy-models >/dev/null 2>&1; then omarchy-models status --json; else printf '{\"installed\":false}'; fi"]
}

function modelActionCommand(action, recipe) {
  var safeAction = action === "stop" ? "stop" : "start"
  var cmd = ["omarchy-models", safeAction]
  var id = cleanText(recipe || "", 96)
  if (id !== "") cmd.push(id)
  return cmd
}

function parseModelsStatus(raw) {
  var text = String(raw || "").trim()
  if (!text) {
    return { installed: false, state: "unavailable", models: [], activeModels: [], primaryModel: null, lastRecipe: "", error: "" }
  }
  var parsed
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    return { installed: true, state: "error", models: [], activeModels: [], primaryModel: null, lastRecipe: "", error: "Invalid JSON from omarchy-models" }
  }
  if (!parsed || typeof parsed !== "object" || parsed.installed === false) {
    return { installed: false, state: "unavailable", models: [], activeModels: [], primaryModel: null, lastRecipe: "", error: "" }
  }

  var map = parsed.models && typeof parsed.models === "object" && !Array.isArray(parsed.models) ? parsed.models : {}
  var list = []
  var active = []
  for (var id in map) {
    var row = map[id]
    if (!row || typeof row !== "object") continue
    var item = {
      recipe: cleanText(row.recipe || id, 96),
      name: cleanText(row.name || row.recipe || id, 96),
      kind: cleanText(row.kind || "text", 24),
      unit: cleanText(row.unit || "inactive", 24),
      subState: cleanText(row.sub_state || "", 24),
      shared: row.shared === true,
      fits: row.fits !== false,
      error: cleanText(row.error || "", 120)
    }
    list.push(item)
    if (item.unit === "active" || item.unit === "activating") active.push(item)
  }

  list.sort(function(a, b) {
    var aOn = (a.unit === "active" || a.unit === "activating") ? 0 : 1
    var bOn = (b.unit === "active" || b.unit === "activating") ? 0 : 1
    if (aOn !== bOn) return aOn - bOn
    return a.name.localeCompare(b.name)
  })

  var lastRecipe = cleanText(parsed.last || "", 96)
  var primary = active.length > 0 ? active[0] : null
  if (!primary && lastRecipe) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].recipe === lastRecipe) { primary = list[i]; break }
    }
  }
  if (!primary && list.length > 0) primary = list[0]

  var state = "none"
  if (active.length > 0) {
    state = active.some(function(m) { return m.unit === "active" }) ? "running" : "activating"
  } else if (list.some(function(m) { return m.unit === "installing" })) {
    state = "installing"
  } else if (list.length > 0) {
    state = "idle"
  }

  return {
    installed: true,
    state: state,
    models: list,
    activeModels: active,
    primaryModel: primary,
    lastRecipe: lastRecipe,
    ramTotalGib: typeof parsed.ram_total_gib === "number" ? parsed.ram_total_gib : null,
    vramTotalGib: typeof parsed.vram_total_gib === "number" ? parsed.vram_total_gib : null,
    vramFreeGib: typeof parsed.vram_free_gib === "number" ? parsed.vram_free_gib : null,
    error: ""
  }
}

// Dictation status probe (`omarchy-default-dictation` / ~/.config/omarchy/defaults/dictation + backend status)
function dictationProbeCommand(configHome) {
  var cfg = configHome ? String(configHome) : ""
  var script = [
    "set -u",
    cfg ? ("CFG_DIR=" + shellQuote(cfg)) : "CFG_DIR=\"${XDG_CONFIG_HOME:-$HOME/.config}\"",
    "BACKEND=''",
    "if command -v omarchy-default-dictation >/dev/null 2>&1; then BACKEND=$(omarchy-default-dictation 2>/dev/null || true); fi",
    "if [ -z \"$BACKEND\" ] && [ -r \"$CFG_DIR/omarchy/defaults/dictation\" ]; then BACKEND=$(head -n 1 \"$CFG_DIR/omarchy/defaults/dictation\" 2>/dev/null | tr -d '\\r\\n' || true); fi",
    "printf 'backend\\t%s\\n' \"$BACKEND\"",
    "AVAILABLE=0",
    "if command -v omarchy-dictation >/dev/null 2>&1; then AVAILABLE=1; fi",
    "printf 'available\\t%s\\n' \"$AVAILABLE\"",
    "STATE='unknown'",
    "if [ -n \"$BACKEND\" ]; then",
    "  case \"$BACKEND\" in",
    "    earwig)",
    "      if command -v earwig >/dev/null 2>&1; then",
    "        RAW=$(earwig status 2>/dev/null || true)",
    "        L1=$(printf '%s\\n' \"$RAW\" | sed '/^[[:space:]]*$/d' | head -n 1 | sed 's/^[[:space:]]*//')",
    "        case \"$L1\" in",
    "          \\{*)",
    "            if command -v jq >/dev/null 2>&1; then",
    "              STATE=$(printf '%s' \"$RAW\" | jq -r '.state.state // (.state | select(type==\"string\")) // empty' 2>/dev/null || true)",
    "            fi",
    "            if [ -z \"$STATE\" ] || [ \"$STATE\" = 'unknown' ]; then",
    "              STATE=$(printf '%s' \"$RAW\" | tr -d '\\r\\n' | sed -n 's/.*\"state\"[[:space:]]*:[[:space:]]*{[[:space:]]*\"state\"[[:space:]]*:[[:space:]]*\"\\([^\"]*\\)\".*/\\1/p' | head -n 1)",
    "            fi",
    "            if [ -z \"$STATE\" ] || [ \"$STATE\" = 'unknown' ]; then",
    "              STATE=$(printf '%s' \"$RAW\" | tr -d '\\r\\n' | sed -n 's/.*\"state\"[[:space:]]*:[[:space:]]*\"\\([^\"]*\\)\".*/\\1/p' | head -n 1)",
    "            fi ;;",
    "          *)",
    "            STATE=$(printf '%s\\n' \"$RAW\" | head -n 1 | tr -d '\\r\\n') ;;",
    "        esac",
    "        [ -n \"$STATE\" ] || { pgrep -x earwig >/dev/null 2>&1 && STATE='active' || STATE='idle'; }",
    "      else STATE='missing'; fi ;;",
    "    voxtype)",
    "      if command -v voxtype >/dev/null 2>&1; then STATE=$(voxtype status 2>/dev/null | head -n 1 | tr -d '\\r\\n' || echo 'idle'); else STATE='missing'; fi ;;",
    "    hex)",
    "      if command -v hex >/dev/null 2>&1; then STATE=$(hex status --json 2>/dev/null | sed -n 's/.*\"recording\"[[:space:]]*:[[:space:]]*\"\\([^\"]*\\)\".*/\\1/p' | head -n 1); [ -n \"$STATE\" ] || STATE='stopped'; else STATE='missing'; fi ;;",
    "    *)",
    "      if command -v \"omarchy-dictation-$BACKEND\" >/dev/null 2>&1; then STATE='ready'; else STATE='missing'; fi ;;",
    "  esac",
    "fi",
    "printf 'state\\t%s\\n' \"$STATE\""
  ].join("\n")
  return ["bash", "-c", script]
}

function dictationToggleCommand() {
  return ["omarchy-dictation", "toggle"]
}

function parseDictationStatus(raw) {
  var lines = String(raw || "").split("\n")
  var backend = ""
  var available = false
  var state = "unconfigured"
  for (var i = 0; i < lines.length; i++) {
    var parts = lines[i].replace(/\r$/, "").split("\t")
    if (parts[0] === "backend") backend = cleanText(parts[1] || "", 48)
    else if (parts[0] === "available") available = parts[1] === "1"
    else if (parts[0] === "state") state = cleanText(parts[1] || "unknown", 32)
  }
  if (!backend) state = "unconfigured"
  var lower = state.toLowerCase()
  var recording = lower === "recording" || lower === "dictation" || lower === "listening" || lower === "active"
  return {
    configured: backend !== "",
    backend: backend,
    available: available,
    installed: backend !== "" && lower !== "missing",
    state: state,
    recording: recording
  }
}

// Compact adaptive bar pill formatter across Phone, ARM Laptop, and Spark GB10.
function formatBarPill(telemetry, models, dictation, settings) {
  var t = telemetry || {}
  var m = models || {}
  var d = dictation || {}
  var s = settings || {}
  var unit = normalizeTemperatureUnit(s.temperatureUnit)
  var showPower = s.showPowerInBar !== false
  var showAccel = s.showAcceleratorInBar !== false
  var parts = []

  var tempC = t.thermals ? t.thermals.socC : null
  if (tempC !== null && tempC !== undefined) {
    parts.push(formatTemp(tempC, unit))
  }

  var formFactor = t.platform ? t.platform.formFactor : "desktop"
  var hasBattery = !!(t.power && t.power.present && t.power.batteryPercent !== null)

  if (showPower && hasBattery) {
    parts.push(t.power.batteryPercent + "%")
  } else if (showPower && t.power && t.power.watts !== null && formFactor.indexOf("desktop") === 0) {
    parts.push(formatWatts(t.power.watts))
  }

  if (showAccel) {
    if (m.state === "running" || m.state === "activating") {
      parts.push("AI")
    } else if (d.recording) {
      parts.push("MIC")
    } else if (t.nvidia && t.nvidia.available && t.nvidia.gpus.length > 0 && t.nvidia.gpus[0].utilPercent !== null) {
      parts.push("GPU " + Math.round(t.nvidia.gpus[0].utilPercent) + "%")
    } else if (t.devfreq && t.devfreq.gpu && t.devfreq.gpu.curHz > 0 && !hasBattery) {
      parts.push(formatFreqMhz(t.devfreq.gpu.curHz))
    } else if (t.accelerators && t.accelerators.nodes && t.accelerators.nodes.length > 0 && parts.length < 2) {
      parts.push(t.accelerators.nodes[0].kind.toUpperCase())
    }
  }

  if (parts.length === 0) return "Vitals"
  return parts.join(" · ")
}

function formatTooltip(telemetry, models, dictation, settings) {
  var t = telemetry || {}
  var m = models || {}
  var d = dictation || {}
  var s = settings || {}
  var unit = normalizeTemperatureUnit(s.temperatureUnit)
  var pieces = ["Silicon Vitals"]

  if (t.platform && t.platform.label) pieces.push(t.platform.label)
  if (t.thermals && t.thermals.socC !== null && t.thermals.socC !== undefined) {
    pieces.push("SoC " + formatTemp(t.thermals.socC, unit))
  }
  if (t.power && t.power.present && t.power.batteryPercent !== null) {
    var pStr = "Battery " + t.power.batteryPercent + "%"
    if (t.power.watts !== null) pStr += " (" + formatWatts(t.power.watts) + ")"
    pieces.push(pStr)
  }
  if (t.nvidia && t.nvidia.available && t.nvidia.gpus.length > 0) {
    var ng = t.nvidia.gpus[0]
    pieces.push("GPU " + (ng.utilPercent !== null ? Math.round(ng.utilPercent) + "%" : formatTemp(ng.tempC, unit)))
  } else if (t.devfreq && t.devfreq.gpu && t.devfreq.gpu.curHz > 0) {
    pieces.push("GPU " + formatFreqMhz(t.devfreq.gpu.curHz))
  }
  if (m.installed) {
    pieces.push("AI: " + (m.primaryModel && m.state === "running" ? m.primaryModel.name : m.state))
  }
  if (d.configured) {
    pieces.push("Dictation: " + d.backend + " (" + d.state + ")")
  }
  return pieces.join(" · ")
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    TELEMETRY_BYTE_LIMIT: TELEMETRY_BYTE_LIMIT,
    CLI_BYTE_LIMIT: CLI_BYTE_LIMIT,
    ERROR_BYTE_LIMIT: ERROR_BYTE_LIMIT,
    COMMAND_TIMEOUT_SEC: COMMAND_TIMEOUT_SEC,
    THERMAL_WARM_C: THERMAL_WARM_C,
    THERMAL_HOT_C: THERMAL_HOT_C,
    cleanText: cleanText,
    normalizeModelName: normalizeModelName,
    shellQuote: shellQuote,
    clampRefreshIntervalSec: clampRefreshIntervalSec,
    normalizeTemperatureUnit: normalizeTemperatureUnit,
    formatTemp: formatTemp,
    formatFreqMhz: formatFreqMhz,
    formatWatts: formatWatts,
    formatGib: formatGib,
    telemetryProbeCommand: telemetryProbeCommand,
    classifyDevfreqRole: classifyDevfreqRole,
    classifyAcceleratorNode: classifyAcceleratorNode,
    classifyPlatform: classifyPlatform,
    parseThermalZone: parseThermalZone,
    parsePowerSupply: parsePowerSupply,
    parseDevfreqRow: parseDevfreqRow,
    parseNvidiaLine: parseNvidiaLine,
    parseTelemetryOutput: parseTelemetryOutput,
    modelsStatusCommand: modelsStatusCommand,
    modelActionCommand: modelActionCommand,
    parseModelsStatus: parseModelsStatus,
    dictationProbeCommand: dictationProbeCommand,
    dictationToggleCommand: dictationToggleCommand,
    parseDictationStatus: parseDictationStatus,
    formatBarPill: formatBarPill,
    formatTooltip: formatTooltip
  }
}
