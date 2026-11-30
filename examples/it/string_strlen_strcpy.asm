#Demo delle utilità per le stringhe: strlen + strcpy (manuale)
#Entrambe le routine camminano byte per byte fino al terminatore zero.
#Sono funzioni foglia, quindi non è necessario salvare $ra nello stack.

.data
src: .asciiz "Assembly MIPS per webMARS"
dst: .space 128
msg0: .asciiz "Lunghezza(src) = "
msg1: .asciiz "\nTesto copiato: "

.text
main:
  #jal memorizza l'indirizzo del mittente in $ra; argomenti/risultati seguono i registri o32.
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

#a0 = carattere* s ; v0 = lunghezza
my_strlen:
  move $t0, $a0
  li   $v0, 0
len_loop:
  #lbu evita l'estensione del segno durante il caricamento di un singolo carattere.
  lbu  $t1, 0($t0)
  beq  $t1, $zero, len_end
  addiu $v0, $v0, 1
  addiu $t0, $t0, 1
  j len_loop
len_end:
  jr $ra

#a0 = dst, a1 = src
my_strcpy:
  move $t0, $a0
  move $t1, $a1
cpy_loop:
  #Prima copia, poi prova: copia anche il byte zero finale.
  lbu  $t2, 0($t1)
  sb   $t2, 0($t0)
  beq  $t2, $zero, cpy_end
  addiu $t0, $t0, 1
  addiu $t1, $t1, 1
  j cpy_loop
cpy_end:
  jr $ra
