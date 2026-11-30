#حلقه سنگین شاخه ای برای BHT نسخه ی نمایشی شبیه ساز
#Tools > BHT Simulator را باز کنید و متصل شوید.

.data
msg0: .asciiz "\n=== Pishbiniye enshab ===\n"
msg1: .asciiz "Enshabhaye gerefte va nagerefte ba ham ejra mishavand...\n"
msg2: .asciiz "Payan. Deghat ra dar BHT Simulator bebinid.\n"

.text
main:
  li $v0, 4
  la $a0, msg0
  syscall
  li $v0, 4
  la $a0, msg1
  syscall

  li $t0, 0
  li $t1, 2000
  li $s0, 0

branch_loop:
  #شاخه A: 3 از 4 بار گرفته شده است
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  #شاخه ب: متناوب گرفته/نگرفته
  andi $t3, $t0, 1
  beq  $t3, $zero, taken_b
  addiu $s0, $s0, 3
  j after_b
taken_b:
  addiu $s0, $s0, 4
after_b:

  addiu $t0, $t0, 1
  blt  $t0, $t1, branch_loop

  li $v0, 4
  la $a0, msg2
  syscall

  li $v0, 10
  syscall
