const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
test(
  "a program that Sylvie started ends when Sylvie crashes",
  { skip: process.platform !== "win32" },
  async () => {
    const script = `
      const { spawn } = require("node:child_process");
      const { endWithMe } = require(${JSON.stringify(path.join(__dirname, "../app/windows-children"))});
      const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
      console.log(child.pid, endWithMe(child.pid));
      setInterval(() => {}, 1000);`;
    const parent = spawn(process.execPath, ["-e", script], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    const [line] = await once(parent.stdout, "data");
    const [pid, tied] = String(line).trim().split(" ");
    assert.equal(tied, "true");
    assert(alive(+pid));
    const exited = once(parent, "exit");
    parent.kill("SIGKILL");
    await exited;
    for (let i = 0; i < 50 && alive(+pid); i++)
      await new Promise((r) => setTimeout(r, 50));
    assert(!alive(+pid), "nobody is left behind");
  },
);
