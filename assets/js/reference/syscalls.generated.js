(() => {
  const globalScope = typeof window !== "undefined" ? window : globalThis;
  const referenceData = globalScope.WebMarsReferenceData || (globalScope.WebMarsReferenceData = {});

  const capabilityNames = [
    "readsMemory", "writesMemory", "readsRegisters", "writesRegisters", "usesDialog",
    "usesConsoleInput", "usesConsoleOutput", "usesFileSystem", "usesRandom",
    "usesTime", "usesSleep", "usesMidi", "haltsProgram"
  ];

  function syscall(number, name, category, summary, enabledCapabilities) {
    const className = `Syscall${name}`;
    const capabilities = Object.fromEntries(capabilityNames.map((key) => [key, enabledCapabilities.includes(key)]));
    return {
      number,
      name,
      className,
      javaFile: `mars/mips/instructions/syscalls/${className}.java`,
      implementedInWeb: true,
      constructorNumber: number,
      constructorName: name,
      category,
      summary,
      capabilities
    };
  }

  referenceData.syscallMatrix = [
    syscall(1, "PrintInt", "io",
      "Service to display integer stored in $a0 on the console.",
      ["readsRegisters", "usesConsoleOutput"]),
    syscall(2, "PrintFloat", "io",
      "Service to display on the console float whose bits are stored in $f12",
      ["usesConsoleOutput"]),
    syscall(3, "PrintDouble", "io",
      "Service to display double whose bits are stored in $f12 & $f13 onto the console.",
      ["usesConsoleOutput"]),
    syscall(4, "PrintString", "io",
      "Service to display string stored starting at address in $a0 onto the console.",
      ["readsMemory", "readsRegisters", "usesConsoleOutput"]),
    syscall(5, "ReadInt", "io",
      "Service to read an integer from input console into $v0.",
      ["writesRegisters", "usesConsoleInput"]),
    syscall(6, "ReadFloat", "io",
      "Service to read the bits of input float into $f0",
      ["usesConsoleInput"]),
    syscall(7, "ReadDouble", "io",
      "Service to read the bits of console input double into $f0 and $f1.",
      ["usesConsoleInput"]),
    syscall(8, "ReadString", "io",
      "Service to read console input string into buffer starting at address in $a0.",
      ["writesMemory", "readsRegisters", "usesConsoleInput"]),

    syscall(9, "Sbrk", "memory",
      "Service to allocate amount of heap memory specified in $a0, putting address into $v0.",
      ["readsRegisters", "writesRegisters"]),

    syscall(10, "Exit", "control",
      "Service to exit the MIPS program.",
      ["haltsProgram"]),

    syscall(11, "PrintChar", "io",
      "Service to display character stored in $a0 on the console.",
      ["readsRegisters", "usesConsoleOutput"]),
    syscall(12, "ReadChar", "io",
      "Service to read a character from input console into $a0.",
      ["writesRegisters", "usesConsoleInput"]),

    syscall(13, "Open", "fs",
      "Service to open file name specified by $a0. File descriptor returned in $v0.",
      ["readsMemory", "readsRegisters", "writesRegisters", "usesFileSystem"]),

    syscall(14, "Read", "io",
      "Service to read from file descriptor given in $a0.  $a1 specifies buffer",
      ["writesMemory", "readsRegisters", "writesRegisters", "usesConsoleInput", "usesFileSystem"]),

    syscall(15, "Write", "fs",
      "Service to write to file descriptor given in $a0.  $a1 specifies buffer",
      ["readsMemory", "readsRegisters", "writesRegisters", "usesConsoleOutput", "usesFileSystem"]),
    syscall(16, "Close", "fs",
      "Service to close file descriptor given in $a0.",
      ["readsRegisters", "usesFileSystem"]),

    syscall(17, "Exit2", "control",
      "Service to exit the MIPS program with return value given in $a0.  Ignored if running from GUI.",
      ["readsRegisters", "haltsProgram"]),

    syscall(30, "Time", "runtime",
      "Service to read a character from input console into $a0.",
      ["writesRegisters", "usesTime"]),
    syscall(31, "MidiOut", "runtime",
      "Service to output simulated MIDI tone to sound card.  The call returns",
      ["readsRegisters", "usesMidi"]),
    syscall(32, "Sleep", "runtime",
      "Service to cause the MARS Java thread to sleep for (at least) the specified number of milliseconds.",
      ["readsRegisters", "usesSleep"]),
    syscall(33, "MidiOutSync", "runtime",
      "Service to output simulated MIDI tone to sound card.  The call does",
      ["readsRegisters", "usesSleep", "usesMidi"]),

    syscall(34, "PrintIntHex", "io",
      "Service to display integer stored in $a0 on the console.",
      ["readsRegisters", "usesConsoleOutput"]),
    syscall(35, "PrintIntBinary", "io",
      "Service to display integer stored in $a0 on the console.",
      ["readsRegisters", "usesConsoleOutput"]),
    syscall(36, "PrintIntUnsigned", "io",
      "Service to display integer stored in $a0 on the console as unsigned decimal.",
      ["readsRegisters", "usesConsoleOutput"]),

    syscall(40, "RandSeed", "random",
      "Service to set seed for the underlying Java pseudorandom number generator. No values are returned.",
      ["readsRegisters", "usesRandom"]),
    syscall(41, "RandInt", "random",
      "Service to return a random integer.",
      ["readsRegisters", "writesRegisters", "usesRandom"]),
    syscall(42, "RandIntRange", "random",
      "Service to return a random integer in a specified range.",
      ["readsRegisters", "writesRegisters", "usesRandom"]),
    syscall(43, "RandFloat", "random",
      "Service to return a random floating point value.",
      ["readsRegisters", "usesRandom"]),
    syscall(44, "RandDouble", "random",
      "Service to return a random floating point value.",
      ["readsRegisters", "usesRandom"]),

    syscall(50, "ConfirmDialog", "dialog",
      "Service to display a message to user.",
      ["readsMemory", "readsRegisters", "writesRegisters", "usesDialog"]),
    syscall(51, "InputDialogInt", "dialog",
      "Service to input data.",
      ["readsMemory", "readsRegisters", "writesRegisters", "usesDialog"]),
    syscall(52, "InputDialogFloat", "dialog",
      "Service to input data.",
      ["readsMemory", "readsRegisters", "writesRegisters", "usesDialog"]),
    syscall(53, "InputDialogDouble", "dialog",
      "Service to input data.",
      ["readsMemory", "readsRegisters", "writesRegisters", "usesDialog"]),
    syscall(54, "InputDialogString", "dialog",
      "Service to input data.",
      ["readsMemory", "writesMemory", "readsRegisters", "writesRegisters", "usesDialog"]),
    syscall(55, "MessageDialog", "dialog",
      "Service to display a message to user.",
      ["readsMemory", "readsRegisters", "usesDialog"]),
    syscall(56, "MessageDialogInt", "dialog",
      "Service to display a message to user.",
      ["readsMemory", "readsRegisters", "usesDialog"]),
    syscall(57, "MessageDialogFloat", "dialog",
      "Service to display a message to user.",
      ["readsMemory", "readsRegisters", "usesDialog"]),
    syscall(58, "MessageDialogDouble", "dialog",
      "Service to display a message to user.",
      ["readsMemory", "readsRegisters", "writesRegisters", "usesDialog"]),
    syscall(59, "MessageDialogString", "dialog",
      "Service to display a message to user.",
      ["readsMemory", "readsRegisters", "usesDialog"])
  ];
  referenceData.meta = {
      ...(referenceData.meta || {}),
      source: "../Syscall.properties + mars/mips/instructions/syscalls/*.java",
      generatedAt: "2026-03-14T21:33:43.281Z",
  };
})();
