#実行 I/O の Hello World
#簡単なメッセージを出力して終了します。
# メッセージは .data に属します。それを印刷する説明書は.textに属します。

.data
#.asciiz には、syscall 4 で必要なゼロ ターミネータが後に続く文字が格納されます。
msg: .asciiz "Konnichiwa, webMARS! Nyushutsuryoku konsoru wa seijo desu.\n"

.text
main:
  #$v0 で print-string (4) を選択し、文字列アドレスを $a0 に渡します。
  li $v0, 4
  la $a0, msg
  syscall

  #終了 (10) は、シミュレートされたプログラムを正常に停止します。
  li $v0, 10
  syscall
