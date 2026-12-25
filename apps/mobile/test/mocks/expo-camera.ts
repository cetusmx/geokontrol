import React from 'react';

export function CameraView(props: Record<string, unknown>) {
  return React.createElement('CameraView', props);
}

export function useCameraPermissions() {
  return [
    { granted: false },
    async () => ({ granted: false }),
    async () => ({ granted: false }),
  ] as const;
}
