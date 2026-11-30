#use <stdio>

int main(void) {
  //Đọc một dòng đầy đủ và phân tích một số nguyên từ nó.
  //C0 sử dụng mảng int làm bộ đệm đầu vào có thể thay đổi mà thư viện mong đợi.
  int line[64];
  int value[1] = {0};

  puts("=== Ph\xE2n t\355ch d\xF2ng bang stdio ===");
  puts("Nhap d\xF2ng bat dau bang mot so nguy\xEAn (v\xED du: 42 qua t\xE1o).");
  printf("> ");

  //fgets trả về số byte đã đọc hoặc giá trị không dương ở cuối đầu vào.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Dau v\xE0o d\xE3 ket th\372c truoc khi doc duoc mot d\xF2ng.");
    return 0;
  }

  //sscanf trả về số lượng trường được chuyển đổi thành công.
  if (sscanf(line, "%d", value) == 1) {
    printf("So nguy\xEAn doc duoc: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("Kh\xF4ng c\xF3 so nguy\xEAn o dau d\xF2ng.");
  }

  //Chứng minh ungetc bằng cách đọc một ký tự hai lần.
  puts("B\xE2y gio h\xE3y nhap mot k\xFD tu:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc đẩy lùi một byte, do đó fgetc tiếp theo sẽ quan sát cùng một byte.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Doc hai lan (m\xE3 phai giong nhau): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
