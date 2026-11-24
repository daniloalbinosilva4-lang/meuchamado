import React from 'react';

// Try loading real react-native if installed, fallback to lightweight compatible components
let RN: any = null;
try {
  // Use non-static require so packagers / Node without react-native don't crash
  const moduleName = 'react-native';
  RN = require(moduleName);
} catch {
  RN = null;
}

const createPrimitive = (tag: string) => {
  const Component: React.FC<any> = ({ children, style, testID, ...props }) => {
    return React.createElement(tag, { testID, style, ...props }, children);
  };
  Component.displayName = tag;
  return Component;
};

export const Platform = RN?.Platform || {
  OS: 'android',
  select: (obj: any) => obj.android ?? obj.default ?? obj.ios,
};

export const StatusBar = RN?.StatusBar || {
  currentHeight: 24,
};

export const View: React.FC<any> = RN?.View || createPrimitive('View');
export const Text: React.FC<any> = RN?.Text || createPrimitive('Text');
export const TouchableOpacity: React.FC<any> = RN?.TouchableOpacity || createPrimitive('TouchableOpacity');
export const TextInput: React.FC<any> = RN?.TextInput || createPrimitive('TextInput');
export const ScrollView: React.FC<any> = RN?.ScrollView || createPrimitive('ScrollView');

const BaseSafeAreaView = RN?.SafeAreaView || createPrimitive('SafeAreaView');
export const SafeAreaView: React.FC<any> = ({ children, style, testID, ...props }) => {
  const isAndroid = Platform.OS === 'android';
  const statusPadding = isAndroid ? (StatusBar.currentHeight || 24) : 0;
  return React.createElement(
    BaseSafeAreaView,
    {
      testID,
      style: [
        { flex: 1 },
        style,
        isAndroid && { paddingTop: statusPadding },
      ],
      ...props,
    },
    children
  );
};

export const ActivityIndicator: React.FC<any> = RN?.ActivityIndicator || createPrimitive('ActivityIndicator');
export const Image: React.FC<any> = RN?.Image || createPrimitive('Image');
export const StyleSheet = RN?.StyleSheet || {
  create: <T extends Record<string, any>>(styles: T): T => styles,
  flatten: (style: any) => (Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : style || {}),
};
