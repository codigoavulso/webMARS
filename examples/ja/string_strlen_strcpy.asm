#文字列ユーティリティのデモ: strlen + strcpy (手動)
#どちらのルーチンも、ゼロ終端文字までバイトごとに実行されます。
#これらはリーフ関数であるため、スタックに $ra を保存する必要はありません。

.data
src: .asciiz "webMARS no MIPS asenburi"
dst: .space 128
msg0: .asciiz "Nagasa(src) = "
msg1: .asciiz "\nKopi shita mojiretsu: "

.text
main:
  #jal は返送先住所を $ra に保存します。引数/結果は o32 レジスタに従います。
  la   $a0, src
  jal  my_strlen
  move $s0, $v0

  li $v0, 4
  la $a0, msg0
  syscall

  li $v0, 1
  move $a0, $s0
  syscall

  la   $a0, dst
  la   $a1, src
  jal  my_strcpy

  li $v0, 4
  la $a0, msg1
  syscall

  li $v0, 4
  la $a0, dst
  syscall

  li $v0, 11
  li $a0, '\n'
  syscall

  li $v0, 10
  syscall

#a0 = char* s ; v0 = 長さ
my_strlen:
  move $t0, $a0
  li   $v0, 0
len_loop:
  #lbu は、個々の文字をロードするときに符号拡張を回避します。
  lbu  $t1, 0($t0)
  beq  $t1, $zero, len_end
  addiu $v0, $v0, 1
  addiu $t0, $t0, 1
  j len_loop
len_end:
  jr $ra

#a0 = dst、a1 = 送信元
my_strcpy:
  move $t0, $a0
  move $t1, $a1
cpy_loop:
  #最初にコピーしてからテストします。これにより、終端のゼロバイトもコピーされます。
  lbu  $t2, 0($t1)
  sb   $t2, 0($t0)
  beq  $t2, $zero, cpy_end
  addiu $t0, $t0, 1
  addiu $t1, $t1, 1
  j cpy_loop
cpy_end:
  jr $ra
