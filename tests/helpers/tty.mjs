export function attachTtyHarness(engine, inputText = "") {
  const input = Array.from(Buffer.from(String(inputText), "ascii"));
  const output = [];
  const receiverControl = 0xffff0000;
  const receiverData = 0xffff0004;
  const transmitterControl = 0xffff0008;
  const transmitterData = 0xffff000c;

  const feedReceiver = () => {
    if (!input.length || (engine.getByte(receiverControl) & 1) !== 0) return;
    engine.writeByte(receiverData, input.shift());
    engine.writeByte(receiverControl, 1);
  };

  engine.writeByte(transmitterControl, 1);
  const detach = engine.registerMemoryObserver({
    start: receiverData,
    end: transmitterData,
    onRead(detail) {
      if ((detail.address >>> 0) !== receiverData) return;
      engine.writeByte(receiverControl, 0);
      engine.writeByte(receiverData, 0);
      feedReceiver();
    },
    onWrite(detail) {
      if ((detail.address >>> 0) !== transmitterData) return;
      if ((engine.getByte(transmitterControl) & 1) === 0) return;
      engine.writeByte(transmitterControl, 0);
      output.push(detail.value & 0xff);
      engine.writeByte(transmitterData, 0);
      engine.writeByte(transmitterControl, 1);
    }
  });
  feedReceiver();

  return {
    detach,
    sendInput(text) {
      for (const byte of Buffer.from(text, "ascii")) input.push(byte);
      feedReceiver();
    },
    get output() {
      return Buffer.from(output).toString("utf8");
    },
    get remainingInput() {
      return input.length;
    }
  };
}
