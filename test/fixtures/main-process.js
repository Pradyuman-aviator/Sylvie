const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const { EventEmitter } = require("node:events");

// The real main process with a pretend bar, microphone and AI. It covers people
// who speak and have no hand free for a button.
async function talk({ direct = false, jobs, speaker, config = {} } = {}) {
  const handlers = {};
  const clients = [];
  const shown = [];
  const copied = [];
  const ipcMain = new EventEmitter();
  ipcMain.handle = (name, fn) => (handlers[name] = fn);
  const bar = {
    isDestroyed: () => false,
    isVisible: () => true,
    isFocused: () => false,
    webContents: { send: (_, name, data) => shown.push([name, data]) },
  };
  const driver = {
    active: () => 1,
    clicks: () => 0,
    strokes: () => 0,
    typing: () => false,
    pressing: () => false,
  };
  const mocks = {
    electron: {
      clipboard: { writeText: (text) => copied.push(text) },
      app: {
        commandLine: { appendSwitch() {} },
        requestSingleInstanceLock: () => false,
        quit() {},
        on() {},
      },
      ipcMain,
      globalShortcut: {
        register() {},
        unregister() {},
        isRegistered: () => true,
      },
      systemPreferences: { getMediaAccessStatus: () => "granted" },
    },
    "./native": driver,
    "./setup-window": {},
    "./presence": {},
    "./controls/review": { reviewing: () => false, reviewCount: () => 0 },
    "./codex": {
      Subscription: class {
        speech = { recognize: !direct };
        asked = [];
        constructor(_, callbacks) {
          Object.assign(this, callbacks);
          clients.push(this);
        }
        interrupt() {}
        close() {
          this.closed = true;
        }
        async ask(text) {
          this.asked.push(text);
        }
      },
    },
    "./controls/platform": {
      platformAccess: () => ({ close() {}, run: async () => null }),
    },
  };
  const filename = require.resolve("../../app/main");
  const load = createRequire(filename);
  const api = compileFunction(
    readFileSync(filename, "utf8") +
      `\nconfig = { provider: "chatgpt", localVoice, language: "en-US", ...more };
      if (jobSide) {
        jobAgent.base = jobSide.base;
        jobAgent.kept = jobSide.token;
        jobs.pause = 5;
      }
      speaker = mouth;
      brain.request = async () => { throw Error("No Ollama in tests"); };
      bar = pretend;
      visibility = { park: () => false, restore() {}, cancelFocus() {}, review() {} };
      followScreen = async () => {};
      rememberRequest("");
      request = undefined;
      return { stop, end, listening: () => voice, brain, sylvie };`,
    ["require", "process", "pretend", "localVoice", "jobSide", "mouth", "more"],
    { filename },
  )(
    (name) => mocks[name] ?? load(name),
    { platform: "win32", env: {}, argv: [], on() {} },
    bar,
    !direct,
    jobs,
    speaker,
    config,
  );
  const event = { sender: bar.webContents };
  const listen = (mode = false) => handlers.voice(event, mode);
  assert(await listen());
  const client = () => clients.at(-1);
  const seen = (name) =>
    shown
      .splice(0)
      .filter(([n]) => n === name)
      .map(([, data]) => data);
  return {
    ...api,
    listen,
    client,
    clients,
    seen,
    copied,
    type: (text) => ipcMain.emit("command", event, text),
    // The bar has played a part of her answer.
    played: (id) => ipcMain.emit("spoken", event, id),
    // What the bar's button does.
    press: (act) => ipcMain.emit("next", event, act),
    // The bar says whether Settings is open for somebody who speaks.
    naming: (on) => ipcMain.emit("naming", event, on),
    // Somebody speaks, and their words arrive.
    say(text) {
      client().status("Listening…");
      client().status("Transcribing locally…");
      return client().workflow(text);
    },
  };
}
module.exports = { talk };
