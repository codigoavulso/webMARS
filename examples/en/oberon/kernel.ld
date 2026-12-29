/* Oberon System MIPS32 Linker Script for webMARS System Mode */
/* Exception trampoline at 0x80000180 jumps into .ktext at 0x80000200 */
/* Kernel data sits at 0x90000000; framebuffer sits at 0x90100000 (phys 0x10100000) */
ENTRY(_start)
SECTIONS {
  . = 0x80000180;
  .excvec : { *(.excvec) }
  . = 0x80000200;
  .ktext : { *(.ktext) *(.text) *(.text.*) }
  . = 0x90000000;
  .kdata : { *(.kdata) *(.rodata) *(.rodata.*) *(.data) *(.data.*) *(.bss) *(.bss.*) }
}
