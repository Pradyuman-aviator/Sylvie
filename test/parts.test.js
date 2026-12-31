const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parts, get, ready, offline } = require("../scripts/parts");

const sum = (text) => createHash("sha256").update(text).digest("hex");
function setup(t, bodies = { "a.bin": "one", "b.zip": "two" }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sylvie-parts-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const asked = [];
  const part = {
    title: "a test",
    folder: path.join(root, "part"),
    files: [
      { url: "https://example.com/a.bin", sha256: sum("one"), save: "a.bin" },
      { url: "https://example.com/b.zip", sha256: sum("two") },
    ],
  };
  const options = {
    log() {},
    request: async (url) => {
      const name = path.basename(url);
      asked.push(name);
      return bodies[name] === undefined
        ? new Response("", { status: 404 })
        : new Response(bodies[name]);
    },
    unpack: (archive, folder) =>
      fs.copyFileSync(archive, path.join(folder, "b.txt")),
  };
  return { part, options, asked, bodies };
}

test("speech parts are downloaded once and then left alone", async (t) => {
  const { part, options, asked } = setup(t);
  assert(!ready(part));
  assert.equal(await get(part, options), true);
  assert(ready(part));
  assert.equal(fs.readFileSync(path.join(part.folder, "a.bin"), "utf8"), "one");
  assert.equal(fs.readFileSync(path.join(part.folder, "b.txt"), "utf8"), "two");
  assert.equal(await get(part, options), false);
  assert.deepEqual(asked.sort(), ["a.bin", "b.zip"]);
});

test("a changed file is refused, and a retry only fetches what's missing", async (t) => {
  const { part, options, asked, bodies } = setup(t);
  bodies["b.zip"] = "somebody else's program";
  await assert.rejects(get(part, options), /does not match its checksum/);
  assert(!ready(part));
  assert(!fs.existsSync(path.join(part.folder, "b.txt")));
  delete bodies["b.zip"];
  await assert.rejects(get(part, options), /404/);
  bodies["b.zip"] = "two";
  asked.length = 0;
  assert.equal(await get(part, options), true);
  assert.deepEqual(asked, ["b.zip"]);
});

test("every part is pinned to a version and a checksum", () => {
  for (const { files } of Object.values(parts))
    for (const { url, sha256 } of files) {
      assert.match(url, /^https:/);
      assert.doesNotMatch(url, /\/(?:main|master|latest)\//);
      assert.match(sha256, /^[0-9a-f]{64}$/);
    }
});

test("a file says how to unpack it only in ways that are understood", async (t) => {
  for (const { files } of Object.values(parts))
    for (const file of files)
      for (const key of Object.keys(file))
        assert(["url", "sha256", "save", "only"].includes(key), key);
  const { part, options } = setup(t);
  part.files[1].only = { folder: "Release", names: /^server\.exe$/ };
  options.unpack = (archive, folder) => {
    fs.mkdirSync(path.join(folder, "Release"));
    for (const name of ["server.exe", "tests.exe"])
      fs.copyFileSync(archive, path.join(folder, "Release", name));
  };
  await get(part, options);
  assert.deepEqual(fs.readdirSync(part.folder).sort(), [
    ".parts",
    "a.bin",
    "server.exe",
  ]);
});

test("the voice only names files on this computer", () => {
  const config = offline(
    [
      "weights_path: hf://kyutai/a@1",
      "weights_path_without_voice_cloning: hf://kyutai/b@1",
      "default_temperature: 0.3",
      "  tokenizer_path: hf://kyutai/c@1",
    ].join("\n"),
  );
  assert.doesNotMatch(config, /hf:/);
  assert.match(config, /temperature: 0\.5/);
  assert.throws(() => offline("other: hf://kyutai/d"), /internet/);
});
