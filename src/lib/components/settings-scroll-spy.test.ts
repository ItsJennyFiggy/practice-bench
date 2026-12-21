import { describe, expect, it } from 'vitest';
import { scrollTriggerOffset } from './settings-scroll-spy';

describe('scrollTriggerOffset', () => {
  // Geometry measured at 1280×800 (?preview=settings, real Chrome, 7C-4):
  // pane 474px client vs 597px content (123px overflow).
  const clientHeight = 474;
  const scrollHeight = 597;
  const maxScroll = scrollHeight - clientHeight;

  it('places the trigger line on the pane top edge at rest', () => {
    expect(scrollTriggerOffset(0, clientHeight, scrollHeight)).toBe(0);
  });

  it('places the trigger line on the pane bottom edge at full scroll', () => {
    expect(scrollTriggerOffset(maxScroll, clientHeight, scrollHeight)).toBe(
      clientHeight,
    );
  });

  it('sweeps the trigger line proportionally to scroll progress', () => {
    // Halfway scrolled puts the line halfway down the pane.
    expect(
      scrollTriggerOffset(maxScroll / 2, clientHeight, scrollHeight),
    ).toBeCloseTo(clientHeight / 2, 6);
  });

  it('clamps overscroll above the top to the top edge', () => {
    expect(scrollTriggerOffset(-12, clientHeight, scrollHeight)).toBe(0);
  });

  it('clamps overscroll past the bottom to the bottom edge', () => {
    expect(
      scrollTriggerOffset(maxScroll + 40, clientHeight, scrollHeight),
    ).toBe(clientHeight);
  });

  it('returns null when the pane has no scrollable range', () => {
    expect(scrollTriggerOffset(0, clientHeight, clientHeight)).toBeNull();
    expect(scrollTriggerOffset(0, clientHeight, clientHeight - 10)).toBeNull();
  });
});
