#キーボードとディスプレイ MMIO シミュレーターのデモ
#[ツール] > [キーボードとディスプレイ] MMIO シミュレーターを開きます
#下部のキーボード領域に入力します。文字が上部の表示領域にエコーされます。

.data
msg0: .asciiz "\n=== MMIO kibodo to gamen ===\n"
msg1: .asciiz "Tsuru de MMIO kibodo to gamen o hiraki, MIPS ni setsuzoku shite kudasai.\n"
msg2: .asciiz "MMIO soshinki ga nyuryoku shita moji o hyoji shimasu.\n"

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

  lui $s0, 0xffff         #MMIO ベース 0xFFFF0000

mmio_loop:
  #キーボード受信機の準備ができているのを待ちます (bit0 @ 0x0000)
wait_rx:
  lbu  $t0, 0x0000($s0)
  andi $t0, $t0, 1
  bne  $t0, $zero, receiver_ready
  nop
  li   $v0, 32             #協調 4 ミリ秒待機
  li   $a0, 4
  syscall
  b    wait_rx
  nop

receiver_ready:
  #文字を読み取り @ 0x0004
  lbu  $t1, 0x0004($s0)

  #待機表示送信機の準備完了 (bit0 @ 0x0008)
wait_tx:
  lbu  $t2, 0x0008($s0)
  andi $t2, $t2, 1
  bne  $t2, $zero, transmitter_ready
  nop
  li   $v0, 32             #協調 4 ミリ秒待機
  li   $a0, 4
  syscall
  b    wait_tx
  nop

transmitter_ready:
  #書き込み文字 @ 0x000C
  sb   $t1, 0x000c($s0)

  j mmio_loop
