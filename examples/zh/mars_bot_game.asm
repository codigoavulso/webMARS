#火星机器人互动演示
#运行前打开“工具”>“Mars Bot”。
#运行 I/O 输入中的控制：
#w = 上、d = 右、s = 下、a = 左
#t = 切换轨迹，x = 停止，q = 退出

.data
intro0: .asciiz "\n=== Mars Bot yan shi ===\n"
intro1: .asciiz "w/a/s/d yi dong, t qie huan gui ji, x ting zhi, q tui chu\n"
prompt: .asciiz "ming ling> "
posX:   .asciiz "  X="
posY:   .asciiz " Y="
trailOn:.asciiz "gui ji yi kai qi\n"
trailOff:.asciiz "gui ji yi guan bi\n"
nl:     .asciiz "\n"

.text
main:
  #Mars Bot MMIO 的基地地址：0xFFFF8000
  lui $s0, 0xffff
  ori $s0, $s0, 0x8000

  li $s1, 1              #踪迹状态
  sw $s1, 0x20($s0)      #留下踪迹
  li $t0, 0
  sw $t0, 0x50($s0)      #最初离开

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

  #q
  li $t2, 113
  beq $t1, $t2, quit

  #t（切换轨迹）
  li $t2, 116
  beq $t1, $t2, toggle_trail

  #x（停止）
  li $t2, 120
  beq $t1, $t2, stop_move

  #w（标题 0）
  li $t2, 119
  beq $t1, $t2, go_up

  #d（标题90）
  li $t2, 100
  beq $t1, $t2, go_right

  #s（品目180）
  li $t2, 115
  beq $t1, $t2, go_down

  #一（品目270）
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
