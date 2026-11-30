#BHT सिम्युलेटर डेमो के लिए शाखा-भारी लूप
#टूल्स > BHT सिम्युलेटर खोलें और कनेक्ट करें।

.data
msg0: .asciiz "\n=== sakha purvanumana ka udaharana ===\n"
msg1: .asciiz "li ga'i aura na li ga'i sakha'em cala rahi haim...\n"
msg2: .asciiz "pura hu'a. BHT simyuletara mem satikata dekhem.\n"

.text
main:
  li $v0, 4
  la $a0, msg0
  syscall
  li $v0, 4
  la $a0, msg1
  syscall

  li $t0, 0
  li $t1, 2000
  li $s0, 0

branch_loop:
  #शाखा ए: 4 में से 3 बार लिया गया
  andi $t2, $t0, 3
  bne  $t2, $zero, taken_a
  addiu $s0, $s0, 1
  j after_a
taken_a:
  addiu $s0, $s0, 2
after_a:

  #शाखा बी: बारी-बारी से लिया/नहीं लिया गया
  andi $t3, $t0, 1
  beq  $t3, $zero, taken_b
  addiu $s0, $s0, 3
  j after_b
taken_b:
  addiu $s0, $s0, 4
after_b:

  addiu $t0, $t0, 1
  blt  $t0, $t1, branch_loop

  li $v0, 4
  la $a0, msg2
  syscall

  li $v0, 10
  syscall
