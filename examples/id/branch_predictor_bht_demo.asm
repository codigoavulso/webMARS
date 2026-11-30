#Loop cabang-berat untuk demo simulator BHT
#Buka Alat > BHT Simulator dan sambungkan.

.data
msg0: .asciiz "\n=== Demo prediksi cabang ===\n"
msg1: .asciiz "Menjalankan cabang yang diambil dan tidak diambil...\n"
msg2: .asciiz "Selesai. Periksa akurasi di simulator BHT.\n"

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
  #cabang A: diambil 3 dari 4 kali
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  #cabang B: bergantian diambil/tidak diambil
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
