#Демонстрация пузырьковой сортировки
#Сортирует фиксированный массив и печатает отсортированные значения.
#Концепции: доступ к индексированным словам, вложенные циклы, сравнение знаков и замена на месте.
#План регистрации: $s0 = база массива, $s1 = длина, $t0/$t1 = индексы цикла.

.data
arr: .word 42, 7, 19, -3, 88, 0, 15, 15, 2, 100
n:   .word 10
sep: .asciiz " "
msg: .asciiz "Posle sortirovki: "

.text
main:
  la  $s0, arr
  lw  $s1, n

  li  $t0, 0              #я
outer:
  #После прохода i самые большие значения уже зафиксированы на правом краю.
  bge $t0, $s1, print
  li  $t1, 0              #дж
  subu $t2, $s1, $t0
  addiu $t2, $t2, -1
inner:
  bge $t1, $t2, next_i

  #Слово занимает четыре байта, поэтому arr[j] находится по основанию + j*4.
  sll $t3, $t1, 2
  addu $t4, $s0, $t3
  lw  $t5, 0($t4)
  lw  $t6, 4($t4)

  ble $t5, $t6, no_swap
  #Соседние значения не в порядке: поменяйте их местами в памяти.
  sw  $t6, 0($t4)
  sw  $t5, 4($t4)
no_swap:
  addiu $t1, $t1, 1
  j inner

next_i:
  addiu $t0, $t0, 1
  j outer

print:
  #Системный вызов 4 печатает метку перед поэлементным обходом.
  li $v0, 4
  la $a0, msg
  syscall

  li $t7, 0
print_loop:
  #Повторно используйте тот же расчет адреса для получения arr[index].
  bge $t7, $s1, end
  sll $t3, $t7, 2
  addu $t4, $s0, $t3
  lw  $a0, 0($t4)
  li  $v0, 1
  syscall

  li $v0, 4
  la $a0, sep
  syscall

  addiu $t7, $t7, 1
  j print_loop

end:
  li $v0, 11
  li $a0, '\n'
  syscall
  li $v0, 10
  syscall
