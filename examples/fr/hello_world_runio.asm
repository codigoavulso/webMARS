#Bonjour tout le monde pour exécuter les E/S
#Imprime un message simple et quitte.
# Le message appartient à .data ; les instructions qui l'impriment appartiennent à .text.

.data
#.asciiz stocke les caractères suivis du terminateur zéro requis par l'appel système 4.
msg: .asciiz "Bonjour, webMARS ! La console d'exécution fonctionne.\n"

.text
main:
  #Sélectionnez la chaîne d'impression (4) dans $v0 et transmettez l'adresse de la chaîne dans $a0.
  li $v0, 4
  la $a0, msg
  syscall

  #La sortie (10) arrête proprement le programme simulé.
  li $v0, 10
  syscall
