#use <stdio>

int main(void) {
  //I/O bảng điều khiển cơ bản với trình bao bọc stdio.
  //Mảng một phần tử đóng vai trò là tham số đầu ra có thể ghi trong tập hợp con C0.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Co ban ve bang dieu khien stdio ===");
  printf("Nhap mot so nguy\xEAn roi nhan Enter: ");
  //Console scanf chờ một số nguyên hợp lệ và do đó trả về một mục.
  scanf("%d", number_box);
  printf("Ban vua nhap: ");
  print_int(number_box[0]);
  print_char(10);

  printf("Nhap mot k\xFD tu hien thi duoc roi nhan Enter: ");
  //scanf_char lưu mã ký tự trong char_box[0].
  scanf_char(char_box);
  printf("M\xE3 k\xFD tu: ");
  print_int(char_box[0]);
  print_char(10);
  printf("In lai bang putchar: ");
  //putchar diễn giải số nguyên dưới dạng ký tự ASCII.
  putchar(char_box[0]);
  print_char(10);

  puts("Het v\xED du.");
  return 0;
}
