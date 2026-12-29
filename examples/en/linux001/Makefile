# Linux 0.01 MIPS32 Educational Port Makefile (internal webMARS toolchain)
# Uses Kconfig + defconfig (no dotfiles) for HTTP/release compatibility
TARGET = linux001_mips32.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -Iinclude -DLINUX_001_MIPS32=1
obj-y = boot.o buffer.o minix_fs.o sched.o main.o
