// MIPS32 System Hardware Extension (opt-in; 100% MARS 4.5 compatible when disabled).
// Provides:
//   - COP0 selector bank (sel 0..7), PRId, EBase, Config/Config1, ErrorEPC
//   - COP0 Count ($9) / Compare ($11) timer with periodic IP7/TI interrupt
//   - 32-entry MIPS32 Joint TLB/MMU + Kernel/User privilege separation
//   - Nested Priority Interrupt Controller (PIC) at mmioBase + 0x100
//   - Full 16550 UART with RX FIFO, loopback & IRQ at mmioBase + 0x200
//   - 512-byte DMA Block Disk Controller with async latency & IRQ at mmioBase + 0x300
(function registerMipsSystem(root) {
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  if (registry.mipsSystem) return;

  const TLB_SIZE = 32;
  const SECTOR_SIZE = 512;
  const DEFAULT_DISK_SECTORS = 2048;
  const MAX_DMA_SECTORS = 128;
  const UART_FIFO_LIMIT = 64;
  const UART_TX_BUFFER_LIMIT = 4096;
  const MOUSE_QUEUE_LIMIT = 64;
  const MAX_DISK_CAPACITY_SECTORS = 65536;
  const MAX_PIC_NEST_DEPTH = 16;
  const VALID_PAGEMASKS = new Set([
    0x00000000, 0x00006000, 0x0001e000, 0x0007e000, 0x001fe000, 0x007fe000, 0x01ffe000
  ]);

  const SYSTEM_COP0_REGISTERS = Object.freeze({
    index: 0,
    random: 1,
    entrylo0: 2,
    entrylo1: 3,
    context: 4,
    pagemask: 5,
    wired: 6,
    vaddr: 8,
    badvaddr: 8,
    count: 9,
    entryhi: 10,
    compare: 11,
    status: 12,
    cause: 13,
    epc: 14,
    prid: 15,
    config: 16,
    taglo: 28,
    errorepc: 30
  });

  const COP0_DEFAULT_PRID = 0x00018000;
  const COP0_DEFAULT_EBASE = 0x80000000;
  const COP0_DEFAULT_CONFIG = 0x80000080;
  const COP0_DEFAULT_CONFIG1 = ((TLB_SIZE - 1) << 25) >>> 0;
  const COP0_KERNEL_DEFAULT_STATUS = 0x0000ff01;

  const COP0_STATUS_IE = 1 << 0;
  const COP0_STATUS_EXL = 1 << 1;
  const COP0_STATUS_ERL = 1 << 2;
  const COP0_STATUS_KSU_MASK = 0x3 << 3;
  const COP0_STATUS_IM2 = 1 << 10;
  const COP0_STATUS_IM7 = 1 << 15;

  const COP0_CAUSE_TI = 0x40000000;
  const COP0_CAUSE_IP2 = 0x00000400;
  const COP0_CAUSE_IP7 = 0x00008000;

  const SYS_EXCEPTION_CODES = Object.freeze({
    TLB_MOD: 1,
    TLB_LOAD: 2,
    TLB_STORE: 3,
    ADDRESS_LOAD: 4,
    ADDRESS_STORE: 5,
    COPROCESSOR_UNUSABLE: 11
  });

  const PIC_IRQ_LINES = Object.freeze({
    cop0Timer: 0,
    uart0: 1,
    blockDisk0: 2,
    mouse0: 3
  });

  const SYSTEM_MMIO_LAYOUT = Object.freeze({
    picOffset: 0x100,
    picSize: 0x80,
    uartOffset: 0x200,
    uartSize: 0x40,
    diskOffset: 0x300,
    diskSize: 0x40,
    mouseOffset: 0x400,
    mouseSize: 0x20
  });

  const SYSTEM_INSTRUCTION_CANDIDATES = Object.freeze({
    tlbr: Object.freeze([{ opcode: "tlbr", operandCount: 0, example: "tlbr" }]),
    tlbwi: Object.freeze([{ opcode: "tlbwi", operandCount: 0, example: "tlbwi" }]),
    tlbwr: Object.freeze([{ opcode: "tlbwr", operandCount: 0, example: "tlbwr" }]),
    tlbp: Object.freeze([{ opcode: "tlbp", operandCount: 0, example: "tlbp" }]),
    wait: Object.freeze([{ opcode: "wait", operandCount: 0, example: "wait" }]),
    sync: Object.freeze([
      { opcode: "sync", operandCount: 0, example: "sync" },
      { opcode: "sync", operandCount: 1, example: "sync 0" }
    ]),
    di: Object.freeze([
      { opcode: "di", operandCount: 0, example: "di" },
      { opcode: "di", operandCount: 1, example: "di $t0" }
    ]),
    ei: Object.freeze([
      { opcode: "ei", operandCount: 0, example: "ei" },
      { opcode: "ei", operandCount: 1, example: "ei $t0" }
    ]),
    rdhwr: Object.freeze([{ opcode: "rdhwr", operandCount: 2, example: "rdhwr $t0, $29" }]),
    mfc0: Object.freeze([{ opcode: "mfc0", operandCount: 3, example: "mfc0 $t0, $15, 1" }]),
    mtc0: Object.freeze([{ opcode: "mtc0", operandCount: 3, example: "mtc0 $t0, $15, 1" }])
  });

  const DISK_STATUS_READY = 1 << 0;
  const DISK_STATUS_BUSY = 1 << 1;
  const DISK_STATUS_ERROR = 1 << 2;
  const DISK_STATUS_IRQ = 1 << 3;
  const DISK_STATUS_MEDIA = 1 << 4;

  const DISK_CMD_READ = 1;
  const DISK_CMD_WRITE = 2;
  const DISK_CMD_FLUSH = 3;
  const DISK_CMD_IDENTIFY = 4;
  const DISK_CMD_ACK_IRQ = 5;

  const DISK_ERR_OK = 0;
  const DISK_ERR_RANGE = 1;
  const DISK_ERR_BAD_DMA = 2;
  const DISK_ERR_READ_ONLY = 3;
  const DISK_ERR_INVALID_CMD = 4;

  const DEFAULT_PIC_PRIORITIES = Object.freeze([
    6, 4, 3, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1
  ]);

  class MarsSystemException extends Error {
    constructor(code, message, badAddress = null, refill = false, detail = null) {
      super(String(message ?? "System exception."));
      this.name = "MarsSystemException";
      this.isSystemException = true;
      this.exceptionCode = code | 0;
      this.badAddress = badAddress == null ? null : (badAddress >>> 0);
      this.refill = refill === true;
      this.detail = detail;
    }
  }

  function createEmptyTlbEntry() {
    return { vpn2: 0, mask: 0, asid: 0, global: false, lo0: 0, lo1: 0 };
  }

  function createCop0SelBank() {
    const bank = new Array(32);
    for (let i = 0; i < 32; i += 1) bank[i] = new Int32Array(8);
    bank[15][1] = COP0_DEFAULT_EBASE | 0;
    bank[16][1] = COP0_DEFAULT_CONFIG1 | 0;
    return bank;
  }

  function cloneCop0SelBank(bank) {
    const out = new Array(32);
    for (let i = 0; i < 32; i += 1) {
      out[i] = new Int32Array(bank[i]);
    }
    return out;
  }

  function cloneTlbEntries(entries) {
    return entries.map((entry) => ({
      vpn2: entry.vpn2 | 0,
      mask: entry.mask | 0,
      asid: entry.asid | 0,
      global: entry.global === true,
      lo0: entry.lo0 | 0,
      lo1: entry.lo1 | 0
    }));
  }

  function createDefaultPicState() {
    return {
      pending: 0,
      enable: 0,
      active: 0,
      threshold: 0,
      priorities: new Uint8Array(DEFAULT_PIC_PRIORITIES),
      nestingStack: []
    };
  }

  function createDefaultUartState() {
    return {
      ier: 0,
      fcr: 0,
      lcr: 0x03, // 8N1
      mcr: 0,
      lsrOverrun: false,
      scr: 0,
      dll: 0,
      dlm: 0,
      threPending: false,
      rxFifo: [],
      txBuffer: []
    };
  }

  function createDefaultMouseState() {
    return {
      x: 0,
      y: 0,
      buttons: 0,
      control: 0,
      irqPending: false,
      eventQueue: []
    };
  }

  function createDefaultDiskState() {
    return {
      sectors: new Map(),
      capacity: DEFAULT_DISK_SECTORS,
      readOnly: false,
      lba: 0,
      dmaAddr: 0,
      count: 1,
      control: 0,
      status: DISK_STATUS_READY | DISK_STATUS_MEDIA,
      error: DISK_ERR_OK,
      latency: 0,
      pendingOp: null
    };
  }

  function createMipsSystem(engine, helpers = {}) {
    const toHex = helpers.toHex || ((v) => `0x${(v >>> 0).toString(16).padStart(8, "0")}`);
    const translateText = helpers.translateText || ((msg, vars = {}) => (
      String(msg ?? "").replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
    ));

    let cop0SelBank = createCop0SelBank();
    let tlbEntries = Array.from({ length: TLB_SIZE }, createEmptyTlbEntry);

    let timerArmed = false;
    let timerInterruptPending = false;
    let timerDivider = 1;
    let timerSubCount = 0;

    let pic = createDefaultPicState();
    let uart = createDefaultUartState();
    let disk = createDefaultDiskState();
    let mouse = createDefaultMouseState();
    let uartHostHooks = null;
    // Reusable result object avoids millions of heap allocations in System Mode hot paths
    const txOkResult = { ok: true, paddr: 0, isMmio: false, uncached: false };

    function isSystemMode() {
      return engine.settings?.systemMode === true;
    }

    function isTimerActive() {
      return isSystemMode() || engine.settings?.cop0TimerEnabled === true;
    }

    function isMmuActive() {
      return isSystemMode() || engine.settings?.mmuEnabled === true;
    }

    function isPrivilegeActive() {
      return isSystemMode() || engine.settings?.privilegeSeparation === true;
    }

    function isSystemDevicesActive() {
      return isSystemMode() || engine.settings?.systemDevicesEnabled === true;
    }

    function isAnyActive() {
      return isTimerActive() || isMmuActive() || isPrivilegeActive() || isSystemDevicesActive();
    }

    function isMemoryHookActive() {
      return isMmuActive() || isPrivilegeActive() || isSystemDevicesActive();
    }

    function isTickActive() {
      return isTimerActive() || isMmuActive() || isSystemDevicesActive();
    }

    function isKernelMode() {
      if (!isPrivilegeActive()) return true;
      const status = engine.cop0Registers[SYSTEM_COP0_REGISTERS.status] | 0;
      if ((status & (COP0_STATUS_EXL | COP0_STATUS_ERL)) !== 0) return true;
      return (status & COP0_STATUS_KSU_MASK) === 0;
    }

    function isUserMode() {
      return !isKernelMode();
    }

    function getMmioBase() {
      return (engine.memoryMap?.mmioBase ?? 0xffff0000) >>> 0;
    }

    function getEBase() {
      return ((cop0SelBank[15][1] >>> 0) & 0xfffff000) | 0x80000000;
    }

    function reset() {
      cop0SelBank = createCop0SelBank();
      tlbEntries = Array.from({ length: TLB_SIZE }, createEmptyTlbEntry);
      timerArmed = false;
      timerInterruptPending = false;
      timerDivider = 1;
      timerSubCount = 0;
      pic = createDefaultPicState();
      uart = createDefaultUartState();
      disk = createDefaultDiskState();
      mouse = createDefaultMouseState();
      if (isAnyActive()) {
        engine.cop0Registers[SYSTEM_COP0_REGISTERS.random] = TLB_SIZE - 1;
        engine.cop0Registers[SYSTEM_COP0_REGISTERS.prid] = COP0_DEFAULT_PRID | 0;
        engine.cop0Registers[SYSTEM_COP0_REGISTERS.config] = COP0_DEFAULT_CONFIG | 0;
      }
      if (isPrivilegeActive()) {
        engine.cop0Registers[SYSTEM_COP0_REGISTERS.status] = COP0_KERNEL_DEFAULT_STATUS | 0;
      }
    }

    function readCop0(reg, sel = 0) {
      const r = reg & 0x1f;
      const s = sel & 0x7;
      if (s === 0) {
        return engine.cop0Registers[r] | 0;
      }
      return cop0SelBank[r][s] | 0;
    }

    function setPicIrq(irq, asserted) {
      const bit = 1 << (irq & 0x0f);
      if (asserted) pic.pending = (pic.pending | bit) & 0xffff;
      else pic.pending = (pic.pending & ~bit) & 0xffff;
      syncCauseIp2();
    }

    function syncCauseIp2() {
      const cause = engine.cop0Registers[SYSTEM_COP0_REGISTERS.cause] | 0;
      const next = hasDeliverablePicIrq() ? (cause | COP0_CAUSE_IP2) : (cause & ~COP0_CAUSE_IP2);
      if (next !== cause) engine.setCop0Value(SYSTEM_COP0_REGISTERS.cause, next | 0);
    }

    function writeCop0(reg, sel, value) {
      const r = reg & 0x1f;
      const s = sel & 0x7;
      const next = value | 0;

      if (s !== 0) {
        if (r === 15 && s === 1) {
          // EBase: keep bits 31..12 with bit 31 forced to 1 (kseg0)
          cop0SelBank[15][1] = ((next & 0xfffff000) | 0x80000000) | 0;
        } else if (r === 16 && s === 1) {
          // Config1 is read-only
          return;
        } else {
          cop0SelBank[r][s] = next;
        }
        return;
      }

      if (r === SYSTEM_COP0_REGISTERS.prid || r === SYSTEM_COP0_REGISTERS.random) {
        // Read-only in MIPS32
        return;
      }
      if (r === SYSTEM_COP0_REGISTERS.wired) {
        const clamped = Math.max(0, Math.min(TLB_SIZE - 1, next & 0x3f));
        engine.setCop0Value(r, clamped);
        engine.setCop0Value(SYSTEM_COP0_REGISTERS.random, TLB_SIZE - 1);
        return;
      }
      if (r === SYSTEM_COP0_REGISTERS.pagemask) {
        // Legal MIPS32 contiguous PageMask pairs (4KB..16MB)
        const masked = (next & 0x01ffe000) >>> 0;
        engine.setCop0Value(r, VALID_PAGEMASKS.has(masked) ? (masked | 0) : 0);
        return;
      }
      if (r === SYSTEM_COP0_REGISTERS.compare) {
        engine.setCop0Value(r, next);
        timerArmed = true;
        timerInterruptPending = false;
        const cause = engine.cop0Registers[SYSTEM_COP0_REGISTERS.cause] | 0;
        engine.setCop0Value(SYSTEM_COP0_REGISTERS.cause, (cause & ~(COP0_CAUSE_TI | COP0_CAUSE_IP7)) | 0);
        setPicIrq(PIC_IRQ_LINES.cop0Timer, false);
        return;
      }
      if (r === SYSTEM_COP0_REGISTERS.entryhi) {
        engine.setCop0Value(r, next & 0xffffe0ff);
        return;
      }
      engine.setCop0Value(r, next);
    }

    function updateTlbExceptionRegs(badVaddr) {
      const va = badVaddr >>> 0;
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.badvaddr, va | 0);
      const asid = engine.cop0Registers[SYSTEM_COP0_REGISTERS.entryhi] & 0xff;
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.entryhi, ((va & 0xffffe000) | asid) | 0);
      const ctx = engine.cop0Registers[SYSTEM_COP0_REGISTERS.context] | 0;
      engine.setCop0Value(
        SYSTEM_COP0_REGISTERS.context,
        ((ctx & 0xff800000) | ((va >>> 9) & 0x007ffff0)) | 0
      );
    }

    function getExceptionVector(code, refill, exlWasActive) {
      if (!isMmuActive()) {
        return (engine.memoryMap.exceptionHandlerAddress ?? 0x80000180) >>> 0;
      }
      const ebase = getEBase();
      const general = (ebase + 0x180) >>> 0;
      if (
        refill === true
        && !exlWasActive
        && (code === SYS_EXCEPTION_CODES.TLB_LOAD || code === SYS_EXCEPTION_CODES.TLB_STORE)
        && engine.hasInstructionAt(ebase)
      ) {
        return ebase;
      }
      return general;
    }

    function matchTlbIndex(vaddr, asid) {
      const va = vaddr >>> 0;
      for (let i = 0; i < TLB_SIZE; i += 1) {
        const entry = tlbEntries[i];
        if (!entry.global && entry.asid !== (asid & 0xff)) continue;
        const pagePairMask = ((entry.mask & 0x01ffe000) | 0x1fff) >>> 0;
        const matchMask = (~pagePairMask) >>> 0;
        if (((va & matchMask) >>> 0) === ((entry.vpn2 & matchMask) >>> 0)) {
          return i;
        }
      }
      return -1;
    }

    function writeTlbAt(index) {
      const idx = index & (TLB_SIZE - 1);
      const entryHi = engine.cop0Registers[SYSTEM_COP0_REGISTERS.entryhi] >>> 0;
      const pageMask = engine.cop0Registers[SYSTEM_COP0_REGISTERS.pagemask] & 0x01ffe000;
      const lo0 = engine.cop0Registers[SYSTEM_COP0_REGISTERS.entrylo0] >>> 0;
      const lo1 = engine.cop0Registers[SYSTEM_COP0_REGISTERS.entrylo1] >>> 0;
      const pagePairMask = (pageMask | 0x1fff) >>> 0;
      tlbEntries[idx] = {
        vpn2: (entryHi & (~pagePairMask >>> 0)) >>> 0,
        mask: pageMask >>> 0,
        asid: entryHi & 0xff,
        global: ((lo0 & 1) !== 0) && ((lo1 & 1) !== 0),
        lo0: lo0 >>> 0,
        lo1: lo1 >>> 0
      };
    }

    function executeTlbwi() {
      writeTlbAt(engine.cop0Registers[SYSTEM_COP0_REGISTERS.index]);
    }

    function executeTlbwr() {
      writeTlbAt(engine.cop0Registers[SYSTEM_COP0_REGISTERS.random]);
    }

    function executeTlbr() {
      const idx = engine.cop0Registers[SYSTEM_COP0_REGISTERS.index] & (TLB_SIZE - 1);
      const entry = tlbEntries[idx];
      const g = entry.global ? 1 : 0;
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.pagemask, entry.mask & 0x01ffe000);
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.entryhi, ((entry.vpn2 & 0xffffe000) | (entry.asid & 0xff)) | 0);
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.entrylo0, ((entry.lo0 & ~1) | g) | 0);
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.entrylo1, ((entry.lo1 & ~1) | g) | 0);
    }

    function executeTlbp() {
      const entryHi = engine.cop0Registers[SYSTEM_COP0_REGISTERS.entryhi] >>> 0;
      const idx = matchTlbIndex(entryHi, entryHi & 0xff);
      if (idx >= 0) {
        engine.setCop0Value(SYSTEM_COP0_REGISTERS.index, idx);
      } else {
        engine.setCop0Value(SYSTEM_COP0_REGISTERS.index, 0x80000000 | 0);
      }
    }

    function translateViaTlb(va, accessKind) {
      const asid = engine.cop0Registers[SYSTEM_COP0_REGISTERS.entryhi] & 0xff;
      const idx = matchTlbIndex(va, asid);
      if (idx < 0) {
        return {
          ok: false,
          code: accessKind === "write" ? SYS_EXCEPTION_CODES.TLB_STORE : SYS_EXCEPTION_CODES.TLB_LOAD,
          refill: true,
          badVaddr: va,
          detail: accessKind === "write" ? "run_tlb_store" : "run_tlb_load",
          message: translateText("TLB miss on {kind} at {address}.", { kind: accessKind, address: toHex(va) })
        };
      }
      const entry = tlbEntries[idx];
      const pagePairMask = ((entry.mask & 0x01ffe000) | 0x1fff) >>> 0;
      const singlePageMask = (pagePairMask >>> 1) >>> 0;
      const oddBit = (singlePageMask + 1) >>> 0;
      const lo = (va & oddBit) !== 0 ? entry.lo1 : entry.lo0;
      if ((lo & 0x2) === 0) {
        return {
          ok: false,
          code: accessKind === "write" ? SYS_EXCEPTION_CODES.TLB_STORE : SYS_EXCEPTION_CODES.TLB_LOAD,
          refill: false,
          badVaddr: va,
          detail: accessKind === "write" ? "run_tlb_store" : "run_tlb_load",
          message: translateText("TLB invalid on {kind} at {address}.", { kind: accessKind, address: toHex(va) })
        };
      }
      if (accessKind === "write" && (lo & 0x4) === 0) {
        return {
          ok: false,
          code: SYS_EXCEPTION_CODES.TLB_MOD,
          refill: false,
          badVaddr: va,
          detail: "run_tlb_modified",
          message: translateText("TLB modified fault on write at {address}.", { address: toHex(va) })
        };
      }
      const pfn = (lo >>> 6) & 0x00ffffff;
      txOkResult.paddr = (((pfn << 12) & (~singlePageMask >>> 0)) | (va & singlePageMask)) >>> 0;
      txOkResult.isMmio = false;
      txOkResult.uncached = ((lo >>> 3) & 0x7) === 2;
      return txOkResult;
    }

    function translateAddress(vaddr, accessKind = "read") {
      const va = vaddr >>> 0;
      const mmioBase = getMmioBase();
      const mmioEnd = (mmioBase + 0xffff) >>> 0;

      // kuseg: 0x00000000 .. 0x7fffffff
      if (va < 0x80000000) {
        if (!isMmuActive()) {
          txOkResult.paddr = va;
          txOkResult.isMmio = false;
          txOkResult.uncached = false;
          return txOkResult;
        }
        return translateViaTlb(va, accessKind);
      }

      // Kernel-only segments: kseg0, kseg1, kseg2/kseg3
      if (isPrivilegeActive() && isUserMode()) {
        return {
          ok: false,
          code: accessKind === "write" ? SYS_EXCEPTION_CODES.ADDRESS_STORE : SYS_EXCEPTION_CODES.ADDRESS_LOAD,
          refill: false,
          badVaddr: va,
          detail: accessKind === "write" ? "run_memory_write" : "run_memory_read",
          message: translateText("Privilege violation: user mode {kind} at {address}.", {
            kind: accessKind,
            address: toHex(va)
          })
        };
      }

      // kseg0: 0x80000000 .. 0x9fffffff (cached direct-mapped physical)
      if (va < 0xa0000000) {
        txOkResult.paddr = isMmuActive() ? (va & 0x1fffffff) >>> 0 : va;
        txOkResult.isMmio = false;
        txOkResult.uncached = false;
        return txOkResult;
      }

      // kseg1: 0xa0000000 .. 0xbfffffff (uncached direct-mapped physical)
      if (va < 0xc0000000) {
        txOkResult.paddr = isMmuActive() ? (va & 0x1fffffff) >>> 0 : va;
        txOkResult.isMmio = false;
        txOkResult.uncached = true;
        return txOkResult;
      }

      // Built-in MMIO bypass window (default 0xffff0000 .. 0xffffffff)
      if (va >= mmioBase && va <= mmioEnd) {
        txOkResult.paddr = va;
        txOkResult.isMmio = true;
        txOkResult.uncached = true;
        return txOkResult;
      }

      // kseg2 / kseg3: TLB-mapped in MMU mode
      if (!isMmuActive()) {
        txOkResult.paddr = va;
        txOkResult.isMmio = false;
        txOkResult.uncached = false;
        return txOkResult;
      }
      return translateViaTlb(va, accessKind);
    }

    // ---- PIC (Nested Priority Interrupt Controller) ----
    function findBestPicIrq() {
      const candidates = (pic.pending & pic.enable & ~pic.active) & 0xffff;
      if (candidates === 0) return -1;
      let bestIrq = -1;
      let bestPrio = pic.threshold & 0x7;
      for (let i = 0; i < 16; i += 1) {
        if ((candidates & (1 << i)) === 0) continue;
        const prio = pic.priorities[i] & 0x7;
        if (prio > bestPrio) {
          bestPrio = prio;
          bestIrq = i;
        }
      }
      return bestIrq;
    }

    function hasDeliverablePicIrq() {
      return isSystemDevicesActive() && findBestPicIrq() >= 0;
    }

    function readPic(offset) {
      if (offset === 0x00) return pic.pending & 0xffff;
      if (offset === 0x04) return pic.enable & 0xffff;
      if (offset === 0x0c) {
        const irq = findBestPicIrq();
        if (irq < 0 || pic.nestingStack.length >= MAX_PIC_NEST_DEPTH) return -1;
        pic.nestingStack.push({ irq, prevThreshold: pic.threshold & 0x7 });
        pic.active = (pic.active | (1 << irq)) & 0xffff;
        pic.threshold = pic.priorities[irq] & 0x7;
        syncCauseIp2();
        return irq;
      }
      if (offset === 0x10) return pic.threshold & 0x7;
      if (offset === 0x14) return pic.active & 0xffff;
      if (offset === 0x1c) return pic.nestingStack.length;
      if (offset >= 0x40 && offset < 0x80) {
        const idx = (offset - 0x40) >>> 2;
        return pic.priorities[idx] & 0x7;
      }
      return 0;
    }

    function writePic(offset, value) {
      const val = value >>> 0;
      if (offset === 0x04) {
        pic.enable = val & 0xffff;
        syncCauseIp2();
      } else if (offset === 0x08) {
        pic.pending = (pic.pending & ~(val & 0xffff)) & 0xffff;
        syncCauseIp2();
      } else if (offset === 0x0c) {
        // EOI / complete (only match an actually active nested frame)
        const irq = val & 0x0f;
        pic.active = (pic.active & ~(1 << irq)) & 0xffff;
        let popIdx = -1;
        for (let i = pic.nestingStack.length - 1; i >= 0; i -= 1) {
          if (pic.nestingStack[i].irq === irq) {
            popIdx = i;
            break;
          }
        }
        if (popIdx >= 0) {
          pic.nestingStack.splice(popIdx, 1);
        }
        let maxActivePrio = 0;
        for (let i = 0; i < 16; i += 1) {
          if ((pic.active & (1 << i)) !== 0) {
            const p = pic.priorities[i] & 0x7;
            if (p > maxActivePrio) maxActivePrio = p;
          }
        }
        pic.threshold = pic.active === 0 ? 0 : maxActivePrio;
        syncCauseIp2();
      } else if (offset === 0x10) {
        pic.threshold = val & 0x7;
        syncCauseIp2();
      } else if (offset === 0x18) {
        pic.pending = (pic.pending | (val & 0xffff)) & 0xffff;
        syncCauseIp2();
      } else if (offset >= 0x40 && offset < 0x80) {
        const idx = (offset - 0x40) >>> 2;
        pic.priorities[idx] = val & 0x7;
        syncCauseIp2();
      }
    }

    // ---- Full 16550 UART ----
    function updateUartIrq() {
      const rxIrq = (uart.ier & 0x01) !== 0 && uart.rxFifo.length > 0;
      const txIrq = (uart.ier & 0x02) !== 0 && uart.threPending;
      setPicIrq(PIC_IRQ_LINES.uart0, rxIrq || txIrq);
    }

    function pushUartRxByte(byte) {
      const b = byte & 0xff;
      if (uart.rxFifo.length >= UART_FIFO_LIMIT) {
        uart.lsrOverrun = true;
      } else {
        uart.rxFifo.push(b);
      }
      updateUartIrq();
    }

    function readUart(offset) {
      const dlab = (uart.lcr & 0x80) !== 0;
      switch (offset) {
        case 0x00: {
          if (dlab) return uart.dll & 0xff;
          if (uart.rxFifo.length === 0) return 0;
          const b = uart.rxFifo.shift() & 0xff;
          updateUartIrq();
          return b;
        }
        case 0x04:
          return dlab ? (uart.dlm & 0xff) : (uart.ier & 0x0f);
        case 0x08: {
          const fifoBits = (uart.fcr & 0x01) !== 0 ? 0xc0 : 0x00;
          if ((uart.ier & 0x01) !== 0 && uart.rxFifo.length > 0) {
            return fifoBits | 0x04; // RX data available
          }
          if ((uart.ier & 0x02) !== 0 && uart.threPending) {
            uart.threPending = false;
            updateUartIrq();
            return fifoBits | 0x02; // THRE
          }
          return fifoBits | 0x01; // No interrupt pending
        }
        case 0x0c:
          return uart.lcr & 0xff;
        case 0x10:
          return uart.mcr & 0xff;
        case 0x14: {
          let lsr = 0x60; // THRE | TEMT
          if (uart.rxFifo.length > 0) lsr |= 0x01;
          if (uart.lsrOverrun) {
            lsr |= 0x02;
            uart.lsrOverrun = false;
          }
          return lsr;
        }
        case 0x18:
          return 0xb0; // DCD | DSR | CTS
        case 0x1c:
          return uart.scr & 0xff;
        default:
          return 0;
      }
    }

    function writeUart(offset, value) {
      const byte = value & 0xff;
      const dlab = (uart.lcr & 0x80) !== 0;
      switch (offset) {
        case 0x00: {
          if (dlab) {
            uart.dll = byte;
            return;
          }
          if ((uart.mcr & 0x10) !== 0) {
            // Loopback mode
            pushUartRxByte(byte);
          } else {
            if (uart.txBuffer.length >= UART_TX_BUFFER_LIMIT) uart.txBuffer.shift();
            uart.txBuffer.push(byte);
            if (typeof uartHostHooks?.onTxByte === "function") {
              try { uartHostHooks.onTxByte(byte); } catch { /* host callback must not fault VM */ }
            }
          }
          if ((uart.ier & 0x02) !== 0) uart.threPending = true;
          updateUartIrq();
          break;
        }
        case 0x04:
          if (dlab) {
            uart.dlm = byte;
          } else {
            uart.ier = byte & 0x0f;
            if ((uart.ier & 0x02) !== 0) uart.threPending = true;
            else uart.threPending = false;
            updateUartIrq();
          }
          break;
        case 0x08:
          uart.fcr = byte;
          if ((byte & 0x02) !== 0) {
            uart.rxFifo.length = 0;
            uart.lsrOverrun = false;
          }
          if ((byte & 0x04) !== 0) {
            uart.txBuffer.length = 0;
          }
          updateUartIrq();
          break;
        case 0x0c:
          uart.lcr = byte;
          break;
        case 0x10:
          uart.mcr = byte;
          break;
        case 0x1c:
          uart.scr = byte;
          break;
        default:
          break;
      }
    }

    // ---- 512-byte DMA Block Disk Controller ----
    function finishDiskOp(errCode = DISK_ERR_OK) {
      disk.error = errCode;
      disk.status = DISK_STATUS_READY | DISK_STATUS_MEDIA;
      if (errCode !== DISK_ERR_OK) disk.status |= DISK_STATUS_ERROR;
      if ((disk.control & 0x01) !== 0) {
        disk.status |= DISK_STATUS_IRQ;
        setPicIrq(PIC_IRQ_LINES.blockDisk0, true);
      }
      disk.pendingOp = null;
    }

    function executeDiskOp(op) {
      const { cmd, lba, dmaAddr, count } = op;
      if (cmd === DISK_CMD_FLUSH) {
        finishDiskOp(DISK_ERR_OK);
        return;
      }
      if (cmd === DISK_CMD_IDENTIFY) {
        const totalBytes = SECTOR_SIZE;
        if (dmaAddr + totalBytes > 0x1_0000_0000) {
          finishDiskOp(DISK_ERR_BAD_DMA);
          return;
        }
        const ident = new Uint8Array(SECTOR_SIZE);
        const magic = "WMDSK01\0";
        for (let i = 0; i < magic.length; i += 1) ident[i] = magic.charCodeAt(i);
        const view = new DataView(ident.buffer);
        view.setUint32(8, SECTOR_SIZE, true);
        view.setUint32(12, disk.capacity >>> 0, true);
        view.setUint32(16, disk.readOnly ? 1 : 0, true);
        for (let i = 0; i < SECTOR_SIZE; i += 1) {
          engine.writePhysicalByte((dmaAddr + i) >>> 0, ident[i]);
        }
        finishDiskOp(DISK_ERR_OK);
        return;
      }
      if (count < 1 || count > MAX_DMA_SECTORS || lba < 0 || lba + count > disk.capacity) {
        finishDiskOp(DISK_ERR_RANGE);
        return;
      }
      const totalBytes = count * SECTOR_SIZE;
      if (dmaAddr + totalBytes > 0x1_0000_0000) {
        finishDiskOp(DISK_ERR_BAD_DMA);
        return;
      }
      if (cmd === DISK_CMD_READ) {
        for (let s = 0; s < count; s += 1) {
          const sector = disk.sectors.get(lba + s);
          const base = (dmaAddr + s * SECTOR_SIZE) >>> 0;
          for (let i = 0; i < SECTOR_SIZE; i += 1) {
            engine.writePhysicalByte((base + i) >>> 0, sector ? sector[i] : 0);
          }
        }
        finishDiskOp(DISK_ERR_OK);
        return;
      }
      if (cmd === DISK_CMD_WRITE) {
        if (disk.readOnly) {
          finishDiskOp(DISK_ERR_READ_ONLY);
          return;
        }
        for (let s = 0; s < count; s += 1) {
          const base = (dmaAddr + s * SECTOR_SIZE) >>> 0;
          const buf = new Uint8Array(SECTOR_SIZE);
          let nonZero = false;
          for (let i = 0; i < SECTOR_SIZE; i += 1) {
            const b = engine.readPhysicalByte((base + i) >>> 0);
            buf[i] = b;
            if (b !== 0) nonZero = true;
          }
          if (nonZero) disk.sectors.set(lba + s, buf);
          else disk.sectors.delete(lba + s);
        }
        finishDiskOp(DISK_ERR_OK);
        return;
      }
      finishDiskOp(DISK_ERR_INVALID_CMD);
    }

    function readDisk(offset) {
      switch (offset) {
        case 0x00: return disk.status >>> 0;
        case 0x08: return disk.lba >>> 0;
        case 0x0c: return disk.dmaAddr >>> 0;
        case 0x10: return disk.count >>> 0;
        case 0x14: return disk.control >>> 0;
        case 0x18: return disk.capacity >>> 0;
        case 0x1c: return SECTOR_SIZE;
        case 0x20: return disk.error >>> 0;
        case 0x24: return disk.latency >>> 0;
        default: return 0;
      }
    }

    function writeDisk(offset, value) {
      const val = value >>> 0;
      switch (offset) {
        case 0x04: {
          if (val === DISK_CMD_ACK_IRQ) {
            disk.status &= ~DISK_STATUS_IRQ;
            setPicIrq(PIC_IRQ_LINES.blockDisk0, false);
            return;
          }
          if (disk.pendingOp !== null) {
            return;
          }
          if (![DISK_CMD_READ, DISK_CMD_WRITE, DISK_CMD_FLUSH, DISK_CMD_IDENTIFY].includes(val)) {
            finishDiskOp(DISK_ERR_INVALID_CMD);
            return;
          }
          const op = {
            cmd: val,
            lba: disk.lba >>> 0,
            dmaAddr: disk.dmaAddr >>> 0,
            count: disk.count >>> 0,
            remaining: disk.latency >>> 0
          };
          if (op.remaining === 0) {
            executeDiskOp(op);
          } else {
            disk.pendingOp = op;
            disk.status = (disk.status & ~DISK_STATUS_READY) | DISK_STATUS_BUSY;
            disk.error = DISK_ERR_OK;
          }
          break;
        }
        case 0x08: disk.lba = val; break;
        case 0x0c: disk.dmaAddr = val; break;
        case 0x10: disk.count = val; break;
        case 0x14:
          if ((val & 0x02) !== 0) {
            disk.pendingOp = null;
            disk.status = DISK_STATUS_READY | DISK_STATUS_MEDIA;
            disk.error = DISK_ERR_OK;
            setPicIrq(PIC_IRQ_LINES.blockDisk0, false);
          }
          disk.control = val & 0x01;
          break;
        case 0x24: disk.latency = val; break;
        default: break;
      }
    }

    function packMouseEvent(kind, buttons, x, y) {
      const k = (kind | 0) & 0x0f;
      const b = (buttons | 0) & 0x0f;
      const px = Math.max(0, Math.min(0xfff, x | 0));
      const py = Math.max(0, Math.min(0xfff, y | 0));
      return ((k << 28) | (b << 24) | (py << 12) | px) >>> 0;
    }

    function readMouse(offset) {
      switch (offset) {
        case 0x00: return mouse.x & 0xfff;
        case 0x04: return mouse.y & 0xfff;
        case 0x08: return mouse.buttons & 0x07;
        case 0x0c: return (mouse.eventQueue.length > 0 ? 1 : 0) | (mouse.irqPending ? 2 : 0);
        case 0x10: {
          if (mouse.eventQueue.length === 0) return 0;
          const ev = mouse.eventQueue.shift() >>> 0;
          if (mouse.eventQueue.length === 0) {
            mouse.irqPending = false;
            setPicIrq(PIC_IRQ_LINES.mouse0, false);
          }
          return ev | 0;
        }
        case 0x14: return mouse.control & 0x01;
        default: return 0;
      }
    }

    function writeMouse(offset, value) {
      const val = value >>> 0;
      if (offset === 0x14) {
        if ((val & 0x02) !== 0) {
          mouse.eventQueue.length = 0;
          mouse.irqPending = false;
          setPicIrq(PIC_IRQ_LINES.mouse0, false);
        }
        mouse.control = val & 0x01;
        if ((mouse.control & 0x01) === 0) {
          mouse.irqPending = false;
          setPicIrq(PIC_IRQ_LINES.mouse0, false);
        }
      }
    }

    function injectMouseEvent(event) {
      if (!event || typeof event !== "object") return;
      const kindMap = { move: 1, down: 2, up: 3, wheel: 4 };
      const kind = typeof event.kind === "number" ? (event.kind & 0x0f) : (kindMap[event.kind] || 1);
      if (Number.isFinite(event.x)) mouse.x = Math.max(0, Math.min(0xfff, event.x | 0));
      if (Number.isFinite(event.y)) mouse.y = Math.max(0, Math.min(0xfff, event.y | 0));
      if (Number.isFinite(event.buttons)) mouse.buttons = event.buttons & 0x07;
      const packed = packMouseEvent(kind, mouse.buttons, mouse.x, mouse.y);
      if (kind === 1 && mouse.eventQueue.length > 0 && ((mouse.eventQueue[mouse.eventQueue.length - 1] >>> 28) & 0x0f) === 1) {
        // Coalesce consecutive move events so fast mouse drags never drop clicks.
        mouse.eventQueue[mouse.eventQueue.length - 1] = packed;
      } else {
        if (mouse.eventQueue.length >= MOUSE_QUEUE_LIMIT) {
          const dropIdx = mouse.eventQueue.findIndex((word) => ((word >>> 28) & 0x0f) === 1);
          if (dropIdx >= 0) mouse.eventQueue.splice(dropIdx, 1);
          else mouse.eventQueue.shift();
        }
        mouse.eventQueue.push(packed);
      }
      if ((mouse.control & 0x01) !== 0) {
        mouse.irqPending = true;
        setPicIrq(PIC_IRQ_LINES.mouse0, true);
      }
    }

    function handlesMmioAddress(paddr) {
      if (!isSystemDevicesActive()) return false;
      const base = getMmioBase();
      const offset = (paddr - base) >>> 0;
      if (offset >= SYSTEM_MMIO_LAYOUT.picOffset && offset < SYSTEM_MMIO_LAYOUT.picOffset + SYSTEM_MMIO_LAYOUT.picSize) return true;
      if (offset >= SYSTEM_MMIO_LAYOUT.uartOffset && offset < SYSTEM_MMIO_LAYOUT.uartOffset + SYSTEM_MMIO_LAYOUT.uartSize) return true;
      if (offset >= SYSTEM_MMIO_LAYOUT.diskOffset && offset < SYSTEM_MMIO_LAYOUT.diskOffset + SYSTEM_MMIO_LAYOUT.diskSize) return true;
      if (offset >= SYSTEM_MMIO_LAYOUT.mouseOffset && offset < SYSTEM_MMIO_LAYOUT.mouseOffset + SYSTEM_MMIO_LAYOUT.mouseSize) return true;
      return false;
    }

    function readMmio(paddr, size = 4) {
      const base = getMmioBase();
      const offset = (paddr - base) >>> 0;
      const aligned = offset & ~0x3;
      let val = 0;
      if (aligned >= SYSTEM_MMIO_LAYOUT.picOffset && aligned < SYSTEM_MMIO_LAYOUT.picOffset + SYSTEM_MMIO_LAYOUT.picSize) {
        val = readPic(aligned - SYSTEM_MMIO_LAYOUT.picOffset);
      } else if (aligned >= SYSTEM_MMIO_LAYOUT.uartOffset && aligned < SYSTEM_MMIO_LAYOUT.uartOffset + SYSTEM_MMIO_LAYOUT.uartSize) {
        val = readUart(aligned - SYSTEM_MMIO_LAYOUT.uartOffset);
      } else if (aligned >= SYSTEM_MMIO_LAYOUT.diskOffset && aligned < SYSTEM_MMIO_LAYOUT.diskOffset + SYSTEM_MMIO_LAYOUT.diskSize) {
        val = readDisk(aligned - SYSTEM_MMIO_LAYOUT.diskOffset);
      } else if (aligned >= SYSTEM_MMIO_LAYOUT.mouseOffset && aligned < SYSTEM_MMIO_LAYOUT.mouseOffset + SYSTEM_MMIO_LAYOUT.mouseSize) {
        val = readMouse(aligned - SYSTEM_MMIO_LAYOUT.mouseOffset);
      }
      if (size === 1) return val & 0xff;
      if (size === 2) return val & 0xffff;
      return val | 0;
    }

    function writeMmio(paddr, size, value) {
      const base = getMmioBase();
      const offset = (paddr - base) >>> 0;
      const aligned = offset & ~0x3;
      const val = size === 1 ? (value & 0xff) : (size === 2 ? (value & 0xffff) : (value | 0));
      if (aligned >= SYSTEM_MMIO_LAYOUT.picOffset && aligned < SYSTEM_MMIO_LAYOUT.picOffset + SYSTEM_MMIO_LAYOUT.picSize) {
        writePic(aligned - SYSTEM_MMIO_LAYOUT.picOffset, val);
      } else if (aligned >= SYSTEM_MMIO_LAYOUT.uartOffset && aligned < SYSTEM_MMIO_LAYOUT.uartOffset + SYSTEM_MMIO_LAYOUT.uartSize) {
        writeUart(aligned - SYSTEM_MMIO_LAYOUT.uartOffset, val);
      } else if (aligned >= SYSTEM_MMIO_LAYOUT.diskOffset && aligned < SYSTEM_MMIO_LAYOUT.diskOffset + SYSTEM_MMIO_LAYOUT.diskSize) {
        writeDisk(aligned - SYSTEM_MMIO_LAYOUT.diskOffset, val);
      } else if (aligned >= SYSTEM_MMIO_LAYOUT.mouseOffset && aligned < SYSTEM_MMIO_LAYOUT.mouseOffset + SYSTEM_MMIO_LAYOUT.mouseSize) {
        writeMouse(aligned - SYSTEM_MMIO_LAYOUT.mouseOffset, val);
      }
    }

    // ---- Interrupt delivery & per-instruction tick ----
    function getDeliverableInterruptInfo() {
      if (!isAnyActive()) return null;
      const status = engine.cop0Registers[SYSTEM_COP0_REGISTERS.status] | 0;
      if ((status & (COP0_STATUS_EXL | COP0_STATUS_ERL)) !== 0) return null;
      if ((status & COP0_STATUS_IE) === 0) return null;

      if (hasDeliverablePicIrq() && (status & COP0_STATUS_IM2) !== 0) {
        return { kind: "pic", causeBit: COP0_CAUSE_IP2, message: "PIC interrupt request." };
      }
      const routedViaPic = isSystemDevicesActive() && (pic.enable & (1 << PIC_IRQ_LINES.cop0Timer)) !== 0;
      if (isTimerActive() && timerInterruptPending && !routedViaPic && (status & COP0_STATUS_IM7) !== 0) {
        return { kind: "timer", causeBit: COP0_CAUSE_IP7, message: "COP0 timer interrupt." };
      }
      return null;
    }

    function hasDeliverableInterrupt() {
      return getDeliverableInterruptInfo() !== null;
    }

    function hasPendingInput() {
      return uart.rxFifo.length > 0 || mouse.eventQueue.length > 0;
    }

    function deliverInterrupt() {
      const info = getDeliverableInterruptInfo();
      if (!info) return null;
      engine.llReservationAddress = null;
      const preserved = engine.cop0Registers[SYSTEM_COP0_REGISTERS.cause] & 0x7fffff83;
      const ip2Bit = hasDeliverablePicIrq() ? COP0_CAUSE_IP2 : 0;
      const nextCause = (info.kind === "pic" ? (preserved | COP0_CAUSE_IP2) : ((preserved & ~COP0_CAUSE_IP2) | ip2Bit | info.causeBit)) | 0;
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.cause, nextCause);
      engine.setCop0Value(SYSTEM_COP0_REGISTERS.epc, engine.pc | 0);
      engine.setCop0Value(
        SYSTEM_COP0_REGISTERS.status,
        (engine.cop0Registers[SYSTEM_COP0_REGISTERS.status] | COP0_STATUS_EXL) | 0
      );
      const handlerAddress = getExceptionVector(0, false, false);
      if (engine.hasInstructionAt(handlerAddress)) {
        return {
          nextPc: handlerAddress,
          message: info.message,
          exception: true,
          interrupt: true,
          faultGroup: "interrupt",
          faultDetail: "run_interrupt"
        };
      }
      return {
        halt: true,
        message: info.message,
        exception: true,
        interrupt: true,
        faultGroup: "interrupt",
        faultDetail: "run_interrupt"
      };
    }

    function onInstructionRetired() {
      const cop0 = engine.cop0Registers;
      const trackUndo = engine.activeHistoryJournal !== null;
      if (isMmuActive()) {
        let wired = cop0[SYSTEM_COP0_REGISTERS.wired] | 0;
        if (wired < 0) wired = 0;
        else if (wired >= TLB_SIZE) wired = TLB_SIZE - 1;
        let rnd = (cop0[SYSTEM_COP0_REGISTERS.random] | 0) - 1;
        if (rnd < wired || rnd >= TLB_SIZE) rnd = TLB_SIZE - 1;
        if (trackUndo) engine.setCop0Value(SYSTEM_COP0_REGISTERS.random, rnd);
        else cop0[SYSTEM_COP0_REGISTERS.random] = rnd;
      }
      if (isTimerActive()) {
        timerSubCount += 1;
        if (timerSubCount >= timerDivider) {
          timerSubCount = 0;
          const nextCount = ((cop0[SYSTEM_COP0_REGISTERS.count] >>> 0) + 1) >>> 0;
          if (trackUndo) engine.setCop0Value(SYSTEM_COP0_REGISTERS.count, nextCount | 0);
          else cop0[SYSTEM_COP0_REGISTERS.count] = nextCount | 0;
          const compare = cop0[SYSTEM_COP0_REGISTERS.compare] >>> 0;
          if (timerArmed && nextCount === compare) {
            timerInterruptPending = true;
            const nextCause = ((cop0[SYSTEM_COP0_REGISTERS.cause] | 0) | COP0_CAUSE_TI | COP0_CAUSE_IP7) | 0;
            if (trackUndo) engine.setCop0Value(SYSTEM_COP0_REGISTERS.cause, nextCause);
            else cop0[SYSTEM_COP0_REGISTERS.cause] = nextCause;
            if (isSystemDevicesActive()) setPicIrq(PIC_IRQ_LINES.cop0Timer, true);
          }
        }
      }
      if (isSystemDevicesActive() && disk.pendingOp) {
        disk.pendingOp.remaining -= 1;
        if (disk.pendingOp.remaining <= 0) {
          executeDiskOp(disk.pendingOp);
        }
      }
    }

    // ---- Host peripheral hooks ----
    function attachUart(hooks) {
      uartHostHooks = hooks && typeof hooks === "object" ? hooks : null;
    }

    function injectUartRx(input) {
      if (typeof input === "string") {
        for (let i = 0; i < input.length; i += 1) pushUartRxByte(input.charCodeAt(i) & 0xff);
      } else if (ArrayBuffer.isView(input)) {
        const view = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        for (let i = 0; i < view.length; i += 1) pushUartRxByte(view[i]);
      } else if (Array.isArray(input)) {
        for (let i = 0; i < input.length; i += 1) pushUartRxByte(input[i] & 0xff);
      } else if (typeof input === "number") {
        pushUartRxByte(input & 0xff);
      }
    }

    function readUartTx() {
      const out = Uint8Array.from(uart.txBuffer);
      uart.txBuffer.length = 0;
      return out;
    }

    function attachDiskImage(bytes, options = {}) {
      const data = bytes instanceof Uint8Array
        ? bytes
        : (ArrayBuffer.isView(bytes)
          ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
          : (Array.isArray(bytes) ? Uint8Array.from(bytes) : new Uint8Array(0)));
      const sectors = new Map();
      const sectorCount = Math.max(
        Number.isSafeInteger(options.capacity) && options.capacity > 0 ? options.capacity : DEFAULT_DISK_SECTORS,
        Math.ceil(data.length / SECTOR_SIZE)
      );
      for (let s = 0; s * SECTOR_SIZE < data.length; s += 1) {
        const slice = data.subarray(s * SECTOR_SIZE, Math.min(data.length, (s + 1) * SECTOR_SIZE));
        let nonZero = false;
        const buf = new Uint8Array(SECTOR_SIZE);
        buf.set(slice);
        for (let i = 0; i < buf.length; i += 1) {
          if (buf[i] !== 0) { nonZero = true; break; }
        }
        if (nonZero) sectors.set(s, buf);
      }
      disk.sectors = sectors;
      disk.capacity = sectorCount;
      disk.readOnly = options.readOnly === true;
      disk.status = DISK_STATUS_READY | DISK_STATUS_MEDIA;
      disk.error = DISK_ERR_OK;
      disk.pendingOp = null;
    }

    function exportDiskImage() {
      const out = new Uint8Array(disk.capacity * SECTOR_SIZE);
      disk.sectors.forEach((buf, index) => {
        if (index >= 0 && index < disk.capacity) {
          out.set(buf, index * SECTOR_SIZE);
        }
      });
      return out;
    }

    // ---- Undo / Snapshot serialization ----
    function cloneDiskState(src) {
      const sectors = new Map();
      src.sectors.forEach((buf, idx) => sectors.set(idx, new Uint8Array(buf)));
      return {
        sectors,
        capacity: src.capacity,
        readOnly: src.readOnly,
        lba: src.lba,
        dmaAddr: src.dmaAddr,
        count: src.count,
        control: src.control,
        status: src.status,
        error: src.error,
        latency: src.latency,
        pendingOp: src.pendingOp ? { ...src.pendingOp } : null
      };
    }

    function captureUndo() {
      return {
        cop0SelBank: cloneCop0SelBank(cop0SelBank),
        tlbEntries: cloneTlbEntries(tlbEntries),
        timerArmed,
        timerInterruptPending,
        timerDivider,
        timerSubCount,
        pic: {
          pending: pic.pending,
          enable: pic.enable,
          active: pic.active,
          threshold: pic.threshold,
          priorities: new Uint8Array(pic.priorities),
          nestingStack: pic.nestingStack.map((f) => ({ ...f }))
        },
        uart: {
          ier: uart.ier,
          fcr: uart.fcr,
          lcr: uart.lcr,
          mcr: uart.mcr,
          lsrOverrun: uart.lsrOverrun,
          scr: uart.scr,
          dll: uart.dll,
          dlm: uart.dlm,
          threPending: uart.threPending,
          rxFifo: uart.rxFifo.slice(),
          txBuffer: uart.txBuffer.slice()
        },
        disk: cloneDiskState(disk),
        mouse: {
          x: mouse.x,
          y: mouse.y,
          buttons: mouse.buttons,
          control: mouse.control,
          irqPending: mouse.irqPending,
          eventQueue: mouse.eventQueue.slice()
        }
      };
    }

    function restoreUndo(saved) {
      if (!saved) return;
      cop0SelBank = cloneCop0SelBank(saved.cop0SelBank);
      tlbEntries = cloneTlbEntries(saved.tlbEntries);
      timerArmed = saved.timerArmed === true;
      timerInterruptPending = saved.timerInterruptPending === true;
      timerDivider = saved.timerDivider || 1;
      timerSubCount = saved.timerSubCount | 0;
      pic = {
        pending: saved.pic.pending & 0xffff,
        enable: saved.pic.enable & 0xffff,
        active: saved.pic.active & 0xffff,
        threshold: saved.pic.threshold & 0x7,
        priorities: new Uint8Array(saved.pic.priorities),
        nestingStack: saved.pic.nestingStack.map((f) => ({ ...f }))
      };
      uart = {
        ...saved.uart,
        rxFifo: saved.uart.rxFifo.slice(),
        txBuffer: saved.uart.txBuffer.slice()
      };
      disk = cloneDiskState(saved.disk);
      mouse = saved.mouse
        ? {
            x: saved.mouse.x & 0xfff,
            y: saved.mouse.y & 0xfff,
            buttons: saved.mouse.buttons & 0x07,
            control: saved.mouse.control & 0x01,
            irqPending: saved.mouse.irqPending === true,
            eventQueue: saved.mouse.eventQueue.slice()
          }
        : createDefaultMouseState();
    }

    function exportState() {
      if (!isAnyActive()) return undefined;
      return {
        cop0SelBank: cop0SelBank.map((row) => Array.from(row)),
        tlbEntries: cloneTlbEntries(tlbEntries),
        timerArmed,
        timerInterruptPending,
        timerDivider,
        timerSubCount,
        pic: {
          pending: pic.pending,
          enable: pic.enable,
          active: pic.active,
          threshold: pic.threshold,
          priorities: Array.from(pic.priorities),
          nestingStack: pic.nestingStack.map((f) => ({ ...f }))
        },
        uart: {
          ier: uart.ier,
          fcr: uart.fcr,
          lcr: uart.lcr,
          mcr: uart.mcr,
          lsrOverrun: uart.lsrOverrun,
          scr: uart.scr,
          dll: uart.dll,
          dlm: uart.dlm,
          threPending: uart.threPending,
          rxFifo: uart.rxFifo.slice(),
          txBuffer: uart.txBuffer.slice()
        },
        disk: {
          sectors: Array.from(disk.sectors.entries(), ([idx, buf]) => [idx, Array.from(buf)]),
          capacity: disk.capacity,
          readOnly: disk.readOnly,
          lba: disk.lba,
          dmaAddr: disk.dmaAddr,
          count: disk.count,
          control: disk.control,
          status: disk.status,
          error: disk.error,
          latency: disk.latency,
          pendingOp: disk.pendingOp ? { ...disk.pendingOp } : null
        },
        mouse: {
          x: mouse.x,
          y: mouse.y,
          buttons: mouse.buttons,
          control: mouse.control,
          irqPending: mouse.irqPending,
          eventQueue: mouse.eventQueue.slice()
        }
      };
    }

    function importState(data) {
      if (!data || typeof data !== "object") return false;
      if (!Array.isArray(data.cop0SelBank) || data.cop0SelBank.length !== 32) return false;
      if (!Array.isArray(data.tlbEntries) || data.tlbEntries.length !== TLB_SIZE) return false;
      if (!data.pic || typeof data.pic !== "object") return false;
      if (!data.uart || typeof data.uart !== "object") return false;
      if (!data.disk || typeof data.disk !== "object") return false;
      try {
        const nextCop0SelBank = data.cop0SelBank.map((row) => {
          const arr = new Int32Array(8);
          if (Array.isArray(row)) arr.set(row.slice(0, 8));
          return arr;
        });
        const nextTlbEntries = data.tlbEntries.map((entry) => {
          const masked = ((entry?.mask | 0) & 0x01ffe000) >>> 0;
          return {
            vpn2: entry?.vpn2 | 0,
            mask: VALID_PAGEMASKS.has(masked) ? (masked | 0) : 0,
            asid: entry?.asid | 0,
            global: entry?.global === true,
            lo0: entry?.lo0 | 0,
            lo1: entry?.lo1 | 0
          };
        });
        const nextTimerArmed = data.timerArmed === true;
        const nextTimerPending = data.timerInterruptPending === true;
        const nextTimerDivider = Math.max(1, Number(data.timerDivider) | 0);
        const nextTimerSubCount = Number(data.timerSubCount) | 0;

        const nextPriorities = new Uint8Array(16);
        nextPriorities.set(DEFAULT_PIC_PRIORITIES);
        if (Array.isArray(data.pic.priorities) || ArrayBuffer.isView(data.pic.priorities)) {
          const srcPrio = Array.from(data.pic.priorities).slice(0, 16);
          for (let i = 0; i < srcPrio.length; i += 1) nextPriorities[i] = srcPrio[i] & 0x7;
        }
        const nextNesting = Array.isArray(data.pic.nestingStack)
          ? data.pic.nestingStack.slice(0, MAX_PIC_NEST_DEPTH).map((f) => ({ irq: f.irq & 0x0f, prevThreshold: f.prevThreshold & 0x7 }))
          : [];
        const nextPic = {
          pending: data.pic.pending & 0xffff,
          enable: data.pic.enable & 0xffff,
          active: data.pic.active & 0xffff,
          threshold: data.pic.threshold & 0x7,
          priorities: nextPriorities,
          nestingStack: nextNesting
        };

        const nextUart = {
          ier: data.uart.ier & 0x0f,
          fcr: data.uart.fcr & 0xff,
          lcr: data.uart.lcr & 0xff,
          mcr: data.uart.mcr & 0xff,
          lsrOverrun: data.uart.lsrOverrun === true,
          scr: data.uart.scr & 0xff,
          dll: data.uart.dll & 0xff,
          dlm: data.uart.dlm & 0xff,
          threPending: data.uart.threPending === true,
          rxFifo: Array.isArray(data.uart.rxFifo) ? data.uart.rxFifo.slice(0, UART_FIFO_LIMIT).map((b) => b & 0xff) : [],
          txBuffer: Array.isArray(data.uart.txBuffer) ? data.uart.txBuffer.slice(-UART_TX_BUFFER_LIMIT).map((b) => b & 0xff) : []
        };

        const rawCap = Number(data.disk.capacity);
        const nextCap = Math.max(1, Math.min(MAX_DISK_CAPACITY_SECTORS, Number.isSafeInteger(rawCap) ? rawCap : DEFAULT_DISK_SECTORS));
        const nextSectors = new Map();
        if (Array.isArray(data.disk.sectors)) {
          for (const entry of data.disk.sectors) {
            if (!Array.isArray(entry) || entry.length < 2 || !Array.isArray(entry[1])) continue;
            const idx = entry[0] | 0;
            if (idx < 0 || idx >= nextCap) continue;
            const buf = new Uint8Array(SECTOR_SIZE);
            buf.set(entry[1].slice(0, SECTOR_SIZE));
            nextSectors.set(idx, buf);
          }
        }
        const rawPending = data.disk.pendingOp;
        const nextPendingOp = (rawPending && typeof rawPending === "object"
          && [DISK_CMD_READ, DISK_CMD_WRITE, DISK_CMD_FLUSH, DISK_CMD_IDENTIFY].includes(rawPending.cmd | 0))
          ? {
              cmd: rawPending.cmd | 0,
              lba: rawPending.lba >>> 0,
              dmaAddr: rawPending.dmaAddr >>> 0,
              count: rawPending.count >>> 0,
              remaining: Math.max(0, rawPending.remaining | 0)
            }
          : null;
        const nextDisk = {
          sectors: nextSectors,
          capacity: nextCap,
          readOnly: data.disk.readOnly === true,
          lba: data.disk.lba >>> 0,
          dmaAddr: data.disk.dmaAddr >>> 0,
          count: data.disk.count >>> 0,
          control: data.disk.control & 0x01,
          status: data.disk.status >>> 0,
          error: data.disk.error >>> 0,
          latency: data.disk.latency >>> 0,
          pendingOp: nextPendingOp
        };

        cop0SelBank = nextCop0SelBank;
        tlbEntries = nextTlbEntries;
        timerArmed = nextTimerArmed;
        timerInterruptPending = nextTimerPending;
        timerDivider = nextTimerDivider;
        timerSubCount = nextTimerSubCount;
        pic = nextPic;
        uart = nextUart;
        disk = nextDisk;
        mouse = (data.mouse && typeof data.mouse === "object")
          ? {
              x: Math.max(0, Math.min(0xfff, data.mouse.x | 0)),
              y: Math.max(0, Math.min(0xfff, data.mouse.y | 0)),
              buttons: data.mouse.buttons & 0x07,
              control: data.mouse.control & 0x01,
              irqPending: data.mouse.irqPending === true,
              eventQueue: Array.isArray(data.mouse.eventQueue)
                ? data.mouse.eventQueue.slice(0, MOUSE_QUEUE_LIMIT).map((w) => w >>> 0)
                : []
            }
          : createDefaultMouseState();
        return true;
      } catch {
        return false;
      }
    }

    function getSummary() {
      return {
        systemMode: isSystemMode(),
        timerActive: isTimerActive(),
        mmuActive: isMmuActive(),
        privilegeActive: isPrivilegeActive(),
        devicesActive: isSystemDevicesActive(),
        kernelMode: isKernelMode(),
        ebase: getEBase() >>> 0,
        timerArmed,
        timerInterruptPending,
        tlbSize: TLB_SIZE,
        pic: {
          pending: pic.pending,
          enable: pic.enable,
          active: pic.active,
          threshold: pic.threshold,
          nestDepth: pic.nestingStack.length,
          priorities: Array.from(pic.priorities)
        },
        uart: {
          rxCount: uart.rxFifo.length,
          txCount: uart.txBuffer.length,
          ier: uart.ier,
          lcr: uart.lcr,
          mcr: uart.mcr,
          overrun: uart.lsrOverrun === true
        },
        disk: {
          capacity: disk.capacity,
          usedSectors: disk.sectors.size,
          readOnly: disk.readOnly,
          lba: disk.lba >>> 0,
          dmaAddr: disk.dmaAddr >>> 0,
          count: disk.count >>> 0,
          latency: disk.latency >>> 0,
          status: disk.status,
          error: disk.error
        },
        mouse: {
          x: mouse.x & 0xfff,
          y: mouse.y & 0xfff,
          buttons: mouse.buttons & 0x07,
          queueLength: mouse.eventQueue.length,
          irqPending: mouse.irqPending === true
        },
        tlbEntries: cloneTlbEntries(tlbEntries)
      };
    }

    reset();

    return {
      isAnyActive,
      isTimerActive,
      isMmuActive,
      isPrivilegeActive,
      isSystemDevicesActive,
      isMemoryHookActive,
      isTickActive,
      isKernelMode,
      isUserMode,
      reset,
      readCop0,
      writeCop0,
      executeTlbwi,
      executeTlbwr,
      executeTlbr,
      executeTlbp,
      translateAddress,
      updateTlbExceptionRegs,
      getExceptionVector,
      handlesMmioAddress,
      readMmio,
      writeMmio,
      hasDeliverableInterrupt,
      hasPendingInput,
      deliverInterrupt,
      onInstructionRetired,
      setPicIrq,
      attachUart,
      injectUartRx,
      readUartTx,
      attachDiskImage,
      exportDiskImage,
      injectMouseEvent,
      captureUndo,
      restoreUndo,
      exportState,
      importState,
      getSummary,
      get timerDivider() { return timerDivider; },
      set timerDivider(v) { timerDivider = Math.max(1, Number(v) | 0); }
    };
  }

  registry.mipsSystem = Object.freeze({
    TLB_SIZE,
    SECTOR_SIZE,
    DEFAULT_DISK_SECTORS,
    SYSTEM_COP0_REGISTERS,
    SYSTEM_INSTRUCTION_CANDIDATES,
    SYSTEM_MMIO_LAYOUT,
    PIC_IRQ_LINES,
    SYS_EXCEPTION_CODES,
    MarsSystemException,
    createMipsSystem
  });
})(typeof window !== "undefined" ? window : globalThis);
