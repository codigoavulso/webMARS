#การสาธิตเชิงโต้ตอบของ Mars Bot
#เปิดเครื่องมือ > Mars Bot ก่อนเรียกใช้
#การควบคุมในอินพุต Run I/O:
#w = บน, d = ขวา, s = ลง, a = ซ้าย
#t = เส้นทางสลับ, x = หยุด, q = ออก

.data
intro0: .asciiz "\n=== Satit Mars Bot ===\n"
intro1: .asciiz "w/a/s/d khlueanthi, t poet/pit roi, x yut, q ok\n"
prompt: .asciiz "Khamsang> "
posX:   .asciiz "  X="
posY:   .asciiz " Y="
trailOn:.asciiz "Poet roi laeo\n"
trailOff:.asciiz "Pit roi laeo\n"
nl:     .asciiz "\n"

.text
main:
  #ที่อยู่ฐานสำหรับ Mars Bot MMIO: 0xFFFF8000
  lui $s0, 0xffff
  ori $s0, $s0, 0x8000

  li $s1, 1              #รัฐเส้นทาง
  sw $s1, 0x20($s0)      #ออกจากการติดตาม
  li $t0, 0
  sw $t0, 0x50($s0)      #ย้ายออกในตอนแรก

  li $v0, 4
  la $a0, intro0
  syscall
  li $v0, 4
  la $a0, intro1
  syscall

command_loop:
  li $v0, 4
  la $a0, prompt
  syscall

  li $v0, 12
  syscall
  move $t1, $v0

  #ถาม
  li $t2, 113
  beq $t1, $t2, quit

  #t (สลับเส้นทาง)
  li $t2, 116
  beq $t1, $t2, toggle_trail

  #x (หยุด)
  li $t2, 120
  beq $t1, $t2, stop_move

  #w (หัวข้อ 0)
  li $t2, 119
  beq $t1, $t2, go_up

  #ง (ประเภท 90)
  li $t2, 100
  beq $t1, $t2, go_right

  #s (ประเภท 180)
  li $t2, 115
  beq $t1, $t2, go_down

  #ก (ประเภท 270)
  li $t2, 97
  beq $t1, $t2, go_left

  j command_loop

go_up:
  li $t3, 0
  j set_heading

go_right:
  li $t3, 90
  j set_heading

go_down:
  li $t3, 180
  j set_heading

go_left:
  li $t3, 270

set_heading:
  sw $t3, 0x10($s0)
  li $t4, 1
  sw $t4, 0x50($s0)
  j print_position

stop_move:
  li $t4, 0
  sw $t4, 0x50($s0)
  j print_position

toggle_trail:
  xori $s1, $s1, 1
  sw $s1, 0x20($s0)
  beq $s1, $zero, trail_off_msg
  li $v0, 4
  la $a0, trailOn
  syscall
  j print_position

trail_off_msg:
  li $v0, 4
  la $a0, trailOff
  syscall

print_position:
  lw $t5, 0x30($s0)
  lw $t6, 0x40($s0)

  li $v0, 4
  la $a0, posX
  syscall
  li $v0, 1
  move $a0, $t5
  syscall

  li $v0, 4
  la $a0, posY
  syscall
  li $v0, 1
  move $a0, $t6
  syscall

  li $v0, 4
  la $a0, nl
  syscall

  j command_loop

quit:
  li $t4, 0
  sw $t4, 0x50($s0)
  li $v0, 10
  syscall
