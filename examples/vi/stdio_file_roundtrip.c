#use <stdio>

int main(void) {
  //Bản trình diễn khứ hồi: ghi byte vào một tệp, sau đó đọc lại chúng.
  //Mỗi số nguyên bên dưới đại diện cho một byte; số 0 cuối cùng là dấu kết thúc thuận tiện.
  int payload[18] = {
    104, 101, 108, 108, 111, 32, 115, 116, 100, 105, 111, 32, 102, 105, 108, 101, 10, 0
  };
  int read_back[32];

  puts("=== Ghi v\xE0 doc tep bang stdio ===");

  //Các hàm tệp trả về một bộ mô tả >= 0 nếu thành công và giá trị âm nếu thất bại.
  int writer = fopen_write("stdio_demo.txt");
  if (writer < 0) {
    puts("Kh\xF4ng mo duoc tep de ghi.");
    return 0;
  }

  //Viết 17 phần tử một byte; dấu chấm dứt được cố ý không viết.
  int written = fwrite(payload, 1, 17, writer);
  fclose(writer);
  printf("So byte d\xE3 ghi: ");
  print_int(written);
  print_char(10);

  int reader = fopen_read("stdio_demo.txt");
  if (reader < 0) {
    puts("Kh\xF4ng mo duoc tep de doc.");
    return 0;
  }

  //SEEK_SET tạo offset 6 so với phần đầu của tệp.
  printf("Ket qua fseek den byte 6: ");
  print_int(fseek(reader, 6, SEEK_SET));
  print_char(10);
  printf("ftell sau khi di chuyen: ");
  print_int(ftell(reader));
  print_char(10);
  printf("K\xFD tu dau ti\xEAn sau khi di chuyen: ");
  putchar(fgetc(reader));
  print_char(10);
  fclose(reader);

  //Mở lại để đặt lại con trỏ trước khi đọc toàn bộ tải trọng.
  reader = fopen_read("stdio_demo.txt");
  int read_count = fread(read_back, 1, 31, reader);
  printf("So byte d\xE3 doc: ");
  print_int(read_count);
  print_char(10);

  printf("ftell sau khi doc: ");
  print_int(ftell(reader));
  print_char(10);

  //EOF/cờ lỗi thuộc về luồng và trình dọn dẹp sẽ đặt lại cả hai chỉ báo.
  printf("Co feof: ");
  print_int(feof(reader));
  print_char(10);

  printf("Co ferror: ");
  print_int(ferror(reader));
  print_char(10);

  clearerr(reader);
  printf("feof sau clearerr: ");
  print_int(feof(reader));
  print_char(10);

  puts("Noi dung tep:");
  int i = 0;
  while (i < read_count) {
    //fread báo cáo số byte hợp lệ, do đó không cần có bộ kết thúc chuỗi ở đây.
    putchar(read_back[i]);
    i = i + 1;
  }

  fclose(reader);
  return 0;
}
