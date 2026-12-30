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

export interface MockPermissionsAndroidState {
  notificationGranted: boolean;
  notificationRequestResult: 'granted' | 'denied' | 'never_ask_again';
  checkCalls: number;
  requestCalls: number;
  requests: string[];
}

export function defaultMockPermissionsAndroidState(): MockPermissionsAndroidState {
  return {
    notificationGranted: false,
    notificationRequestResult: 'granted',
    checkCalls: 0,
    requestCalls: 0,
    requests: [],
  };
}

let permissionsState = defaultMockPermissionsAndroidState();

export function __resetMockPermissionsAndroidState(): void {
  permissionsState = defaultMockPermissionsAndroidState();
}

export function __setMockPermissionsAndroidState(
  patch: Partial<MockPermissionsAndroidState>,
): void {
  permissionsState = { ...permissionsState, ...patch };
}

export function __getMockPermissionsAndroidState(): MockPermissionsAndroidState {
  return permissionsState;
}

export const PermissionsAndroid = {
  PERMISSIONS: {
    POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS',
  },
  RESULTS: {
    GRANTED: 'granted',
    DENIED: 'denied',
    NEVER_ASK_AGAIN: 'never_ask_again',
  },
  async check(permission: string): Promise<boolean> {
    permissionsState.checkCalls += 1;
    return (
      permission === 'android.permission.POST_NOTIFICATIONS' &&
      permissionsState.notificationGranted
    );
  },
  async request(
    permission: string,
  ): Promise<'granted' | 'denied' | 'never_ask_again'> {
    permissionsState.requestCalls += 1;
    permissionsState.requests.push(permission);
    const result = permissionsState.notificationRequestResult;
    if (result === 'granted') permissionsState.notificationGranted = true;
    return result;
  },
};
