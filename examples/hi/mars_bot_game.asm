#मार्स बॉट इंटरैक्टिव डेमो
#चलाने से पहले टूल्स > मार्स बॉट खोलें।
#रन I/O इनपुट में नियंत्रण:
#डब्ल्यू = ऊपर, डी = दाएं, एस = नीचे, ए = बाएं
#टी = टॉगल ट्रेल, एक्स = रुकें, क्यू = छोड़ें

.data
intro0: .asciiz "\n=== Mars Bot ka udaharana ===\n"
intro1: .asciiz "w/a/s/d calem, t patha badalem, x rukem, q bahara ja'em\n"
prompt: .asciiz "adesa> "
posX:   .asciiz "  X="
posY:   .asciiz " Y="
trailOn:.asciiz "patha calu\n"
trailOff:.asciiz "patha banda\n"
nl:     .asciiz "\n"

.text
main:
  #मंगल बॉट के लिए आधार MMIO पते: 0xFFFF8000
  lui $s0, 0xffff
  ori $s0, $s0, 0x8000

  li $s1, 1              #पथ स्थिति
  sw $s1, 0x20($s0)      #ट्रैक चालू छोड़ें
  li $t0, 0
  sw $t0, 0x50($s0)      #शुरू में हट जाओ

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

  #प्र
  li $t2, 113
  beq $t1, $t2, quit

  #टी (टॉगल ट्रेल)
  li $t2, 116
  beq $t1, $t2, toggle_trail

  #एक्स (रोकें)
  li $t2, 120
  beq $t1, $t2, stop_move

  #डब्ल्यू (शीर्षक 0)
  li $t2, 119
  beq $t1, $t2, go_up

  #घ (शीर्षक 90)
  li $t2, 100
  beq $t1, $t2, go_right

  #s (शीर्षक 180)
  li $t2, 115
  beq $t1, $t2, go_down

  #ए (शीर्ष 270)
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
