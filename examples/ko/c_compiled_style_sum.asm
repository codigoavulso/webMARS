#C 컴파일 스타일 함수 호출 데모
#스택의 공통 프롤로그/에필로그 및 지역 변수를 시뮬레이션합니다.

.data
msg0: .asciiz "sumSquares(3,7) gyeolgwa = "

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

#int sumSquares(int x, int y) {
#int sx = x*x;
#int sy = y*y;
#sx + sy를 반환합니다.
# }
sumSquares:
  addiu $sp, $sp, -24
  sw    $ra, 20($sp)
  sw    $fp, 16($sp)
  move  $fp, $sp

  sw    $a0, 0($fp)      #x 로컬
  sw    $a1, 4($fp)      #y 지역

  lw    $t0, 0($fp)
  mul   $t1, $t0, $t0
  sw    $t1, 8($fp)      #sx 로컬

  lw    $t2, 4($fp)
  mul   $t3, $t2, $t2
  sw    $t3, 12($fp)     #로컬

  addu  $v0, $t1, $t3

  lw    $fp, 16($sp)
  lw    $ra, 20($sp)
  addiu $sp, $sp, 24
  jr    $ra
