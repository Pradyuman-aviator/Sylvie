// What somebody can say about their jobs, as plain rules without any AI. It
// returns what they mean, or nothing if it's about something else.
const { spoken, spokenStop } = require("./languages");

const ordinals = [
  ["first", "one", "1st"],
  ["second", "two", "2nd"],
  ["third", "three", "3rd"],
  ["fourth", "four", "4th"],
  ["fifth", "five", "5th"],
  ["sixth", "six", "6th"],
  ["seventh", "seven", "7th"],
  ["eighth", "eight", "8th"],
  ["ninth", "nine", "9th"],
  ["tenth", "ten", "10th"],
];
const firsts = ordinals.map(([word, , short]) => word + "|" + short).join("|");
const place = `(?:(?:the )?(${firsts}|last)(?: (?:one|job|opening|role|person))?|(?:the )?(?:number|job|opening) (\\d{1,2}|${ordinals.map(([, n]) => n).join("|")}))`;
const placed = new RegExp(`^${place}$`);
function position(text) {
  const [, word, number] = placed.exec(text) ?? [];
  if (word === "last") return -1;
  if (/^\d+$/.test(number ?? "")) return Number(number);
  const found = ordinals.findIndex((names) => names.includes(word ?? number));
  return found < 0 ? undefined : found + 1;
}
// “it”, “the second one”, “number two” or “the Razorpay one”.
function target(text) {
  const said = (text ?? "").trim();
  if (
    !said ||
    /^(?:it|this|that|this one|that one|(?:this|that|the) (?:job|role|opening))$/.test(
      said,
    )
  )
    return {};
  const number = position(said);
  if (number) return { number };
  const company = said
    .replace(/^(?:the|that|this) /, "")
    .replace(/ (?:one|job|role|opening|internship)$/, "")
    .replace(/^(?:one|job|role|opening) (?:at|from|by) /, "");
  return company && company.split(" ").length <= 4 ? { company } : undefined;
}
const rule = (pattern, make) => [new RegExp(`^(?:${pattern})$`), make];
const jobs = "(?:jobs?|openings?|internships?|roles?|positions?)";
const letters = "(?:mails?|e-?mails?|replies|reply|responses?|letters?)";
const verbs =
  "(?:read|show|tell|give|list|fetch|get|bring|check|load|see|pull up|go through)(?: me)?";
const agentApp = "(?:the |my )?jobs? ?agent(?: app)?";
const mine =
  "(?: all| of| my| the| today's| todays| about| some| any| latest| new| open| current)*";
const forNow = `(?: today| for today| for me| right now| (?:from|in|on|with) ${agentApp})*`;
// A kind of job in up to three words. The other jobs are no jobs in here.
const kind =
  "(?:(?!(?:steve|print|cron|background|batch|me|my|the|all|any|new|some|about|find|search|look)\\b)\\S+ )";
const whereabouts =
  "(?:in|at|from|near|around|with|for|under|paying|that|which)";
const wanted = (intent) => (match) => {
  const what = target(match[1]);
  return what && { intent, ...what };
};
const whom = (text) =>
  (text ?? "")
    .trim()
    .replace(/^(?:the )?(?:person|one)$/, "")
    .replace(/^(?:him|her|them|it)$/, "");

// These need no list to be open.
const always = [
  rule(
    `what(?:'s| is|s) (?:new|up)(?: today| for me| for today| on (?:the |my )?list)*|what do (?:you|we) have(?: for me| today)*|(?:any|are there any|is there any|got any|do (?:you|we|i) have any)(?: new)? ${jobs}(?: today| for me)*|(?:read|show|tell|give|list)(?: me)?(?: my| the| today's| todays| about)*(?: new)? ${jobs}(?: today| for today| for me)*|(?:my|today's|todays|new) ${jobs}(?: today)?|how many (?:new )?${jobs}(?: do i have| are there| today)*|brief me|(?:my |the )?(?:morning |daily )?brief(?:ing)?`,
    () => ({ intent: "today" }),
  ),
  rule(
    `${verbs}${mine} ${jobs}(?: (?:lists?|postings?|updates?|feed))?${forNow}|(?:what|which)(?: new| open)? ${jobs} (?:do (?:you|we|i) have|are there|have you(?: got)?|did you (?:find|get)|came in)${forNow}|(?:any|is there any|are there any|do you have any|got any)(?: new)? (?:${jobs} )?(?:updates?|news)${forNow}|(?:ask|${verbs}) ${agentApp}|what(?:'s| is| does)(?: new| there)?(?: in| on| with| from)? ${agentApp}(?: say| have)?|${verbs}(?: the| my| all)*(?: data| everything| updates?| news| stuff| list)? (?:from|in|on|of) ${agentApp}`,
    () => ({ intent: "today" }),
  ),
  // Their own page, in the browser.
  rule(
    `(?:to )?(?:(?:open|launch|start|run|go to|switch to|take me to|bring up|pull up)(?: me)?(?: up)?(?: the| my| that| this)* jobs? ?(?:agent|finder|app|application|website|site|page|dashboard|portal)|show(?: me)?(?: the| my| that| this)* jobs? ?(?:app|application|website|site|page|dashboard|portal))(?: app| page| website| dashboard)?(?: up)?(?: for me| again| (?:in|on) (?:the |my |a )?(?:browser|chrome|edge|screen))*`,
    () => ({ intent: "open" }),
  ),
  // How speech recognition writes “open that job app”: “job out”, “drop-up” or
  // “top app”. Opening their own page by mistake does no harm.
  rule(
    `(?:to )?open(?: me)?(?: up)?(?:(?: the| my| that| this)* jobs?(?:[ -]?(?:app|up|out|at|op|ap|hub|tap|back|art|hack|apt))?|(?: the| my| that| this)+ (?:(?:jab|jar|drop|top|chop|talk|chart)[ -]?(?:app|up|out|bap|agent)|shop[ -]?up))(?: up)?(?: for me| again)*`,
    () => ({ intent: "open" }),
  ),
  // A place, a company or a kind of job is a search of the Job Agent's own.
  rule(
    `(?:(?:${verbs}|any|is there any|are there any|do (?:you|we|i) have any|got any)${mine} )?(${kind}{0,3}${jobs} ${whereabouts} (?!(?:this|the) (?:page|site|website|screen|tab)\\b).+|(?:work from home|wfh|remote) ${jobs})`,
    (match) => ({ intent: "ask", question: match[1] }),
  ),
  rule(
    `(?:${verbs}|any|is there any|are there any|do (?:you|we|i) have any|got any)${mine} (${kind}{1,3}${jobs})`,
    (match) => ({ intent: "ask", question: match[1] }),
  ),
  rule(`pursue (.+)`, wanted("pursue")),
  rule(
    `(?:find|get|look for|search for|search|i need|any)(?: me)?(?: some| a| any)? ?(?:referrals?|referrers?|people|someone|somebody|contacts?)(?: who (?:can|could) refer me| to refer me)?(?: (?:at|in|from|for|with) (.+))?`,
    (match) => ({ intent: "referrals", ...referred(match[1]) }),
  ),
  rule(
    `(?:referrals?|referrers?) (?:at|in|from|for) (.+)|who (?:can|could) refer me(?: (?:at|to|in) (.+))?`,
    (match) => ({ intent: "referrals", ...referred(match[1] ?? match[2]) }),
  ),
  rule(
    `(?:any|is there any|are there any|do i have any|got any)(?: new)? ${letters}(?: today)?(?: from (?:the |any )?(?:companies|company|employers?|recruiters?))?(?: today)?|(?:check|read|show)(?: me)?(?: my| the)?(?: new)? (?:${letters}|inbox)(?: from (?:the )?companies)?|did (?:any ?one|any ?body|any company|a company|the companies|companies)(?: of them)? (?:reply|write|answer|respond|get back)(?: to me| back)*|what(?:'s| is) in my inbox|any (?:news|updates?) from (?:the |any )?(?:companies|company|recruiters?|employers?)|(?:any|are there any|do i have any|got any)(?: new)? (?:interviews?|offers?|rejections?|assessments?)(?: today| yet)?|(?:which|what) (?:companies|company)(?: have| has)? (?:replied|answered|responded|wrote)(?: to me| back)*`,
    () => ({ intent: "mail" }),
  ),
  rule(
    `(?:what|which|any|are there any|do you have any|read(?: me)?(?: the)?)(?: new| open)? questions?(?: are| is)?(?: there)?(?: still)?(?: waiting| open| left)?(?: for me| from you)?|what do you need(?: to know)?(?: from me)?|what(?:'s| is) waiting for me`,
    () => ({ intent: "questions" }),
  ),
  rule(
    `what am i pursuing|(?:read|show)(?: me)? (?:the ones|what|the jobs) i(?:'m| am) pursuing|my list|what did i pick|(?:what about|how about|how are|what(?:'s| is) (?:the )?status of|status of|${verbs})(?: all)? my applications(?: doing| going)?`,
    () => ({ intent: "pursuing" }),
  ),
  rule(
    `did (?:any|a) (?:sources?|sites?|scans?) fail|which sources failed|(?:is|are) (?:the |all )?(?:scan|sources)(?: (?:done|running|ok|okay|fine|working|finished))|when did you last (?:look|scan|check)`,
    () => ({ intent: "sources" }),
  ),
  rule(
    `(?:find|search|search for|look for|look up)(?: me)?(?: some| any| new)* ((?:.+ )?${jobs}\\b.*)`,
    (match) => ({ intent: "ask", question: match[1] }),
  ),
  rule(`ask (?:qwen|the job agent)(?: to| about| for| if)? (.+)`, (match) => ({
    intent: "ask",
    question: match[1],
  })),
  rule(
    `(?:read|copy)(?: me)? (?:the |my )?(?:message|draft) (?:for|to) (.+?)(?: to (?:the |my )?clipboard)?`,
    (match, said) => ({
      intent: said.startsWith("copy") ? "copy" : "message",
      person: whom(match[1]),
    }),
  ),
  // She drafts, reads and copies. The last step belongs to people.
  rule(
    `(?:send|submit) (?:it|this|that|them|(?:the|my|this|an?) (?:job )?(?:application|message|mail|e-?mail|form|draft|answers?))(?! (?:to )?(?:back|the (?:bin|trash|recycle)))\\b.*|(?:send|submit)|apply(?: (?:to |for )?(?:it|this|that|me|them|all|(?:the|this|that) (?:job|role|one|opening|first|second|third)\\b.*))?(?: for me)?(?: now)?|(?:press|click|hit) (?:the )?(?:send|submit|apply)(?: button)?(?: for me)?|(?:solve|do) (?:the |this )?captcha`,
    () => ({ intent: "refuse" }),
  ),
  rule(
    `(?:stop|no more|enough)(?: with)?(?: the)? jok(?:es|ing)|be serious|serious mode|(?:turn |switch )?(?:the )?humou?r off|turn off (?:the |your )?humou?r`,
    () => ({ intent: "humour", on: false }),
  ),
  rule(
    `(?:turn |switch )?(?:the )?humou?r on|turn on (?:the |your )?humou?r|be funny(?: again)?|you can joke(?: again)?`,
    () => ({ intent: "humour", on: true }),
  ),
  ...[
    ["hello", "(?:hello|hi|hey|yo)(?: there| boss| again)?|are you there"],
    ["morning", "good morning|morning"],
    ["evening", "good (?:evening|afternoon)"],
    ["night", "good ?night"],
    [
      "thanks",
      "(?:ok(?:ay)?,? )?(?:thanks?|thank you|thx)(?: so much| a lot| very much)?|cheers",
    ],
    ["how", "how are you(?: doing)?(?: today)?|how(?:'s| is) it going"],
    ["who", "who are you|what are you|what(?:'s| is) your name"],
    [
      "praise",
      "(?:you(?:'re| are) (?:so |really |very )?(?:funny|great|good|awesome|amazing|the best|smart|cool|brilliant))|good job|well done|nice(?: one| work)?|i love you",
    ],
    [
      "joke",
      "(?:tell|say)(?: me)? (?:a|another|one more) joke|make me laugh|say something funny|another joke",
    ],
    ["bored", "i(?:'m| am) bored"],
  ].map(([topic, words]) => rule(words, () => ({ intent: "talk", topic }))),
  rule(
    `(?:hey )?what can (?:you do|i say|i ask(?: you)?)|help(?: me)?`,
    () => ({
      intent: "help",
    }),
  ),
];
function referred(text) {
  const what = target(
    (text ?? "").replace(/^(?:the )?company$|^(?:there|here)$/, "it"),
  );
  return what ?? { company: (text ?? "").trim() };
}
// These mean something else on the screen, so they need an open list.
const inList = [
  rule(
    `(?:(?:read|tell|show|give|go to)(?: me)?(?: to)? )?(?:the )?next(?: one| job| opening| person| please)?|(?:and )?(?:the )?other one|go on|move on|another one|what else`,
    () => ({ intent: "next" }),
  ),
  rule(
    `(?:(?:read|tell|show|give|go to)(?: me)? )?(?:the )?previous(?: one| job| person)?`,
    () => ({ intent: "previous" }),
  ),
  rule(
    `(?:read|say|tell)(?: me)?(?: it| that)?(?: again| once more)|repeat(?: it| that)?|again|what did you say|(?:tell me )?more(?: about it)?|read it|say it again`,
    () => ({ intent: "again" }),
  ),
  rule(
    `why(?: does| would| do| is| should)?(?: it| that| this| this one| that one| i)?(?: (?:fits?|suits?|match(?:es)?)(?: me)?| a (?:good )?(?:fit|match)(?: for me)?| (?:good|right)(?: for me)?| want it| like it| pursue it| on (?:the|my) list)?|(?:does|do) (?:it|this|that)(?: one)? (?:fit|suit|match)(?: me)?|(?:is|are) (?:it|this|that) (?:a )?(?:good )?(?:fit|match)(?: for me)?|am i eligible(?: for (?:it|this|that))?|can i apply(?: (?:for|to) (?:it|this|that))?|what(?:'s| is) (?:good|wrong) (?:about|with) it`,
    () => ({ intent: "why" }),
  ),
  rule(
    `(?:what|how) (?:are|is|good are)?(?: my| the)? (?:chances?|odds)(?: .*)?|how likely .*|will i get (?:it|in|this|that|the job)`,
    () => ({ intent: "chance" }),
  ),
  rule(
    `what(?:'s| is| does)?(?: the| its)? (?:pay|salary|stipend|money|ctc|it pay|package)(?: .*)?|how much(?: (?:does|do|is|will))?(?: (?:it|they|this|the))?(?: (?:pay|job|stipend|salary))?(?: .*)?|(?:is it|does it) (?:paid|pay)(?: .*)?`,
    () => ({ intent: "pay" }),
  ),
  rule(
    `(?:when|what)(?:'s| is| does)?(?: the| it)? (?:deadline|close|closing date|due|last date|end)(?: .*)?|(?:until|till|by) when(?: .*)?|how long do i have`,
    () => ({ intent: "deadline" }),
  ),
  rule(
    `where(?:'s| is)? (?:it|this|that|the (?:job|office|role))(?: based| located)?|is (?:it|this|that) remote|what(?:'s| is) the location`,
    () => ({ intent: "where" }),
  ),
  rule(
    `(?:read|tell|give|open|show)(?: me)?(?: about)? ${place}|${place}`,
    ([, a, b, c, d]) => {
      const number = position(a || c ? (a ?? c) : "number " + (b ?? d));
      return number && { intent: "read", number };
    },
  ),
  rule(
    `(?:skip|drop|pass on|forget|not interested in|remove)(?: (.+))?|not interested|pass|nah|no thanks`,
    wanted("skip"),
  ),
  rule(`pursue`, () => ({ intent: "pursue" })),
  rule(
    `(?:yes )?(?:go for|go after|i want|i like|i(?:'ll| will) take) (?!to )(.+)`,
    wanted("pursue"),
  ),
  rule(
    `(?:maybe )?later(?: for (.+))?|(?:save|keep) (.+?) for later|remind me (?:about (?:it|this|that) )?later|not now`,
    (match) => {
      const what = target(match[1] ?? match[2]);
      return what && { intent: "later", ...what };
    },
  ),
  rule(`undo(?: it| that)?|take (?:it|that) back|i changed my mind`, () => ({
    intent: "undo",
  })),
  rule(
    `(?:read|show|give|what(?:'s| is))(?: me)? (?:the |my )?(?:message|draft)(?: (?:for|to) (.+))?`,
    (match) => ({ intent: "message", person: whom(match[1]) }),
  ),
  rule(
    `copy(?: (?:it|that|this|(?:the |my )?(?:message|draft)))?(?: (?:for|to) (.+?))?(?: to (?:the |my )?clipboard)?`,
    (match) => ({ intent: "copy", person: whom(match[1]) }),
  ),
  rule(`search again|look again|try again`, () => ({ intent: "searchAgain" })),
];
// Fillers around a request that say nothing.
const clean = (text) =>
  spoken(text)
    .replaceAll("’", "'")
    .replace(/[,.!?;:“”"]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^(?:(?:ok(?:ay)?|so|um+|uh+|well|alright|right|now|and|then|just|please|boss|sylvie) )+/,
      "",
    )
    .replace(/(?: (?:please|now|boss|sylvie|then|thanks|thank you))+$/, "");
const match = (rules, said) => {
  for (const [pattern, make] of rules) {
    const found = pattern.exec(said);
    const meant = found && make(found, said);
    if (meant?.intent) return meant;
  }
};
// Her name can come out as other words: “Hey, silly, open the job app” or “Hey, so
// we open it”. Look behind up to three of them, but never decide about a job on
// words that were heard that badly.
const decisions = ["pursue", "skip", "later", "undo"];
function misnamed(said) {
  const words = said.split(" ");
  if (!/^(?:hey|hay|here|here's|he's|hi|ok|okay)$/.test(words[0])) return;
  for (let skipped = 2; skipped <= 4 && skipped < words.length; skipped++) {
    const meant = match(always, words.slice(skipped).join(" "));
    if (meant) return decisions.includes(meant.intent) ? undefined : meant;
  }
}
// `open` says whether she just read from a list, so “next” and “skip it” are
// about that.
function understand(text, { open = false } = {}) {
  if (typeof text !== "string" || text.length > 200 || spokenStop(text)) return;
  const said = clean(text);
  if (!said) return;
  const meant =
    (open && match(inList, said)) || match(always, said) || misnamed(said);
  // Names go on the way they were written.
  for (const name of ["company", "person", "question"]) {
    const at = meant?.[name]
      ? text.toLowerCase().indexOf(meant[name].toLowerCase())
      : -1;
    if (at >= 0) meant[name] = text.slice(at, at + meant[name].length);
  }
  return meant;
}
// Whether a sentence no rule knows could still be about jobs. Only then is the
// local model asked what it means.
const about =
  /\b(?:jobs?|internships?|openings?|vacanc(?:y|ies)|referrals?|refer|recruiters?|compan(?:y|ies)|employers?|deadlines?|stipend|salary|eligible|eligibility|applications?|pursue|resume|interviews?|offers?|assessments?)\b/i;
const onScreen =
  /\b(?:open|close|click|scroll|type|press|switch|window|tab|page|site|browser|screen|play|volume|website|https?)\b/i;
const named = /\bjobs? ?(?:agent|app)\b/i;
const maybeJobs = (text, { open = false } = {}) =>
  text.length <= 200 &&
  (named.test(text) || !onScreen.test(text)) &&
  (about.test(text) || (open && text.trim().split(/\s+/).length <= 10));
// Short and surely about jobs, even if nobody knows what it asks for.
const surelyJobs = (text) =>
  !onScreen.test(text) &&
  text.trim().split(/\s+/).length <= 8 &&
  /\b(?:jobs|internships?|openings|jobs? ?agent)\b/i.test(text) &&
  !/\b(?:steve|print|cron|background|batch) jobs\b/i.test(text);
module.exports = { understand, maybeJobs, surelyJobs, target };
