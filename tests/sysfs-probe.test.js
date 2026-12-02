const test = require("node:test")
const assert = require("node:assert/strict")
const { spawnSync } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const Model = require("../Model.js")

function writeFile(target, content) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content, "utf8")
}

test("telemetryProbeCommand executes end-to-end against mock sysfs/dev/proc tree", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "silicon-vitals-sysfs-"))
  try {
    const sysRoot = path.join(root, "sys")
    const devRoot = path.join(root, "dev")
    const procRoot = path.join(root, "proc")
    const binDir = path.join(root, "bin")

    writeFile(path.join(procRoot, "device-tree/model"), "Mock ARM64 Phone\0")
    writeFile(path.join(procRoot, "meminfo"), "MemTotal:       16777216 kB\nMemAvailable:    8388608 kB\n")

    writeFile(path.join(sysRoot, "class/thermal/thermal_zone0/type"), "soc-thermal\n")
    writeFile(path.join(sysRoot, "class/thermal/thermal_zone0/temp"), "46500\n")

    writeFile(path.join(sysRoot, "class/power_supply/battery/type"), "Battery\n")
    writeFile(path.join(sysRoot, "class/power_supply/battery/status"), "Discharging\n")
    writeFile(path.join(sysRoot, "class/power_supply/battery/capacity"), "64\n")
    writeFile(path.join(sysRoot, "class/power_supply/battery/temp"), "305\n")
    writeFile(path.join(sysRoot, "class/power_supply/battery/power_now"), "3800000\n")

    writeFile(path.join(sysRoot, "class/devfreq/1c00000.gpu/name"), "gpu-core\n")
    writeFile(path.join(sysRoot, "class/devfreq/1c00000.gpu/cur_freq"), "600000000\n")
    writeFile(path.join(sysRoot, "class/devfreq/1c00000.gpu/min_freq"), "150000000\n")
    writeFile(path.join(sysRoot, "class/devfreq/1c00000.gpu/max_freq"), "900000000\n")
    writeFile(path.join(sysRoot, "class/devfreq/1c00000.gpu/governor"), "simple_ondemand\n")
    writeFile(path.join(sysRoot, "class/devfreq/1c00000.gpu/load"), "35\n")

    writeFile(path.join(devRoot, "dri/renderD128"), "")
    writeFile(path.join(sysRoot, "class/drm/renderD128/device/uevent"), "DRIVER=panthor\n")
    writeFile(path.join(devRoot, "edgetpu-soc"), "")
    writeFile(path.join(devRoot, "accel/accel0"), "")

    const cmd = Model.telemetryProbeCommand({
      sysRoot,
      devRoot,
      procRoot,
      nvidiaCmd: path.join(binDir, "missing-nvidia-smi")
    })
    const res = spawnSync(cmd[0], cmd.slice(1), { encoding: "utf8" })
    assert.equal(res.status, 0, res.stderr)

    const parsed = Model.parseTelemetryOutput(res.stdout)
    assert.equal(parsed.platform.modelName, "Mock ARM64 Phone")
    assert.equal(parsed.thermals.socC, 46.5)
    assert.equal(parsed.power.present, true)
    assert.equal(parsed.power.batteryPercent, 64)
    assert.equal(parsed.power.watts, -3.8)
    assert.equal(parsed.devfreq.gpu.curHz, 600000000)
    assert.equal(parsed.devfreq.gpu.utilPercent, 35)
    assert.equal(parsed.drm.devices.length, 1)
    assert.equal(parsed.drm.devices[0].driver, "panthor")
    assert.equal(parsed.accelerators.nodes.length, 2)
    assert.equal(parsed.memory.totalGib, 16.0)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("dictationProbeCommand reads omarchy/defaults/dictation and earwig status", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "silicon-vitals-dict-"))
  try {
    const cfgDir = path.join(root, "config")
    const binDir = path.join(root, "bin")
    writeFile(path.join(cfgDir, "omarchy/defaults/dictation"), "earwig\n")

    const earwigBin = path.join(binDir, "earwig")
    writeFile(earwigBin, "#!/bin/sh\necho idle\n")
    fs.chmodSync(earwigBin, 0o755)

    const omarchyDictBin = path.join(binDir, "omarchy-dictation")
    writeFile(omarchyDictBin, "#!/bin/sh\nexit 0\n")
    fs.chmodSync(omarchyDictBin, 0o755)

    const cmd = Model.dictationProbeCommand(cfgDir)
    const res = spawnSync(cmd[0], cmd.slice(1), {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }
    })
    assert.equal(res.status, 0, res.stderr)

    const parsed = Model.parseDictationStatus(res.stdout)
    assert.equal(parsed.configured, true)
    assert.equal(parsed.backend, "earwig")
    assert.equal(parsed.available, true)
    assert.equal(parsed.installed, true)
    assert.equal(parsed.state, "idle")
    assert.equal(parsed.recording, false)

    // Multi-line JSON output (earwig JSON mode)
    writeFile(earwigBin, '#!/bin/sh\ncat <<EOF\n{\n  "state": {\n    "state": "recording"\n  },\n  "model": {\n    "state": "ready"\n  }\n}\nEOF\n')
    fs.chmodSync(earwigBin, 0o755)
    const jsonRes = spawnSync(cmd[0], cmd.slice(1), {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }
    })
    assert.equal(jsonRes.status, 0, jsonRes.stderr)
    const parsedJson = Model.parseDictationStatus(jsonRes.stdout)
    assert.equal(parsedJson.state, "recording")
    assert.equal(parsedJson.recording, true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
