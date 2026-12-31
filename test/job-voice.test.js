const test = require("node:test");
const assert = require("node:assert/strict");
const { talk } = require("./fixtures/main-process");
const { jobAgent } = require("./fixtures/job-agent");

// A moment of silence at 24,000 samples a second.
const sound = Buffer.alloc(44 + 480);
sound.writeUInt32LE(24000, 24);
sound.writeUInt32LE(480, 40);

// The real main process, from the recognized words to what she says out loud.
async function desk(t, change, options) {
  const jobs = await jobAgent(t, change);
  const made = [];
  const speaker = {
    start: async () => {},
    close() {},
    make: async (text) => (made.push(text), sound),
  };
  const main = await talk({ jobs, speaker, ...options });
  t.after(() => main.stop());
  main.brain.request = async () => {
    throw Error("No Ollama in tests");
  };
  const wait = async (check, what) => {
    for (let i = 0; i < 400; i++) {
      const found = check();
      if (found) return found;
      await new Promise((done) => setTimeout(done, 5));
    }
    assert.fail("never happened: " + what);
  };
  let shown = [];
  const ends = () => {
    shown.push(...main.seen("end"));
    return shown;
  };
  return {
    ...jobs,
    ...main,
    made,
    wait,
    reply: () =>
      wait(() => {
        const last = ends().at(-1);
        shown = [];
        return last?.text;
      }, "a reply"),
  };
}

test("a spoken question about jobs gets a spoken answer, without any AI", async (t) => {
  const { say, client, reply, made, wait, listening, calls } = await desk(t);
  client().done(await say("Any new jobs?"));
  const text = await reply();
  assert.match(text, /^You have 3 jobs today\..*Backend Intern at Acme/);
  await wait(() => made.join(" ").includes("jobs today"), "her voice");
  assert.deepEqual(client().asked, []);
  assert.equal(listening(), true);
  client().done(await say("Skip it."));
  assert.match(await reply(), /^Skipped Backend Intern at Acme\./);
  assert.deepEqual(calls.at(-1), [
    "POST /openings/a/decision",
    { decision: "skip" },
  ]);
});

test("a typed question is answered in the bar, silently", async (t) => {
  const { type, reply, made } = await desk(t);
  type("what's new today");
  assert.match(await reply(), /^You have 3 jobs today\./);
  await new Promise((done) => setTimeout(done, 30));
  assert.deepEqual(made, []);
});

test("a finished search for people is announced out loud", async (t) => {
  const { say, client, reply, made, wait, copied, sylvie, played, seen } =
    await desk(t, (data) => (data.slow = 3));
  client().done(await say("Find referrals at Razorpay"));
  assert.match(await reply(), /^I’m looking for people at Razorpay\./);
  // The announcement waits until she has finished the sentence before.
  await wait(() => {
    for (const { id } of seen("speak")) played(id);
    return !sylvie.speaking;
  }, "silence");
  const text = await reply();
  assert.match(text, /^I found 2 people at Razorpay\./);
  await wait(() => made.join(" ").includes("Asha Example"), "her voice");
  client().done(await say("Copy the message for Rohan"));
  assert.match(await reply(), /You send it\./);
  assert.deepEqual(copied, ["Hi Rohan, I built a ledger."]);
});

test("words no rule knows go to the local model, and other requests to the AI", async (t) => {
  const { say, client, brain, reply } = await desk(t);
  const answers = ["today", "other"];
  brain.request = async () =>
    new Response(
      JSON.stringify({
        message: {
          content: JSON.stringify({
            intent: answers.shift(),
            company: "",
            person: "",
          }),
        },
      }),
    );
  client().done(await say("Did a fresh internship turn up for me"));
  assert.match(await reply(), /^You have 3 jobs/);
  // “null” hands the words on to the AI.
  assert.equal(await say("Write a poem about my job"), null);
  assert.equal(say("Open the calculator"), undefined);
  assert.equal(answers.length, 0);
});

test("a stopped Job Agent is said out loud, not hidden", async (t) => {
  const { say, client, reply, close, made, wait } = await desk(t);
  await close();
  client().done(await say("Any mail from companies?"));
  assert.match(await reply(), /isn’t answering/);
  await wait(() => made.length, "her voice");
});
