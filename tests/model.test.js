const test = require("node:test")
const assert = require("node:assert/strict")

const Model = require("../Model.js")

test("parses ARM64 phone telemetry with battery, thermal, devfreq, DRM, and EdgeTPU", () => {
  const sample = [
    "@@META",
    "arch\taarch64",
    "model\tGeneric Pixel ARM64 Phone",
    "@@THERMAL",
    "thermal_zone0\tsoc_thermal\t42300",
    "thermal_zone1\tgpu_thermal\t39500",
    "thermal_zone2\tbattery\t31200",
    "@@POWER",
    "battery\tBattery\tDischarging\t78\t312\t4200000\t\t\t",
    "usb\tUSB\tNot charging\t\t\t\t\t\t0",
    "@@DEVFREQ",
    "1c00000.gpu\tgpu_devfreq\t650000000\t150000000\t900000000\tsimple_ondemand\t44",
    "17000000.memory\tddr_fabric\t2133000000\t421000000\t3200000000\tpowersave\t",
    "@@DRM",
    "renderD128\t/dev/dri/renderD128\tpvr",
    "@@ACCEL",
    "/dev/edgetpu-soc",
    "@@NVIDIA",
    "@@MEMINFO",
    "MemTotal:       12288000 kB",
    "MemAvailable:    7372800 kB"
  ].join("\n")

  const t = Model.parseTelemetryOutput(sample)
  assert.equal(t.platform.formFactor, "phone")
  assert.equal(t.thermals.socC, 42.3)
  assert.equal(t.thermals.peakC, 42.3)
  assert.equal(t.thermals.status, "nominal")
  assert.equal(t.power.present, true)
  assert.equal(t.power.batteryPercent, 78)
  assert.equal(t.power.watts, -4.2)
  assert.equal(t.power.batteryTempC, 31.2)
  assert.equal(t.devfreq.gpu.role, "gpu")
  assert.equal(t.devfreq.gpu.utilPercent, 44)
  assert.equal(t.devfreq.fabric.length, 1)
  assert.equal(t.drm.devices[0].driver, "pvr")
  assert.equal(t.accelerators.nodes[0].kind, "tpu")
  assert.equal(t.memory.totalGib, 11.7)

  const pill = Model.formatBarPill(t, Model.parseModelsStatus(""), Model.parseDictationStatus(""), {})
  assert.equal(pill, "42°C · 78%")
})

test("parses Snapdragon ARM64 laptop telemetry with FastRPC and MSM DRM", () => {
  const sample = [
    "@@META",
    "arch\taarch64",
    "model\tQualcomm Snapdragon X1 Laptop",
    "@@THERMAL",
    "thermal_zone0\tcpu0-thermal\t68000",
    "@@POWER",
    "BAT0\tBattery\tCharging\t84\t\t15400000\t\t\t",
    "@@DEVFREQ",
    "3d00000.gpu\tkgsl-3d0\t800000000\t300000000\t1200000000\tmsm-adreno-tz\t",
    "1900000.llcc\tllcc-bwmon\t1066000000\t200000000\t1600000000\tpassive\t",
    "@@DRM",
    "renderD128\t/dev/dri/renderD128\tmsm",
    "@@ACCEL",
    "/dev/fastrpc-cdsp",
    "@@NVIDIA",
    "@@MEMINFO",
    "MemTotal:       33554432 kB",
    "MemAvailable:   20971520 kB"
  ].join("\n")

  const t = Model.parseTelemetryOutput(sample)
  assert.equal(t.platform.formFactor, "arm-laptop")
  assert.equal(t.thermals.status, "warm")
  assert.equal(t.power.watts, 15.4)
  assert.equal(t.accelerators.nodes[0].kind, "npu")
  assert.equal(t.devfreq.gpu.utilPercent, 67)
})

test("parses DGX Spark GB10 desktop telemetry with nvidia-smi and active local AI", () => {
  const sample = [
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

  const modelsJson = JSON.stringify({
    models: {
      "qwen3.8-27b": {
        recipe: "qwen3.8-27b",
        name: "Qwen 3.8 27B",
        kind: "text",
        unit: "active",
        sub_state: "running",
        shared: false
      }
    },
    last: "qwen3.8-27b",
    ram_total_gib: 128.0,
    vram_total_gib: 0
  })

  const t = Model.parseTelemetryOutput(sample)
  const m = Model.parseModelsStatus(modelsJson)
  assert.equal(t.platform.formFactor, "desktop-gb10")
  assert.equal(t.power.present, false)
  assert.equal(t.power.watts, 62.5)
  assert.equal(t.nvidia.gpus[0].utilPercent, 42)
  assert.equal(m.state, "running")
  assert.equal(m.primaryModel.recipe, "qwen3.8-27b")

  const pill = Model.formatBarPill(t, m, Model.parseDictationStatus(""), {})
  assert.equal(pill, "54°C · 62.5W · AI")
})

test("handles Fahrenheit conversion, hot alerts, dictation states, and malformed CLI output", () => {
  assert.equal(Model.formatTemp(85, "F"), "185°F")
  assert.equal(Model.formatTemp(null, "C"), "--")
  assert.equal(Model.formatFreqMhz(1800000000), "1.8 GHz")
  assert.equal(Model.formatFreqMhz(650000000), "650 MHz")

  const badModels = Model.parseModelsStatus("{broken")
  assert.equal(badModels.state, "error")
  assert.equal(badModels.installed, true)

  const missingModels = Model.parseModelsStatus('{"installed":false}')
  assert.equal(missingModels.installed, false)
  assert.equal(missingModels.state, "unavailable")

  const earwig = Model.parseDictationStatus("backend\tearwig\navailable\t1\nstate\trecording\n")
  assert.equal(earwig.configured, true)
  assert.equal(earwig.backend, "earwig")
  assert.equal(earwig.recording, true)
  assert.equal(earwig.installed, true)

  const hotSample = "@@THERMAL\nthermal_zone0\tsoc\t84000\n"
  const hot = Model.parseTelemetryOutput(hotSample)
  assert.equal(hot.thermals.status, "hot")
})

test("classifies fabric/GMC devfreq, strips DTB board suffixes, and normalizes -0 watts", () => {
  assert.equal(Model.classifyDevfreqRole("fabhbw-freq", "fabhbw-freq"), "fabric")
  assert.equal(Model.classifyDevfreqRole("gmc-freq", "gmc-freq"), "fabric")
  assert.equal(Model.classifyDevfreqRole("memss-freq", "memss-freq"), "fabric")

  assert.equal(Model.normalizeModelName("Example Phone 10 Pro (board0) Stage 1"), "Example Phone 10 Pro")
  assert.equal(Model.normalizeModelName("NVIDIA DGX Spark GB10"), "NVIDIA DGX Spark GB10")

  const sample = [
    "@@META",
    "arch\taarch64",
    "model\tExample Phone 10 Pro (board0) Stage 1",
    "@@THERMAL",
    "thermal_zone1\tbig-thermal\t36000",
    "@@POWER",
    "max77779-battery\tBattery\tUnknown\t87\t275\t\t-1562\t4320703\t",
    "@@DEVFREQ",
    "34f00000.gpu\t34f00000.gpu\t198000000\t198000000\t1094000000\tsimple_ondemand\t",
    "fabhbw-freq\tfabhbw-freq\t172000000\t172000000\t711000000\tuserspace\t",
    "gmc-freq\tgmc-freq\t409000000\t409000000\t4224000000\tuserspace\t",
    "memss-freq\tmemss-freq\t178000000\t178000000\t932000000\tuserspace\t"
  ].join("\n")

  const t = Model.parseTelemetryOutput(sample)
  assert.equal(t.platform.modelName, "Example Phone 10 Pro")
  assert.equal(Object.is(t.power.watts, -0), false)
  assert.equal(t.power.watts, 0)
  assert.equal(Model.formatWatts(t.power.watts), "0.0W")
  assert.equal(t.devfreq.gpu.role, "gpu")
  assert.equal(t.devfreq.fabric.length, 3)
})
