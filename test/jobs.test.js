const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { JobAgent } = require("../app/job-agent");
const { Jobs } = require("../app/jobs");
const { understand } = require("../app/job-commands");
const { Humour, lines, talk } = require("../app/humour");
const { jobAgent, job } = require("./fixtures/job-agent");

// Like the system's encryption: unreadable, and only reversible in here.
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(Buffer.from(text).map((b) => b ^ 90)),
  decryptString: (data) => Buffer.from(data.map((b) => b ^ 90)).toString(),
};
function place(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sylvie-jobs-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return path.join(folder, "job-agent");
}
async function desk(t, change, { funny = false, ...options } = {}) {
  const server = await jobAgent(t, change);
  const agent = new JobAgent({
    file: place(t),
    safeStorage,
    base: server.base,
  });
  await agent.signIn("sam", "open sesame");
  const copied = [];
  let heard;
  const later = new Promise((done) => (heard = done));
  const switched = [];
  const jobs = new Jobs({
    agent,
    humour: new Humour({ on: () => funny, random: () => 0 }),
    copy: (text) => copied.push(text),
    announce: (text) => heard(text),
    setHumour: (on) => switched.push(on),
    pause: 5,
    ...options,
  });
  t.after(() => jobs.clear());
  const say = async (text) => {
    const meant = jobs.meaning(text);
    assert(meant, "not understood: " + text);
    return jobs.answer(meant);
  };
  return { ...server, agent, jobs, say, copied, later, switched };
}

test("“what's new today” reads the first job, “next” goes on", async (t) => {
  const { say } = await desk(t);
  assert.equal(
    await say("Hey Sylvie, any new jobs?"),
    "You have 3 jobs today. Number one: Backend Intern at Acme, Pune. It’s a strong fit on paper. Pay: 40,000 rupees a month. Your minimum is 20,000 rupees. It closes on 5 January.",
  );
  assert.equal(
    await say("Read the next one."),
    "Data Intern at Bluebird, Pune. It’s a good fit on paper. The pay and the deadline are unknown.",
  );
  assert.match(await say("next"), /^Platform Intern at Cobalt Labs.*can’t say/);
  assert.equal(await say("next"), "That was the last one.");
  assert.match(await say("the first one"), /^Backend Intern/);
  assert.match(await say("read number three"), /^Platform Intern/);
  assert.equal(await say("read number nine"), "There are only 3.");
  assert.match(await say("previous"), /^Data Intern/);
});

test("a failed source is called failed, never “no jobs”", async (t) => {
  const { say, data } = await desk(t, (data) => {
    data.brief.counts.failedSources = 2;
  });
  const more = "2 sources failed, so there may be more I can’t see.";
  assert((await say("any new jobs")).includes(more));
  data.queue = [];
  assert.equal(
    await say("any new jobs"),
    "Nothing is on today’s list. " + more,
  );
  assert.match(await say("did any source fail"), /2 sources failed\.$/);
  data.brief.scan.finishedAt = null;
  assert.match(
    await say("any new jobs"),
    /No scan has finished yet.*2 sources failed\./,
  );
  data.brief.scan.running = true;
  assert.match(await say("any new jobs"), /still running\. I don’t know yet/);
  data.brief.setup.sources = 0;
  assert.match(await say("any new jobs"), /no job sources yet/);
});

test("an old scan is called old, and urgent mail comes first", async (t) => {
  const { say } = await desk(
    t,
    (data) => {
      data.brief.scan.finishedAt = "2026-12-20T10:00:00.000Z";
      data.brief.urgent = [{}];
    },
    { funny: true, now: () => Date.parse("2026-12-31T10:00:00.000Z") },
  );
  assert.match(
    await say("what's new"),
    /^First things first\. 1 mail needs you soon\. Ask me for your mail\. You have 3 jobs today\. The last scan was on 20 December\./,
  );
});

test("“pursue”, “skip”, “later” and “undo” change the job they name", async (t) => {
  const { say, calls } = await desk(t);
  await say("what's new today");
  assert.equal(
    await say("Pursue it."),
    "Done. You’re pursuing Backend Intern at Acme.",
  );
  assert.match(await say("next"), /^Data Intern/);
  assert.equal(await say("skip it"), "Skipped Data Intern at Bluebird.");
  assert.equal(
    await say("undo that"),
    "Undone. Data Intern at Bluebird is back where it was.",
  );
  assert.equal(
    await say("later"),
    "Data Intern at Bluebird will come back in three days.",
  );
  assert.match(await say("skip the third one"), /Cobalt Labs/);
  assert.match(await say("pursue the Zebra one"), /Web Intern at Zebra/);
  assert.deepEqual(
    calls.filter((call) => Array.isArray(call)),
    [
      ["POST /openings/a/decision", { decision: "pursue" }],
      ["POST /openings/b/decision", { decision: "skip" }],
      ["POST /openings/b/decision", { decision: null }],
      ["POST /openings/b/decision", { decision: "later" }],
      ["POST /openings/c/decision", { decision: "skip" }],
      ["POST /openings/z/decision", { decision: "pursue" }],
    ],
  );
});

test("a job that came back from “later” is still read", async (t) => {
  const { say } = await desk(t, (data) => {
    data.queue[1].opening.decision = "later";
  });
  await say("new jobs");
  assert.match(await say("next"), /^Data Intern/);
});

test("she asks which one instead of guessing", async (t) => {
  const { say, calls } = await desk(t);
  const which =
    "There are 2 for “razorpay”. First, SDE Intern at Razorpay. Second, ML Intern at Razorpay. Which one?";
  assert.equal(await say("pursue razorpay"), which);
  assert(!calls.some((call) => Array.isArray(call)));
  assert.equal(
    await say("the second one"),
    "Done. You’re pursuing ML Intern at Razorpay.",
  );
  assert.match(await say("pursue Nowhere"), /^I can’t find an open job/);
  const cold = await desk(t);
  assert.match(await cold.say("pursue it"), /^Which job do you mean\?/);
  // Without a list, the first one is the first of today.
  assert.match(
    await cold.say("pursue the first one"),
    /Backend Intern at Acme/,
  );
});

test("nothing is confirmed that the Job Agent refused", async (t) => {
  const { say, data } = await desk(t, undefined, { funny: true });
  await say("new jobs");
  data.fails = [500, "The database is locked."];
  assert.equal(await say("pursue it"), "The database is locked.");
  data.fails = undefined;
  assert.equal(await say("undo"), "There’s nothing to undo.");
});

test("“why”, pay, deadline and chances never invent anything", async (t) => {
  const { say } = await desk(t);
  await say("what's new today");
  assert.equal(
    await say("Why does it fit me?"),
    "It’s a strong fit on paper. You have proof for Python. I found nothing in the posting that rules you out.",
  );
  assert.equal(await say("when does it close"), "It closes on 5 January.");
  await say("next");
  assert.match(await say("why"), /Still open: The posting names no degree\.$/);
  assert.match(await say("how much does it pay"), /^The pay is unknown\./);
  assert.match(await say("what's the deadline"), /^The deadline is unknown\./);
  assert.equal(await say("where is it"), "Pune.");
  assert.equal(
    await say("what are my chances"),
    "I don’t know your chances, and I won’t make up a number. What I do know: it’s a good fit on paper.",
  );
  await say("next");
  assert.match(await say("am i eligible"), /eligible is still unknown\.$/);
});

test("an excluded job says why", async (t) => {
  const { say } = await desk(t, (data) => {
    data.queue = [
      job("x", "Xeno", "Intern", {
        verdict: "excluded",
        checks: [{ key: "gradBatch", state: "excluded", detail: "Only 2025" }],
      }),
    ];
  });
  await say("new jobs");
  assert.match(await say("can i apply"), /a rule excludes it\. Only 2025\.$/);
});

test("“find referrals” searches, tells later, and reads and copies messages", async (t) => {
  const { say, later, copied, calls } = await desk(t);
  assert.equal(
    await say("Find me referrals at Razorpay"),
    "I’m looking for people at Razorpay. It takes a minute or two, and I’ll tell you.",
  );
  assert.equal(
    await later,
    "I found 2 people at Razorpay. First, Asha Example, Engineer in payments. Their talk names Razorpay. There’s a message ready.",
  );
  assert.match(await say("next"), /^Rohan Sample, Recruiter\./);
  assert.match(
    await say("read the message"),
    /^For Rohan Sample: Hi Rohan, I built a ledger\. Check this before you send it\. No proof yet\./,
  );
  // One letter off, the way speech recognition writes a name.
  assert.equal(
    await say("Read the message for Asho"),
    "For Asha Example: Hi Asha, I saw your talk about ledgers. Say copy it, and you send it yourself.",
  );
  assert.equal(
    await say("Copy it."),
    "Copied the message for Asha Example. You send it.",
  );
  assert.deepEqual(copied, ["Hi Asha, I saw your talk about ledgers."]);
  assert.match(
    await say("read the message for Zoltan"),
    /I have no message for/,
  );
  assert.match(await say("search again"), /^I’m looking again/);
  // Nothing ever tells the Job Agent that a message was sent.
  assert(!JSON.stringify(calls).includes("messaged"));
});

test("a company written the way it sounds is matched to the one it is", async (t) => {
  const { say, calls } = await desk(t);
  assert.match(
    await say("find me referrals at Razer Pay"),
    /^I’m looking for people at Razorpay\./,
  );
  assert.deepEqual(calls.at(-1), ["POST /referrals", { employer: "Razorpay" }]);
  assert.match(await say("pursue the Zebre one"), /Web Intern at Zebra/);
  // A company it doesn't know stays as it was said.
  await say("find referrals at Umbrella");
  assert.deepEqual(calls.at(-1)[1], { employer: "Umbrella" });
});

test("a referral search for the job she just read", async (t) => {
  const { say, calls } = await desk(t);
  assert.match(await say("find referrals"), /^At which company\?/);
  await say("what's new");
  await say("find referrals for it");
  assert.deepEqual(calls.at(-1)[1], {
    employer: "Acme",
    title: "Backend Intern",
  });
});

test("an earlier referral search is read, and what failed in it is said", async (t) => {
  const { say, data, calls } = await desk(t, (data) => {
    data.slow = 0;
    data.referrals.searches = [
      { id: "s1", employer: "Razorpay", at: "2026-12-30", found: 2 },
    ];
    data.search.notes = ["The team page could not be read"];
  });
  assert.match(
    await say("find referrals at razor pay"),
    /^I found 2 people.*Not everything worked\. The team page could not be read\..*search again/,
  );
  assert(!calls.some((call) => Array.isArray(call)));
  data.search.people = [];
  data.referrals.searches[0].running = true;
  data.slow = 0;
  assert.match(await say("find referrals at Razorpay"), /^I’m still looking/);
});

test("nobody found is not the same as nobody there", async (t) => {
  const { say, later } = await desk(t, (data) => {
    data.search.people = [];
    data.referrals.webSearch = false;
  });
  assert.match(await say("referrals at Razorpay"), /web search .* is off/);
  assert.equal(
    await later,
    "I found nobody at Razorpay. That doesn’t mean there is nobody.",
  );
});

test("a message from an earlier day is found by name, others aren't hers", async (t) => {
  const { jobs, say } = await desk(t, (data) => {
    data.slow = 0;
    data.referrals.jobs = [
      { id: "s1", employer: "Razorpay", at: "2026-12-30", found: 2 },
    ];
  });
  assert.match(await say("read the message for Rohan"), /^For Rohan Sample/);
  jobs.clear();
  assert.equal(await say("read the message for Mum"), undefined);
});

test("a search that takes too long or breaks is said, not dropped", async (t) => {
  const slow = await desk(t, (data) => (data.slow = 1e6), { patience: 30 });
  await slow.say("find referrals at Razorpay");
  assert.match(await slow.later, /taking too long/);
  const broken = await desk(t, (data) => (data.slow = 1e6));
  await broken.say("find referrals at Razorpay");
  await broken.close();
  assert.match(await broken.later, /isn’t answering/);
});

test("mail is read by urgency, with the date or without", async (t) => {
  const { say } = await desk(
    t,
    (data) => {
      const mail = (kind, subject, more) => ({
        kind,
        subject,
        body: "Made-up text.",
        receivedAt: "2026-12-30",
        dueAt: null,
        dueText: null,
        dueZone: null,
        done: false,
        ...more,
      });
      data.inbox = [
        mail("rejection", "Your application"),
        mail("receipt", "Old", { done: true }),
        mail("interview", "Let's talk"),
        mail("assessment", "Coding test", { dueAt: "2027-01-03T12:00:00Z" }),
      ];
    },
    { funny: true },
  );
  assert.equal(
    await say("any mail from companies?"),
    "3 mails are waiting. An assessment: Coding test. It’s due on 3 January. The time zone is unknown, so check it yourself. Say read it for the text.",
  );
  assert.equal(await say("read it"), "Coding test. Made-up text.");
  assert.equal(
    await say("next"),
    "An interview mail: Let's talk. I found no date in it.",
  );
  // A rejection is no moment for a joke, even with humour on.
  assert.equal(await say("next"), "A rejection: Your application.");
  const empty = await desk(t);
  assert.match(await empty.say("any mail"), /^No mail is waiting/);
});

test("“what questions are waiting” reads them", async (t) => {
  const { say } = await desk(t, (data) => {
    data.pending = [
      { label: "Your notice period", help: "In weeks", affects: [{}, {}] },
    ];
  });
  assert.equal(
    await say("what questions are waiting?"),
    "One question is waiting. Your notice period. In weeks. It matters for 2 jobs. You answer them in the Job Agent.",
  );
});

test("a free search is passed on, and only what it found is said", async (t) => {
  const { say, later, calls } = await desk(t);
  await say("find me backend internships in Pune");
  assert.deepEqual(calls[0], [
    "POST /ask",
    { question: "backend internships in Pune" },
  ]);
  assert.equal(
    await later,
    "Two internships match. 2 jobs found. Number one: Go Intern, Delta, Pune.",
  );
  assert.equal(await say("next"), "Rust Intern, Echo.");
  assert.match(await say("pursue it"), /isn’t in your Job Agent/);
  const failed = await desk(t, (data) => {
    data.run = { state: "failed", answer: null, error: "No model" };
  });
  await failed.say("find me internships");
  assert.equal(await failed.later, "That search failed. No model.");
});

test("“what am I pursuing” lists them", async (t) => {
  const { say } = await desk(t);
  assert.match(
    await say("what am I pursuing"),
    /^You’re pursuing 2 jobs\. Number one: SDE Intern at Razorpay/,
  );
});

test("she never sends, submits or solves a CAPTCHA", async (t) => {
  const { say, calls } = await desk(t);
  for (const text of [
    "send it",
    "send the message",
    "submit the application",
    "submit my application now",
    "apply for me",
    "apply to this job",
    "press send",
    "solve the captcha",
  ])
    assert.match(await say(text), /never send or submit/, text);
  assert.deepEqual(calls, []);
  const source = fs.readFileSync(require.resolve("../app/jobs"), "utf8");
  for (const route of ["/submission", "/fill", "/messaged", "/check-form"])
    assert(!source.includes(route), route);
});

test("signing in keeps only an encrypted session", async (t) => {
  const { base, token } = await jobAgent(t);
  const file = place(t);
  const agent = new JobAgent({ file, safeStorage, base });
  await assert.rejects(agent.get("/today"), { why: "signin" });
  await assert.rejects(agent.signIn("sam", "wrong"), {
    message: "That name or password isn’t right.",
  });
  assert(!fs.existsSync(file));
  await agent.signIn("sam", "open sesame");
  const saved = fs.readFileSync(file, "latin1");
  assert(!saved.includes(token) && !saved.includes("sesame"));
  assert(!JSON.stringify(Object.values(agent)).includes("sesame"));
  // It lasts over a restart, and signing out removes it.
  const next = new JobAgent({ file, safeStorage, base });
  assert(next.signedIn);
  await next.signOut();
  assert(!next.signedIn && !fs.existsSync(file));
  // Without encryption, nothing is written.
  const bare = { ...safeStorage, isEncryptionAvailable: () => false };
  const careful = new JobAgent({ file, safeStorage: bare, base });
  await careful.signIn("sam", "open sesame");
  assert(careful.signedIn && !fs.existsSync(file));
});

test("an ended session, a stopped or an older Job Agent is said plainly", async (t) => {
  const old = await desk(t, (data) => (data.old = /referrals/));
  assert.match(await old.say("find referrals at Acme"), /may need a restart/);
  const ended = await desk(t, (data) => (data.expired = true));
  assert.match(await ended.say("new jobs"), /session .* has ended/);
  assert(!ended.agent.signedIn);
  assert.match(await ended.say("new jobs"), /not signed in/);
  const gone = await desk(t);
  await gone.close();
  assert.match(await gone.say("new jobs"), /isn’t answering/);
});

test("short words are only about jobs right after she read some", async (t) => {
  let time = Date.now();
  const { jobs, say } = await desk(t, undefined, { now: () => time });
  const short = ["next", "skip it", "later", "copy it", "why", "undo"];
  for (const text of short) assert.equal(jobs.meaning(text), undefined, text);
  await say("new jobs");
  for (const text of short) assert(jobs.meaning(text), text);
  time += 11 * 60000;
  for (const text of short) assert.equal(jobs.meaning(text), undefined, text);
});

test("other requests aren't taken for jobs", () => {
  for (const text of [
    "Open Chrome",
    "Scroll down",
    "Go back",
    "Copy the file to the desktop",
    "What's the weather?",
    "What is new in Chrome",
    "Play some music",
    "Send the file to the recycle bin",
    "Apply the blue filter",
    "Close the job page",
    "Read this article to me",
    "Stop",
    "",
  ])
    for (const open of [false, true])
      assert.equal(understand(text, { open }), undefined, text);
  assert.equal(understand("I want pizza"), undefined);
  assert.equal(understand("a".repeat(300)), undefined);
});

test("humour stays short, can be switched off and never repeats itself", async (t) => {
  const { say, switched } = await desk(t, undefined, { funny: true });
  await say("new jobs");
  assert.equal(
    await say("pursue it"),
    "Done. You’re pursuing Backend Intern at Acme. " + lines.pursue[0],
  );
  assert.equal(await say("stop joking"), "Humour is off.");
  assert.match(await say("be funny"), /^Humour is on/);
  assert.deepEqual(switched, [false, true]);
  const dry = new Humour({ on: () => false });
  for (const topic of Object.keys(talk))
    assert.equal(dry.reply(topic), talk[topic][0]);
  for (const moment of Object.keys(lines)) assert.equal(dry.line(moment), "");
  const wit = new Humour({ random: () => 0 });
  assert.notEqual(wit.reply("joke"), wit.reply("joke"));
  for (const line of Object.values(lines).flat())
    assert(line.length <= 80, line);
});

test("the local model only names a command, and only sees the sentence", async () => {
  const { Brain } = require("../app/job-brain");
  const asked = [];
  let content, status;
  const brain = new Brain({
    model: () => "qwen3.5:4b",
    request: async (url, options) => {
      asked.push([url, JSON.parse(options.body)]);
      if (!status) throw Error("refused");
      return new Response(
        JSON.stringify({ message: { content: JSON.stringify(content) } }),
        { status },
      );
    },
  });
  const text = "do you know anybody at Stripe who could help me";
  // Without Ollama, the sentence goes on as before.
  await brain.warm();
  assert.deepEqual(asked.pop()[1], { model: "qwen3.5:4b", messages: [] });
  assert.equal(await brain.meaning(text), undefined);
  status = 404;
  assert.equal(await brain.meaning(text), undefined);
  status = 200;
  content = { intent: "referrals", company: "Stripe", person: "" };
  assert.deepEqual(await brain.meaning(text), {
    intent: "referrals",
    company: "Stripe",
  });
  const [url, body] = asked.at(-1);
  assert.equal(url, "http://127.0.0.1:11434/api/chat");
  assert.equal(body.think, false);
  assert.equal(body.model, "qwen3.5:4b");
  assert(body.messages.at(-1).content.endsWith(text));
  // A company nobody said is made up.
  content = { intent: "pursue", company: "Umbrella", person: "" };
  assert.deepEqual(await brain.meaning(text), { intent: "pursue" });
  for (const intent of ["other", "constructor", "clear", "delete", undefined]) {
    content = { intent, company: "", person: "" };
    assert.equal(await brain.meaning(text), undefined, String(intent));
  }
  content = null;
  assert.equal(await brain.meaning(text), undefined);
});

test("everything the local model can name has an answer", async (t) => {
  const { means } = require("../app/job-brain");
  const { jobs } = await desk(t);
  for (const intent of Object.keys(means))
    if (intent !== "other")
      assert.equal(typeof (await jobs.answer({ intent })), "string", intent);
});

test("many ways to ask for jobs reach the Job Agent without any AI", () => {
  const means = {
    today: [
      "Fetch jobs",
      "can you fetch my jobs",
      "get me new jobs",
      "list all jobs",
      "give me the job list",
      "what jobs do you have",
      "check the job agent",
      "fetch data from job agent",
      "any updates",
    ],
    ask: [
      "any new jobs in Bangalore",
      "fetch jobs from home",
      "work from home jobs",
      "show python jobs",
    ],
    mail: ["any interviews", "which companies replied"],
    pursuing: ["what about my applications"],
    open: [
      "open that job app",
      "Open the job agent.",
      "launch my job app",
      "to open that job app",
      "show me the job app",
      "open job agent in the browser",
      // What Whisper wrote when 24 voices said it.
      "Open that job",
      "Hey, Sylvie, open that job out",
      "Hey, silly, open that job app",
      "Hey, so we open that job out",
      "Hey, Sylvie, open that drop-up",
      "Open that dropout",
      "Here shall we open the top-up",
    ],
  };
  for (const [intent, texts] of Object.entries(means))
    for (const text of texts)
      assert.equal(understand(text)?.intent, intent, text);
  assert.equal(understand("any jobs in Pune").question, "jobs in Pune");
  for (const text of [
    "tell me about steve jobs",
    "check cron jobs",
    "show jobs on this page",
    "get the jobs from this page",
    "open the jobs folder",
    "open chrome",
    "show my files",
    "open the shop app",
    "open the top drawer",
    "open Dropbox",
    "hey, that is silly",
    "hey silly, pursue Acme",
  ])
    assert.equal(understand(text), undefined, text);
});

test("“open the job app” opens its page, or says that it isn’t running", async (t) => {
  const opened = [];
  const { say, jobs, agent, calls } = await desk(t, undefined, {
    visit: (page) => opened.push(page),
  });
  calls.length = 0;
  assert.equal(
    await say("open that job app"),
    "The Job Agent is open in your browser.",
  );
  assert.deepEqual(opened, [agent.base + "/"]);
  agent.base = "http://127.0.0.1:1";
  assert.match(await say("open that job app"), /isn’t answering/);
  assert.equal(opened.length, 1);
  // Not understood by anybody: she says what she heard.
  assert.match(
    jobs.lost("jobs banana please"),
    /^I heard “jobs banana please”/,
  );
  assert.equal(jobs.lost("open the window"), undefined);
  assert.equal(jobs.lost("tell me about Steve Jobs"), undefined);
});
