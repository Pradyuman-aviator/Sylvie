const test = require("node:test");
const assert = require("node:assert/strict");
const { Voice, Barge, sentences } = require("../app/voice");

const settled = () => new Promise(setImmediate);
function setup(make = async (text) => Buffer.from(text)) {
  const log = [];
  const voice = new Voice({
    make,
    play: ({ id, audio, pause }) => log.push([id, String(audio), pause]),
    hush: () => log.push("hush"),
    ended: () => log.push("ended"),
    failed: (error) => log.push(error.message),
  });
  return { voice, log };
}
const block = (level) => {
  const data = Buffer.alloc(640);
  for (let i = 0; i < 320; i++)
    data.writeInt16LE(Math.round(level * Math.sin(i / 3)), i * 2);
  return data;
};

test("a reply is cut into sentences that are easy to listen to", () => {
  assert.deepEqual(
    sentences("Three new jobs, Boss. The pay is 3.5 lakh. Shall I skip it?"),
    ["Three new jobs, Boss.", "The pay is 3.5 lakh.", "Shall I skip it?"],
  );
  assert.deepEqual(
    sentences("**Backend** intern\n- Pune\n1. See https://example.com/a?b=1"),
    ["Backend intern", "Pune", "See the link"],
  );
  assert.deepEqual(sentences("e.g. Mr. Rao asked.\n…"), [
    "e.g. Mr. Rao asked.",
  ]);
  const long = "one two three four five six, ".repeat(12).trim();
  assert(sentences(long).every((part) => part.length <= 180));
  assert.equal(sentences(long).join(" "), long);
});

test("the first sentence plays while the next one is made", async () => {
  const waiting = [];
  const { voice, log } = setup(
    (text) => new Promise((done) => waiting.push(() => done(text))),
  );
  voice.say("One here. Two here.");
  await settled();
  assert.equal(waiting.length, 1);
  waiting[0]();
  await settled();
  assert.deepEqual(log, [[1, "One here.", 340]]);
  assert(voice.speaking);
  // It may finish before the next one is ready. She isn't done yet.
  voice.played(1);
  assert(voice.speaking);
  waiting[1]();
  await settled();
  voice.played(1);
  assert(!voice.speaking);
  assert.deepEqual(log.slice(1), [[1, "Two here.", 0], "ended"]);
});

test("stop is quiet at once, and nothing late is played", async () => {
  let signal;
  const waiting = [];
  const { voice, log } = setup((text, s) => {
    signal = s;
    return new Promise((done) => waiting.push(() => done(text)));
  });
  voice.say("One here. Two here.");
  await settled();
  assert.equal(voice.stop(), true);
  assert(signal.aborted);
  waiting[0]();
  await settled();
  assert.deepEqual(log, ["hush"]);
  assert.equal(voice.stop(), false);
});

test("a new reply replaces the old one", async () => {
  const { voice, log } = setup();
  await voice.say("Old one.");
  await voice.say("New one.");
  voice.played(1);
  assert(voice.speaking, "the old reply can't end the new one");
  voice.played(2);
  assert.deepEqual(log, [
    [1, "Old one.", 0],
    "hush",
    [2, "New one.", 0],
    "ended",
  ]);
});

test("a voice that fails never leaves her stuck", async () => {
  const { voice, log } = setup(async () => {
    throw Error("no voice");
  });
  await voice.say("Hello there.");
  assert(!voice.speaking);
  assert.deepEqual(log, ["no voice", "ended"]);
});

test("her own words aren't a request, but a short answer is", async () => {
  const { voice } = setup();
  await voice.say("Shall I pursue the first one, or skip it?");
  assert(voice.echoes("pursue the first one"));
  assert(!voice.echoes("skip it"));
  assert(!voice.echoes("pursue the second one"));
  voice.stop();
  voice.endedAt -= 5000;
  assert(!voice.echoes("pursue the first one"), "later it's somebody else");
});

test("her own voice doesn't get through, somebody who talks does", () => {
  let stops = 0;
  const barge = new Barge(() => stops++);
  assert.equal(barge.push(block(3000), false).length, 1);
  for (let i = 0; i < 100; i++)
    assert.deepEqual(barge.push(block(900), true), []);
  // A click is loud, but short.
  for (let i = 0; i < 3; i++) barge.push(block(9000), true);
  barge.push(block(900), true);
  assert.equal(stops, 0);
  let passed = [];
  for (let i = 0; i < 6; i++) passed = barge.push(block(6000), true);
  assert.equal(stops, 1);
  assert.equal(passed.length, 20, "their first sound is kept");
  assert.equal(barge.push(block(6000), false).length, 1);
});

test("the end of her last word doesn't get through either", () => {
  const barge = new Barge(() => assert.fail("nobody spoke"));
  for (let i = 0; i < 30; i++) barge.push(block(900), true);
  let quiet = 0;
  while (!barge.push(block(900), false).length) quiet++;
  assert.equal(quiet, 11);
});
