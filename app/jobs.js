// Turns what somebody means into calls to the Job Agent, and its answers into a
// few spoken sentences. Everything said here comes from the Job Agent. What it
// doesn't know is called unknown, and a source that failed is called failed.
// It drafts, reads and copies. There is no call here that sends or submits.
const { understand, maybeJobs, surelyJobs } = require("./job-commands");
const { JobTrouble } = require("./job-agent");

const fresh = 10 * 60000;
const some = (count, word, many = word + "s") =>
  count + " " + (count === 1 ? word : many);
const tidy = (text, longest = 200) => {
  const line = String(text ?? "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/₹\s*([\d,]*\d)/g, "$1 rupees")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length <= longest) return line;
  return line.slice(0, longest).replace(/\s+\S*$/, "") + "…";
};
const sentence = (text, longest) => {
  const line = tidy(text, longest);
  return !line || /[.!?…]$/.test(line) ? line : line + ".";
};
const join = (...parts) => parts.filter(Boolean).join(" ");
const list = (words) =>
  words.length < 2
    ? words.join("")
    : words.slice(0, -1).join(", ") + " and " + words.at(-1);
const plain = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
// A name can come back a letter or two off.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}
function person(people, name) {
  const said = plain(name);
  if (!said) return [];
  const exact = people.filter((one) => plain(one.name).includes(said));
  if (exact.length || said.length < 4) return exact;
  return people.filter((one) =>
    [one.name, ...one.name.split(/\s+/)].some(
      (part) => distance(plain(part), said) <= (said.length > 6 ? 2 : 1),
    ),
  );
}
// “Razer Pay” is how speech recognition may write Razorpay. The nearest name
// counts only if no other one is as near.
function nearest(names, heard) {
  const said = plain(heard);
  const allowed = said.length > 6 ? 2 : said.length > 3 ? 1 : 0;
  const near = new Map();
  for (const name of names) {
    const away = distance(plain(name), said);
    if (away <= allowed && !near.has(plain(name)))
      near.set(plain(name), { name, away });
  }
  const [first, second] = [...near.values()].sort((a, b) => a.away - b.away);
  if (first && first.away !== second?.away) return first.name;
}
const fits = {
  strong: "a strong fit on paper",
  good: "a good fit on paper",
  stretch: "a stretch",
  weak: "a weak fit",
};
const mails = {
  assessment: "An assessment",
  interview: "An interview mail",
  offer: "An offer",
  rejection: "A rejection",
  receipt: "A receipt",
  other: "A mail",
};
// Two intents share their name with something else in here.
const methods = {
  copy: "copyMessage",
  open: "openPage",
  humour: "humourSwitch",
  read: "jumpTo",
};
const ordinal = ["First", "Second", "Third", "Fourth", "Fifth"];

class Jobs {
  // `announce` says something later, when nobody asked just now. `copy` only
  // fills the clipboard.
  constructor({
    agent,
    humour,
    copy,
    visit = () => {},
    announce = () => {},
    setHumour = () => {},
    now = Date.now,
    pause = 3000,
    patience = 5 * 60000,
  }) {
    Object.assign(this, {
      agent,
      humour,
      copy,
      visit,
      announce,
      setHumour,
      now,
      pause,
      patience,
    });
    this.clear();
  }
  // What was read last. `kind` is jobs, found, people, mail or questions.
  clear() {
    this.watching?.abort();
    this.watching = undefined;
    Object.assign(this, {
      kind: undefined,
      items: [],
      at: 0,
      job: undefined,
      search: undefined,
      last: undefined,
      wants: undefined,
      settled: new Set(),
      heard: 0,
    });
  }
  get open() {
    return !!this.kind && this.now() - this.heard < fresh;
  }
  // Says at once whether these words are for the Job Agent.
  meaning(text) {
    return understand(text, { open: this.open });
  }
  unclear(text) {
    return maybeJobs(text, { open: this.open });
  }
  // Neither a rule nor the model knew it. Say what was heard, so that they can
  // tell a wrong word from a wrong command.
  lost(text) {
    if (surelyJobs(text))
      return `I heard “${tidy(text, 100).replace(/[.?!]+$/, "")}”, but I don’t know what to do with it. Try “any new jobs” or “find jobs in Pune”.`;
  }
  // The words to say, or nothing if it turned out to be about something else.
  async answer(meant, signal) {
    const wants = this.wants;
    this.wants = undefined;
    // “The second one” answers her question which one they meant.
    if (wants && meant.intent === "read") meant = { ...meant, intent: wants };
    try {
      const does = methods[meant.intent] ?? meant.intent;
      const said = await this[does](meant, signal);
      signal?.throwIfAborted();
      if (said && this.kind) this.heard = this.now();
      return said;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof JobTrouble) return error.message;
      throw error;
    }
  }
  show(kind, items) {
    Object.assign(this, { kind, items, at: 0, heard: this.now() });
    if (kind === "jobs") this.job = items[0];
  }

  // Jobs
  date(value) {
    const day = new Date(value);
    if (!value || Number.isNaN(day.getTime())) return "";
    return day.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  }
  name({ opening }) {
    return tidy(opening.title, 90) + " at " + tidy(opening.employer, 60);
  }
  payOf({ checks }) {
    return checks
      .filter(({ key }) => key === "stipend" || key === "ctc")
      .map(({ detail }) => sentence(detail))
      .join(" ");
  }
  // One job in three short sentences.
  describe(item) {
    const { opening, fit } = item;
    const pay = this.payOf(item);
    const deadline = this.date(opening.deadlineAt);
    const where = tidy(opening.location, 60);
    return join(
      this.name(item) + (where ? ", " + where + "." : "."),
      fits[fit.band]
        ? "It’s " + fits[fit.band] + "."
        : "I can’t say yet how well it fits.",
      pay && "Pay: " + pay,
      deadline && "It closes on " + deadline + ".",
      !pay && !deadline
        ? "The pay and the deadline are unknown."
        : !pay
          ? "The pay is unknown."
          : !deadline && "The deadline is unknown.",
    );
  }
  read() {
    const item = this.items[this.at];
    if (this.kind === "jobs") {
      this.job = item;
      return this.describe(item);
    }
    if (this.kind === "found")
      return sentence(
        [item.title, item.employer, item.location].filter(Boolean).join(", "),
      );
    if (this.kind === "people") return this.about(item);
    if (this.kind === "mail") return this.letter(item);
    return this.question(item);
  }
  async openPage(_, signal) {
    const page = await this.agent.page(signal);
    signal?.throwIfAborted();
    await this.visit(page);
    return "The Job Agent is open in your browser.";
  }
  async today(_, signal) {
    const brief = await this.agent.get("/today", signal);
    const { queue, scan, counts, setup, urgent } = brief;
    this.show("jobs", queue);
    const failed = Math.max(counts.failedSources, scan.failed);
    const mail = urgent.length
      ? "First things first. " +
        some(urgent.length, "mail") +
        (urgent.length === 1 ? " needs" : " need") +
        " you soon. Ask me for your mail."
      : "";
    const old = this.now() - Date.parse(scan.finishedAt);
    const limits = join(
      failed &&
        some(failed, "source") + " failed, so there may be more I can’t see.",
      scan.running &&
        `The scan is still running, ${scan.done} of ${scan.total} sources done.`,
      old > 36 * 3600000 &&
        "The last scan was on " + this.date(scan.finishedAt) + ".",
    );
    if (!setup.sources)
      return join(
        mail,
        "The Job Agent has no job sources yet, so there’s nothing to read. Add some there first.",
      );
    if (!queue.length) {
      if (!scan.finishedAt)
        return join(
          mail,
          scan.running
            ? "The first scan is still running. I don’t know yet what’s new."
            : "No scan has finished yet, so I don’t know what’s new.",
          failed && some(failed, "source") + " failed.",
        );
      return join(
        mail,
        "Nothing is on today’s list.",
        limits || (mail ? "" : this.humour.line("empty").trim()),
      );
    }
    return join(
      mail,
      `You have ${some(queue.length, "job")} today.` +
        (mail || limits ? "" : this.humour.line("list")),
      limits,
      queue.length > 1 && "Number one:",
      this.read(),
    );
  }
  async pursuing(_, signal) {
    const { items } = await this.agent.get("/openings?view=pursuing", signal);
    if (!items.length) return "You aren’t pursuing any job right now.";
    this.show("jobs", items);
    return join(
      `You’re pursuing ${some(items.length, "job")}.`,
      items.length > 1 && "Number one:",
      this.read(),
    );
  }
  async sources(_, signal) {
    const { scan, counts } = await this.agent.get("/today", signal);
    const failed = Math.max(counts.failedSources, scan.failed);
    return join(
      scan.running
        ? `The scan is running, ${scan.done} of ${scan.total} sources done.`
        : scan.finishedAt
          ? "The last scan finished on " + this.date(scan.finishedAt) + "."
          : "No scan has finished yet.",
      failed
        ? some(failed, "source") + " failed."
        : (scan.running || scan.finishedAt) && "No source has failed.",
    );
  }
  nothing() {
    return "I have nothing open. Ask me what’s new today.";
  }
  next() {
    if (!this.items.length) return this.nothing();
    // What was decided a moment ago is behind them.
    let at = this.at + 1;
    while (this.settled.has(this.items[at])) at++;
    if (at >= this.items.length)
      return this.items.length === 1
        ? "That was the only one."
        : "That was the last one.";
    this.at = at;
    return this.read();
  }
  previous() {
    if (!this.items.length) return this.nothing();
    if (!this.at) return "This is the first one.";
    this.at--;
    return this.read();
  }
  again() {
    if (!this.items.length) return this.nothing();
    if (this.kind === "mail") {
      const { subject, body } = this.items[this.at];
      return join(sentence(subject), sentence(body, 500) || "It has no text.");
    }
    return this.read();
  }
  jump({ number }) {
    const at = number < 0 ? this.items.length - 1 : number - 1;
    if (!this.items.length) return this.nothing();
    if (at >= this.items.length)
      return this.items.length === 1
        ? "There’s only one."
        : `There are only ${this.items.length}.`;
    this.at = at;
  }
  jumpTo(meant) {
    return this.jump(meant) ?? this.read();
  }
  // Which job they mean: a number, a company, or the one she read last. It
  // returns words instead if she has to ask.
  async pick({ intent, number, company }, signal) {
    if (this.kind === "found" && !company)
      return "That one was only found on the web. It isn’t in your Job Agent, so I can’t change it.";
    if (number) {
      if (this.kind !== "jobs") {
        const { queue } = await this.agent.get("/today", signal);
        this.show("jobs", queue);
      }
      const wrong = this.jump({ number });
      if (wrong) return wrong;
      return (this.job = this.items[this.at]);
    }
    if (!company)
      return (
        this.job || "Which job do you mean? Ask me what’s new, then pick one."
      );
    const wanted = plain(company);
    const named = ({ opening }) =>
      plain(opening.employer).includes(wanted) ||
      plain(opening.title).includes(wanted);
    let found = this.kind === "jobs" ? this.items.filter(named) : [];
    if (!found.length) {
      const { items } = await this.agent.get(
        "/openings?view=possible&q=" + encodeURIComponent(company),
        signal,
      );
      found = items.filter(named);
    }
    if (!found.length) {
      const known = await this.known(company, signal);
      if (known && plain(known) !== wanted)
        return this.pick({ intent, company: known }, signal);
    }
    if (!found.length)
      return `I can’t find an open job for “${company}” in your Job Agent.`;
    if (found.length > 1) {
      const few = found.slice(0, 5);
      this.show("jobs", few);
      this.wants = intent;
      return join(
        `There are ${found.length} for “${company}”.`,
        ...few.map((item, i) => ordinal[i] + ", " + this.name(item) + "."),
        "Which one?",
      );
    }
    const at = this.kind === "jobs" ? this.items.indexOf(found[0]) : -1;
    if (at >= 0) this.at = at;
    return (this.job = found[0]);
  }
  // How the Job Agent spells a company they said, if it knows it.
  async known(company, signal) {
    const { items } = await this.agent.get("/openings?view=possible", signal);
    return nearest(
      items.map(({ opening }) => opening.employer),
      company,
    );
  }
  async decide(meant, decision, words, signal) {
    const item = await this.pick(meant, signal);
    if (typeof item === "string") return item;
    const { opening } = item;
    const before = opening.decision ?? null;
    await this.agent.post(
      `/openings/${encodeURIComponent(opening.id)}/decision`,
      { decision },
      signal,
    );
    // Only now is it true.
    opening.decision = decision;
    this.last = { item, before };
    this.settled.add(item);
    this.kind ??= "jobs";
    return words(this.name(item)) + this.humour.line(meant.intent);
  }
  pursue(meant, signal) {
    return this.decide(
      meant,
      "pursue",
      (name) => `Done. You’re pursuing ${name}.`,
      signal,
    );
  }
  skip(meant, signal) {
    return this.decide(meant, "skip", (name) => `Skipped ${name}.`, signal);
  }
  later(meant, signal) {
    return this.decide(
      meant,
      "later",
      (name) => `${name} will come back in three days.`,
      signal,
    );
  }
  async undo(_, signal) {
    if (!this.last) return "There’s nothing to undo.";
    const { item, before } = this.last;
    await this.agent.post(
      `/openings/${encodeURIComponent(item.opening.id)}/decision`,
      { decision: before },
      signal,
    );
    item.opening.decision = before;
    this.settled.delete(item);
    this.last = undefined;
    this.job = item;
    return `Undone. ${this.name(item)} is back where it was.${this.humour.line("undo")}`;
  }
  async current(make, signal) {
    const item = await this.pick({}, signal);
    return typeof item === "string" ? item : make.call(this, item);
  }
  why(_, signal) {
    return this.current(({ fit, why, verdict, blockers, checks }) => {
      const against = checks.filter(({ state }) => state === "excluded");
      return join(
        fits[fit.band]
          ? "It’s " + fits[fit.band] + "."
          : "I can’t say yet how well it fits.",
        ...why.slice(0, 3).map((reason) => sentence(reason)),
        verdict === "excluded"
          ? "But a rule excludes it. " +
              against.map(({ detail }) => sentence(detail)).join(" ")
          : blockers.length
            ? "Still open: " +
              blockers
                .slice(0, 2)
                .map((text) => sentence(text))
                .join(" ")
            : verdict === "eligible"
              ? "I found nothing in the posting that rules you out."
              : "Whether you’re eligible is still unknown.",
      );
    }, signal);
  }
  chance(_, signal) {
    return this.current(
      ({ fit }) =>
        "I don’t know your chances, and I won’t make up a number. " +
        (fits[fit.band]
          ? "What I do know: it’s " + fits[fit.band] + "."
          : "I can’t even say yet how well it fits."),
      signal,
    );
  }
  pay(_, signal) {
    return this.current(
      (item) =>
        this.payOf(item) || "The pay is unknown. I found none in the posting.",
      signal,
    );
  }
  deadline(_, signal) {
    return this.current(({ opening }) => {
      const day = this.date(opening.deadlineAt);
      return day
        ? "It closes on " + day + "."
        : "The deadline is unknown. I found none in the posting.";
    }, signal);
  }
  where(_, signal) {
    return this.current(
      ({ opening }) => sentence(opening.location) || "The place is unknown.",
      signal,
    );
  }

  // People who could refer them
  about({ name, about, why, messagedAt }) {
    return join(
      sentence([tidy(name, 60), tidy(about, 140)].filter(Boolean).join(", ")),
      sentence(why, 160),
      messagedAt && "You’ve already written to them.",
    );
  }
  async referrals({ company }, signal) {
    let employer = company,
      title;
    if (!employer) {
      if (!this.job)
        return "At which company? Say, find referrals at, and the name.";
      ({ employer, title } = this.job.opening);
    }
    const { webSearch, searches, jobs } = await this.agent.get(
      "/referrals",
      signal,
    );
    const rows = [...searches, ...jobs];
    if (company)
      employer =
        nearest(
          rows.map((one) => one.employer),
          company,
        ) ??
        (await this.known(company, signal)) ??
        company;
    const row = rows.find((one) => plain(one.employer) === plain(employer));
    if (row?.running) {
      this.watch(row.id);
      return `I’m still looking at ${tidy(row.employer, 60)}. I’ll tell you when I’m done.`;
    }
    if (row?.at && row.found) {
      const result = await this.agent.get("/referrals/" + row.id, signal);
      return join(this.met(row.id, result), "Say search again for a new look.");
    }
    const { id } = await this.agent.post(
      "/referrals",
      {
        employer: String(row?.employer ?? employer).slice(0, 100),
        ...(title && { title: title.slice(0, 100) }),
      },
      signal,
    );
    this.watch(id);
    return join(
      `I’m looking for people at ${tidy(row?.employer ?? employer, 60)}. It takes a minute or two, and I’ll tell you.`,
      webSearch
        ? this.humour.line("searching").trim()
        : "The web search on this computer is off, so I may find fewer.",
    );
  }
  async searchAgain(_, signal) {
    if (!this.search) return "Tell me the company first.";
    await this.agent.post("/referrals/" + this.search.id, {}, signal);
    this.watch(this.search.id);
    return "I’m looking again. I’ll tell you when I’m done.";
  }
  met(id, { employer, people, notes }) {
    this.search = { id, employer };
    const missed = notes.length
      ? "Not everything worked. " + sentence(notes[0], 160)
      : "";
    if (!people.length)
      return join(
        `I found nobody at ${tidy(employer, 60)}.`,
        missed || "That doesn’t mean there is nobody.",
      );
    this.show("people", people);
    return join(
      `I found ${some(people.length, "person", "people")} at ${tidy(employer, 60)}.` +
        (missed ? "" : this.humour.line("people")),
      people.length > 1 && "First,",
      this.read(),
      missed,
      "There’s a message ready.",
    );
  }
  // Asks again and again until it's done, then says so.
  watch(id) {
    return this.follow(async (signal) => {
      const result = await this.agent.get("/referrals/" + id, signal);
      return result.running ? undefined : this.met(id, result);
    }, "The search for people is taking too long. Ask me again later.");
  }
  async follow(look, late) {
    this.watching?.abort();
    const { signal } = (this.watching = new AbortController());
    const until = this.now() + this.patience;
    let said;
    try {
      while (!said) {
        await new Promise((resolve) => setTimeout(resolve, this.pause));
        if (signal.aborted) return;
        said = this.now() > until ? late : await look(signal);
      }
    } catch (error) {
      if (signal.aborted) return;
      said =
        error instanceof JobTrouble
          ? error.message
          : "I lost track of that search. Ask me again.";
    }
    if (signal.aborted) return;
    this.watching = undefined;
    this.announce(said);
  }
  async whom(name, signal) {
    let people = this.kind === "people" ? this.items : [];
    if (!name) return people[this.at] ?? "Whose message? Tell me the name.";
    // From an earlier search, maybe before a restart.
    if (!people.length) {
      const { searches, jobs } = await this.agent.get("/referrals", signal);
      const rows = [...searches, ...jobs]
        .filter((row) => row.at && row.found)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 5);
      for (const { id } of rows) {
        const result = await this.agent.get("/referrals/" + id, signal);
        if (!person(result.people, name).length) continue;
        this.search = { id, employer: result.employer };
        this.show("people", (people = result.people));
        break;
      }
      if (!people.length) return undefined;
    }
    const found = person(people, name);
    if (found.length === 1) {
      this.at = people.indexOf(found[0]);
      return found[0];
    }
    const names = list(
      (found.length ? found : people).slice(0, 5).map((one) => one.name),
    );
    return found.length
      ? `Which one? There’s ${names}.`
      : `I have no message for “${name}”. I have ${names}.`;
  }
  async message({ person: name }, signal) {
    const one = await this.whom(name, signal);
    if (!one || typeof one === "string") return one;
    const doubts = one.findings.filter(({ ok }) => !ok);
    return join(
      `For ${tidy(one.name, 60)}:`,
      sentence(one.message, 1500),
      doubts.length &&
        "Check this before you send it. " +
          sentence(doubts[0].reason || doubts[0].sentence),
      "Say copy it, and you send it yourself.",
    );
  }
  async copyMessage({ person: name }, signal) {
    const one = await this.whom(name, signal);
    if (!one || typeof one === "string") return one;
    await this.copy(one.message);
    return (
      `Copied the message for ${tidy(one.name, 60)}. You send it.` +
      this.humour.line("copied")
    );
  }

  // Mail and questions. Nothing here is a moment for a joke.
  letter({ kind, subject, dueAt, dueText, dueZone }) {
    const due = this.date(dueAt);
    return join(
      (mails[kind] ?? mails.other) + ": " + sentence(subject, 160),
      due
        ? `It’s due on ${due}.`
        : dueText
          ? `About the date it says: ${sentence(dueText, 100)}`
          : ["assessment", "interview", "offer"].includes(kind) &&
            "I found no date in it.",
      due && !dueZone && "The time zone is unknown, so check it yourself.",
    );
  }
  async mail(_, signal) {
    const open = (await this.agent.get("/inbox", signal)).filter(
      ({ done }) => !done,
    );
    if (!open.length)
      return "No mail is waiting in the Job Agent. I only know the mail that’s in there.";
    const urgent = ({ dueAt, kind }) =>
      dueAt ? 0 : ["interview", "offer", "assessment"].includes(kind) ? 1 : 2;
    open.sort(
      (a, b) =>
        urgent(a) - urgent(b) ||
        (a.dueAt ?? "").localeCompare(b.dueAt ?? "") ||
        b.receivedAt.localeCompare(a.receivedAt),
    );
    this.show("mail", open);
    return join(
      open.length === 1
        ? "One mail is waiting."
        : `${open.length} mails are waiting.`,
      this.read(),
      "Say read it for the text.",
    );
  }
  question({ label, help, affects }) {
    return join(
      sentence(label),
      sentence(help, 160),
      affects.length && `It matters for ${some(affects.length, "job")}.`,
    );
  }
  async questions(_, signal) {
    const { pending } = await this.agent.get("/questions", signal);
    if (!pending.length) return "No questions are waiting for you.";
    this.show("questions", pending);
    return join(
      pending.length === 1
        ? "One question is waiting."
        : `${pending.length} questions are waiting.`,
      this.read(),
      "You answer them in the Job Agent.",
    );
  }

  // A free search. The Job Agent's own local model looks for it.
  async ask({ question }, signal) {
    await this.agent.post(
      "/ask",
      { question: question.slice(0, 1000) },
      signal,
    );
    this.follow(async (watching) => {
      const run = await this.agent.get("/ask", watching);
      if (!run) return "The Job Agent lost that question. Ask me again.";
      if (run.state === "working") return;
      return this.found(run);
    }, "That search is taking too long. The Job Agent will show what it finds.");
    return "I’m on it. This can take a few minutes, and I’ll tell you.";
  }
  found({ state, answer, web, error }) {
    if (state === "failed" || !answer)
      return join("That search failed.", sentence(error, 160));
    const { jobs, dropped } = answer;
    if (jobs.length) this.show("found", jobs);
    return join(
      sentence(answer.answer, 400),
      jobs.length &&
        `${some(jobs.length, "job")} found.` +
          (jobs.length > 1 ? " Number one: " : " ") +
          this.read(),
      dropped && `I left out ${dropped} that no page confirmed.`,
      !web && "The web search wasn’t there, so this is without the web.",
    );
  }

  // Everything else
  refuse() {
    return "I draft and I copy, but I never send or submit. That last click is yours.";
  }
  humourSwitch({ on }) {
    this.setHumour(on);
    return on ? "Humour is on. You asked for it." : "Humour is off.";
  }
  talk({ topic }) {
    return this.humour.reply(topic);
  }
  help() {
    return "Ask me what’s new today. Then say next, why, pursue it, skip it or later. I can also find referrals at a company, read and copy a message, check your mail, and tell you which questions are waiting.";
  }
}
module.exports = { Jobs };
