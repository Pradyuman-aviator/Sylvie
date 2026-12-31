// Fetches what Sylvie needs to hear and to speak: the official Whisper server
// with its model, and Piper with the Jenny voice in a private Python folder.
// Every file is pinned by its SHA-256 and nothing is installed on the computer.
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const vendor = path.join(__dirname, "../vendor");
const pypi = "https://files.pythonhosted.org/packages/";
const jenny =
  "https://huggingface.co/rhasspy/piper-voices/resolve/8d2c956a41f53fda9e69322732b123196795ab29/en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium.onnx";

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
        unpack:
          /^Release\/(?:whisper-server\.exe|whisper\.dll|ggml[\w-]*\.dll)$/,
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
    title: "Sylvie’s voice (Piper and Jenny)",
    folder: path.join(vendor, "speech", "win-x64"),
    files: [
      {
        url: "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip",
        sha256:
          "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3",
      },
      {
        url:
          pypi +
          "3e/01/8554117faaccb410c6010df0ab1f5e4ed0d754b1127a6d531b80cdfbb855/piper_tts-1.9.3-cp39-abi3-win_amd64.whl",
        sha256:
          "afa19c21053251dfbcacf803b8ec56c34c905a25b75b65e7a5216ac6d711bf7c",
      },
      {
        url:
          pypi +
          "a9/3e/27039badc39a1b01628b6b40b1ff1bf4a886e6dfb2f311c483606b7c86f7/onnxruntime-1.32.0-cp312-cp312-win_amd64.whl",
        sha256:
          "efe7456952c243a05a53d5b8732953625144642c2f3989094277f6217f0c0c40",
      },
      {
        url:
          pypi +
          "ae/11/23aa5d640f133b5927b5a013c2b1f05952e12b9ecd35ddc10026864119c9/numpy-2.6.0-cp312-cp312-win_amd64.whl",
        sha256:
          "ab5d5c7f89194f1d0dc7c3595ec2394e47e3ff2633d954393bf2a2de84e209e4",
      },
      {
        url:
          pypi +
          "9a/70/875f4a23bfc4731703a5835487d0d2fb999031bd415e7d17c0ae615c18b7/pathvalidate-3.3.1-py3-none-any.whl",
        sha256:
          "5263baab691f8e1af96092fa5137ee17df5bdfbd6cff1fcac4d6ef4bc2e1735f",
      },
      {
        url: jenny,
        sha256:
          "62ba183a504cfcd8816ec1b50ee856ed318ccc9dd22fd0bedd7d839c95dfa20e",
        save: "jenny.onnx",
      },
      {
        url: jenny + ".json",
        sha256:
          "2d28804145e37cf6b277d17417769a2c84f6e4157273678dfe495240cc6e00e9",
        save: "jenny.onnx.json",
      },
    ],
  },
};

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
module.exports = { parts, get, getAll, ready };
if (require.main === module) getAll();
