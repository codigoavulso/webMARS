#COP1 نسخه نمایشی حسابی.
#بارهای مضاعف / ذخیره، محاسبات، مقایسه، انشعاب و
#تبدیل به یک عدد صحیح 32 بیتی با استفاده از حالت گرد کردن فعال FCSR.

.data
.align 3   #دوبل ها به تراز هشت بایتی نیاز دارند
left:          .double 1.5
right:         .double 2.25
stored_sum:    .space 8
round_source:  .float 1.6
sum_label:     .asciiz "1.5 + 2.25 = "
compare_true:  .asciiz "1.5 az 2.25 kuchaktar ast\n"
compare_false: .asciiz "Natijeye gheire montazere dar moghayese\n"
round_label:   .asciiz "Gerd kardane 1.6 dar halate pishfarze FCSR = "
newline:       .asciiz "\n"

.text
main:
  ldc1  $f0, left   #یک دوتایی یک جفت رجیستر زوج را اشغال می کند
  ldc1  $f2, right
  add.d $f4, $f0, $f2   #محاسبات در پردازنده مشترک اجرا می شود، نه در CPU
  sdc1  $f4, stored_sum

  li    $v0, 4
  la    $a0, sum_label
  syscall
  mov.d $f12, $f4
  li    $v0, 3
  syscall
  li    $v0, 4
  la    $a0, newline
  syscall

  c.lt.d $f0, $f2   #مقایسه یک پرچم می نویسد، شاخه نمی شود
  bc1t   comparison_ok   #این شاخه ای است که آن پرچم را می خواند
  nop
  la     $a0, compare_false
  b      print_comparison
  nop
comparison_ok:
  la     $a0, compare_true
print_comparison:
  li     $v0, 4
  syscall

  lwc1    $f6, round_source
  cvt.w.s $f8, $f6   #1.6 با استفاده از حالت گرد کردن FCSR به یک عدد صحیح تبدیل می شود
  mfc1    $a0, $f8   #نتیجه را برای چاپ به CPU برگردانید
  li      $v0, 4
  la      $a0, round_label
  syscall
  mfc1    $a0, $f8
  li      $v0, 1
  syscall
  li      $v0, 4
  la      $a0, newline
  syscall

  li $v0, 10
  syscall
