// What Sylvie says out loud. A reply is spoken sentence by sentence, so the first
// one starts while the next is still being made. Everything stays on this computer.

// Marks are for the eye. A web address is only noise to the ear.
const plain = (text) =>
  text
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/^[^\S\n]*(?:#{1,6}|[-*•]|\d{1,2}[.)])[^\S\n]+/gm, "")
    .replace(/https?:\/\/\S+/g, "the link")
    .replace(/[ \t]+/g, " ")
    .trim();
// How long she breathes after a sentence, in milliseconds.
const breath = (sentence, last) =>
  last
    ? 0
    : /…$|\.\.\.$/.test(sentence)
      ? 450
      : /[?!]$/.test(sentence)
        ? 420
        : 340;
const longest = 180;
function sentences(text) {
  const found = [];
  for (const line of plain(text).split(/\n+/)) {
    // “3.5” and “e.g. this” go on. A new sentence starts with a capital, a
    // number or a quotation mark.
    const parts = line.split(
      /(?<=[.!?…]["”’)]?)(?<!\b(?:e\.g|i\.e|Mr|Ms|Mrs|Dr|vs|St|Inc|Ltd|No)\.)\s+(?=["“‘(]?[\p{Lu}\p{N}])/u,
    );
    for (let part of parts) {
      part = part.trim();
      // A long one would keep people waiting for its first word.
      while (part.length > longest) {
        const cut = part.slice(0, longest).search(/[,;:](?=[^,;:]*$)/);
        if (cut < 40) break;
        found.push(part.slice(0, cut + 1));
        part = part.slice(cut + 1).trim();
      }
      if (/[\p{L}\p{N}]/u.test(part)) found.push(part);
    }
  }
  return found;
}
// 16-bit mono after a header of 44 bytes.
const seconds = (audio) =>
  audio.length > 44 ? (audio.length - 44) / 2 / audio.readUInt32LE(24) : 0;
// Eve speaks English only. Other scripts would come out as noise.
const pronounceable = (text) =>
  !/[^\P{L}\p{Script=Latin}\p{Script=Greek}]/u.test(text);
const wordsOf = (text) =>
  text
    .toLowerCase()
    .replace(/[’']/g, "")
    .match(/[\p{L}\p{N}]+/gu) || [];

class Voice {
  // `make` turns a sentence into a WAV. `play` and `hush` reach the speakers.
  constructor({ make, play, hush, ended = () => {}, failed = () => {} }) {
    Object.assign(this, { make, play, hush, ended, failed });
    this.turn = 0;
    this.said = [];
  }
  get speaking() {
    return !!this.job;
  }
  // Whether the speakers play something, and not only that she's about to.
  get sounding() {
    return this.job?.left > 0;
  }
  // Resolves once the last sentence was made, or she was told to stop.
  async say(text) {
    this.stop();
    const list = pronounceable(text) ? sentences(text) : [];
    if (!list.length) return;
    const controller = new AbortController();
    const job = (this.job = { id: ++this.turn, controller, left: 0 });
    this.said = [];
    try {
      for (const [i, sentence] of list.entries()) {
        const audio = await this.make(sentence, controller.signal);
        if (this.job !== job) return;
        this.said.push(sentence);
        job.left++;
        const pause = breath(sentence, i === list.length - 1);
        this.play({ id: job.id, audio, pause });
        this.expect(job, seconds(audio) * 1000 + pause);
      }
      job.made = true;
      if (!job.left) this.end(job);
    } catch (error) {
      if (this.job !== job) return;
      // What is already playing may finish. The words are in the bar anyway.
      job.made = true;
      this.failed(error);
      if (!job.left) this.end(job);
    }
  }
  // The bar says when a sentence is over. If it never does, such as without any
  // speakers, she must not count as speaking for the rest of the day.
  expect(job, length) {
    const now = performance.now();
    job.until = Math.max(now, job.until || 0) + length;
    clearTimeout(job.timer);
    job.timer = setTimeout(
      () => {
        if (this.job !== job) return;
        this.hush();
        if (job.made) return this.end(job);
        job.left = 0;
      },
      job.until - now + 5000,
    );
    job.timer.unref?.();
  }
  // The bar played one sentence to its end.
  played(id) {
    const { job } = this;
    if (job?.id !== id) return;
    job.left--;
    if (job.made && job.left <= 0) this.end(job);
  }
  end(job) {
    if (this.job !== job) return;
    this.job = null;
    clearTimeout(job.timer);
    this.endedAt = performance.now();
    this.ended();
  }
  stop() {
    const { job } = this;
    if (!job) return false;
    this.job = null;
    clearTimeout(job.timer);
    this.endedAt = performance.now();
    job.controller.abort();
    this.hush();
    return true;
  }
  // Whether these words are only her own, picked up by the microphone. Two words
  // are too few to tell: “skip it” can be the answer to her question.
  echoes(text) {
    if (!this.speaking && !(performance.now() - this.endedAt < 4000))
      return false;
    const heard = wordsOf(text);
    if (heard.length < 3) return false;
    const own = " " + wordsOf(this.said.slice(-3).join(" ")).join(" ") + " ";
    return own.includes(" " + heard.join(" ") + " ");
  }
}

function power(data) {
  let sum = 0;
  for (let i = 0; i + 1 < data.length; i += 2) sum += data.readInt16LE(i) ** 2;
  return sum / (data.length / 2);
}
// Lets the microphone through, except for her own voice from the speakers. While
// she speaks, it first learns how loud she still is after echo cancellation.
// Somebody who talks is clearly louder than that, for longer than a click.
const clearSpeech = 600 ** 2;
const learning = 12;
const onset = 6;
const kept = 20;
// The last sound of the speakers takes a moment to reach the microphone.
const tail = 12;
class Barge {
  constructor(interrupted) {
    this.interrupted = interrupted;
    this.reset();
  }
  reset() {
    this.parts = [];
    this.own = this.loud = this.blocks = 0;
    this.after = 0;
  }
  // Returns the blocks that may be somebody speaking to her. While a question that
  // needs a yes is read out, `deaf` keeps every sound away from the answer, or she
  // could allow it herself.
  push(bytes, speaking, deaf = false) {
    const data = Buffer.from(bytes);
    if (speaking && deaf) {
      this.reset();
      this.blocks = 1;
      return [];
    }
    if (!speaking) {
      if (!this.blocks) return [data];
      if (++this.after < tail) return [];
      this.reset();
      return [data];
    }
    this.after = 0;
    this.blocks++;
    this.parts.push(data);
    if (this.parts.length > kept) this.parts.shift();
    const level = power(data);
    if (this.blocks <= learning) {
      this.own = Math.max(this.own, level);
      return [];
    }
    if (level > Math.max(clearSpeech, this.own * 2 ** 2)) this.loud++;
    else {
      this.loud = 0;
      this.own = Math.max(this.own * 0.995, level);
    }
    if (this.loud < onset) return [];
    const { parts } = this;
    this.reset();
    this.interrupted();
    return parts;
  }
}
module.exports = { Voice, Barge, sentences };
