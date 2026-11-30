# Loop com muitos branches para demo do BHT Simulator
# Abra Ferramentas > BHT Simulator e ligue a MIPS.

.data
msg0: .asciiz "\n=== Demonstração do preditor de saltos ===\n"
msg1: .asciiz "A executar saltos tomados e não tomados...\n"
msg2: .asciiz "Concluído. Consulta a precisão no simulador BHT.\n"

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
  # branch A: tomada 3 em cada 4 vezes
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  # branch B: alterna tomada/nao tomada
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
