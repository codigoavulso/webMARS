#include <complex.h>

// نیازمند C99: حساب _Complex، کتابخانه complex.h، آرایه‌های VLA دوبعدی،
// پارامترهای VLA، نوع double روی COP1 و printf استاندارد ISO.
// از ثابت اعشاری شانزده‌شانزدهی برای عرض افقی استفاده می‌کند.
#define MAX_ITER 10

int escape_count(double complex c) {
  double complex z = 0.0;
  for (int i = 0; i < MAX_ITER; i++) {
    // عبارت z = z^2 + c را با عملگرهای بومی _Complex محاسبه می‌کند.
    z = z * z + c;
    double zr = creal(z);
    double zi = cimag(z);
    if (zr * zr + zi * zi > 4.0) return i;
  }
  return MAX_ITER;
}

// نیمه بالایی را محاسبه کرده و به صورت عمودی در VLA دوبعدی قرینه می‌کند.
void render_mandelbrot(int rows, int cols, int grid[rows][cols],
                       double min_re, double max_re, double max_im) {
  double dx = (max_re - min_re) / (double)(cols - 1);
  double dy = (2.0 * max_im) / (double)(rows - 1);
  int half = (rows + 1) / 2;
  for (int r = 0; r < half; r++) {
    double im = max_im - (double)r * dy;
    int mirror = rows - 1 - r;
    for (int c = 0; c < cols; c++) {
      double re = min_re + (double)c * dx;
      int val = escape_count(re + im * I);
      grid[r][c] = val;
      grid[mirror][c] = val;
    }
  }
}

// فرکتال ASCII را با طیف روشنایی چاپ می‌کند.
void print_fractal(int rows, int cols, int grid[rows][cols], const char *ramp) {
  for (int r = 0; r < rows; r++) {
    for (int c = 0; c < cols; c++) {
      int idx = (grid[r][c] * 9) / MAX_ITER;
      printf("%c", ramp[idx]);
    }
    printf("\n");
  }
}

int main(void) {
  int rows = 13;
  int cols = 37;
  int grid[rows][cols];
  double span_re = 0x1.6p+1;
  double min_re = -2.0;
  double max_re = min_re + span_re;
  double max_im = 1.15;
  const char *ramp = " .:-=+*#%@";

  printf("=== Mandelbrot Set (C99 _Complex + 2D VLA) ===\n");
  printf("grid=%dx%d | re=[%+.2f, %+.2f] | max_iter=%d\n",
         cols, rows, min_re, max_re, MAX_ITER);
  render_mandelbrot(rows, cols, grid, min_re, max_re, max_im);
  print_fractal(rows, cols, grid, ramp);
  printf("center escape count = %d/%d\n", grid[rows / 2][cols / 2], MAX_ITER);
  return 0;
}
