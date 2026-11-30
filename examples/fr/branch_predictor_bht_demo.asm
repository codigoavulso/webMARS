#Boucle riche en branches pour la démo du simulateur BHT
#Ouvrez Outils > BHT Simulateur et connectez-vous.

.data
msg0: .asciiz "\n=== Démonstration de la prédiction de branchement ===\n"
msg1: .asciiz "Exécution de branchements pris et non pris...\n"
msg2: .asciiz "Terminé. Consultez la précision dans le simulateur BHT.\n"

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
  #branche A : prise 3 fois sur 4
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  #branche B : alternance pris/non pris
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
