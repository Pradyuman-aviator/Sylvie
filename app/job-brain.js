// The local model reads a sentence that no rule knows, and only says which
// command it is. It sees the sentence and nothing else: no job, mail or name
// from the Job Agent. Its answer can never do more than somebody could say.
const { endpoint } = require("./local-services");

const means = {
  today:
    "wants to get, fetch, see, load or hear jobs, or anything from their job app",
  open: "wants the job app or job agent itself opened on the screen",
  next: "wants the next item of the list",
  previous: "wants the item before",
  again: "wants to hear the current item again",
  why: "asks why the current job fits, or whether they are eligible",
  chance: "asks how likely it is that they get the job",
  pay: "asks what the current job pays",
  deadline: "asks until when they can apply",
  where: "asks where the current job is",
  pursue: "wants to go for a job",
  skip: "does not want a job",
  later: "wants to decide about a job another day",
  undo: "wants to take back the last decision",
  pursuing:
    "asks about jobs they already chose or applied to, or their applications",
  referrals: "wants people who could refer them, maybe at a company",
  message: "wants to hear the drafted message for a person",
  copy: "wants the drafted message copied",
  mail: "asks about mail, replies, interviews or offers from companies",
  questions: "asks which questions wait for their answer",
  sources: "asks whether the search or its sources worked",
  refuse: "wants an application or message to be sent or submitted",
  other:
    "not about their own job search, or wants something written, explained or done on the screen",
};
const schema = {
  type: "object",
  properties: {
    intent: { type: "string", enum: Object.keys(means) },
    company: { type: "string" },
    person: { type: "string" },
  },
  required: ["intent", "company", "person"],
};
const prompt =
  "Somebody speaks to an assistant that reads job postings to them. " +
  "Say which command they mean.\n" +
  Object.entries(means)
    .map(([name, text]) => `${name}: ${text}`)
    .join("\n") +
  "\nPeople use any verb and may be short or ungrammatical. If they want jobs " +
  "and nothing else fits, use today. company and person are names from the " +
  "sentence itself, or empty.";

class Brain {
  constructor({ model, request = fetch, patience = 20000 }) {
    Object.assign(this, { model, request, patience });
  }
  // Loading the model takes much longer than an answer, so it starts when
  // somebody begins to speak. Without Ollama nothing happens.
  async warm() {
    await this.request(endpoint("ollama") + "/api/chat", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(90000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: this.model(), messages: [] }),
    }).catch(() => {});
  }
  // Nothing if it means something else, or if the model isn't there.
  async meaning(text, { open = false, signal } = {}) {
    const limit = AbortSignal.timeout(this.patience);
    let answer;
    try {
      const response = await this.request(endpoint("ollama") + "/api/chat", {
        method: "POST",
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model(),
          stream: false,
          think: false,
          format: schema,
          options: { temperature: 0, num_predict: 80 },
          messages: [
            { role: "system", content: prompt },
            {
              role: "user",
              content:
                (open
                  ? "A job list was just read to them. They say: "
                  : "They say: ") + text,
            },
          ],
        }),
      });
      if (!response.ok) return;
      answer = JSON.parse((await response.json()).message.content);
    } catch {
      signal?.throwIfAborted();
      return;
    }
    const { intent } = answer ?? {};
    if (intent === "other" || !Object.hasOwn(means, intent ?? "")) return;
    // A name counts only if they said it.
    const said = (name) =>
      typeof answer[name] === "string" &&
      answer[name].trim() &&
      text.toLowerCase().includes(answer[name].trim().toLowerCase())
        ? answer[name].trim()
        : undefined;
    const company = said("company");
    const person = said("person");
    return {
      intent,
      ...(["pursue", "skip", "later", "referrals"].includes(intent) &&
        company && { company }),
      ...(["message", "copy"].includes(intent) && person && { person }),
    };
  }
}
module.exports = { Brain, means };
