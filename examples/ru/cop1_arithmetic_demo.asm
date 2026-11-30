#COP1 арифметическая демонстрация.
#Охватывает двойную загрузку/сохранение, арифметику, сравнение, ветвление и
#преобразование в 32-битное целое число с использованием активного режима округления FCSR.

.data
.align 3   #двойные значения требуют восьмибайтового выравнивания
left:          .double 1.5
right:         .double 2.25
stored_sum:    .space 8
round_source:  .float 1.6
sum_label:     .asciiz "1.5 + 2.25 = "
compare_true:  .asciiz "1.5 men'se 2.25\n"
compare_false: .asciiz "Neozidannyj rezul'tat sravnenia\n"
round_label:   .asciiz "1.6 posle okruglenia v rezime FCSR po umolcaniu = "
newline:       .asciiz "\n"

.text
main:
  ldc1  $f0, left   #дубль занимает четную пару регистров
  ldc1  $f2, right
  add.d $f4, $f0, $f2   #арифметика выполняется в сопроцессоре, а не в CPU
  sdc1  $f4, stored_sum

  li    $v0, 4
  la    $a0, sum_label
  syscall
  mov.d $f12, $f4
  li    $v0, 3
  syscall
  li    $v0, 4
  la    $a0, newline
  syscall

  c.lt.d $f0, $f2   #сравнение пишет флаг, оно не разветвляется
  bc1t   comparison_ok   #это ветка, которая читает этот флаг
  nop
  la     $a0, compare_false
  b      print_comparison
  nop
comparison_ok:
  la     $a0, compare_true
print_comparison:
  li     $v0, 4
  syscall

  lwc1    $f6, round_source
  cvt.w.s $f8, $f6   #1.6 становится целым числом с использованием режима округления FCSR
  mfc1    $a0, $f8   #верните результат в CPU, чтобы распечатать его
  li      $v0, 4
  la      $a0, round_label
  syscall
  mfc1    $a0, $f8
  li      $v0, 1
  syscall
  li      $v0, 4
  la      $a0, newline
  syscall

  li $v0, 10
  syscall
