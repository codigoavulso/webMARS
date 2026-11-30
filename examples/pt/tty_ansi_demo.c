#use <tty>

void tty_frame(int left, int top, int width, int height) {   // desenha uma caixa com o conjunto de caracteres de linhas do terminal
  int col = 0;
  int row = 0;

  tty_box_on();   // troca o conjunto de caracteres: 'l' e 'q' passam a cantos e linhas
  tty_move(top, left);   // cada sequência ANSI viaja pelo transmissor MMIO
  tty_putc('l');
  col = 0;
  while (col < width - 2) {   // um caractere por iteração: o terminal não tem primitiva de preenchimento
    tty_putc('q');
    col++;
  }
  tty_putc('k');

  row = 0;
  while (row < height - 2) {
    tty_move(top + 1 + row, left);
    tty_putc('x');
    tty_move(top + 1 + row, left + width - 1);
    tty_putc('x');
    row++;
  }

  tty_move(top + height - 1, left);
  tty_putc('m');
  col = 0;
  while (col < width - 2) {
    tty_putc('q');
    col++;
  }
  tty_putc('j');
  tty_box_off();
}

int main(void) {
  // Abre a tool "TTY Device + ANSI Terminal" e liga-a ao MIPS.
  // Este exemplo desenha uma moldura textual com ANSI/DEC line drawing via MMIO.
  tty_reset();
  tty_clear();
  tty_set_bright_fg(6);
  tty_frame(2, 2, 44, 10);

  tty_move(4, 5);
  tty_puts("Demonstracao TTY + ANSI no webMARS");
  tty_style_reset();

  tty_move(6, 5);
  tty_puts("Prime uma tecla no terminal...");

  {
    char key = tty_getchar();
    tty_move(8, 5);
    tty_set_fg(2);
    tty_puts("Codigo da tecla: ");
    tty_putint((int)key);
    tty_style_reset();
  }

  tty_move(12, 2);
  tty_puts("Move o cursor, limpa o ecra e desenha cores e molduras com ANSI.");
  tty_move(25, 1);
  return 0;
}
