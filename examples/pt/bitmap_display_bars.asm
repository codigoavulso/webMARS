# Demo do Bitmap Display
# Abra Ferramentas > Bitmap Display
# O programa configura Unidade 1x1, Ecra 64x64 e Base 0x10010000.
# Desenha uma barra horizontal em movimento com cores variaveis.

.data
msg0: .asciiz "\n=== Demonstração do Bitmap Display ===\n"
msg1: .asciiz "Abre o Bitmap Display em Ferramentas e liga-o ao MIPS.\n"
msg2: .asciiz "A desenhar barras de cor animadas em 0x10010000...\n"

.text
main:
  li $t0, 0xffff0020      # bloco de controlo Bitmap MMIO do webMARS
  li $t1, 0x57424d50      # "WBMP"
  sw $t1, 0($t0)
  li $t1, 1
  sw $t1, 4($t0)         # versao do protocolo
  sw $t1, 8($t0)         # destino: Bitmap Display
  li $t1, 64
  sw $t1, 12($t0)        # largura do ecra
  sw $t1, 16($t0)        # altura do ecra
  li $t1, 1
  sw $t1, 20($t0)        # largura da unidade
  sw $t1, 24($t0)        # altura da unidade
  li $t1, 0x10010000
  sw $t1, 28($t0)        # framebuffer
  li $t1, 1
  sw $t1, 32($t0)        # aplicacao atomica

  li $v0, 4
  la $a0, msg0
  syscall
  li $v0, 4
  la $a0, msg1
  syscall
  li $v0, 4
  la $a0, msg2
  syscall

  lui $s0, 0x1001         # base do frame buffer = 0x10010000
  li  $s1, 64             # largura
  li  $s2, 64             # altura
  li  $s3, 0              # indice do frame

frame_loop:
  move $t0, $zero         # y = 0
row_loop:
  move $t1, $zero         # x = 0
col_loop:
  # endereco = base + ((y*64 + x) * 4)
  sll  $t2, $t0, 6        # y*64
  addu $t2, $t2, $t1      # y*64 + x
  sll  $t2, $t2, 2        # *4
  addu $t3, $s0, $t2

  # construir cor 0x00RRGGBB
  # R = (x + frame) & 255
  # G = (y*4) & 255
  # B = (x ^ y ^ frame) & 255
  addu $t4, $t1, $s3
  andi $t4, $t4, 0xff

  sll  $t5, $t0, 2
  andi $t5, $t5, 0xff

  xor  $t6, $t1, $t0
  xor  $t6, $t6, $s3
  andi $t6, $t6, 0xff

  sll  $t4, $t4, 16
  sll  $t5, $t5, 8
  or   $t7, $t4, $t5
  or   $t7, $t7, $t6

  sw   $t7, 0($t3)

  addiu $t1, $t1, 1
  blt   $t1, $s1, col_loop

  addiu $t0, $t0, 1
  blt   $t0, $s2, row_loop

  # esperar 30 ms
  li $v0, 32
  li $a0, 30
  syscall

  addiu $s3, $s3, 1
  j frame_loop
