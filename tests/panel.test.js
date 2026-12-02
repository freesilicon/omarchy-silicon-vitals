const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const root = path.join(__dirname, "..")
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"))
const panelQml = fs.readFileSync(path.join(root, "Panel.qml"), "utf8")
const serviceQml = fs.readFileSync(path.join(root, "Service.qml"), "utf8")
const modelJs = fs.readFileSync(path.join(root, "Model.js"), "utf8")
const readme = fs.readFileSync(path.join(root, "README.md"), "utf8")

test("manifest conforms to Omarchy plugin schemaVersion 1 contract", () => {
  assert.equal(manifest.schemaVersion, 1)
  assert.match(manifest.id, /^[A-Za-z0-9][A-Za-z0-9._-]*$/)
  assert.ok(!manifest.id.startsWith("omarchy."))
  assert.deepEqual(manifest.kinds, ["service", "bar-widget"])
  assert.equal(manifest.entryPoints.service, "Service.qml")
  assert.equal(manifest.entryPoints.barWidget, "Panel.qml")
  assert.ok(fs.existsSync(path.join(root, manifest.entryPoints.service)))
  assert.ok(fs.existsSync(path.join(root, manifest.entryPoints.barWidget)))
  assert.ok(["left", "centerBegin", "center", "centerEnd", "tray", "right"].includes(manifest.barWidget.defaultSection))
})

test("Panel.qml uses Qt 6.12 qualified Commons.Color and shared service lookup", () => {
  assert.match(panelQml, /import qs\.Commons as Commons/)
  assert.match(panelQml, /Commons\.Color\./)
  assert.ok(!/\bColor\./.test(panelQml.replace(/Commons\.Color\./g, "")), "unqualified Color singleton reference found")
  assert.match(panelQml, /bar\.shell\.serviceFor\(moduleName\)/)
  assert.match(panelQml, /IpcHandler\s*{/)
})

test("clean-room public release audit: zero private/RE terms across repository", () => {
  const forbidden = [
    /\bre-gpus\b/i,
    /\bre-tpus\b/i,
    /\bfreepvr\b/i,
    /\bmustang\b/i,
    /\brango\b/i,
    /\blaguna\b/i,
    /\bkodiak\b/i,
    /\byogi\b/i,
    /\bsaari-co\b/i,
    /\bx-api\b/i,
    /\bfirebed\b/i,
    /\bcrabbox\b/i,
    /\bsmoky\b/i,
    /\bcp-1\b/i,
    /\bspark-[12]\b/i,
    /\bbobbybones\b/i,
    /\/Users\//i
  ]

  const files = [
    ["manifest.json", JSON.stringify(manifest)],
    ["Panel.qml", panelQml],
    ["Service.qml", serviceQml],
    ["Model.js", modelJs],
    ["README.md", readme]
  ]

  for (const [name, content] of files) {
    for (const pattern of forbidden) {
      assert.ok(!pattern.test(content), `Forbidden pattern ${pattern} matched in ${name}`)
    }
  }
})
