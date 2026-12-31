// Ties a program Sylvie started to Sylvie itself. Windows closes the job when
// this process ends, however it ends, and that ends every program in it. Without
// this, a crash would leave speech recognition running with nobody to stop it.
let job;
function endWithMe(pid, ffi = require("koffi")) {
  const kernel = ffi.load("kernel32.dll");
  const close = kernel.func("int CloseHandle(void *)");
  if (!job) {
    const create = kernel.func("void *CreateJobObjectW(void *, void *)");
    const set = kernel.func(
      "int SetInformationJobObject(void *, int, void *, uint32_t)",
    );
    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, with only “kill on job close” set.
    const limits = Buffer.alloc(144);
    limits.writeUInt32LE(0x2000, 16);
    const made = create(null, null);
    if (!made) return false;
    if (!set(made, 9, limits, limits.length)) {
      close(made);
      return false;
    }
    // Never closed on purpose: Windows does that at the end.
    job = made;
  }
  const open = kernel.func("void *OpenProcess(uint32_t, int, uint32_t)");
  const assign = kernel.func("int AssignProcessToJobObject(void *, void *)");
  const program = open(0x0100 | 0x0001, 0, pid);
  if (!program) return false;
  try {
    return !!assign(job, program);
  } finally {
    close(program);
  }
}
module.exports = { endWithMe };
