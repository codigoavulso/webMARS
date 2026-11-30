#การสาธิตการเรียกฟังก์ชันสไตล์ที่คอมไพล์ด้วย C
#จำลองอารัมภบท/บทส่งท้ายทั่วไปและตัวแปรท้องถิ่นบนสแต็ก

.data
msg0: .asciiz "Phon khong sumSquares(3,7) = "

.text
main:
  li   $a0, 3
  li   $a1, 7
  jal  sumSquares

  move $s0, $v0

  li $v0, 4
  la $a0, msg0
  syscall

  li $v0, 1
  move $a0, $s0
  syscall

  li $v0, 11
  li $a0, '\n'
  syscall

  li $v0, 10
  syscall

#int sumSquares (int x, int y) {
#int sx = x*x;
#int sy = y*y;
#กลับ sx + sy;
# }
sumSquares:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $fp, 16($sp)
  move  $fp, $sp

  sw    $a0, 0($fp)      #x ท้องถิ่น
  sw    $a1, 4($fp)      #คุณเป็นคนท้องถิ่น

  lw    $t0, 0($fp)
  mul   $t1, $t0, $t0
  sw    $t1, 8($fp)      #sx ท้องถิ่น

  lw    $t2, 4($fp)
  mul   $t3, $t2, $t2
  sw    $t3, 12($fp)     #ท้องถิ่น

  addu  $v0, $t1, $t3

  lw    $fp, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
