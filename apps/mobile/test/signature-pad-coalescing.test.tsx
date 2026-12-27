import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { SignaturePad } from '../src/components/SignaturePad.js';
import type { Strokes } from '../src/logic/capture.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function padOf(renderer: ReactTestRenderer): ReactTestInstance {
  return renderer.root.find(
    (node) => node.type === 'View' && node.props.testID === 'signature-pad',
  );
}

describe('E03-S2 SignaturePad coalescing (REQ-07)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('coalesces a series of touch moves into fewer renders and keeps the same saved trace', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    const requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    });
    const cancelAnimationFrame = vi.fn((id: number) => {
      frames.delete(id);
    });
    vi.stubGlobal('requestAnimationFrame', requestAnimationFrame);
    vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame);

    const renders = { count: 0 };
    const changes: Strokes[] = [];
    function Harness() {
      renders.count += 1;
      const [strokes, setStrokes] = useState<Strokes>([]);
      return (
        <SignaturePad
          strokes={strokes}
          viewBoxWidth={1000}
          viewBoxHeight={400}
          onChange={(next) => {
            changes.push(next);
            setStrokes(next);
          }}
        />
      );
    }

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<Harness />);
    });
    act(() => {
      padOf(renderer).props.onLayout({
        nativeEvent: { layout: { width: 200, height: 100 } },
      });
    });

    const moveEvents = 6;
    act(() => {
      padOf(renderer).props.onResponderGrant({
        nativeEvent: { locationX: 20, locationY: 10 },
      });
    });
    const rendersBeforeMoves = renders.count;
    const changesBeforeMoves = changes.length;

    act(() => {
      const pad = padOf(renderer);
      pad.props.onResponderMove({ nativeEvent: { locationX: 40, locationY: 20 } });
      pad.props.onResponderMove({ nativeEvent: { locationX: 40, locationY: 20 } });
      pad.props.onResponderMove({ nativeEvent: { locationX: 60.123, locationY: 30.456 } });
      pad.props.onResponderMove({ nativeEvent: { locationX: 500, locationY: 500 } });
      pad.props.onResponderMove({ nativeEvent: { locationX: 0, locationY: 0 } });
      pad.props.onResponderMove({ nativeEvent: { locationX: -10, locationY: -10 } });
    });
    expect(frames.size).toBe(1);
    expect(renders.count).toBe(rendersBeforeMoves);
    expect(changes).toHaveLength(changesBeforeMoves);

    act(() => {
      const [id, callback] = [...frames.entries()][0]!;
      frames.delete(id);
      callback(0);
    });
    const rendersForMoves = renders.count - rendersBeforeMoves;
    expect(rendersForMoves).toBe(1);
    expect(rendersForMoves).toBeLessThan(moveEvents);
    expect(changes).toHaveLength(changesBeforeMoves + 1);
    expect(changes[changes.length - 1]).toEqual([
      [
        [100, 40],
        [200, 80],
        [300.61, 121.82],
        [1000, 400],
        [0, 0],
      ],
    ]);

    const changesBeforeRelease = changes.length;
    act(() => {
      const pad = padOf(renderer);
      pad.props.onResponderMove({ nativeEvent: { locationX: 10, locationY: 5 } });
      pad.props.onResponderMove({ nativeEvent: { locationX: 20, locationY: 10 } });
    });
    expect(frames.size).toBe(1);
    act(() => {
      padOf(renderer).props.onResponderRelease({
        nativeEvent: { locationX: 25, locationY: 12.5 },
      });
    });
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(changes).toHaveLength(changesBeforeRelease + 1);
    expect(changes[changes.length - 1]).toEqual([
      [
        [100, 40],
        [200, 80],
        [300.61, 121.82],
        [1000, 400],
        [0, 0],
        [50, 20],
        [100, 40],
        [125, 50],
      ],
    ]);
    expect(changes.every((value) => value.length === 1)).toBe(true);
    expect(cancelAnimationFrame).toHaveBeenCalledTimes(1);
    act(() => {
      renderer.unmount();
    });
  });

  it('flushes pending points on unmount and applies the minimum-stroke rule on release', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        frames.set(id, callback);
        return id;
      }),
    );
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn((id: number) => {
        frames.delete(id);
      }),
    );

    const changes: Strokes[] = [];
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <SignaturePad
          strokes={[]}
          viewBoxWidth={1000}
          viewBoxHeight={400}
          onChange={(next) => changes.push(next)}
        />,
      );
    });
    act(() => {
      padOf(renderer).props.onResponderGrant({
        nativeEvent: { locationX: 10, locationY: 10 },
      });
    });
    act(() => {
      padOf(renderer).props.onResponderMove({
        nativeEvent: { locationX: 20, locationY: 20 },
      });
    });
    act(() => {
      renderer.unmount();
    });
    expect(changes[changes.length - 1]).toEqual([
      [
        [10, 10],
        [20, 20],
      ],
    ]);
    expect(frames.size).toBe(0);

    let singleRenderer!: ReactTestRenderer;
    const singleChanges: Strokes[] = [];
    act(() => {
      singleRenderer = create(
        <SignaturePad
          strokes={[]}
          viewBoxWidth={1000}
          viewBoxHeight={400}
          onChange={(next) => singleChanges.push(next)}
        />,
      );
    });
    act(() => {
      padOf(singleRenderer).props.onResponderGrant({
        nativeEvent: { locationX: 10, locationY: 10 },
      });
    });
    act(() => {
      padOf(singleRenderer).props.onResponderRelease({
        nativeEvent: { locationX: 10, locationY: 10 },
      });
    });
    expect(singleChanges[singleChanges.length - 1]).toEqual([]);
    act(() => {
      singleRenderer.unmount();
    });
  });

  it('enforces the 2000-point cap across coalesced moves', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        frames.set(id, callback);
        return id;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => frames.delete(id)));
    const seed = Array.from({ length: 1998 }, (_, index) => [
      index % 1000,
      Math.floor(index / 1000),
    ] as [number, number]);
    const changes: Strokes[] = [];
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <SignaturePad
          strokes={[seed]}
          viewBoxWidth={1000}
          viewBoxHeight={400}
          onChange={(next) => changes.push(next)}
        />,
      );
    });
    act(() => {
      padOf(renderer).props.onResponderGrant({
        nativeEvent: { locationX: 1, locationY: 2 },
      });
      padOf(renderer).props.onResponderMove({ nativeEvent: { locationX: 5, locationY: 6 } });
      padOf(renderer).props.onResponderMove({ nativeEvent: { locationX: 7, locationY: 8 } });
      padOf(renderer).props.onResponderMove({ nativeEvent: { locationX: 9, locationY: 10 } });
    });
    act(() => {
      const callback = [...frames.values()][0]!;
      callback(0);
    });
    const last = changes[changes.length - 1]!;
    expect(last.reduce((sum, stroke) => sum + stroke.length, 0)).toBe(2000);
    act(() => {
      padOf(renderer).props.onResponderRelease({
        nativeEvent: { locationX: 11, locationY: 12 },
      });
    });
    const released = changes[changes.length - 1]!;
    expect(released.reduce((sum, stroke) => sum + stroke.length, 0)).toBe(2000);
    act(() => {
      renderer.unmount();
    });
  });

  it('flushes buffered moves with the setTimeout fallback when RAF is unavailable', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('cancelAnimationFrame', undefined);
    vi.useFakeTimers();
    const changes: Strokes[] = [];
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <SignaturePad
          strokes={[]}
          viewBoxWidth={1000}
          viewBoxHeight={400}
          onChange={(next) => changes.push(next)}
        />,
      );
    });
    act(() => {
      padOf(renderer).props.onResponderGrant({
        nativeEvent: { locationX: 10, locationY: 10 },
      });
      padOf(renderer).props.onResponderMove({ nativeEvent: { locationX: 20, locationY: 20 } });
      padOf(renderer).props.onResponderMove({ nativeEvent: { locationX: 30, locationY: 30 } });
      padOf(renderer).props.onResponderMove({ nativeEvent: { locationX: 40, locationY: 40 } });
    });
    expect(changes).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(changes).toHaveLength(2);
    expect(changes[changes.length - 1]).toEqual([
      [
        [10, 10],
        [20, 20],
        [30, 30],
        [40, 40],
      ],
    ]);
    act(() => {
      renderer.unmount();
    });
  });
});
