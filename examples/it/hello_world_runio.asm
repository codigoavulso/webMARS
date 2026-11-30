#Ciao mondo per l'I/O di esecuzione
#Stampa un messaggio semplice ed esce.
# Il messaggio appartiene a .data; le istruzioni che lo stampano appartengono a .text.

.data
#.asciiz memorizza i caratteri seguiti dal terminatore zero richiesto dalla syscall 4.
msg: .asciiz "Ciao, webMARS! La console di esecuzione funziona.\n"

.text
main:
  #Selezionare la stringa di stampa (4) in $v0 e passare l'indirizzo della stringa in $a0.
  li $v0, 4
  la $a0, msg
  syscall

  #Esci (10) arresta in modo pulito il programma simulato.
  li $v0, 10
  syscall
