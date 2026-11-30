#Vòng lặp nặng nhánh cho BHT Bản trình diễn trình mô phỏng
#Mở Công cụ > BHT Trình mô phỏng và kết nối.

.data
msg0: .asciiz "\n=== Minh hoa du doán re nhánh ===\n"
msg1: .asciiz "Dang chay các nhánh duoc chon và không duoc chon...\n"
msg2: .asciiz "Xong. Xem do chính xác trong bo mô phong BHT.\n"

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
  #nhánh A: lấy 3 trên 4 lần
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  #nhánh B: lấy/không lấy xen kẽ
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
