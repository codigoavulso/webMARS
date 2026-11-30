#পুনরাবৃত্তিমূলক ফিবোনাচি ক্রম
#প্রথম N সংখ্যা প্রিন্ট করে।

.data
ask: .asciiz "phibonacci dharara katati pada? "
sep: .asciiz " "

.text
main:
  li $v0, 4
  la $a0, ask
  syscall

  li $v0, 5
  syscall
  move $t0, $v0          # N

  li $t1, 0              #ক
  li $t2, 1              #খ
  li $t3, 0              #i

fib_loop:
  bge  $t3, $t0, done

  li $v0, 1
  move $a0, $t1
  syscall

  li $v0, 4
  la $a0, sep
  syscall

  addu $t4, $t1, $t2
  move $t1, $t2
  move $t2, $t4

  addiu $t3, $t3, 1
  j fib_loop

done:
  li $v0, 11
  li $a0, '\n'
  syscall

  li $v0, 10
  syscall
