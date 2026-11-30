#Dize yardımcı programları demosu: strlen + strcpy (manuel)
#Her iki rutin de sıfır sonlandırıcıya kadar bayt bayt yürür.
#Bunlar yaprak işlevleridir, dolayısıyla yığına $ra kaydetmelerine gerek yoktur.

.data
src: .asciiz "webMARS için MIPS assembly dili"
dst: .space 128
msg0: .asciiz "Uzunluk(src) = "
msg1: .asciiz "\nKopyalanan metin: "

.text
main:
  #jal dönüş adresini $ra içinde saklar; argümanlar/sonuçlar o32 kayıtlarını takip eder.
  la   $a0, src
  jal  my_strlen
  move $s0, $v0

  li $v0, 4
  la $a0, msg0
  syscall

  li $v0, 1
  move $a0, $s0
  syscall

  la   $a0, dst
  la   $a1, src
  jal  my_strcpy

  li $v0, 4
  la $a0, msg1
  syscall

  li $v0, 4
  la $a0, dst
  syscall

  li $v0, 11
  li $a0, '\n'
  syscall

  li $v0, 10
  syscall

#a0 = karakter* s; v0 = uzunluk
my_strlen:
  move $t0, $a0
  li   $v0, 0
len_loop:
  #lbu, tek bir karakter yüklenirken işaret uzantısından kaçınır.
  lbu  $t1, 0($t0)
  beq  $t1, $zero, len_end
  addiu $v0, $v0, 1
  addiu $t0, $t0, 1
  j len_loop
len_end:
  jr $ra

#a0 = dst, a1 = kaynak
my_strcpy:
  move $t0, $a0
  move $t1, $a1
cpy_loop:
  #Önce kopyalayın, sonra test edin: bu aynı zamanda sonlanan sıfır baytı da kopyalar.
  lbu  $t2, 0($t1)
  sb   $t2, 0($t0)
  beq  $t2, $zero, cpy_end
  addiu $t0, $t0, 1
  addiu $t1, $t1, 1
  j cpy_loop
cpy_end:
  jr $ra
