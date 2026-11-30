# Prueba de coma flotante para la herramienta Floating Point Representation
# Escribe patrones IEEE-754 en $f12 y los imprime como valores float.

.data
title:  .asciiz "\n=== Demostración de coma flotante ===\n"
label:  .asciiz "Valor en $f12 = "
nl:     .asciiz "\n"
values: .word 0x00000000, 0x3f800000, 0x40490fdb, 0xbf800000, 0x41200000, 0xc1200000   # patrones de bits IEEE 754 en bruto, no números decimales

.text
main:
  li $v0, 4
  la $a0, title
  syscall

  la $t0, values
  li $t1, 6

fp_loop:
  beq $t1, $zero, done

  lw $t2, 0($t0)   # leer el patrón de 32 bits como entero
  mtc1 $t2, $f12   # mover los mismos bits a la FPU: no hay conversión

  li $v0, 4
  la $a0, label
  syscall

  li $v0, 2   # la syscall 2 imprime $f12 leído como float
  syscall

  li $v0, 4
  la $a0, nl
  syscall

  addiu $t0, $t0, 4   # palabra siguiente: cada patrón ocupa cuatro bytes
  addiu $t1, $t1, -1
  j fp_loop

done:
  li $v0, 10
  syscall
