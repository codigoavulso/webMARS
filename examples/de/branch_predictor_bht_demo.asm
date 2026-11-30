#Verzweigungsintensive Schleife für die BHT Simulator-Demo
#Öffnen Sie Tools > BHT Simulator und stellen Sie eine Verbindung her.

.data
msg0: .asciiz "\n=== Sprungvorhersage ===\n"
msg1: .asciiz "Genommene und nicht genommene Sprünge werden ausgeführt...\n"
msg2: .asciiz "Fertig. Trefferrate im BHT-Simulator prüfen.\n"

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
  #Zweig A: 3 von 4 Malen genommen
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  #Zweig B: abwechselnd genommen/nicht genommen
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
