/* RT-Thread MIPS32 Linker Script for webMARS System Mode */
/* Compact exception vector at 0x80000180 jumps into .ktext */
/* Kernel code boots at 0x80000200 and data sits at 0x90000000 */
ENTRY(_start)
SECTIONS {
  . = 0x80000180;
  .excvec : { *(.excvec) }
  . = 0x80000200;
  .ktext : { *(.ktext) *(.text) *(.text.*) }
  . = 0x90000000;
  .kdata : { *(.kdata) *(.rodata) *(.rodata.*) *(.data) *(.data.*) *(.bss) *(.bss.*) }
}
