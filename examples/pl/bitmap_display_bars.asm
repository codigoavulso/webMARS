#Demo wyświetlania bitmapy
#Otwórz Narzędzia > Wyświetlanie mapy bitowej
#Program ustawia jednostkę 1x1, wyświetlacz 64x64, podstawę 0x10010000.
#Rysuje ruchomy poziomy pasek ze zmieniającymi się kolorami.

.data
msg0: .asciiz "\n=== Pokaz ekranu bitmapowego ===\n"
msg1: .asciiz "W menu Narzedzia otwórz ekran bitmapowy i polacz z MIPS.\n"
msg2: .asciiz "Rysowanie ruchomych pasów kolorów pod adresem 0x10010000...\n"

.text
main:
  li $t0, 0xffff0020      #webMARS Mapa bitowa MMIO blok kontrolny
  li $t1, 0x57424d50      #„WBMP”
  sw $t1, 0($t0)
  li $t1, 1
  sw $t1, 4($t0)         #wersja protokołu
  sw $t1, 8($t0)         #cel: Wyświetlanie mapy bitowej
  li $t1, 64
  sw $t1, 12($t0)        #szerokość wyświetlacza
  sw $t1, 16($t0)        #wysokość wyświetlacza
  li $t1, 1
  sw $t1, 20($t0)        #szerokość jednostki
  sw $t1, 24($t0)        #wysokość jednostki
  li $t1, 0x10010000
  sw $t1, 28($t0)        #bufor ramki
  li $t1, 1
  sw $t1, 32($t0)        #zastosowanie atomowe

  li $v0, 4
  la $a0, msg0
  syscall
  li $v0, 4
  la $a0, msg1
  syscall
  li $v0, 4
  la $a0, msg2
  syscall

  lui $s0, 0x1001         #baza bufora ramki = 0x10010000
  li  $s1, 64             #szerokość
  li  $s2, 64             #wysokość
  li  $s3, 0              #indeks ramki

frame_loop:
  move $t0, $zero         #y = 0
row_loop:
  move $t1, $zero         #x = 0
col_loop:
  #adres = podstawa + ((y*64 + x) * 4)
  sll  $t2, $t0, 6        #y*64
  addu $t2, $t2, $t1      #y*64 + x
  sll  $t2, $t2, 2        # *4
  addu $t3, $s0, $t2

  #Kolor kompilacji 0x00RRGGBB
  #R = (x + ramka) i 255
  #G = (y*4) i 255
  #B = (x ^ y ^ klatka) i 255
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

  #śpij 30 ms
  li $v0, 32
  li $a0, 30
  syscall

  addiu $s3, $s3, 1
  j frame_loop
