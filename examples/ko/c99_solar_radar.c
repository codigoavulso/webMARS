#include <math.h>
#include <stddef.h>
#include <fenv.h>
#include <setjmp.h>

// C99 필요: math.h, COP1 double, 16진 부동소수점 상수,
// offsetof, fenv.h, setjmp/longjmp, VLA 매개변수, ISO printf.
// 원주율을 정확한 IEEE-754 16진 부동소수점 리터럴로 작성.
#define PI 0x1.921fb54442d18p+1

struct Body {
  const char *name;
  char symbol;
  double radius_au;
  double speed_rad;
};

jmp_buf abort_env;

// 추진력이 연료 예산을 초과하면 비지역 복구를 수행합니다.
void check_burn(double delta_v, double fuel_limit) {
  if (delta_v > fuel_limit) {
    feraiseexcept(FE_OVERFLOW);
    longjmp(abort_env, 7);
  }
}

// 2차원 VLA 성도에 행성 위치를 표시합니다.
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
  // 십자 좌표축과 원점의 태양을 그립니다.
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

  // 탐사선 점화가 과도할 때 비지역 점프 복구를 테스트합니다.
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
