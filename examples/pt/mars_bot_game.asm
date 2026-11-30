# Demo interativa do Mars Bot
# Abra Ferramentas > Mars Bot antes de executar.
# Controlos no input de Run I/O:
#   w = cima, d = direita, s = baixo, a = esquerda
#   t = alternar trilho, x = parar, q = sair

.data
intro0: .asciiz "\n=== Demonstração do Mars Bot ===\n"
intro1: .asciiz "w/a/s/d mover, t alternar rasto, x parar, q sair\n"
prompt: .asciiz "Comando> "
posX:   .asciiz "  X="
posY:   .asciiz " Y="
trailOn:.asciiz "Rasto ligado\n"
trailOff:.asciiz "Rasto desligado\n"
nl:     .asciiz "\n"

.text
main:
  # Base dos enderecos MMIO do Mars Bot: 0xFFFF8000
  lui $s0, 0xffff
  ori $s0, $s0, 0x8000

  li $s1, 1              # estado do trilho
  sw $s1, 0x20($s0)      # deixar trilho ligado
  li $t0, 0
  sw $t0, 0x50($s0)      # movimento desligado inicialmente

  li $v0, 4
  la $a0, intro0
  syscall
  li $v0, 4
  la $a0, intro1
  syscall

command_loop:
  li $v0, 4
  la $a0, prompt
  syscall

  li $v0, 12
  syscall
  move $t1, $v0

  # q
  li $t2, 113
  beq $t1, $t2, quit

  # t (alternar trilho)
  li $t2, 116
  beq $t1, $t2, toggle_trail

  # x (parar)
  li $t2, 120
  beq $t1, $t2, stop_move

  # w (direcao 0)
  li $t2, 119
  beq $t1, $t2, go_up

  # d (direcao 90)
  li $t2, 100
  beq $t1, $t2, go_right

  # s (direcao 180)
  li $t2, 115
  beq $t1, $t2, go_down

  # a (direcao 270)
  li $t2, 97
  beq $t1, $t2, go_left

  j command_loop

go_up:
  li $t3, 0
  j set_heading

go_right:
  li $t3, 90
  j set_heading

go_down:
  li $t3, 180
  j set_heading

go_left:
  li $t3, 270

set_heading:
  sw $t3, 0x10($s0)
  li $t4, 1
  sw $t4, 0x50($s0)
  j print_position

stop_move:
  li $t4, 0
  sw $t4, 0x50($s0)
  j print_position

toggle_trail:
  xori $s1, $s1, 1
  sw $s1, 0x20($s0)
  beq $s1, $zero, trail_off_msg
  li $v0, 4
  la $a0, trailOn
  syscall
  j print_position

trail_off_msg:
  li $v0, 4
  la $a0, trailOff
  syscall

print_position:
  lw $t5, 0x30($s0)
  lw $t6, 0x40($s0)

  li $v0, 4
  la $a0, posX
  syscall
  li $v0, 1
  move $a0, $t5
  syscall

  li $v0, 4
  la $a0, posY
  syscall
  li $v0, 1
  move $a0, $t6
  syscall

  li $v0, 4
  la $a0, nl
  syscall

  j command_loop

quit:
  li $t4, 0
  sw $t4, 0x50($s0)
  li $v0, 10
  syscall
