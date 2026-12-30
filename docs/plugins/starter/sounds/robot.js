// A sound effect. `values` has `amount` from 0 to 1 and the values of plugin.json.
registerProcessor('robot', class extends AudioWorkletProcessor {
  turn = 0;
  process([input], [output], values) {
    const step = (2 * Math.PI * values.hz[0]) / sampleRate;
    const k = values.amount[0];
    const from = this.turn;
    for (let c = 0; c < output.length; c++) {
      const sound = input[c] ?? input[0];
      for (let i = 0; i < output[c].length; i++) output[c][i] = sound[i] * (1 - k + k * Math.sin(from + i * step));
    }
    this.turn = (from + output[0].length * step) % (2 * Math.PI);
    return true;
  }
});
