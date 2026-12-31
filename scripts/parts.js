// Fetches what Sylvie needs to hear and to speak: the official Whisper server
// with its model, and Pocket TTS with the voice “Eve”. Every file is pinned by its
// SHA-256 and nothing is installed on the computer.
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const vendor = path.join(__dirname, "../vendor");
const pocket =
  "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/";

const parts = {
  whisper: {
    title: "speech recognition (Whisper)",
    folder: path.join(vendor, "whisper", "win-x64"),
    files: [
      {
        // The release that 1.9.6 was made from.
        url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
        sha256:
          "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
        only: {
          folder: "Release",
          names: /^(?:whisper-server\.exe|whisper\.dll|ggml[\w-]*\.dll)$/,
        },
      },
      {
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin",
        sha256:
          "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
        save: "ggml-base-q5_1.bin",
      },
      {
        url: "https://raw.githubusercontent.com/ggml-org/whisper.cpp/5eaee0cc9024eb9e9a99469199920c8b7f5cb9ec/LICENSE",
        sha256:
          "94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d",
        save: "LICENSE",
      },
    ],
    // The official server picks the code for this processor by itself, so the
    // program for older ones is the same.
    finish: (dir) =>
      fs.copyFileSync(
        path.join(dir, "whisper-server.exe"),
        path.join(dir, "whisper-server-compat.exe"),
      ),
  },
  speech: {
    title: "Sylvie’s voice (Pocket TTS)",
    folder: path.join(vendor, "speech", "win-x64"),
    files: [
      {
        url: "https://github.com/kyutai-labs/pocket-tts/releases/download/v4.0.2/pocket-tts-4.0.1-x86_64-pc-windows-msvc.zip",
        sha256:
          "db301fa2fc146f9e7c05a2e14338ff7080cd0a6fd0611a7e80d3915f33726623",
        only: {
          folder: "pocket-tts-4.0.1-x86_64-pc-windows-msvc",
          names: /^(?:pocket-tts\.exe|LICENSE)$/,
        },
      },
      {
        url:
          pocket +
          "a7056f505a4a8ca72d8b5fb1440071d6f1a35739/languages/english/model.safetensors",
        sha256:
          "4c56cbd171c63e8a26ea61f5d48b8a0cd8f3c51f4652c0ab9a19bfcced8c931d",
        save: "model.safetensors",
      },
      {
        url:
          pocket +
          "00eac05ed3d16bdc3f6b5d598874019c34a89214/languages/english/tokenizer.json",
        sha256:
          "f498428e1eafee50492f7be13dc9bfafcfc12e508cd0eb1b01c92ecd5d8c6687",
        save: "tokenizer.json",
      },
      {
        url:
          pocket +
          "0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages/english/embeddings/eve.safetensors",
        sha256:
          "4444e6c2671a068ce385bba95fa6dd079e6432e51979ad1bfccd48d618363412",
        save: "voice.safetensors",
      },
      {
        url: "https://raw.githubusercontent.com/kyutai-labs/pocket-tts/5d508edee5daec438dbbed2c5714b55aaa49f751/pocket_tts/config/english.yaml",
        sha256:
          "62ea4ddde7e4fa5f33fd79bb474c51fcfdbffb0553305fd8d444980217d85a3c",
        save: "voice.yaml",
      },
    ],
    // The original names files on the internet. These are the same ones, here.
    finish(dir) {
      const file = path.join(dir, "voice.yaml");
      fs.writeFileSync(file, offline(fs.readFileSync(file, "utf8")));
    },
  },
};
function offline(config) {
  const own = config
    .replace(/^(weights_path\w*: ).*$/gm, "$1./model.safetensors")
    .replace(/^(\s*tokenizer_path: ).*$/m, "$1./tokenizer.json")
    .replace(/^(default_temperature: ).*$/m, "$10.5");
  if (/hf:|https?:/.test(own))
    throw Error("The voice would need the internet.");
  return own;
}

const stampOf = (part) =>
  createHash("sha256")
    .update(JSON.stringify(part.files.map((f) => [f.url, f.sha256])))
    .digest("hex");
function ready(part) {
  const stamp = path.join(part.folder, ".parts");
  return (
    fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === stampOf(part)
  );
}

async function download({ url, sha256 }, target, { request, log }) {
  const res = await request(url, { signal: AbortSignal.timeout(30 * 60000) });
  if (!res.ok) throw Error("The download returned " + res.status + ": " + url);
  const hash = createHash("sha256");
  const file = fs.openSync(target, "w");
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      fs.writeSync(file, chunk);
    }
  } finally {
    fs.closeSync(file);
  }
  if (hash.digest("hex") !== sha256)
    throw Error("The download does not match its checksum: " + url);
  log("  Got " + path.basename(new URL(url).pathname));
}

// Windows comes with bsdtar, which reads ZIP files. Wheels are ZIP files too.
function unzip(archive, folder) {
  const tar = path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "tar.exe",
  );
  execFileSync(tar, ["-xf", archive, "-C", folder], { windowsHide: true });
}

// Downloads side by side and keeps each finished file, so trying again after a
// lost connection only fetches the rest. The stamp comes last: without it, the
// folder is made again.
async function get(
  part,
  { request = fetch, log = console.log, unpack = unzip } = {},
) {
  if (ready(part)) return false;
  log("Getting " + part.title + ". This happens once.");
  const { folder } = part;
  const cache = folder + ".downloads";
  fs.mkdirSync(cache, { recursive: true });
  const saved = part.files.map((file) => path.join(cache, file.sha256));
  const results = await Promise.allSettled(
    part.files.map(async (file, i) => {
      if (fs.existsSync(saved[i])) return;
      const partial = saved[i] + ".part";
      await download(file, partial, { request, log });
      await patiently(() => fs.renameSync(partial, saved[i]));
    }),
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  await patiently(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(folder, { recursive: true });
  for (const [i, file] of part.files.entries()) {
    if (file.save) {
      fs.copyFileSync(saved[i], path.join(folder, file.save));
      continue;
    }
    if (!file.only) {
      unpack(saved[i], folder);
      continue;
    }
    const all = path.join(cache, "unpacked");
    fs.mkdirSync(all, { recursive: true });
    unpack(saved[i], all);
    const from = path.join(all, file.only.folder);
    for (const name of fs.readdirSync(from))
      if (file.only.names.test(name))
        fs.copyFileSync(path.join(from, name), path.join(folder, name));
  }
  part.finish?.(folder);
  fs.writeFileSync(path.join(folder, ".parts"), stampOf(part));
  await patiently(() =>
    fs.rmSync(cache, { recursive: true, force: true }),
  ).catch(() => {});
  return true;
}
// A virus scanner holds on to new files for a moment.
async function patiently(work) {
  for (let left = 40; ; left--)
    try {
      return work();
    } catch (error) {
      if (!left || !["EPERM", "EBUSY", "EACCES"].includes(error.code))
        throw error;
      await delay(250);
    }
}

// Without a connection Sylvie still starts, but only with text.
async function getAll(options = {}) {
  const { log = console.log } = options;
  if (process.platform !== "win32" || process.arch !== "x64") return;
  await Promise.all(
    Object.values(parts).map((part) =>
      get(part, options).catch((error) => {
        log("Couldn’t get " + part.title + ": " + error.message);
        log("Sylvie starts without it. Run “npm run parts” to try again.");
        if (require.main === module) process.exitCode = 1;
      }),
    ),
  );
}
module.exports = { parts, get, getAll, ready, offline };
if (require.main === module) getAll();
