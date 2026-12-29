import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useGoogleMapsFallback } from '../src/components/SharedMap.js';

function FallbackProbe(props: {
  apiKey: string;
  label: string;
  watchAuthFailure?: boolean;
}) {
  const { mapsFailed } = useGoogleMapsFallback(props.apiKey, {
    watchAuthFailure: props.watchAuthFailure,
  });
  return (
    <span data-testid={`probe-${props.label}`}>{mapsFailed ? 'failed' : 'ok'}</span>
  );
}

afterEach(() => {
  delete (window as unknown as { gm_authFailure?: () => void }).gm_authFailure;
});

describe('SharedMap Google Maps fallback chain', () => {
  it('conserva el manejador de una superficie viva al desmontarse otra anterior y lo restaura al final', () => {
    const previous = vi.fn();
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = previous;

    const first = render(<FallbackProbe apiKey="test-key" label="a" />);
    const second = render(<FallbackProbe apiKey="test-key" label="b" />);
    const installed = (window as unknown as { gm_authFailure?: () => void }).gm_authFailure!;
    expect(installed).not.toBe(previous);

    first.unmount();
    expect((window as unknown as { gm_authFailure?: () => void }).gm_authFailure).toBe(
      installed,
    );

    act(() => installed());
    expect(previous).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('probe-b')).toHaveTextContent('failed');

    second.unmount();
    expect((window as unknown as { gm_authFailure?: () => void }).gm_authFailure).toBe(
      previous,
    );
  });

  it('no instala ni pisa gm_authFailure cuando watchAuthFailure es false', () => {
    const previous = vi.fn();
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = previous;

    const view = render(
      <FallbackProbe apiKey="test-key" label="c" watchAuthFailure={false} />,
    );
    expect((window as unknown as { gm_authFailure?: () => void }).gm_authFailure).toBe(
      previous,
    );
    view.unmount();
    expect((window as unknown as { gm_authFailure?: () => void }).gm_authFailure).toBe(
      previous,
    );
  });
});
