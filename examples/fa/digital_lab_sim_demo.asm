#تست سیم کارت دیجیتال آزمایشگاه
#نقشه برداری ابزار (با پیش فرض MMIO پایه 0xFFFF0000):
#نمایش رقم سمت راست: 0xFFFF0010
#نمایش رقم سمت چپ: 0xFFFF0011
#ctrl صفحه کلید: 0xFFFF0012
#کد خروجی صفحه کلید: 0xFFFF0014
#
#روی کلیدهای صفحه کلید Digital Lab Sim کلیک کنید.
#برنامه کد اسکن را رمزگشایی می کند و مقدار کلید فشرده شده (0..f) را نمایش می دهد.

.data
msg0:   .asciiz "\n=== Namayeshe Digital Lab Sim ===\n"
msg1:   .asciiz "Az Tools, Digital Lab Sim ra baz konid va kelidhaye safhe ra bezanid.\n"
msg2:   .asciiz "Meghdare kelid (0..f) dar namayeshgare haftghesmati dide mishavad.\n"
segmap: .byte 0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,0x7f,0x6f,0x77,0x7c,0x39,0x5e,0x79,0x71

.text
main:
  li $v0, 4
  la $a0, msg0
  syscall
  li $v0, 4
  la $a0, msg1
  syscall
  li $v0, 4
  la $a0, msg2
  syscall

  lui $t0, 0xffff
  li $t1, 0x0f
  sb $t1, 0x12($t0)      #تمام ردیف ها را اسکن کنید

  sb $zero, 0x11($t0)    #رقم چپ خالی
  move $s1, $zero        #آخرین کد اسکن پردازش شده

wait_key:
  lbu $t2, 0x14($t0)     #کد اسکن صفحه کلید (col<<4 | ردیف)
  beq $t2, $zero, key_idle
  nop
  bne $t2, $s1, key_ready
  nop
key_idle:
  move $s1, $t2
  li  $v0, 32            #تعاونی 4 میلی ثانیه صبر کنید
  li  $a0, 4
  syscall
  b   wait_key
  nop

key_ready:
  move $s1, $t2
  #بیت ردیف (نیبل کم) و بیت ستون (نیبل بالا)
  andi $t3, $t2, 0x0f    #rowBit: 1،2،4،8
  srl  $t4, $t2, 4       #colBit: 1،2،4،8

  #فهرست ردیف = log2 (rowBit)
  li $t5, 0
row_idx_loop:
  li $t6, 1
  beq $t3, $t6, row_idx_done
  srl $t3, $t3, 1
  addiu $t5, $t5, 1
  j row_idx_loop
row_idx_done:

  #col index = log2 (colBit)
  li $t6, 0
col_idx_loop:
  li $t7, 1
  beq $t4, $t7, col_idx_done
  srl $t4, $t4, 1
  addiu $t6, $t6, 1
  j col_idx_loop
col_idx_done:

  #نوک کلید = سطر*4 + col (مقادیر 0..15)
  sll $t5, $t5, 2
  addu $a0, $t5, $t6

  jal nibble_to_7seg
  sb $v0, 0x10($t0)      #نمایش کلید فشار داده شده روی رقم سمت راست

  j wait_key

#a0: نیبل 0..15
#v0: الگوی هفت بخش
nibble_to_7seg:
  la $t5, segmap
  addu $t5, $t5, $a0
  lbu $v0, 0($t5)
  jr $ra
