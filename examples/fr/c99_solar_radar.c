#include <math.h>
#include <stddef.h>
#include <fenv.h>
#include <setjmp.h>

// Requiert C99 : math.h, double COP1, constantes float hexadécimales,
// offsetof, fenv.h, setjmp/longjmp, paramètres VLA et printf ISO.
// Pi écrit comme littéral flottant hexadécimal IEEE-754 exact.
#define PI 0x1.921fb54442d18p+1

struct Body {
  const char *name;
  char symbol;
  double radius_au;
  double speed_rad;
};

jmp_buf abort_env;

// Illustre la reprise non locale si une poussée dépasse le carburant.
void check_burn(double delta_v, double fuel_limit) {
  if (delta_v > fuel_limit) {
    feraiseexcept(FE_OVERFLOW);
    longjmp(abort_env, 7);
  }
}

// Place les planètes sur une carte céleste VLA 2D.
void plot_radar(int h, int w, char sky[h][w], int x, int y, char sym) {
  if (y >= 0 && y < h && x >= 0 && x < w) {
    sky[y][x] = sym;
  }
}

void print_sky(int h, int w, char sky[h][w]) {
  printf("+");
  for (int x = 0; x < w; x++) printf("-");
  printf("+\n");
  for (int y = 0; y < h; y++) {
    printf("|");
    for (int x = 0; x < w; x++) printf("%c", sky[y][x]);
    printf("|\n");
  }
  printf("+");
  for (int x = 0; x < w; x++) printf("-");
  printf("+\n");
}

int main(void) {
  struct Body planets[4] = {
    { "Mercury", 'm', 0.39, 4.15 },
    { "Venus",   'v', 0.72, 1.62 },
    { "Earth",   'E', 1.00, 1.00 },
    { "Mars",    'M', 1.52, 0.53 }
  };

  int h = 15;
  int w = 39;
  char sky[h][w];
  for (int y = 0; y < h; y++) {
    for (int x = 0; x < w; x++) sky[y][x] = ' ';
  }

  int cx = w / 2;
  int cy = h / 2;
  // Trace les axes en croix et le Soleil à l'origine.
  for (int x = 0; x < w; x++) sky[cy][x] = '-';
  for (int y = 0; y < h; y++) sky[y][cx] = '|';
  sky[cy][cx] = 'S';

  double day = 75.0;
  double t = (2.0 * PI * day) / 365.25;
  long long mission_sec = 75LL * 86400LL;

  printf("=== Inner Solar System Radar (C99) ===\n");
  printf("T+%lld s | day=%.0f | offsetof(radius)=%d\n",
         mission_sec, day, (int)offsetof(struct Body, radius_au));
  printf("%-8s %3s %8s %8s %8s\n", "BODY", "SYM", "X (AU)", "Y (AU)", "DIST");

  for (int i = 0; i < 4; i++) {
    double angle = planets[i].speed_rad * t;
    double px = planets[i].radius_au * cos(angle);
    double py = planets[i].radius_au * sin(angle);
    double dist = sqrt(px * px + py * py);
    int gx = cx + (int)(px * 10.5);
    int gy = cy - (int)(py * 4.2);
    plot_radar(h, w, sky, gx, gy, planets[i].symbol);
    printf("%-8s %3c %+8.2f %+8.2f %8.2f\n",
           planets[i].name, planets[i].symbol, px, py, dist);
  }

  // Teste le saut non local lorsqu'une poussée de sonde est trop forte.
  feclearexcept(FE_ALL_EXCEPT);
  fesetround(FE_TONEAREST);
  int status = setjmp(abort_env);
  if (status == 0) {
    check_burn(4.2, 3.0);
    printf("burn ok\n");
  } else {
    int flags = fetestexcept(FE_OVERFLOW);
    printf("slingshot abort caught: code=%d fenv=%#x\n", status, flags);
  }

  print_sky(h, w, sky);
  return 0;
}
