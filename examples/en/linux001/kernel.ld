/* Linux 0.01 MIPS32 Linker Script for webMARS System Mode */
/* Compact exception trampoline sits at 0x80000180 (kseg0) */
/* Kernel text boots at 0x80000200 and kernel data sits at 0x90000000 */
ENTRY(_start)
SECTIONS {
  . = 0x80000180;
  .excvec : { *(.excvec) }
  . = 0x80000200;
  .ktext : { *(.ktext) *(.text) *(.text.*) }
  . = 0x90000000;
  .kdata : { *(.kdata) *(.rodata) *(.rodata.*) *(.data) *(.data.*) *(.bss) *(.bss.*) }
}
