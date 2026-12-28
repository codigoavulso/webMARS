#include <stddef.h>
#use <util>

int EXIT_SUCCESS = 0;
int EXIT_FAILURE = 1;

int _stdlib_block_header_bytes = 12;
int _stdlib_min_payload_bytes = 4;
int* _stdlib_heap_head = NULL;
int* _stdlib_heap_tail = NULL;

size_t _stdlib_align_size(size_t size) {
  if (size <= 0) return 4;
  int remainder = size & 3;
  if (remainder == 0) return size;
  return size + (4 - remainder);
}

int* _stdlib_block_next(int* header) {
  return (int*)header[2];
}

void _stdlib_set_block_next(int* header, int* next) {
  header[2] = (int)next;
}

bool _stdlib_block_is_free(int* header) {
  return header != NULL && header[1] != 0;
}

size_t _stdlib_block_payload_size(int* header) {
  return (size_t)header[0];
}

char* _stdlib_block_data(int* header) {
  return (char*)(header + 3);
}

bool _stdlib_blocks_adjacent(int* left, int* right) {
  if (left == NULL || right == NULL) return false;
  return (_stdlib_block_data(left) + left[0]) == (char*)right;
}

void _stdlib_try_split(int* header, size_t size) {
  size_t available = _stdlib_block_payload_size(header);
  int splitThreshold = size + _stdlib_block_header_bytes + _stdlib_min_payload_bytes;
  if (available < splitThreshold) return;

  int* next = _stdlib_block_next(header);
  int* split = (int*)(_stdlib_block_data(header) + size);
  split[0] = available - size - _stdlib_block_header_bytes;
  split[1] = 1;
  _stdlib_set_block_next(split, next);

  header[0] = size;
  _stdlib_set_block_next(header, split);
  if (_stdlib_heap_tail == header) _stdlib_heap_tail = split;
}

void _stdlib_try_coalesce(int* header) {
  int* next = _stdlib_block_next(header);
  while (_stdlib_block_is_free(header)
      && next != NULL
      && _stdlib_block_is_free(next)
      && _stdlib_blocks_adjacent(header, next)) {
    header[0] = header[0] + _stdlib_block_header_bytes + next[0];
    _stdlib_set_block_next(header, _stdlib_block_next(next));
    if (_stdlib_heap_tail == next) _stdlib_heap_tail = header;
    next = _stdlib_block_next(header);
  }
}

int* _stdlib_find_previous_block(int* target) {
  int* previous = NULL;
  int* cursor = _stdlib_heap_head;
  while (cursor != NULL && cursor != target) {
    previous = cursor;
    cursor = _stdlib_block_next(cursor);
  }
  return previous;
}

int* _stdlib_find_free_block(size_t size) {
  int* cursor = _stdlib_heap_head;
  while (cursor != NULL) {
    if (_stdlib_block_is_free(cursor)) {
      _stdlib_try_coalesce(cursor);
      if (_stdlib_block_payload_size(cursor) >= size) {
        return cursor;
      }
    }
    cursor = _stdlib_block_next(cursor);
  }
  return NULL;
}

int* _stdlib_request_block(size_t size) {
  int total = size + _stdlib_block_header_bytes;
  int raw = sbrk(total);
  if (raw == 0) return NULL;

  int* header = (int*)raw;
  header[0] = size;
  header[1] = 0;
  _stdlib_set_block_next(header, NULL);

  if (_stdlib_heap_head == NULL) {
    _stdlib_heap_head = header;
  } else {
    _stdlib_set_block_next(_stdlib_heap_tail, header);
  }
  _stdlib_heap_tail = header;
  return header;
}

void* malloc(size_t size) {
  size_t aligned = _stdlib_align_size(size);
  int* header = _stdlib_find_free_block(aligned);
  if (header == NULL) {
    header = _stdlib_request_block(aligned);
  }
  if (header == NULL) return NULL;

  header[1] = 0;
  _stdlib_try_split(header, aligned);
  return _stdlib_block_data(header);
}

void free(void* ptr) {
  if (ptr == NULL) return;

  int* header = ((int*)ptr) - 3;
  header[1] = 1;
  _stdlib_try_coalesce(header);

  int* previous = _stdlib_find_previous_block(header);
  if (previous != NULL && _stdlib_block_is_free(previous)) {
    _stdlib_try_coalesce(previous);
  }
}

void* calloc(size_t count, size_t size) {
  size_t total = count * size;
  void* memory = malloc(total);
  if (memory == NULL) return NULL;

  char* bytes = (char*)memory;
  size_t index = 0;
  while (index < total) {
    bytes[index] = '\0';
    index = index + 1;
  }
  return memory;
}

void* realloc(void* ptr, size_t size) {
  if (ptr == NULL) return malloc(size);
  if (size <= 0) {
    free(ptr);
    return NULL;
  }

  size_t aligned = _stdlib_align_size(size);
  int* header = ((int*)ptr) - 3;
  size_t currentSize = _stdlib_block_payload_size(header);
  if (currentSize >= aligned) {
    _stdlib_try_split(header, aligned);
    return ptr;
  }

  int* next = _stdlib_block_next(header);
  if (next != NULL && _stdlib_block_is_free(next) && _stdlib_blocks_adjacent(header, next)) {
    header[0] = header[0] + _stdlib_block_header_bytes + next[0];
    _stdlib_set_block_next(header, _stdlib_block_next(next));
    if (_stdlib_heap_tail == next) _stdlib_heap_tail = header;
    if (_stdlib_block_payload_size(header) >= aligned) {
      _stdlib_try_split(header, aligned);
      return _stdlib_block_data(header);
    }
  }

  void* replacement = malloc(aligned);
  if (replacement == NULL) return NULL;

  char* dst = (char*)replacement;
  char* src = (char*)ptr;
  size_t copyCount = currentSize;
  if (copyCount > aligned) copyCount = aligned;
  size_t index = 0;
  while (index < copyCount) {
    dst[index] = src[index];
    index = index + 1;
  }

  free(ptr);
  return replacement;
}

bool _stdlib_is_space(int ch) {
  return ch == 32 || ch == 9 || ch == 10 || ch == 11 || ch == 12 || ch == 13;
}

bool _stdlib_is_digit(int ch) {
  return ch >= 48 && ch <= 57;
}

int atoi(string text) {
  int len = __wm_string_length(text);
  int index = 0;

  while (index < len && _stdlib_is_space((int)__wm_string_charat(text, index))) {
    index = index + 1;
  }

  int sign = 1;
  if (index < len) {
    int marker = (int)__wm_string_charat(text, index);
    if (marker == 45) {
      sign = -1;
      index = index + 1;
    } else if (marker == 43) {
      index = index + 1;
    }
  }

  int value = 0;
  while (index < len) {
    int ch = (int)__wm_string_charat(text, index);
    if (!_stdlib_is_digit(ch)) break;
    value = value * 10 + (ch - 48);
    index = index + 1;
  }

  return value * sign;
}

int atol(string text) {
  return atoi(text);
}

int labs(int value) {
  return abs(value);
}

void abort(void) {
  exit(EXIT_FAILURE);
}

int _stdlib_rand_state = 1;
#define RAND_MAX 32767

void srand(unsigned int seed) {
  _stdlib_rand_state = (int)seed;
}

int rand(void) {
  _stdlib_rand_state = _stdlib_rand_state * 1103515245 + 12345;
  return (_stdlib_rand_state >> 16) & 32767;
}

typedef int (*_stdlib_cmp_fn)(void*, void*);

void _stdlib_swap_bytes(char* a, char* b, size_t size) {
  size_t i = 0;
  while (i < size) {
    char tmp = a[i];
    a[i] = b[i];
    b[i] = tmp;
    i = i + 1;
  }
}

void qsort(void* base, size_t count, size_t size, _stdlib_cmp_fn cmp) {
  if (base == NULL || count <= 1 || size <= 0) return;
  char* bytes = (char*)base;
  size_t i = 1;
  while (i < count) {
    size_t j = i;
    while (j > 0 && cmp((void*)(bytes + (j - 1) * size), (void*)(bytes + j * size)) > 0) {
      _stdlib_swap_bytes(bytes + (j - 1) * size, bytes + j * size, size);
      j = j - 1;
    }
    i = i + 1;
  }
}

void* bsearch(void* key, void* base, size_t count, size_t size, _stdlib_cmp_fn cmp) {
  if (key == NULL || base == NULL || count <= 0 || size <= 0) return NULL;
  char* bytes = (char*)base;
  int lo = 0;
  int hi = (int)count - 1;
  while (lo <= hi) {
    int mid = lo + (hi - lo) / 2;
    void* elem = (void*)(bytes + (size_t)mid * size);
    int order = cmp(key, elem);
    if (order == 0) return elem;
    if (order < 0) hi = mid - 1;
    else lo = mid + 1;
  }
  return NULL;
}

#if defined(__STDC_VERSION__) && __STDC_VERSION__ >= 199901L
typedef struct { int quot; int rem; } div_t;
typedef struct { long quot; long rem; } ldiv_t;
typedef struct { long long quot; long long rem; } lldiv_t;

static inline long long llabs(long long v) {
  return v < 0LL ? -v : v;
}

static inline div_t div(int numer, int denom) {
  div_t r = { numer / denom, numer % denom };
  return r;
}

static inline ldiv_t ldiv(long numer, long denom) {
  ldiv_t r = { numer / denom, numer % denom };
  return r;
}

static inline lldiv_t lldiv(long long numer, long long denom) {
  lldiv_t r = { numer / denom, numer % denom };
  return r;
}

static inline int _stdlib_digit_val(int ch) {
  if (ch >= 48 && ch <= 57) return ch - 48;
  if (ch >= 65 && ch <= 90) return ch - 55;
  if (ch >= 97 && ch <= 122) return ch - 87;
  return -1;
}

static inline long strtol(const char* nptr, char** endptr, int base) {
  const char* s = nptr;
  while (_stdlib_is_space((int)*s)) s++;
  int neg = 0;
  if (*s == '-') { neg = 1; s++; }
  else if (*s == '+') { s++; }
  if (base == 0) {
    if (s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) { base = 16; s += 2; }
    else if (s[0] == '0') { base = 8; s++; }
    else base = 10;
  } else if (base == 16 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) {
    s += 2;
  }
  long acc = 0;
  while (1) {
    int d = _stdlib_digit_val((int)*s);
    if (d < 0 || d >= base) break;
    acc = acc * base + d;
    s++;
  }
  if (endptr != NULL) *endptr = (char*)s;
  return neg ? -acc : acc;
}

static inline unsigned long strtoul(const char* nptr, char** endptr, int base) {
  return (unsigned long)strtol(nptr, endptr, base);
}

static inline long long strtoll(const char* nptr, char** endptr, int base) {
  const char* s = nptr;
  while (_stdlib_is_space((int)*s)) s++;
  int neg = 0;
  if (*s == '-') { neg = 1; s++; }
  else if (*s == '+') { s++; }
  if (base == 0) {
    if (s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) { base = 16; s += 2; }
    else if (s[0] == '0') { base = 8; s++; }
    else base = 10;
  } else if (base == 16 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) {
    s += 2;
  }
  long long acc = 0LL;
  while (1) {
    int d = _stdlib_digit_val((int)*s);
    if (d < 0 || d >= base) break;
    acc = acc * (long long)base + (long long)d;
    s++;
  }
  if (endptr != NULL) *endptr = (char*)s;
  return neg ? -acc : acc;
}

static inline double strtod(const char* nptr, char** endptr) {
  const char* s = nptr;
  while (_stdlib_is_space((int)*s)) s++;
  int neg = 0;
  if (*s == '-') { neg = 1; s++; }
  else if (*s == '+') { s++; }
  double val = 0.0;
  while (_stdlib_is_digit((int)*s)) {
    val = val * 10.0 + (double)(*s - '0');
    s++;
  }
  if (*s == '.') {
    s++;
    double scale = 0.1;
    while (_stdlib_is_digit((int)*s)) {
      val += (double)(*s - '0') * scale;
      scale *= 0.1;
      s++;
    }
  }
  if (*s == 'e' || *s == 'E') {
    s++;
    int eneg = 0;
    if (*s == '-') { eneg = 1; s++; }
    else if (*s == '+') { s++; }
    int exp = 0;
    while (_stdlib_is_digit((int)*s)) {
      exp = exp * 10 + (*s - '0');
      s++;
    }
    double factor = 1.0;
    for (int i = 0; i < exp; i++) factor *= 10.0;
    val = eneg ? (val / factor) : (val * factor);
  }
  if (endptr != NULL) *endptr = (char*)s;
  return neg ? -val : val;
}

static inline double atof(const char* nptr) {
  return strtod(nptr, NULL);
}
#endif
