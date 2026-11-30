#COP1 démo arithmétique.
#Couvre les doubles chargements/stockages, l'arithmétique, la comparaison, le branchement et
#conversion en un entier de 32 bits à l'aide du mode d'arrondi actif FCSR.

.data
.align 3   #les doubles ont besoin d'un alignement sur huit octets
left:          .double 1.5
right:         .double 2.25
stored_sum:    .space 8
round_source:  .float 1.6
sum_label:     .asciiz "1.5 + 2.25 = "
compare_true:  .asciiz "1.5 est inférieur à 2.25\n"
compare_false: .asciiz "Résultat de comparaison inattendu\n"
round_label:   .asciiz "1.6 arrondi selon le mode FCSR par défaut = "
newline:       .asciiz "\n"

.text
main:
  ldc1  $f0, left   #un double occupe une paire de registre paire
  ldc1  $f2, right
  add.d $f4, $f0, $f2   #l'arithmétique s'exécute dans le coprocesseur, pas dans le CPU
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

  c.lt.d $f0, $f2   #la comparaison écrit un drapeau, elle ne branche pas
  bc1t   comparison_ok   #c'est la branche qui lit ce drapeau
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
  cvt.w.s $f8, $f6   #1,6 devient un entier en utilisant le mode d'arrondi FCSR
  mfc1    $a0, $f8   #ramener le résultat au CPU pour l'imprimer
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
