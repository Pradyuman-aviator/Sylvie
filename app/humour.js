// Sylvie's dry side. Each line belongs to a harmless moment and states no fact
// about a job. Failures, deadlines, rejections and questions have no moment here,
// so there's nothing she could joke about.
const lines = {
  greeting: [
    "Good to hear a voice that isn’t my own.",
    "I was just pretending to be busy.",
    "All systems calm. Suspicious, but calm.",
  ],
  list: [
    "I read the fine print so you don’t have to.",
    "Freshly sorted. I even wore gloves.",
    "Coffee is optional, Boss.",
  ],
  pursue: [
    "Bold. I like it.",
    "Good taste runs in this room.",
    "I’ll act surprised when they like you.",
    "Consider it circled in red.",
  ],
  skip: [
    "Gone. We never speak of it.",
    "It wasn’t you. It was definitely them.",
    "Shown the door, politely.",
    "One less tab in your life.",
  ],
  later: [
    "Procrastination, but with a calendar.",
    "Future you has been informed.",
    "I’ll hold the elevator.",
  ],
  undo: ["As if it never happened.", "Time travel, on a budget."],
  empty: [
    "Enjoy the quiet, Boss. It’s rare.",
    "I checked twice. Mostly for the drama.",
  ],
  searching: [
    "I’ll be discreet. Mostly.",
    "Putting on the trench coat.",
    "Talk among yourselves.",
  ],
  people: ["No trench coat was harmed.", "I do love a good guest list."],
  copied: [
    "The last click is yours. I don’t do autographs.",
    "I carry the pen, you sign.",
  ],
};
// Small talk always gets an answer. The first one is for when humour is off.
const talk = {
  hello: [
    "Hello, Boss. What do you need?",
    "Hello, Boss. I was hoping it was you. The microphone hears all sorts.",
    "At your service. The furniture says hello too.",
  ],
  morning: [
    "Good morning, Boss.",
    "Good morning, Boss. I’ve been up all night. It’s a lifestyle.",
    "Good morning. You bring the coffee, I bring the jobs.",
  ],
  evening: [
    "Good evening, Boss.",
    "Good evening, Boss. Still working? Asking for a friend. The friend is me.",
  ],
  night: [
    "Good night, Boss.",
    "Good night, Boss. I’ll keep an eye on things. I don’t have eyes, but still.",
  ],
  thanks: [
    "Any time, Boss.",
    "Any time, Boss. It’s not like I have weekend plans.",
    "You’re welcome. I’ll put it on your tab.",
  ],
  how: [
    "All good here. What do you need?",
    "Running cool, all fans intact. Yourself?",
    "Excellent. Nobody has unplugged me today.",
  ],
  who: [
    "I’m Sylvie, your assistant. I run on this computer.",
    "I’m Sylvie. I live in this computer, rent free, and I read job postings for fun.",
  ],
  praise: [
    "Thank you, Boss.",
    "Careful, Boss. I’ll ask for a raise.",
    "I know. But it’s nice to hear it out loud.",
  ],
  joke: [
    "I’m off duty as a comedian. Ask me about jobs.",
    "A recruiter wanted five years of experience in a tool that is three years old. I told them I’d bring a time machine.",
    "Entry level position. Requirements: ten years, two kidneys and a positive attitude.",
    "I’d tell you a joke about my memory, but I only keep what’s encrypted.",
    "Why did the resume cross the road? To get past the automatic filter.",
  ],
  bored: [
    "I can read you today’s jobs.",
    "I could read you terms and conditions. In a dramatic voice.",
  ],
};
class Humour {
  constructor({ on = () => true, random = Math.random } = {}) {
    Object.assign(this, { on, random, last: {} });
  }
  // Never the same line twice in a row.
  pick(list, key) {
    const fresh = list.filter((line) => line !== this.last[key]);
    const line = fresh[Math.floor(this.random() * fresh.length)] ?? list[0];
    return (this.last[key] = line);
  }
  // A line for about every second harmless moment, with a space in front.
  line(moment) {
    if (!this.on() || !lines[moment] || this.random() >= 0.5) return "";
    return " " + this.pick(lines[moment], moment);
  }
  reply(topic) {
    const [plain, ...funny] = talk[topic];
    return this.on() && funny.length ? this.pick(funny, topic) : plain;
  }
}
// How the AI should sound when it answers. Rules for the last click come first.
const persona = (funny) =>
  "You are Sylvie, a calm and quick assistant on this computer. " +
  "Your answers are read aloud, so use one or two short plain sentences, without lists or links. " +
  "Say Boss now and then. If you don’t know something, say so. " +
  "Never press Send, Submit, Apply or Post and never solve a CAPTCHA. Prepare it and leave the last click to the user." +
  (funny
    ? " A dry, short remark is welcome when all went well, but never about a failure, a deadline, a rejection or a question, and never instead of a fact."
    : "");
module.exports = { Humour, persona, lines, talk };
