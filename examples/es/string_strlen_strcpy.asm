# Demo de utilidades de cadenas: strlen + strcpy (manual)
# Ambas rutinas avanzan byte a byte hasta encontrar el terminador cero.
# Son funciones leaf y no necesitan guardar $ra en la pila.

.data
src: .asciiz "Ensamblador MIPS para webMARS"
dst: .space 128
msg0: .asciiz "Longitud(src) = "
msg1: .asciiz "\nTexto copiado: "

.text
main:
  # jal guarda el retorno en $ra; argumentos/resultados siguen la ABI o32.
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

# a0 = char* s ; v0 = longitud
my_strlen:
  move $t0, $a0
  li   $v0, 0
len_loop:
  # lbu evita extensión de signo al cargar un carácter individual.
  lbu  $t1, 0($t0)
  beq  $t1, $zero, len_end
  addiu $v0, $v0, 1
  addiu $t0, $t0, 1
  j len_loop
len_end:
  jr $ra

# a0 = dst, a1 = src
my_strcpy:
  move $t0, $a0
  move $t1, $a1
cpy_loop:
  # Copiar antes de comprobar permite copiar también el cero terminador.
  lbu  $t2, 0($t1)
  sb   $t2, 0($t0)
  beq  $t2, $zero, cpy_end
  addiu $t0, $t0, 1
  addiu $t1, $t1, 1
  j cpy_loop
cpy_end:
  jr $ra
