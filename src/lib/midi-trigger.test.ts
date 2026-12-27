import { describe, expect, it } from 'vitest';
import type { MidiTrigger } from './api';
import {
  formatMidiCc,
  formatMidiNote,
  formatMidiTrigger,
  parseMidiTriggerSpec,
  serializeMidiTriggerSpec,
} from './midi-trigger';

describe('MIDI trigger codec and formatter', () => {
  it('round-trips valid note, chord, control-change, and pedal-combo trigger specs', () => {
    const triggers: MidiTrigger[] = [
      { Note: 60 },
      { Chord: [21, 23] },
      { ControlChange: { controller: 64, threshold: 64 } },
      { PedalCombo: { controller: 64, threshold: 64, notes: [60] } },
      { PedalCombo: { controller: 66, threshold: 64, notes: [60, 64] } },
    ];

    for (const trigger of triggers) {
      const encoded = serializeMidiTriggerSpec(trigger);
      expect(encoded).not.toBeNull();
      expect(parseMidiTriggerSpec(encoded)).toEqual(trigger);
    }
  });

  it('sorts and deduplicates chord notes during parsing and serialization', () => {
    const parsed = parseMidiTriggerSpec('{"Chord":[23,21,23]}');
    expect(parsed).toEqual({ Chord: [21, 23] });

    const serialized = serializeMidiTriggerSpec({ Chord: [67, 60, 64, 60] });
    expect(serialized).toBe('{"Chord":[60,64,67]}');
  });

  it('sorts and deduplicates pedal-combo notes during parsing and serialization', () => {
    const parsed = parseMidiTriggerSpec(
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[64,60,64]}}',
    );
    expect(parsed).toEqual({
      PedalCombo: { controller: 64, threshold: 64, notes: [60, 64] },
    });

    const serialized = serializeMidiTriggerSpec({
      PedalCombo: { controller: 64, threshold: 64, notes: [64, 60, 64] },
    });
    expect(serialized).toBe(
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60,64]}}',
    );
  });

  it('rejects pedal-combo specs with empty notes, out-of-range bytes, or mismatched keys', () => {
    const invalid = [
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[]}}',
      '{"PedalCombo":{"controller":128,"threshold":64,"notes":[60]}}',
      '{"PedalCombo":{"controller":64,"threshold":0,"notes":[60]}}',
      '{"PedalCombo":{"controller":64,"threshold":128,"notes":[60]}}',
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60,128]}}',
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[-1]}}',
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60.5]}}',
      '{"PedalCombo":{"controller":64,"threshold":64}}',
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60],"extra":1}}',
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":"60"}}',
    ];
    for (const spec of invalid) {
      expect(parseMidiTriggerSpec(spec), spec).toBeNull();
    }

    expect(
      serializeMidiTriggerSpec({
        PedalCombo: { controller: 64, threshold: 64, notes: [] },
      }),
    ).toBeNull();
  });

  it('rejects malformed JSON, multi-key objects, and out-of-range MIDI bytes', () => {
    expect(parseMidiTriggerSpec(null)).toBeNull();
    expect(parseMidiTriggerSpec('   ')).toBeNull();
    expect(parseMidiTriggerSpec('{not valid json')).toBeNull();
    expect(parseMidiTriggerSpec('{"Note":21,"Chord":[21,23]}')).toBeNull();
    expect(parseMidiTriggerSpec('{"Note":128}')).toBeNull();
    expect(parseMidiTriggerSpec('{"Note":-1}')).toBeNull();
    expect(parseMidiTriggerSpec('{"Note":60.5}')).toBeNull();
    expect(parseMidiTriggerSpec('{"Chord":[21,128]}')).toBeNull();
    expect(
      parseMidiTriggerSpec(
        '{"ControlChange":{"controller":128,"threshold":64}}',
      ),
    ).toBeNull();
    expect(
      parseMidiTriggerSpec(
        '{"ControlChange":{"controller":64,"threshold":128}}',
      ),
    ).toBeNull();
  });

  it('rejects single-note chords, duplicate-only chords, and zero-threshold CCs', () => {
    expect(parseMidiTriggerSpec('{"Chord":[21]}')).toBeNull();
    expect(parseMidiTriggerSpec('{"Chord":[21,21]}')).toBeNull();
    expect(
      parseMidiTriggerSpec('{"ControlChange":{"controller":64,"threshold":0}}'),
    ).toBeNull();
    expect(
      parseMidiTriggerSpec(
        '{"ControlChange":{"controller":64,"threshold":64,"extra":true}}',
      ),
    ).toBeNull();
    expect(serializeMidiTriggerSpec({ Chord: [48] })).toBeNull();
  });

  it('formats concert pitch note names and sorted chord labels', () => {
    expect(formatMidiNote(0)).toBe('C-1');
    expect(formatMidiNote(21)).toBe('A0');
    expect(formatMidiNote(22)).toBe('B♭0');
    expect(formatMidiNote(37)).toBe('C#2');
    expect(formatMidiNote(60)).toBe('C4');
    expect(formatMidiNote(127)).toBe('G9');

    expect(formatMidiTrigger({ Note: 21 })).toBe('A0');
    expect(formatMidiTrigger({ Chord: [23, 21] })).toBe('A0 + B0');
  });

  it('formats standard sustain, sostenuto, soft pedals, and generic CC numbers', () => {
    expect(formatMidiCc(64)).toBe('Sustain (CC64)');
    expect(formatMidiCc(66)).toBe('Sostenuto (CC66)');
    expect(formatMidiCc(67)).toBe('Soft Pedal (CC67)');
    expect(formatMidiCc(11)).toBe('CC11');

    expect(
      formatMidiTrigger({ ControlChange: { controller: 64, threshold: 64 } }),
    ).toBe('Sustain (CC64)');
  });

  it('formats pedal-combo labels as the pedal plus sorted note names', () => {
    expect(
      formatMidiTrigger({
        PedalCombo: { controller: 64, threshold: 64, notes: [60] },
      }),
    ).toBe('Sustain (CC64) + C4');
    expect(
      formatMidiTrigger({
        PedalCombo: { controller: 64, threshold: 64, notes: [64, 60] },
      }),
    ).toBe('Sustain (CC64) + C4 + E4');
    expect(
      formatMidiTrigger({
        PedalCombo: { controller: 11, threshold: 64, notes: [60] },
      }),
    ).toBe('CC11 + C4');
  });
});
