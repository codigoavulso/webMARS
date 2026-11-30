#Branch-heavy loop สำหรับการสาธิต BHT Simulator
#เปิดเครื่องมือ > BHT Simulator และเชื่อมต่อ

.data
msg0: .asciiz "\n=== Satit kan khatkan kan taek khaen ===\n"
msg1: .asciiz "Kamlang thotsop thang thi kradot lae mai kradot...\n"
msg2: .asciiz "Set laeo. Truat khwam maen yam nai BHT Simulator.\n"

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
  #สาขา A: นำมา 3 จาก 4 ครั้ง
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  #สาขา B: สลับรับ/ไม่รับ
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
