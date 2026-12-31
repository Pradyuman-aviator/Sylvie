// A pretend Job Agent on a free local port. Every name and mail is made up.
const { createServer } = require("node:http");

const job = (id, employer, title, more = {}) => {
  const { opening, ...rest } = more;
  return {
    opening: {
      id,
      employer,
      title,
      location: "Pune",
      deadlineAt: null,
      decision: null,
      ...opening,
    },
    checks: [],
    verdict: "check",
    fit: { band: "good" },
    why: ["You have proof for Python"],
    blockers: [],
    ...rest,
  };
};
const world = () => ({
  queue: [
    job("a", "Acme", "Backend Intern", {
      opening: { deadlineAt: "2027-01-05T12:00:00.000Z" },
      fit: { band: "strong" },
      verdict: "eligible",
      checks: [
        {
          key: "stipend",
          state: "satisfied",
          detail: "₹40,000 a month. Your minimum is ₹20,000.",
        },
      ],
    }),
    job("b", "Bluebird", "Data Intern", {
      blockers: ["The posting names no degree"],
    }),
    job("c", "Cobalt Labs", "Platform Intern", {
      fit: { band: "unread" },
      why: [],
    }),
  ],
  more: [
    job("r1", "Razorpay", "SDE Intern"),
    job("r2", "Razorpay", "ML Intern"),
    job("z", "Zebra", "Web Intern"),
  ],
  brief: {
    waiting: [],
    changed: [],
    urgent: [],
    scan: {
      running: false,
      finishedAt: new Date().toISOString(),
      done: 4,
      total: 4,
      found: 3,
      failed: 0,
    },
    setup: { answers: 1, proof: 1, sources: 4 },
    counts: { open: 3, excluded: 0, offRole: 0, failedSources: 0 },
  },
  inbox: [],
  pending: [],
  referrals: { webSearch: true, searches: [], jobs: [] },
  search: {
    employer: "Razorpay",
    title: "",
    running: false,
    now: null,
    at: "2026-12-30T10:00:00.000Z",
    people: [
      {
        name: "Asha Example",
        about: "Engineer in payments",
        why: "Their talk names Razorpay",
        message: "Hi Asha, I saw your talk about ledgers.",
        findings: [{ sentence: "x", ok: true, reason: "" }],
        messagedAt: null,
      },
      {
        name: "Rohan Sample",
        about: "Recruiter",
        why: "Named on the team page",
        message: "Hi Rohan, I built a ledger.",
        findings: [
          { sentence: "I built a ledger.", ok: false, reason: "No proof yet" },
        ],
        messagedAt: null,
      },
    ],
    notes: [],
  },
  // How often a search still says that it's running.
  slow: 1,
  run: {
    state: "done",
    web: true,
    error: null,
    answer: {
      answer: "Two internships match.",
      jobs: [
        { title: "Go Intern", employer: "Delta", location: "Pune", url: "x" },
        { title: "Rust Intern", employer: "Echo", location: "", url: "y" },
      ],
      links: [],
    },
  },
});
async function jobAgent(t, change = () => {}) {
  const data = world();
  change(data);
  const calls = [];
  const token = "made-up-session";
  const routes = {
    "GET /today": () => ({ queue: data.queue, ...data.brief }),
    "GET /inbox": () => data.inbox,
    "GET /questions": () => ({ pending: data.pending }),
    "GET /referrals": () => data.referrals,
    "POST /referrals": () => ({ id: "s1" }),
    "POST /referrals/s1": () => null,
    "GET /referrals/s1": () => ({ ...data.search, running: data.slow-- > 0 }),
    "POST /ask": () => null,
    "GET /ask": () =>
      data.slow-- > 0
        ? { ...data.run, state: "working", answer: null }
        : data.run,
    "GET /openings": (url) => {
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const items =
        url.searchParams.get("view") === "pursuing"
          ? data.more.slice(0, 2)
          : [...data.queue, ...data.more].filter(({ opening }) =>
              (opening.employer + opening.title).toLowerCase().includes(q),
            );
      return { total: items.length, items };
    },
  };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (part) => (body += part));
    req.on("end", () => {
      const url = new URL(req.url, "http://localhost");
      const sent = body ? JSON.parse(body) : undefined;
      const say = (status, value) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(value));
      };
      const wrong = (status, message) =>
        say(status, { ok: false, error: { code: "x", message } });
      if (url.pathname === "/api/auth/login")
        return sent.username === "sam" && sent.password === "open sesame"
          ? say(200, { ok: true, data: { token, expiresIn: 86400 } })
          : wrong(401, "Invalid credentials");
      if (req.headers.authorization !== "Bearer " + token || data.expired)
        return wrong(401, "Authentication required");
      const what = req.method + " " + url.pathname.replace("/api/agent", "");
      calls.push(sent === undefined ? what : [what, sent]);
      if (data.fails) return wrong(...data.fails);
      if (/^POST \/openings\/\w+\/decision$/.test(what))
        return say(200, { ok: true, data: null });
      const route = routes[what];
      if (!route || data.old?.test(what))
        return wrong(404, `Route not found: ${what}`);
      say(200, { ok: true, data: route(url) });
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const close = () =>
    new Promise((done) => {
      server.closeAllConnections();
      server.close(done);
    });
  t.after(close);
  return {
    data,
    calls,
    close,
    token,
    port: server.address().port,
    base: "http://127.0.0.1:" + server.address().port,
  };
}
module.exports = { jobAgent, job };
