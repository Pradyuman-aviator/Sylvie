const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// This began as a copy of Opensky. An updater that still followed Opensky's
// releases would replace it with the original.
test("the app has no updater and no release feed", () => {
  const manifest = require("../package.json");
  const lock = require("../package-lock.json");
  assert.equal(manifest.build.publish, null);
  for (const packages of [manifest.dependencies, manifest.devDependencies])
    assert(!Object.hasOwn(packages, "electron-updater"));
  assert(!Object.keys(lock.packages).some((p) => /electron-updater$/.test(p)));
  const app = path.join(__dirname, "../app");
  for (const name of fs.readdirSync(app, { recursive: true })) {
    if (!/\.(?:js|html|json|py|cs)$/.test(name)) continue;
    const source = fs.readFileSync(path.join(app, name), "utf8");
    assert(!/saadkamal|autoUpdater|quitAndInstall/i.test(source), name);
  }
});
