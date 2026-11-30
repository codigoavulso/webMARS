#use <stdio>

int main(void) {
  //I/O คอนโซลพื้นฐานพร้อม stdio wrappers
  //อาร์เรย์องค์ประกอบเดียวทำหน้าที่เป็นพารามิเตอร์เอาต์พุตที่เขียนได้ในชุดย่อย C0
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Phuenthan khonsol stdio ===");
  printf("Phim chamnuan tem nueng tua laeo kot Enter: ");
  //Console scanf รอจำนวนเต็มที่ถูกต้องจึงส่งคืนหนึ่งรายการ
  scanf("%d", number_box);
  printf("Khun phim: ");
  print_int(number_box[0]);
  print_char(10);

  printf("Phim akson thi hen dai nueng tua laeo kot Enter: ");
  //scanf_char เก็บโค้ดอักขระไว้ใน char_box[0]
  scanf_char(char_box);
  printf("Rahat tua akson: ");
  print_int(char_box[0]);
  print_char(10);
  printf("Sadaeng klap duai putchar: ");
  //putchar ตีความจำนวนเต็มเป็นอักขระ ASCII
  putchar(char_box[0]);
  print_char(10);

  puts("Chop tuayang.");
  return 0;
}
