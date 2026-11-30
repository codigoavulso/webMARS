#Многофайловый пример: основной модуль
#Оставьте этот файл активным и нажмите «Собрать».
#Директивы .include, приведенные ниже, подключают два других файла.
#- parity.asm возвращает сообщение о том, является ли число четным или нечетным
#- prime.asm возвращает 1 в $v0, когда число простое
#
#Поток:
#1. Для выхода запросите число из [1100] или 0.
#2. Выведите, является ли число четным или нечетным.
#3. Выведите, является ли число простым.
#4. Повторите

.data
#Этот модуль владеет строками, доступными пользователю; Вспомогательные модули владеют своими личными данными/кодом.
title:         .asciiz "\n=== Analiz cisel v neskol'kih fajlah ===\n"
hint:          .asciiz "V etom primere tri fajla assembliruutsa vmeste.\n"
prompt:        .asciiz "Vvedite cislo ot 1 do 100 (0 dla vyhoda): "
invalid_msg:   .asciiz "Vvedite znacenie ot 1 do 100.\n"
result_prefix: .asciiz "Cislo "
parity_prefix: .asciiz " - "
prime_yes_msg: .asciiz " i prostoe.\n"
prime_no_msg:  .asciiz " i ne avlaetsa prostym.\n"
goodbye_msg:   .asciiz "Do svidania!\n"

.text
.globl main
main:
  li $v0, 4
  la $a0, title
  syscall

  li $v0, 4
  la $a0, hint
  syscall

input_loop:
  #Системный вызов 5 возвращает введенное целое число в $v0.
  li $v0, 4
  la $a0, prompt
  syscall

  li $v0, 5
  syscall
  move $s0, $v0

  beq $s0, $zero, exit_program
  nop

  #Подтвердите нижнюю и верхнюю границы с помощью знакового сравнения.
  slti $t0, $s0, 1
  bne $t0, $zero, invalid_input
  nop

  slti $t0, $s0, 101
  beq $t0, $zero, invalid_input
  nop

  li $v0, 4
  la $a0, result_prefix
  syscall

  li $v0, 1
  #Соглашение о вызове o32: аргумент в $a0, указатель результата в $v0.
  move $a0, $s0
  syscall

  li $v0, 4
  la $a0, parity_prefix
  syscall

  #Второй модуль возвращает логическое значение в формате $v0.
  move $a0, $s0
  jal get_parity_message
  nop

  move $s1, $v0
  li $v0, 4
  move $a0, $s1
  syscall

  move $a0, $s0
  jal is_prime
  nop

  bne $v0, $zero, print_prime_yes
  nop

  li $v0, 4
  la $a0, prime_no_msg
  syscall
  j input_loop
  nop

print_prime_yes:
  li $v0, 4
  la $a0, prime_yes_msg
  syscall
  j input_loop
  nop

invalid_input:
  li $v0, 4
  la $a0, invalid_msg
  syscall
  j input_loop
  nop

exit_program:
  li $v0, 4
  la $a0, goodbye_msg
  syscall

  li $v0, 10
  syscall

#Включения разрешаются из файлов проекта во время сборки.
.include "learn/multi_file_number_analyzer/parity.asm"
.include "learn/multi_file_number_analyzer/prime.asm"
