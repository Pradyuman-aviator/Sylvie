// Talks to the Job Agent on this computer, and to nothing else. After signing in
// once it keeps only the session token, encrypted by the system. The password is
// used for that one request and never stored.
const fs = require("node:fs");
const { saveFile } = require("./save-file");

const address = () =>
  "http://localhost:" + (Number(process.env.SYLVIE_JOB_AGENT_PORT) || 3001);

// `why` is offline, signin, missing or failed. The message is made to be heard.
class JobTrouble extends Error {
  constructor(why, message) {
    super(message);
    this.why = why;
  }
}
const offline =
  "The Job Agent isn’t answering on this computer. Start it, then ask me again.";
const signIn =
  "I’m not signed in to the Job Agent. Open my settings, choose Job Agent and sign in once.";
const expired =
  "My session with the Job Agent has ended. Open my settings, choose Job Agent and sign in again.";
const missing =
  "This Job Agent doesn’t know that yet. It may need a restart to get its new parts.";

class JobAgent {
  constructor({ file, safeStorage, request = fetch, base = address() }) {
    Object.assign(this, { file, safeStorage, request, base });
  }
  // Decrypted on first use. A token from another computer or account is useless.
  get token() {
    if (this.kept === undefined) {
      try {
        this.kept = this.safeStorage.decryptString(fs.readFileSync(this.file));
      } catch {
        this.kept = null;
      }
    }
    return this.kept;
  }
  get signedIn() {
    return !!this.token;
  }
  forget() {
    this.kept = null;
    fs.rmSync(this.file, { force: true });
  }
  async signIn(username, password) {
    const data = await this.send("/api/auth/login", {
      method: "POST",
      body: { username, password },
      open: true,
    });
    if (typeof data?.token !== "string" || !data.token)
      throw new JobTrouble("failed", "The Job Agent sent no session.");
    this.kept = data.token;
    // Without encryption it stays in memory, and Sylvie asks again next time.
    if (this.safeStorage.isEncryptionAvailable())
      saveFile(this.file, this.safeStorage.encryptString(data.token));
  }
  async signOut() {
    if (this.token)
      await this.send("/api/auth/logout", { method: "POST" }).catch(() => {});
    this.forget();
  }
  // Where its page is, once something answers there. Nobody has to be signed in.
  async page(signal) {
    const limit = AbortSignal.timeout(5000);
    try {
      const res = await this.request(this.base + "/", {
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      });
      await res.body?.cancel();
    } catch {
      signal?.throwIfAborted();
      throw new JobTrouble("offline", offline);
    }
    return this.base + "/";
  }
  get(path, signal) {
    return this.send("/api/agent" + path, { signal });
  }
  post(path, body, signal) {
    return this.send("/api/agent" + path, { method: "POST", body, signal });
  }
  async send(path, { method = "GET", body, signal, open = false } = {}) {
    if (!open && !this.token) throw new JobTrouble("signin", signIn);
    const limit = AbortSignal.timeout(20000);
    let res, answer;
    try {
      res = await this.request(this.base + path, {
        method,
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
        headers: {
          ...(body !== undefined && { "Content-Type": "application/json" }),
          ...(!open && { Authorization: "Bearer " + this.token }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      answer = await res.json().catch(() => null);
    } catch (error) {
      signal?.throwIfAborted();
      if (error.name === "TimeoutError")
        throw new JobTrouble(
          "failed",
          "The Job Agent took too long to answer. Try again in a moment.",
        );
      throw new JobTrouble("offline", offline);
    }
    if (res.ok && answer?.ok) return answer.data;
    const said = answer?.error?.message;
    if (res.status === 401 && !open) {
      this.forget();
      throw new JobTrouble("signin", expired);
    }
    if (res.status === 401)
      throw new JobTrouble("signin", "That name or password isn’t right.");
    if (res.status === 404 && !answer) throw new JobTrouble("missing", missing);
    if (res.status === 404 && /route|endpoint/i.test(said || ""))
      throw new JobTrouble("missing", missing);
    // The Job Agent writes its messages for people.
    throw new JobTrouble(
      "failed",
      typeof said === "string" && said.length <= 300
        ? said
        : "The Job Agent couldn’t do that. It answered with error " +
            res.status +
            ".",
    );
  }
}
module.exports = { JobAgent, JobTrouble };
