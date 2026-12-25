import React from 'react';

export function Svg(props: Record<string, unknown>) {
  return React.createElement('Svg', props, props.children as React.ReactNode);
}

export function Path(props: Record<string, unknown>) {
  return React.createElement('Path', props);
}

export default Svg;
