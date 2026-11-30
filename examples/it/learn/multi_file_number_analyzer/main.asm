#Esempio multi-file: modulo principale
#Mantieni attivo questo file e premi Assembla.
#Le direttive .include riportate di seguito inseriscono gli altri due file.
#- parity.asm restituisce un messaggio che indica se il numero è pari o dispari
#- prime.asm restituisce 1 in $v0 quando il numero è primo
#
#Flusso:
#1. Chiedi un numero in [1.100], oppure 0 per uscire
#2. Stampa se il numero è pari o dispari
#3. Stampa se il numero è primo
#4. Ripeti

.data
#Questo modulo possiede stringhe rivolte all'utente; i moduli helper possiedono i propri dati/codici privati.
title:         .asciiz "\n=== Analisi dei numeri su più file ===\n"
hint:          .asciiz "Questo esempio assembla insieme tre file sorgente.\n"
prompt:        .asciiz "Inserisci un numero tra 1 e 100 (0 per uscire): "
invalid_msg:   .asciiz "Inserisci un valore tra 1 e 100.\n"
result_prefix: .asciiz "Il numero "
parity_prefix: .asciiz " è "
prime_yes_msg: .asciiz " ed è primo.\n"
prime_no_msg:  .asciiz " e non è primo.\n"
goodbye_msg:   .asciiz "Arrivederci!\n"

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
  #Syscall 5 restituisce il numero intero immesso in $v0.
  li $v0, 4
  la $a0, prompt
  syscall

  li $v0, 5
  syscall
  move $s0, $v0

  beq $s0, $zero, exit_program
  nop

  #Convalidare i limiti inferiore e superiore con confronti con segno.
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
  #o32 convenzione di chiamata: argomento in $a0, puntatore al risultato in $v0.
  move $a0, $s0
  syscall

  li $v0, 4
  la $a0, parity_prefix
  syscall

  #Il secondo modulo restituisce un valore booleano in $v0.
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

#Le inclusioni vengono risolte dai file di progetto durante l'assemblaggio.
.include "learn/multi_file_number_analyzer/parity.asm"
.include "learn/multi_file_number_analyzer/prime.asm"
