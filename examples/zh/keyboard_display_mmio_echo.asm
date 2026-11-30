#键盘和显示器 MMIO 模拟器演示
#打开工具 > 键盘和显示器 MMIO 模拟器
#在下方键盘区域输入；字符回显到上部显示区域。

.data
msg0: .asciiz "\n=== MMIO jian pan yu xian shi qi yan shi ===\n"
msg1: .asciiz "zai gong ju cai dan da kai MMIO jian pan yu xian shi qi mo ni qi, zai lian jie dao MIPS.\n"
msg2: .asciiz "MMIO fa song qi jiang hui xian shu ru de zi fu.\n"

.text
main:
  li $v0, 4
  la $a0, msg0
  syscall
  li $v0, 4
  la $a0, msg1
  syscall
  li $v0, 4
  la $a0, msg2
  syscall

  lui $s0, 0xffff         #MMIO 基数 0xFFFF0000

mmio_loop:
  #等待键盘接收器就绪（bit0 @ 0x0000）
wait_rx:
  lbu  $t0, 0x0000($s0)
  andi $t0, $t0, 1
  bne  $t0, $zero, receiver_ready
  nop
  li   $v0, 32             #合作 4 毫秒等待
  li   $a0, 4
  syscall
  b    wait_rx
  nop

receiver_ready:
  #读取字符@0x0004
  lbu  $t1, 0x0004($s0)

  #等待显示发射器就绪（bit0 @ 0x0008）
wait_tx:
  lbu  $t2, 0x0008($s0)
  andi $t2, $t2, 1
  bne  $t2, $zero, transmitter_ready
  nop
  li   $v0, 32             #合作 4 毫秒等待
  li   $a0, 4
  syscall
  b    wait_tx
  nop

transmitter_ready:
  #写入字符@ 0x000C
  sb   $t1, 0x000c($s0)

  j mmio_loop
