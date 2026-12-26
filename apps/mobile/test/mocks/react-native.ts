import React from 'react';

function host(name: string) {
  return function HostComponent(props: Record<string, unknown>) {
    return React.createElement(name, props, props.children as React.ReactNode);
  };
}

export const View = host('View');
export const Text = host('Text');
export const ScrollView = host('ScrollView');
export const KeyboardAvoidingView = host('KeyboardAvoidingView');
export const ActivityIndicator = host('ActivityIndicator');
export const StatusBar = host('StatusBar');

export function Pressable(props: Record<string, unknown>) {
  return React.createElement('Pressable', props, props.children as React.ReactNode);
}

export function TextInput(props: Record<string, unknown>) {
  return React.createElement('TextInput', props);
}

export const StyleSheet = {
  create<T>(styles: T): T {
    return styles;
  },
};

export const Platform = {
  OS: 'android',
  Version: 34,
  select<T>(options: Record<string, T>): T | undefined {
    return options.android ?? options.default;
  },
};

export const Linking = {
  async openSettings(): Promise<void> {},
};

export const AppState = {
  currentState: 'active',
  addEventListener(
    _event: string,
    _listener: (state: string) => void,
  ): { remove(): void } {
    return { remove() {} };
  },
};
