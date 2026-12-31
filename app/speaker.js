// Sylvie's own voice: Pocket TTS runs as a small local server while the app is
// open, so a sentence starts within half a second. It never uses the internet.
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { PackagedServer } = require("./whisper");

const program = "pocket-tts.exe";
const files = [
  ...[program, "model.safetensors", "tokenizer.json"],
  ...["voice.safetensors", "voice.yaml"],
];
// It streams, so the header can't know how long the sound is. Players do want to.
function complete(audio) {
  if (audio.length < 46 || audio.toString("latin1", 0, 4) !== "RIFF")
    throw Error("The voice returned no sound.");
  audio.writeUInt32LE(audio.length - 8, 4);
  audio.writeUInt32LE(audio.length - 44, 40);
  return audio;
}
class Speaker extends PackagedServer {
  constructor(dir, options) {
    super(dir, { list: [program], ...options });
  }
  available() {
    return files.every((name) => existsSync(join(this.dir, name)));
  }
  args(port) {
    return [
      ...["serve", "--host", "127.0.0.1", "--port", String(port)],
      ...["--config", "voice.yaml", "--default-voice", "./voice.safetensors"],
    ];
  }
  // It needs none of our settings, and must not look anything up online.
  get env() {
    const { SystemRoot, TEMP } = process.env;
    return { SystemRoot, TEMP, HF_HUB_OFFLINE: "1", HF_HOME: this.dir };
  }
  async check(url, stopped) {
    const { origin } = new URL(url);
    const signal = AbortSignal.any([
      stopped,
      AbortSignal.timeout(this.timeout),
    ]);
    for (;;) {
      const options = { redirect: "error", signal };
      const res = await this.request(origin + "/health", options).catch(
        () => {},
      );
      signal.throwIfAborted();
      if (res?.ok) return;
      await delay(50, undefined, { signal }).catch(() =>
        signal.throwIfAborted(),
      );
    }
  }
  // One sentence as a WAV.
  async make(text, signal) {
    const url = await this.start();
    signal?.throwIfAborted();
    const body = new FormData();
    body.append("text", text);
    const limit = AbortSignal.timeout(30000);
    try {
      const res = await this.request(new URL(url).origin + "/tts", {
        method: "POST",
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
        body,
      });
      if (!res.ok) throw Error("The voice returned " + res.status + ".");
      return complete(Buffer.from(await res.arrayBuffer()));
    } catch (error) {
      // It hangs or is gone. The next sentence starts a new one.
      if (!signal?.aborted) this.restart(url);
      throw error;
    }
  }
}
module.exports = { Speaker };
