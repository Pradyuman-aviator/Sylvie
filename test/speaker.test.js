const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { Speaker } = require("../app/speaker");
const { refused, cost } = require("../app/controls/cost");
const { Voice, Barge } = require("../app/voice");

// A WAV as the server streams it, with a length nobody can know yet.
function streamed(bytes) {
  const audio = Buffer.alloc(44 + bytes);
  audio.write("RIFF");
  audio.writeUInt32LE(0xffffffff, 4);
  audio.writeUInt32LE(24000, 24);
  audio.writeUInt32LE(0xffffffff, 40);
  return audio;
}
function setup(answer = () => new Response(streamed(480))) {
  const asked = [];
  const started = [];
  const speaker = new Speaker("C:\\voice", {
    platform: "win32",
    tie: (pid) => started.push(pid),
    spawn: (file, args, options) => {
      const child = new EventEmitter();
      Object.assign(child, { pid: 7, kill() {}, file, args, options });
      started.push(child);
      return child;
    },
    request: async (url, options) => {
      if (url.endsWith("/health")) return new Response("{}");
      asked.push([url, options.body.get("text")]);
      return answer();
    },
  });
  return { speaker, asked, started };
}

test("a sentence becomes a sound with its real length, all on this computer", async () => {
  const { speaker, asked, started } = setup();
  const audio = await speaker.make("Good evening, Boss.");
  assert.equal(audio.readUInt32LE(4), audio.length - 8);
  assert.equal(audio.readUInt32LE(40), 480);
  assert.match(asked[0][0], /^http:\/\/127\.0\.0\.1:\d+\/tts$/);
  assert.equal(asked[0][1], "Good evening, Boss.");
  const [child, pid] = started;
  assert.equal(pid, 7, "it must end when Sylvie crashes");
  assert.equal(child.options.env.HF_HUB_OFFLINE, "1");
  assert(!child.args.some((arg) => /https?:|hf:/.test(arg)));
  await speaker.make("Again.");
  assert.equal(started.length, 2, "one program for every sentence");
});

test("a voice that fails is started again for the next sentence", async () => {
  let ok = false;
  const { speaker, started } = setup(() =>
    ok ? new Response(streamed(48)) : new Response("", { status: 500 }),
  );
  await assert.rejects(speaker.make("One."), /500/);
  ok = true;
  await speaker.make("Two.");
  assert.equal(started.filter((s) => s.pid).length, 2);
});

test("a sentence that never ends doesn't keep her speaking forever", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const log = [];
  const voice = new Voice({
    make: async () => streamed(48000),
    play: () => log.push("play"),
    hush: () => log.push("hush"),
    ended: () => log.push("ended"),
  });
  await voice.say("Hello there.");
  assert(voice.sounding);
  t.mock.timers.tick(5900);
  assert(voice.speaking);
  t.mock.timers.tick(200);
  assert(!voice.speaking);
  assert.deepEqual(log, ["play", "hush", "ended"]);
});

test("she can never answer her own question", () => {
  const barge = new Barge(() => assert.fail("nobody can interrupt this"));
  const loud = Buffer.alloc(640, 0x40);
  for (let i = 0; i < 100; i++)
    assert.deepEqual(barge.push(loud, true, true), []);
  // The last sound of the speakers takes a moment to reach the microphone.
  for (let i = 0; i < 11; i++) assert.deepEqual(barge.push(loud, false), []);
  assert.equal(barge.push(loud, false).length, 1);
});

test("Send, Submit and tests for robots are never pressed", () => {
  const click = (name, step = {}, role = "button") => {
    const item = { name, role };
    const all = { action: "click", effect: "none", ...step };
    return refused(cost(all, { item }), item, all);
  };
  for (const name of [
    ...["Send", "Submit", "Submit application", "Send message", "Post"],
    ...["I’m not a robot", "reCAPTCHA", "Verify you are human", "Senden"],
  ])
    assert(click(name), name);
  // The AI can't talk its way around it.
  assert(click("Submit application", { effect: "pay" }));
  assert(click("Continue", { effect: "send" }));
  for (const name of ["Next", "Save draft", "Open", "Search", "Sent"])
    assert(!click(name), name);
  assert(!click("Submit your essay by Friday", {}, "listitem"));
  const press = { action: "press", text: "enter", effect: "none" };
  assert(refused(cost(press, { app: { id: "slack.exe" } }), null, press));
});
